import { decodeFreemind } from "@/domain/exchange/freemindCodec";
import { NODE_NOTE_MAX_LENGTH, normalizeNodeNote } from "@/domain/nodes/nodeNote";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";

describe("decodeFreemind", () => {
  it("親子 <node TEXT> を items と parentIndex に変換する", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <node TEXT="Child">
      <node TEXT="Grand"/>
    </node>
    <node TEXT="Sibling"/>
  </node>
</map>`;
    expect(decodeFreemind(xml)).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null },
        { label: "Child", parentIndex: 0 },
        { label: "Grand", parentIndex: 1 },
        { label: "Sibling", parentIndex: 0 },
      ],
    });
  });

  it("複数の根と兄弟を、深さ優先の文書順で並べる", () => {
    const xml = '<map><node TEXT="A"><node TEXT="A1"><node TEXT="A1a"/><node TEXT="A1b"/></node><node TEXT="A2"/></node><node TEXT="B"><node TEXT="B1"/></node></map>';
    expect(decodeFreemind(xml)).toEqual({
      ok: true,
      items: [
        { label: "A", parentIndex: null },
        { label: "A1", parentIndex: 0 },
        { label: "A1a", parentIndex: 1 },
        { label: "A1b", parentIndex: 1 },
        { label: "A2", parentIndex: 0 },
        { label: "B", parentIndex: null },
        { label: "B1", parentIndex: 5 },
      ],
    });
  });

  it("<map> に <node> が無いとき empty を返す", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><map version="1.0.1"></map>`;
    expect(decodeFreemind(xml)).toEqual({ ok: false, reason: "empty" });
  });

  it("空文字列は empty を返す", () => {
    expect(decodeFreemind("")).toEqual({ ok: false, reason: "empty" });
    expect(decodeFreemind("   ")).toEqual({ ok: false, reason: "empty" });
  });

  it("収集 0 件は empty を返し outline 語を理由に使わない", () => {
    const result = decodeFreemind("<map></map>");
    expect(result).toEqual({ ok: false, reason: "empty" });
    expect(JSON.stringify(result).toLowerCase()).not.toContain("outline");
  });

  it('richcontent TYPE="NOTE" の平文を note にする', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <richcontent TYPE="NOTE"><html><body><p>メモ本文</p></body></html></richcontent>
    <node TEXT="Child"/>
  </node>
</map>`;
    expect(decodeFreemind(xml)).toEqual({
      ok: true,
      items: [
        { label: "Root", parentIndex: null, note: "メモ本文" },
        { label: "Child", parentIndex: 0 },
      ],
    });
  });

  it("NOTE 以外の richcontent は無視する", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <richcontent TYPE="DETAILS"><html><body><p>詳細</p></body></html></richcontent>
  </node>
</map>`;
    expect(decodeFreemind(xml)).toEqual({
      ok: true,
      items: [{ label: "Root", parentIndex: null }],
    });
  });

  it(`note が NODE_NOTE_MAX_LENGTH を超えるとき末尾を切り詰め warnings を付ける`, () => {
    const longNote = "あ".repeat(NODE_NOTE_MAX_LENGTH + 50);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <richcontent TYPE="NOTE"><html><body>${longNote}</body></html></richcontent>
  </node>
</map>`;
    const result = decodeFreemind(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.note).toHaveLength(NODE_NOTE_MAX_LENGTH);
    expect(result.items[0]!.note).toBe("あ".repeat(NODE_NOTE_MAX_LENGTH));
    expect(result.warnings).toEqual([
      expect.stringMatching(new RegExp(`${NODE_NOTE_MAX_LENGTH}|10,?000|切り詰`)),
    ]);
  });

  it("複数ノードの note 切詰でも warnings は同一文を1回だけ", () => {
    const longNote = "あ".repeat(NODE_NOTE_MAX_LENGTH + 10);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <richcontent TYPE="NOTE"><html><body>${longNote}</body></html></richcontent>
    <node TEXT="A">
      <richcontent TYPE="NOTE"><html><body>${longNote}</body></html></richcontent>
    </node>
    <node TEXT="B">
      <richcontent TYPE="NOTE"><html><body>${longNote}</body></html></richcontent>
    </node>
  </node>
</map>`;
    const result = decodeFreemind(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings![0]).toMatch(/切り詰/);
  });

  it("上限境界をまたぐ絵文字は切り詰めで途中を切らずに落とす", () => {
    const prefix = "あ".repeat(NODE_NOTE_MAX_LENGTH - 1);
    const longNote = `${prefix}😀`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <richcontent TYPE="NOTE"><html><body>${longNote}</body></html></richcontent>
  </node>
</map>`;
    const result = decodeFreemind(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]!.note).toBe(prefix);
    expect(result.items[0]!.note).toBe(normalizeNodeNote(result.items[0]!.note!));
    expect(result.warnings).toHaveLength(1);
  });

  it("上限内に絵文字がちょうど収まる場合は絵文字を残して切り詰める", () => {
    const expected = `${"あ".repeat(NODE_NOTE_MAX_LENGTH - 2)}😀`;
    const longNote = `${expected}x`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="Root">
    <richcontent TYPE="NOTE"><html><body>${longNote}</body></html></richcontent>
  </node>
</map>`;
    const result = decodeFreemind(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]!.note).toBe(expected);
    expect(result.warnings).toHaveLength(1);
  });

  it("不正 XML は freemind-invalid-xml で拒否する", () => {
    expect(decodeFreemind("<map><node TEXT=\"A\"")).toEqual({
      ok: false,
      reason: "freemind-invalid-xml",
    });
  });

  it("TEXT 欠落は空ラベルとして収集する", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1"><node><node TEXT="Child"/></node></map>`;
    expect(decodeFreemind(xml)).toEqual({
      ok: true,
      items: [
        { label: "", parentIndex: null },
        { label: "Child", parentIndex: 0 },
      ],
    });
  });

  it("件数上限は codec では掛けず全 items を返す", () => {
    const count = 12_000;
    const nodes = Array.from({ length: count }, (_, index) => `<node TEXT="N${index}"/>`).join("");
    const xml = `<?xml version="1.0"?><map><node TEXT="Root">${nodes}</node></map>`;
    const result = decodeFreemind(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toHaveLength(count + 1);
  });

  it("decode 結果にファイル id 相当のフィールドが無い", () => {
    const result = decodeFreemind(
      `<?xml version="1.0"?><map><node TEXT="X" ID="ID_1"/></map>`,
    );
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
