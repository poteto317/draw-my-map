import {
  repairMapDocumentGraph,
  selectRawParentIdsToKeep,
} from "@/domain/collab/repairMapDocumentGraph";
import { validateMapDocumentGraph } from "@/domain/persistence/mapDocumentGraph";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";

function node(id: number, parentId: number | null): Node {
  return createTestNode({ id, parentId, label: `node-${id}` });
}

function parents(nodes: readonly Node[]): Record<number, number | null> {
  return Object.fromEntries(nodes.map((current) => [current.id, current.parentId]));
}

describe("repairMapDocumentGraph", () => {
  it("正常な文書は同じ配列をそのまま返す", () => {
    const nodes = [node(1, null), node(2, 1), node(3, 2), node(4, null)];
    expect(repairMapDocumentGraph(nodes)).toBe(nodes);
  });

  it("空の配列もそのまま返す", () => {
    const nodes: Node[] = [];
    expect(repairMapDocumentGraph(nodes)).toBe(nodes);
  });

  it("親が存在しないノードはルート（parentId null）にする", () => {
    const nodes = [node(1, null), node(3, 2), node(4, 3)];
    const repaired = repairMapDocumentGraph(nodes);
    expect(parents(repaired)).toEqual({ 1: null, 3: null, 4: 3 });
    expect(validateMapDocumentGraph(repaired).ok).toBe(true);
  });

  it("循環は、循環の中で一番小さい id のノードをルートにして切る", () => {
    const nodes = [node(1, null), node(3, 2), node(2, 3), node(5, 2)];
    const repaired = repairMapDocumentGraph(nodes);
    expect(parents(repaired)).toEqual({ 1: null, 2: null, 3: 2, 5: 2 });
    expect(validateMapDocumentGraph(repaired).ok).toBe(true);
  });

  it("自分を親にするノードはルートにする", () => {
    const repaired = repairMapDocumentGraph([node(1, null), node(2, 2)]);
    expect(parents(repaired)).toEqual({ 1: null, 2: null });
  });

  it("複数の循環をそれぞれ切る", () => {
    const nodes = [
      node(1, null),
      node(7, 4), node(4, 9), node(9, 7), // 4 → 9 → 7 → 4
      node(12, 11), node(11, 12), // 11 ↔ 12
      node(20, 9),
    ];
    const repaired = repairMapDocumentGraph(nodes);
    expect(parents(repaired)).toEqual({
      1: null, 7: 4, 4: null, 9: 7, 12: 11, 11: null, 20: 9,
    });
    expect(validateMapDocumentGraph(repaired).ok).toBe(true);
  });

  it("結果は配列の順序によらない（全員が同じ補正を得る）", () => {
    const nodes = [node(1, null), node(3, 2), node(2, 3), node(6, 8), node(5, 3)];
    const reversed = [...nodes].reverse();
    expect(parents(repairMapDocumentGraph(reversed))).toEqual(
      parents(repairMapDocumentGraph(nodes)),
    );
  });

  it("配列の順序とノードの他のフィールドを変えない", () => {
    const nodes = [node(3, 2), node(1, null), node(2, 3)];
    const repaired = repairMapDocumentGraph(nodes);
    expect(repaired.map((current) => current.id)).toEqual([3, 1, 2]);
    expect(repaired[0]).toBe(nodes[0]);
    expect(repaired[1]).toBe(nodes[1]);
    expect(repaired[2]).toEqual({ ...nodes[2], parentId: null });
  });
});

describe("selectRawParentIdsToKeep", () => {
  it("生の値が無ければ何も残さない", () => {
    const nodes = [node(1, null), node(2, 1)];
    expect(selectRawParentIdsToKeep(nodes, new Map())).toEqual(new Set());
  });

  it("生の値に戻しても補正で null になるノードは残す（親が削除された）", () => {
    const nodes = [node(1, null), node(3, null), node(4, 3)];
    expect(selectRawParentIdsToKeep(nodes, new Map([[3, 2]]))).toEqual(new Set([3]));
  });

  it("生の値に戻すと親が存在するノードは残さない（明示的にルートへ移した）", () => {
    const nodes = [node(1, null), node(2, null)];
    expect(selectRawParentIdsToKeep(nodes, new Map([[2, 1]]))).toEqual(new Set());
  });

  it("削除された親の id を新しいノードが再利用していれば残さない", () => {
    const nodes = [node(1, null), node(2, null), node(3, null)];
    expect(selectRawParentIdsToKeep(nodes, new Map([[3, 2]]))).toEqual(new Set());
  });

  it("残した後のグラフの補正がローカルと食い違えば何も残さない（循環の片方をルートへ移した）", () => {
    // 生の値は 2 → 3、3 → 2 の循環。ユーザーが 3 を明示的にルートへ移した
    const nodes = [node(1, null), node(2, null), node(3, null)];
    const rawParentById = new Map([
      [2, 3],
      [3, 2],
    ]);
    expect(selectRawParentIdsToKeep(nodes, rawParentById)).toEqual(new Set());
  });

  it("循環が補正でそのまま切れるなら、切られた最小 id のノードを残す", () => {
    // 生の値は 2 → 3、3 → 2 の循環で、投影どおり 2 がルート、3 は 2 の下
    const nodes = [node(1, null), node(2, null), node(3, 2)];
    expect(selectRawParentIdsToKeep(nodes, new Map([[2, 3]]))).toEqual(new Set([2]));
  });
});
