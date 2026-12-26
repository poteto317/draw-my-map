import { zipSync, strToU8 } from "fflate";
import { decodeXmind } from "@/domain/exchange/xmindCodec";
import {
  EXCHANGE_MAX_FILE_BYTES,
  EXCHANGE_MAX_TEXT_LENGTH,
} from "@/domain/exchange/exchangeLimits";
import { NODE_NOTE_MAX_LENGTH, normalizeNodeNote } from "@/domain/nodes/nodeNote";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";

function zipContentJson(
  content: unknown,
  extras: Record<string, Uint8Array> = {},
): ArrayBuffer {
  const json =
    typeof content === "string" ? content : JSON.stringify(content);
  // jsdom 環境には TextEncoder が無く、fflate の strToU8 純 JS パスにはサロゲートペアの
  // 演算子優先順位バグがあるため、テスト入力の UTF-8 化には Buffer.from を使う
  const zipped = zipSync({
    "content.json": new Uint8Array(Buffer.from(json, "utf8")),
    ...extras,
  });
  return zipped.buffer.slice(
    zipped.byteOffset,
    zipped.byteOffset + zipped.byteLength,
  ) as ArrayBuffer;
}

describe("decodeXmind", () => {
  it("1 sheet / 2 topics を title→label の items にする", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          children: {
            attached: [{ title: "Child" }],
          },
        },
      },
    ]);
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null },
        { label: "Child", parentIndex: 0 },
      ],
    });
  });

  it("兄弟を、深さ優先の文書順で並べる", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          children: {
            attached: [
              { title: "A", children: { attached: [{ title: "A1" }, { title: "A2" }] } },
              { title: "B", children: { attached: [{ title: "B1" }] } },
            ],
          },
        },
      },
    ]);
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null },
        { label: "A", parentIndex: 0 },
        { label: "A1", parentIndex: 1 },
        { label: "A2", parentIndex: 1 },
        { label: "B", parentIndex: 0 },
        { label: "B1", parentIndex: 4 },
      ],
    });
  });

  it("{ sheets: [...] } 根形も読む", () => {
    const bytes = zipContentJson({
      sheets: [
        {
          rootTopic: {
            title: "A",
            children: { attached: [{ title: "B" }] },
          },
        },
      ],
    });
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [
        { label: "A", parentIndex: null },
        { label: "B", parentIndex: 0 },
      ],
    });
  });

  it("title 欠落・非文字列は空ラベルのノードとして収集する", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          children: {
            attached: [{ title: 42 }, { title: null }, {}],
          },
        },
      },
    ]);
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [
        { label: "", parentIndex: null },
        { label: "", parentIndex: 0 },
        { label: "", parentIndex: 0 },
        { label: "", parentIndex: 0 },
      ],
    });
  });

  it("複数 sheet は先頭のみ＋残り警告", () => {
    const bytes = zipContentJson([
      { rootTopic: { title: "First" } },
      { rootTopic: { title: "Second" } },
      { rootTopic: { title: "Third" } },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toEqual([{ label: "First", parentIndex: null }]);
    expect(result.warnings).toEqual([
      expect.stringMatching(/先頭|残り|2|シート/),
    ]);
  });

  it("根形不正は fail する", () => {
    expect(decodeXmind(zipContentJson({ rootTopic: { title: "X" } }))).toEqual({
      ok: false,
      reason: expect.stringMatching(/invalid|root|根/i),
    });
    expect(decodeXmind(zipContentJson("just-a-string"))).toEqual({
      ok: false,
      reason: expect.any(String),
    });
    expect(decodeXmind(zipContentJson(42))).toEqual({
      ok: false,
      reason: expect.any(String),
    });
  });

  it("content.json 無しは旧形式エラー reason", () => {
    const zipped = zipSync({
      "content.xml": strToU8("<xmap-content/>"),
      "META-INF/manifest.xml": strToU8("<manifest/>"),
    });
    const bytes = zipped.buffer.slice(
      zipped.byteOffset,
      zipped.byteOffset + zipped.byteLength,
    ) as ArrayBuffer;
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/legacy|旧|content\.json/i);
  });

  it("sheets 空は empty", () => {
    expect(decodeXmind(zipContentJson([]))).toEqual({
      ok: false,
      reason: "empty",
    });
    expect(decodeXmind(zipContentJson({ sheets: [] }))).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("rootTopic 無しは empty", () => {
    expect(decodeXmind(zipContentJson([{ id: "sheet-1" }]))).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("detached / summary は無視し attached のみ収集する", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          children: {
            attached: [{ title: "Attached" }],
            detached: [{ title: "Detached" }],
            summary: [{ title: "Summary" }],
          },
        },
      },
    ]);
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null },
        { label: "Attached", parentIndex: 0 },
      ],
    });
  });

  it("notes.plain.content を note にする", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          notes: { plain: { content: "メモ本文" } },
          children: {
            attached: [
              {
                title: "Child",
                notes: { plain: { content: "子メモ" } },
              },
            ],
          },
        },
      },
    ]);
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null, note: "メモ本文" },
        { label: "Child", parentIndex: 0, note: "子メモ" },
      ],
    });
  });

  it("HTML notes のみのとき note 無し（lossy）", () => {
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          notes: { html: { content: "<p>HTML</p>" } },
        },
      },
    ]);
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [{ label: "Root", parentIndex: null }],
    });
  });

  it(`note が NODE_NOTE_MAX_LENGTH を超えるとき末尾を切り詰め warnings を付ける`, () => {
    const longNote = "あ".repeat(NODE_NOTE_MAX_LENGTH + 50);
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          notes: { plain: { content: longNote } },
        },
      },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]!.note).toHaveLength(NODE_NOTE_MAX_LENGTH);
    expect(result.items[0]!.note).toBe("あ".repeat(NODE_NOTE_MAX_LENGTH));
    expect(result.warnings).toEqual([
      expect.stringMatching(new RegExp(`${NODE_NOTE_MAX_LENGTH}|10,?000|切り詰`)),
    ]);
  });

  it("複数ノードの note 切詰でも warnings は同一文を1回だけ", () => {
    const longNote = "あ".repeat(NODE_NOTE_MAX_LENGTH + 10);
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          notes: { plain: { content: longNote } },
          children: {
            attached: [
              { title: "A", notes: { plain: { content: longNote } } },
              { title: "B", notes: { plain: { content: longNote } } },
            ],
          },
        },
      },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0]).toMatch(/切り詰/);
  });

  it("上限境界をまたぐ絵文字は切り詰めで途中を切らずに落とす", () => {
    const prefix = "あ".repeat(NODE_NOTE_MAX_LENGTH - 1);
    const longNote = `${prefix}😀`;
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          notes: { plain: { content: longNote } },
        },
      },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]!.note).toBe(prefix);
    expect(result.items[0]!.note).toBe(normalizeNodeNote(result.items[0]!.note!));
    expect(result.warnings).toHaveLength(1);
  });

  it("上限内に絵文字がちょうど収まる場合は絵文字を残して切り詰める", () => {
    const expected = `${"あ".repeat(NODE_NOTE_MAX_LENGTH - 2)}😀`;
    const longNote = `${expected}x`;
    const bytes = zipContentJson([
      {
        rootTopic: {
          title: "Root",
          notes: { plain: { content: longNote } },
        },
      },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]!.note).toBe(expected);
    expect(result.warnings).toHaveLength(1);
  });

  it("展開後文字列が EXCHANGE_MAX_TEXT_LENGTH 超なら too-long", () => {
    const oversized = "x".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1);
    const bytes = zipContentJson(oversized);
    expect(decodeXmind(bytes)).toEqual({
      ok: false,
      reason: "too-long",
    });
  });

  it("エントリ未圧縮バイトが FILE_BYTES 超なら file-too-large（展開前に拒否）", () => {
    const oversized = "y".repeat(EXCHANGE_MAX_FILE_BYTES + 1);
    const bytes = zipContentJson(oversized);
    expect(decodeXmind(bytes)).toEqual({
      ok: false,
      reason: "file-too-large",
    });
  });

  it("UTF-8 バイト＞TEXT_LENGTH でも文字数≦TEXT かつバイト＜FILE_BYTES なら成功する", () => {
    // 「あ」は UTF-8 で 3 バイト・JS では 1 文字。旧実装は originalSize を TEXT と比較し誤拒否する。
    const title = "あ".repeat(400_000);
    const payload = [{ rootTopic: { title } }];
    const json = JSON.stringify(payload);
    expect(json.length).toBeLessThanOrEqual(EXCHANGE_MAX_TEXT_LENGTH);
    expect(strToU8(json).byteLength).toBeGreaterThan(EXCHANGE_MAX_TEXT_LENGTH);
    expect(strToU8(json).byteLength).toBeLessThanOrEqual(EXCHANGE_MAX_FILE_BYTES);

    const bytes = zipContentJson(payload);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toEqual([{ label: title, parentIndex: null }]);
  });

  it("件数上限は codec では掛けず全 items を返す", () => {
    const count = 200;
    const attached = Array.from({ length: count }, (_, index) => ({
      title: `N${index}`,
    }));
    const bytes = zipContentJson([
      { rootTopic: { title: "Root", children: { attached } } },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toHaveLength(count + 1);
  });

  it("巨大ダミー ZIP エントリが同居しても content.json だけ展開して成功する", () => {
    const dummy = new Uint8Array(200_000);
    dummy.fill(0x41);
    const bytes = zipContentJson(
      [{ rootTopic: { title: "Only" } }],
      { "resources/huge.bin": dummy },
    );
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [{ label: "Only", parentIndex: null }],
    });
  });

  it("ルート content.json を優先しネスト側は展開しない", () => {
    const rootJson = JSON.stringify([{ rootTopic: { title: "RootPreferred" } }]);
    const nestedJson = JSON.stringify([{ rootTopic: { title: "NestedIgnored" } }]);
    const zipped = zipSync({
      "content.json": strToU8(rootJson),
      "subdir/content.json": strToU8(nestedJson),
    });
    const bytes = zipped.buffer.slice(
      zipped.byteOffset,
      zipped.byteOffset + zipped.byteLength,
    ) as ArrayBuffer;
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [{ label: "RootPreferred", parentIndex: null }],
    });
  });

  it("ルートが無いとき最初の */content.json だけ読む", () => {
    const nestedJson = JSON.stringify([{ rootTopic: { title: "NestedOnly" } }]);
    const zipped = zipSync({
      "sheet/content.json": strToU8(nestedJson),
    });
    const bytes = zipped.buffer.slice(
      zipped.byteOffset,
      zipped.byteOffset + zipped.byteLength,
    ) as ArrayBuffer;
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [{ label: "NestedOnly", parentIndex: null }],
    });
  });

  it("兄弟の巨大 content.json があっても選んだエントリだけで成功する", () => {
    const rootJson = JSON.stringify([{ rootTopic: { title: "Keep" } }]);
    const oversized = "z".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1);
    const zipped = zipSync({
      "content.json": strToU8(rootJson),
      "other/content.json": strToU8(oversized),
    });
    const bytes = zipped.buffer.slice(
      zipped.byteOffset,
      zipped.byteOffset + zipped.byteLength,
    ) as ArrayBuffer;
    expect(decodeXmind(bytes)).toEqual({
      ok: true,
      items: [{ label: "Keep", parentIndex: null }],
    });
  });

  it("ファイルバイトが EXCHANGE_MAX_FILE_BYTES 超なら file-too-large", () => {
    const oversized = new Uint8Array(EXCHANGE_MAX_FILE_BYTES + 1);
    expect(decodeXmind(oversized)).toEqual({
      ok: false,
      reason: "file-too-large",
    });
  });

  it("不正 ZIP は拒否する", () => {
    expect(decodeXmind(strToU8("not-a-zip"))).toEqual({
      ok: false,
      reason: expect.any(String),
    });
  });

  it("不正 JSON は拒否する", () => {
    expect(decodeXmind(zipContentJson("{not-json"))).toEqual({
      ok: false,
      reason: expect.any(String),
    });
  });

  it("decode 結果にファイル id 相当のフィールドが無い", () => {
    const bytes = zipContentJson([
      { rootTopic: { id: "topic-1", title: "X" } },
    ]);
    const result = decodeXmind(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const item of result.items) {
      expect(item).toEqual(
        expect.objectContaining({ label: expect.any(String), parentIndex: null }),
      );
      expect((item as ForestItem & { id?: unknown }).id).toBeUndefined();
    }
  });
});

describe("decodeXmind の形の違う項目", () => {
  const NOT_RECORDS = [null, [], "x", 1];

  it.each(NOT_RECORDS)("先頭のシート・rootTopic が %j なら empty", (value) => {
    expect(decodeXmind(zipContentJson([value]))).toEqual({ ok: false, reason: "empty" });
    expect(decodeXmind(zipContentJson([{ rootTopic: value }]))).toEqual({ ok: false, reason: "empty" });
  });

  it("rootTopic が無ければ empty", () => {
    expect(decodeXmind(zipContentJson([{}]))).toEqual({ ok: false, reason: "empty" });
  });

  it.each(NOT_RECORDS)("notes・plain・children が %j なら、無いものとして読む", (value) => {
    const expected = { ok: true, items: [{ label: "Root", parentIndex: null }] };
    for (const topic of [{ notes: value }, { notes: { plain: value } }, { children: value }]) {
      expect(decodeXmind(zipContentJson([{ rootTopic: { title: "Root", ...topic } }]))).toEqual(expected);
    }
  });

  it("attached の中の、オブジェクトでない子だけを飛ばす", () => {
    const attached = [...NOT_RECORDS, { title: "Child" }];
    expect(decodeXmind(zipContentJson([{ rootTopic: { title: "Root", children: { attached } } }]))).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null },
        { label: "Child", parentIndex: 0 },
      ],
    });
  });
});
