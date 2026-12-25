import {
  forestRootNodes,
  preOrderClosedForest,
} from "@/domain/exchange/closedNodeForest";
import { createTestNode } from "@/testing/createTestNode";
import { LINEAR_READ_GROWTH_LIMIT, readGrowthOnDoubling } from "@/testing/observePropertyReads";
import type { Node } from "@/types/node";

function node(id: number, parentId: number | null): Node {
  return createTestNode({ id, parentId, label: `L${id}` });
}

describe("closedNodeForest", () => {
  it("forestRootNodes は集合外の親を持つノードをルートにする", () => {
    const nodes = [node(2, 1), node(3, 2)];
    expect(forestRootNodes(nodes).map((n) => n.id)).toEqual([2]);
  });

  it("preOrderClosedForest はルートから深さ優先に並べる", () => {
    const nodes = [
      node(10, null),
      node(20, 10),
      node(30, 20),
      node(11, null),
      node(21, 11),
    ];
    expect(preOrderClosedForest(nodes).map((n) => n.id)).toEqual([10, 20, 30, 11, 21]);
  });

  it("一次元に深いノード列でもスタック溢出せず前順走査する", () => {
    const depth = 5_000;
    const nodes = Array.from({ length: depth }, (_, index) =>
      node(index + 1, index === 0 ? null : index),
    );
    const ordered = preOrderClosedForest(nodes);
    expect(ordered).toHaveLength(depth);
    expect(ordered.map((n) => n.id)).toEqual(
      Array.from({ length: depth }, (_, index) => index + 1),
    );
  });

  it("親より子が先に並ぶ配列でも、親から深さ優先に、兄弟は配列順に並べる", () => {
    const nodes = [node(4, 2), node(3, 1), node(2, 1), node(5, 2), node(1, null)];
    expect(preOrderClosedForest(nodes).map((n) => n.id)).toEqual([1, 3, 2, 4, 5]);
  });

  it("ノードを 2 倍にしても、項目の読み取りは 2 倍程度に収まる", () => {
    const growth = readGrowthOnDoubling(
      200,
      (size) => Array.from({ length: size }, (_, index) => (
        node(index + 1, index === 0 ? null : Math.ceil(index / 5))
      )),
      (observed, items) => {
        expect(preOrderClosedForest(observed)).toHaveLength(items.length);
      },
    );

    expect(growth).toBeLessThanOrEqual(LINEAR_READ_GROWTH_LIMIT);
  });
});
