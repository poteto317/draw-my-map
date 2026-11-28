import { zipSync, strToU8 } from "fflate";
import {
  EXCHANGE_MAX_FILE_BYTES,
  EXCHANGE_MAX_ITEMS,
  EXCHANGE_MAX_TEXT_LENGTH,
} from "@/domain/exchange/exchangeLimits";
import {
  parseExchangeContent,
  parseExchangeXmind,
} from "@/domain/exchange/parseExchangeContent";

const CSV_HEADER = "id,parentId,label,importance,note,tags";

function zipContentJson(content: unknown): ArrayBuffer {
  const json = typeof content === "string" ? content : JSON.stringify(content);
  const zipped = zipSync({ "content.json": strToU8(json) });
  return zipped.buffer.slice(
    zipped.byteOffset,
    zipped.byteOffset + zipped.byteLength,
  ) as ArrayBuffer;
}

describe("parseExchangeContent の上限", () => {
  it("文字数が上限を超えると too-long で拒否し decode しない", () => {
    const text = "a".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1);
    const result = parseExchangeContent(text, "csv-tsv", ",");
    expect(result).toEqual({ ok: false, reason: "too-long" });
  });

  it("OPML でも文字数上限を先に判定する", () => {
    const text = `<opml><body>${"x".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1)}</body></opml>`;
    expect(parseExchangeContent(text, "opml", ",")).toEqual({ ok: false, reason: "too-long" });
  });

  it("FreeMind でも文字数上限を先に判定する", () => {
    const text = `<map>${"x".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1)}</map>`;
    expect(parseExchangeContent(text, "freemind", ",")).toEqual({
      ok: false,
      reason: "too-long",
    });
  });

  it("ノード件数が上限を超えると too-many-items で拒否する", () => {
    const rows = [`${CSV_HEADER}`];
    for (let i = 0; i < EXCHANGE_MAX_ITEMS + 1; i += 1) {
      rows.push(`${i},,N${i},medium,,`);
    }
    const result = parseExchangeContent(rows.join("\n"), "csv-tsv", ",");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/^too-many-items:/);
  });
});

describe("parseExchangeContent freemind", () => {
  const freemindXml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <node TEXT="Child"/>
  </node>
</map>`;

  it("text を decodeFreemind して ParsedExchange にする", () => {
    const result = parseExchangeContent(freemindXml, "freemind", ",");
    expect(result).toEqual({
      ok: true,
      parsed: {
        items: [
          { label: "Root", parentIndex: null },
          { label: "Child", parentIndex: 0 },
        ],
        warnings: [],
      },
    });
  });

  it("ノード件数が上限を超えると too-many-items で拒否する", () => {
    const nodes = Array.from(
      { length: EXCHANGE_MAX_ITEMS + 1 },
      (_, i) => `<node TEXT="N${i}"/>`,
    ).join("");
    const xml = `<?xml version="1.0"?><map>${nodes}</map>`;
    const result = parseExchangeContent(xml, "freemind", ",");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/^too-many-items:/);
  });

  it("空の FreeMind は empty で拒否する", () => {
    expect(parseExchangeContent("<map></map>", "freemind", ",")).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("不正 XML は freemind-invalid-xml を返す", () => {
    expect(parseExchangeContent("<map><node TEXT=\"A\"", "freemind", ",")).toEqual({
      ok: false,
      reason: "freemind-invalid-xml",
    });
  });
});

describe("parseExchangeContent xmind は text 経路を拒否する", () => {
  it("entry===xmind は明示 reject し ZIP を text 扱いにしない", () => {
    const result = parseExchangeContent("PK\x03\x04fake-zip", "xmind", ",");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("xmind-requires-bytes");
  });
});

describe("parseExchangeXmind", () => {
  it("bytes を decode して ParsedExchange にする", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          children: { attached: [{ title: "Child" }] },
        },
      },
    ]);
    const result = parseExchangeXmind(bytes);
    expect(result).toEqual({
      ok: true,
      parsed: {
        items: [
          { label: "Root", parentIndex: null },
          { label: "Child", parentIndex: 0 },
        ],
        warnings: [],
      },
    });
  });

  it("旧形式（content.json 無し）は xmind-legacy で拒否する", () => {
    const zipped = zipSync({
      "content.xml": strToU8("<xmap-content/>"),
    });
    const bytes = zipped.buffer.slice(
      zipped.byteOffset,
      zipped.byteOffset + zipped.byteLength,
    ) as ArrayBuffer;
    expect(parseExchangeXmind(bytes)).toEqual({
      ok: false,
      reason: "xmind-legacy",
    });
  });

  it("展開後が長すぎると too-long で拒否する", () => {
    const bytes = zipContentJson({
      sheets: [
        {
          rootTopic: {
            title: "x".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1),
          },
        },
      ],
    });
    expect(parseExchangeXmind(bytes)).toEqual({ ok: false, reason: "too-long" });
  });

  it("ノード件数が上限を超えると too-many-items で拒否する", () => {
    const attached = Array.from({ length: EXCHANGE_MAX_ITEMS }, (_, i) => ({
      title: `N${i}`,
    }));
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          children: { attached },
        },
      },
    ]);
    const result = parseExchangeXmind(bytes);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/^too-many-items:/);
  });

  it("ファイルバイト超過は file-too-large で拒否する", () => {
    const oversized = new Uint8Array(EXCHANGE_MAX_FILE_BYTES + 1);
    expect(parseExchangeXmind(oversized)).toEqual({
      ok: false,
      reason: "file-too-large",
    });
  });
});

describe("parseExchangeContent opml / csv-tsv 回帰", () => {
  it("OPML 成功時は ParsedExchange を返す", () => {
    const opml = `<?xml version="1.0"?>
<opml version="2.0"><body><outline text="A"><outline text="B"/></outline></body></opml>`;
    const result = parseExchangeContent(opml, "opml", ",");
    expect(result).toEqual({
      ok: true,
      parsed: {
        items: [
          { label: "A", parentIndex: null },
          { label: "B", parentIndex: 0 },
        ],
        warnings: [],
      },
    });
  });

  it("CSV 成功時は ParsedExchange を返す", () => {
    const csv = `${CSV_HEADER}\n1,,Hello,medium,,`;
    const result = parseExchangeContent(csv, "csv-tsv", ",");
    expect(result).toEqual({
      ok: true,
      parsed: {
        items: [{ label: "Hello", parentIndex: null, importance: "medium" }],
        warnings: [],
      },
    });
  });
});
