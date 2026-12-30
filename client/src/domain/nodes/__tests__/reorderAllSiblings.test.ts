import { directChildIdsInArrayOrder, reorderAllSiblings } from "@/domain/nodes/reorderAllSiblings";
import { DEFAULT_LAYOUT_NODE_FOREST_OPTIONS, layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";

function node(id: number, parentId: number | null = null): Node {
  return createTestNode({ id, parentId });
}

function family(): Node[] {
  return [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "A", x: 100, y: 80 }),
    createTestNode({ id: 3, parentId: 1, label: "B", x: 100, y: 160 }),
    createTestNode({ id: 4, parentId: 2, label: "A1", x: 220, y: 80 }),
  ];
}

describe("reorderAllSiblings", () => {
  it("同一親の子を配列順どおりに並べ替える", () => {
    const nodes = family();
    expect(directChildIdsInArrayOrder(nodes, 1)).toEqual([2, 3]);
    const result = reorderAllSiblings(nodes, 1, [3, 2], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS);
    if (!result.ok) throw new Error(result.reason);
    expect(directChildIdsInArrayOrder(result.nodes, 1)).toEqual([3, 2]);
    expect(result.nodes.map((node) => node.id)).toEqual([1, 3, 2, 4]);
  });

  it("最初の子孫の位置に各部分木を入力順でまとめ、対象外も含めて全件の参照を保つ", () => {
    const nodes = Object.freeze([
      node(7), node(4, 2), node(8), node(3, 1), node(1), node(2, 1),
      createTestNode({ id: 5, parentId: 3, locked: true }), node(6, 2),
    ].map((item) => Object.freeze(item)));
    const byId = new Map(nodes.map((item) => [item.id, item]));
    const childIds = Object.freeze([2, 3]);

    const result = reorderAllSiblings(nodes, 1, childIds, "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS);

    if (!result.ok) throw new Error(result.reason);
    expect(result.nodes.map((item) => item.id)).toEqual([7, 4, 2, 6, 3, 5, 8, 1]);
    for (const item of result.nodes) expect(item).toBe(byId.get(item.id));
  });

  it("配列の先頭にある子孫も子 ID 0 のブロックに含める", () => {
    const nodes = [node(2, 0), node(3, 1), node(0, 1), node(1)];
    const result = reorderAllSiblings(nodes, 1, [0, 3], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS);
    if (!result.ok) throw new Error(result.reason);
    expect(result.nodes.map((item) => item.id)).toEqual([2, 0, 3, 1]);
  });

  it("自動配置には並べ替えた末尾の部分木と指定された配置オプションを渡す", () => {
    const nodes = family();
    const options = { ...DEFAULT_LAYOUT_NODE_FOREST_OPTIONS, direction: "tb" as const };
    const expected = layoutNodeForest([nodes[0], nodes[2], nodes[1], nodes[3]], options);
    expect(expected).not.toBeNull();
    expect(reorderAllSiblings(nodes, 1, [3, 2], "auto", options)).toEqual({ ok: true, nodes: expected });
  });

  it("対象外の循環は手動では残し、自動で配置できないときは placement-failed を返す", () => {
    const nodes = [...family(), node(7, 8), node(8, 7)];
    const result = reorderAllSiblings(nodes, 1, [3, 2], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS);
    if (!result.ok) throw new Error(result.reason);
    expect(result.nodes.map((item) => item.id)).toEqual([1, 3, 2, 4, 7, 8]);
    expect(reorderAllSiblings(nodes, 1, [3, 2], "auto", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "placement-failed",
    });
  });

  it.each([
    ["manual", "invalid-structure"],
    ["auto", "placement-failed"],
  ] as const)("%s で対象の親に戻る循環があればノードを重複させずに拒否する", (mode, reason) => {
    const nodes = [node(1, 2), node(2, 1), node(3, 1)];
    expect(reorderAllSiblings(nodes, 1, [3, 2], mode, DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason,
    });
  });

  it("親の存在確認より先にノード ID の重複を拒否する", () => {
    const nodes = [...family(), node(2)];
    expect(reorderAllSiblings(nodes, 99, [], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "invalid-structure",
    });
  });

  it("子の順序を検査する前に指定された親の欠落を拒否する", () => {
    expect(reorderAllSiblings(family(), 99, [3, 2], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "parent-missing",
    });
  });

  it.each([
    ["不足", [2]],
    ["余分", [2, 3, 4]],
    ["重複", [3, 3]],
    ["孫が混在", [2, 4]],
  ])("ロック判定より先に子 ID の不正な指定（%s）を拒否する", (_name, childIds) => {
    const nodes = family();
    nodes[0].locked = true;
    expect(reorderAllSiblings(nodes, 1, childIds, "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "invalid-order",
    });
  });

  it("子の順序が同じでもロックを優先する", () => {
    const nodes = family();
    nodes[1].locked = true;
    expect(reorderAllSiblings(nodes, 1, [2, 3], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "locked",
    });
  });

  it("順序が同じなら unchanged", () => {
    const nodes = family();
    expect(reorderAllSiblings(nodes, 1, [2, 3], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });
});

describe("reorderAllSiblings（locked）", () => {
  it.each([["親", 1], ["子", 3]])("%sが locked なら拒否する", (_name, lockedId) => {
    const nodes = family().map((node) => (node.id === lockedId ? { ...node, locked: true as const } : node));
    expect(reorderAllSiblings(nodes, 1, [3, 2], "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS)).toEqual({
      ok: false,
      reason: "locked",
    });
  });
});

// 元配列をコピーしてからの再走査も検出するため、添字に加えて各ノードの ID と親 ID も数える。
function reorderWithReadLimit(nodes: Node[], childIds: number[]): number[] {
  const limit = nodes.length * 64;
  let reads = 0;
  function countRead() {
    reads += 1;
    if (reads > limit) throw new Error(`入力の読み取り回数が上限 ${limit} を超えました`);
  }
  const items = nodes.map((item) => new Proxy(item, {
    get(target, property, receiver) {
      if (property === "id" || property === "parentId") countRead();
      return Reflect.get(target, property, receiver);
    },
  }));
  const input = new Proxy(items, {
    get(target, property, receiver) {
      if (typeof property === "string" && /^\d+$/.test(property)) countRead();
      return Reflect.get(target, property, receiver);
    },
  });

  const result = reorderAllSiblings(input, 0, childIds, "manual", DEFAULT_LAYOUT_NODE_FOREST_OPTIONS);
  if (!result.ok) throw new Error(result.reason);
  return result.nodes.map((item) => item.id);
}

describe("reorderAllSiblings の入力読み取り回数", () => {
  it("3,000 件の木の直下 1,000 件を反転しても兄弟ごとに全件を読み直さない", () => {
    const width = 1_000;
    const ids = Array.from({ length: width }, (_, index) => index + 1);
    const nodes = [
      node(0),
      ...ids.map((id) => node(id, 0)),
      ...ids.map((id) => node(id + width, id)),
      ...ids.slice(0, -1).map((id) => node(id + 2 * width, id + width)),
    ];
    const reversed = ids.reverse();
    const expected = reversed.flatMap((id) => (
      id === width ? [id, id + width] : [id, id + width, id + 2 * width]
    ));
    expect(reorderWithReadLimit(nodes, reversed)).toEqual([0, ...expected]);
  });

  it("子を先に並べた深い鎖とその兄弟を反転しても深さごとに全件を読み直さない", () => {
    const depth = 10_000;
    const ids = Array.from({ length: depth }, (_, index) => depth - index);
    const sibling = depth + 1;
    const nodes = [...ids.map((id) => node(id, id - 1)), node(sibling, 0), node(0)];
    expect(reorderWithReadLimit(nodes, [sibling, 1])).toEqual([sibling, ...ids, 0]);
  });
});
