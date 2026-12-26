import { NOTE_TRUNCATE_WARNING } from "@/domain/exchange/exchangeNote";
import {
  collectForestItems,
  collectForestItemsWithTruncatedNotes,
} from "@/domain/exchange/collectForestItems";
import { NODE_NOTE_MAX_LENGTH } from "@/domain/nodes/nodeNote";

type Topic = { label: string; note?: string; children?: Topic[] };

const reader = {
  childrenOf: (topic: Topic) => topic.children ?? [],
  labelOf: (topic: Topic) => topic.label,
  noteOf: (topic: Topic) => topic.note,
};

const LONG_NOTE = "あ".repeat(NODE_NOTE_MAX_LENGTH + 1);

describe("collectForestItems", () => {
  it("根と兄弟の順を保ち、深さ優先で親の添字を付ける", () => {
    const roots: Topic[] = [
      { label: "A", children: [{ label: "A1", children: [{ label: "A1a" }] }, { label: "A2" }] },
      { label: "B", children: [{ label: "B1" }] },
    ];

    expect(collectForestItems(roots, reader)).toEqual([
      { label: "A", parentIndex: null },
      { label: "A1", parentIndex: 0 },
      { label: "A1a", parentIndex: 1 },
      { label: "A2", parentIndex: 0 },
      { label: "B", parentIndex: null },
      { label: "B1", parentIndex: 4 },
    ]);
  });

  it("note が無ければ項目ごと持たず、長い note も切り詰めない", () => {
    const items = collectForestItems([{ label: "A", note: LONG_NOTE }, { label: "B" }], reader);

    expect(items[0].note).toBe(LONG_NOTE);
    expect(items[1]).not.toHaveProperty("note");
  });

  it("根が無ければ空の一覧を返す", () => {
    expect(collectForestItems([], reader)).toEqual([]);
  });

  it("一次元に深い木でもスタック溢出しない", () => {
    let root: Topic = { label: "leaf" };
    for (let depth = 1; depth < 20_000; depth += 1) root = { label: "n", children: [root] };

    const items = collectForestItems([root], reader);

    expect(items).toHaveLength(20_000);
    expect(items.at(-1)).toEqual({ label: "leaf", parentIndex: 19_998 });
  });
});

describe("collectForestItemsWithTruncatedNotes", () => {
  it("長い note を切り詰め、警告は複数あっても 1 回だけ返す", () => {
    const roots: Topic[] = [
      { label: "A", note: LONG_NOTE, children: [{ label: "A1", note: LONG_NOTE }] },
      { label: "B", note: "短い" },
    ];

    expect(collectForestItemsWithTruncatedNotes(roots, reader)).toEqual({
      items: [
        { label: "A", parentIndex: null, note: LONG_NOTE.slice(0, NODE_NOTE_MAX_LENGTH) },
        { label: "A1", parentIndex: 0, note: LONG_NOTE.slice(0, NODE_NOTE_MAX_LENGTH) },
        { label: "B", parentIndex: null, note: "短い" },
      ],
      warnings: [NOTE_TRUNCATE_WARNING],
    });
  });

  it("切り詰めなければ警告は空で、note が無ければ項目ごと持たない", () => {
    const { items, warnings } = collectForestItemsWithTruncatedNotes([{ label: "A" }], reader);

    expect(warnings).toEqual([]);
    expect(items[0]).not.toHaveProperty("note");
  });
});
