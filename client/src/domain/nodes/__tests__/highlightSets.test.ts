import {
  collectHighlightNodeIds,
  type HighlightMode,
} from "@/domain/nodes/highlightSets";
import { createTestNode } from "@/testing/createTestNode";
import { LINEAR_READ_GROWTH_LIMIT, readGrowthOnDoubling } from "@/testing/observePropertyReads";

function sorted(ids: ReadonlySet<number>): number[] {
  return [...ids].sort((a, b) => a - b);
}

describe("collectHighlightNodeIds", () => {
  const nodes = [
    createTestNode({ id: 1, parentId: null }),
    createTestNode({ id: 2, parentId: 1 }),
    createTestNode({ id: 3, parentId: 2 }),
    createTestNode({ id: 4, parentId: null }),
    createTestNode({ id: 5, parentId: 4 }),
  ];
  const allVisible = new Set([1, 2, 3, 4, 5]);

  it.each([
    "off",
    "search",
    "selection",
  ] as const satisfies readonly HighlightMode[])("mode=%s で off 相当の空入力は空集合", (mode) => {
    if (mode === "off") {
      expect(sorted(collectHighlightNodeIds(
        mode,
        new Set([1, 2]),
        new Set([1]),
        nodes,
        allVisible,
      ))).toEqual([]);
      return;
    }
    expect(sorted(collectHighlightNodeIds(
      mode,
      new Set(),
      new Set(),
      nodes,
      allVisible,
    ))).toEqual([]);
  });

  it("search は hit ∩ visible のみ", () => {
    expect(sorted(collectHighlightNodeIds(
      "search",
      new Set([2, 3, 5]),
      new Set([1]),
      nodes,
      new Set([1, 2, 4]),
    ))).toEqual([2]);
  });

  it("selection は選択各 ID の部分木の和", () => {
    expect(sorted(collectHighlightNodeIds(
      "selection",
      new Set([99]),
      new Set([2, 4]),
      nodes,
      allVisible,
    ))).toEqual([2, 3, 4, 5]);
  });

  it("selection で選択 0 件なら空（全ノード通常 alpha 用）", () => {
    expect(sorted(collectHighlightNodeIds(
      "selection",
      new Set([1]),
      new Set(),
      nodes,
      allVisible,
    ))).toEqual([]);
  });

  it.each<[string, number[], number[]]>([
    ["親と子孫の両方を選ぶ", [1, 3], [1, 2, 3]],
    ["子孫を先に選ぶ", [3, 2, 1], [1, 2, 3]],
    ["配列に無い ID が混ざる", [99, 4], [4, 5, 99]],
  ])("selection で%sとき、枝の和を返す", (_name, selected, expected) => {
    expect(sorted(collectHighlightNodeIds(
      "selection",
      new Set(),
      new Set(selected),
      nodes,
      allVisible,
    ))).toEqual(expected);
  });

  it("selection は親子の循環した配列でも止まり、届くノードを全部返す", () => {
    const cyclic = [
      createTestNode({ id: 1, parentId: 3 }),
      createTestNode({ id: 2, parentId: 1 }),
      createTestNode({ id: 3, parentId: 2 }),
      createTestNode({ id: 4, parentId: null }),
    ];

    expect(sorted(collectHighlightNodeIds(
      "selection",
      new Set(),
      new Set([1, 2]),
      cyclic,
      new Set([1, 2, 3, 4]),
    ))).toEqual([1, 2, 3]);
  });

  it("selection でノードと選択を 2 倍にしても、項目の読み取りは 2 倍程度に収まる", () => {
    const growth = readGrowthOnDoubling(
      200,
      (size) => Array.from({ length: size }, (_, index) => (
        createTestNode({ id: index + 1, parentId: index === 0 ? null : Math.floor((index + 1) / 2) })
      )),
      (observed, items) => {
        const ids = new Set(items.map(({ id }) => id));
        expect(collectHighlightNodeIds("selection", new Set(), ids, observed, ids)).toEqual(ids);
      },
    );

    expect(growth).toBeLessThanOrEqual(LINEAR_READ_GROWTH_LIMIT);
  });
});
