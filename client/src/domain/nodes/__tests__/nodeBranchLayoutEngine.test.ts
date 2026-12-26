import { layoutForestWithBranchLayouts } from "../nodeBranchLayoutEngine";
import { indexNodeForest } from "../nodeLayoutForest";
import { createTestNode } from "@/testing/createTestNode";

const spacing = { childGap: 40, siblingGap: 20 };

it.each([[200, 1, 0], [5000, 3, 0], [200, 1, 0.1], [5000, 3, 0.1]])(
  "%i ノード（分岐 %i、座標の端数 %f）の測定と配置で子一覧の参照回数が線形に収まる", (size, arity, fraction) => {
  const nodes = Array.from({ length: size }, (_, i) => createTestNode({
    id: i + 1, parentId: i === 0 ? null : Math.ceil(i / arity),
    width: 100, height: 60, x: i + fraction, y: i + fraction,
  }));
  const forest = indexNodeForest(nodes)!;
  const visits = jest.spyOn(forest.childrenByParent, "get");
  const positions = layoutForestWithBranchLayouts(forest, spacing, "lr", [{ nodeId: 1, direction: "rl" }]);
  expect(positions?.size).toBe(size);
  expect(visits.mock.calls.length).toBeLessThanOrEqual(6 * size);
});

it("複数根で逆方向の枝とピンに揃えた兄弟の外接矩形を引き継ぐ", () => {
  const nodes = [null, 1, 2, 3, 3, 5, 2, null, 8].map((parentId, i) =>
    createTestNode({
      id: i + 1, parentId, width: 100, height: 60,
      x: i * 60, y: i * 50, layoutPinned: i === 3 ? true : undefined,
    }),
  );
  const positions = layoutForestWithBranchLayouts(indexNodeForest(nodes)!, spacing, "lr", [
    { nodeId: 1, direction: "rl" },
    { nodeId: 2, direction: "bt" },
    { nodeId: 3, direction: "lr" },
    { nodeId: 5, direction: "bt" },
  ]);
  expect(nodes.map(({ id }) => positions?.get(id))).toEqual([
    { x: 0, y: 0 }, { x: -140, y: 140 }, { x: -10, y: 40 },
    { x: 180, y: 150 }, { x: -150, y: -50 }, { x: -150, y: -150 },
    { x: -270, y: 40 }, { x: 420, y: 250 }, { x: 560, y: 250 },
  ]);
});

it.each([true, false])("先頭根の絶対座標でピンに続く子を配置する（根の固定 %s）", (pinned) => {
  const nodes = [null, 1, 1].map((parentId, i) =>
    createTestNode({
      id: i + 1, parentId, width: 100, height: 60, x: 0, y: i === 0 ? 1e20 : 0,
      layoutPinned: i === 1 || (i === 0 && pinned) ? true : undefined,
    }),
  );
  const positions = layoutForestWithBranchLayouts(indexNodeForest(nodes)!, spacing, "lr", [
    { nodeId: 1, direction: "lr" },
  ]);
  expect(positions?.get(3)).toEqual({ x: 140, y: 80 });
});

it("未固定の祖先原点でピン配下の前進量が丸められると失敗する", () => {
  const nodes = [null, 1, 2, 3].map((parentId, i) =>
    createTestNode({
      id: i + 1, parentId, width: 100, height: 60, x: 0, y: i === 1 ? 1e20 : 0,
      layoutPinned: i === 2 ? true : undefined,
    }),
  );
  expect(layoutForestWithBranchLayouts(indexNodeForest(nodes)!, spacing, "lr", [
    { nodeId: 3, direction: "tb" },
  ])).toBeNull();
});

it("小数幅と末端ピンの間隔を旧版と同じ演算順で判定する", () => {
  function layout(lastX: number) {
    const nodes = [null, 1, 2, 2, 2].map((parentId, i) =>
      createTestNode({
        id: i + 1, parentId, width: 100.1, height: 60,
        x: [0, 15, 0.1, 0, lastX][i]!, y: 0,
        layoutPinned: i === 2 || i === 4 ? true : undefined,
      }),
    );
    const positions = layoutForestWithBranchLayouts(indexNodeForest(nodes)!, spacing, "lr", [
      { nodeId: 1, direction: "rl" },
      { nodeId: 2, direction: "tb" },
    ]);
    return positions && nodes.map(({ id }) => positions.get(id));
  }
  expect(layout(240.29999999999995)).toBeNull();
  expect(layout(240.29999999999998)).toEqual([
    { x: 0, y: 0 },
    { x: -140.09999999999997, y: -50 },
    { x: 0.1, y: 0 },
    { x: -120.2, y: 50 },
    { x: 240.29999999999998, y: 0 },
  ]);
});

it("後ろだけにピンがある兄弟は、ピンの手前へ間隔を空けて詰める", () => {
  const nodes = [
    createTestNode({ id: 1, width: 100, height: 60 }),
    createTestNode({ id: 2, parentId: 1, width: 100, height: 60 }),
    createTestNode({ id: 3, parentId: 1, width: 100, height: 60, x: 300, y: 200, layoutPinned: true }),
  ];
  const positions = layoutForestWithBranchLayouts(indexNodeForest(nodes)!, spacing, "lr", [
    { nodeId: 1, direction: "lr" },
  ]);
  expect(positions?.get(2)).toEqual({ x: 140, y: 120 });
});

it.each([[160, { x: 140, y: 80 }], [159, null]])("両側のピンの間に収まるかを判定する（後ろのピン y=%i）", (lastY, expected) => {
  const nodes = [
    createTestNode({ id: 1, width: 100, height: 60 }),
    createTestNode({ id: 2, parentId: 1, width: 100, height: 60, x: 300, y: 0, layoutPinned: true }),
    createTestNode({ id: 3, parentId: 1, width: 100, height: 60 }),
    createTestNode({ id: 4, parentId: 1, width: 100, height: 60, x: 300, y: lastY, layoutPinned: true }),
  ];
  const positions = layoutForestWithBranchLayouts(indexNodeForest(nodes)!, spacing, "lr", [
    { nodeId: 1, direction: "lr" },
  ]);
  expect(positions?.get(3) ?? null).toEqual(expected);
});
