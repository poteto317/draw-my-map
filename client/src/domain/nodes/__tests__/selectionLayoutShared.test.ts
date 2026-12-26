import { resolveSelectedNodes } from "@/domain/nodes/selectionLayoutShared";
import { createTestNode } from "@/testing/createTestNode";
import { LINEAR_READ_GROWTH_LIMIT, readGrowthOnDoubling } from "@/testing/observePropertyReads";

describe("resolveSelectedNodes", () => {
  const nodes = [1, 2, 3].map((id) => createTestNode({ id }));

  it("重複した ID を除き、選択した順に元のノードを返す", () => {
    const result = resolveSelectedNodes(nodes, [3, 1, 3]);

    if (!result.ok) throw new Error("選択を解決できない");
    expect(result.selectedNodes).toHaveLength(2);
    expect(result.selectedNodes[0]).toBe(nodes[2]);
    expect(result.selectedNodes[1]).toBe(nodes[0]);
  });

  it("同じ ID のノードが 2 つあるときは、配列で最初のノードを返す", () => {
    const duplicated = [...nodes, createTestNode({ id: 1, label: "後のノード" })];
    const result = resolveSelectedNodes(duplicated, [1, 2]);

    if (!result.ok) throw new Error("選択を解決できない");
    expect(result.selectedNodes[0]).toBe(nodes[0]);
    expect(result.selectedNodes[1]).toBe(nodes[1]);
  });

  it.each([
    ["重複を除くと 1 件", [1, 1]],
    ["存在するノードが 1 件", [1, 99]],
  ])("%sなら選択不足にする", (_name, selectedIds) => {
    expect(resolveSelectedNodes(nodes, selectedIds)).toEqual({
      ok: false,
      reason: "insufficient-selection",
    });
  });

  it("存在しない ID が混ざっても、残りが 2 件あれば解決する", () => {
    const result = resolveSelectedNodes(nodes, [2, 99, 1]);

    expect(result).toEqual({ ok: true, selectedNodes: [nodes[1], nodes[0]] });
  });

  it("選択に locked があれば拒否する", () => {
    const withLocked = [...nodes, createTestNode({ id: 4, locked: true })];

    expect(resolveSelectedNodes(withLocked, [1, 4])).toEqual({ ok: false, reason: "locked" });
  });

  it("存在しない ID が混ざると、locked があっても残りの 2 件で解決する", () => {
    const withLocked = [...nodes, createTestNode({ id: 4, locked: true })];

    expect(resolveSelectedNodes(withLocked, [1, 99, 4])).toEqual({ ok: true, selectedNodes: [nodes[0], withLocked[3]] });
  });

  it("ノードと選択を 2 倍にしても、項目の読み取りは 2 倍程度に収まる", () => {
    const growth = readGrowthOnDoubling(
      200,
      (size) => Array.from({ length: size }, (_, index) => createTestNode({ id: index + 1 })),
      (observed, items) => {
        expect(resolveSelectedNodes(observed, items.map(({ id }) => id)).ok).toBe(true);
      },
    );

    expect(growth).toBeLessThanOrEqual(LINEAR_READ_GROWTH_LIMIT);
  });
});
