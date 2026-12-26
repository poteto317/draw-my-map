import { layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import type { AllocateEntityIds } from "@/domain/nodes/nodeBranchMove";
import { listBranchMoveParentCandidates, moveNodeBranch, transferNodeBranch } from "@/domain/nodes/nodeBranchMove";
import { createNodeIdAllocator } from "@/domain/nodes/nodeIdAllocator";
import { createTestNode } from "@/testing/createTestNode";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

jest.mock("@/domain/nodes/nodeAutoLayout", () => {
  const actual = jest.requireActual<typeof import("@/domain/nodes/nodeAutoLayout")>(
    "@/domain/nodes/nodeAutoLayout",
  );
  return { ...actual, layoutNodeForest: jest.fn(actual.layoutNodeForest) };
});

function node(id: number, parentId: number | null, x: number, y: number, extra: Partial<Node> = {}): Node {
  return createTestNode({ id, parentId, x, y, width: 100, height: 60, label: `ノード${id}`, ...extra });
}

function relation(partial: Partial<MapRelation> & Pick<MapRelation, "id" | "fromId" | "toId">): MapRelation {
  return { kind: "related", directed: false, ...partial };
}

function group(partial: Partial<MapGroup> & Pick<MapGroup, "id" | "nodeIds">): MapGroup {
  return { label: "", ...partial };
}

describe("listBranchMoveParentCandidates", () => {
  it("枝の中のノードと今の親を候補から除く", () => {
    const nodes = [node(1, null, 0, 0), node(2, 1, 300, 0), node(3, 2, 600, 0), node(4, null, 0, 300), node(5, 1, 300, 300)];
    expect(listBranchMoveParentCandidates(nodes, nodes[1]).map(({ id }) => id)).toEqual([4, 5]);
  });

  it("ルートの枝はほかのノードをすべて候補にする", () => {
    const nodes = [node(1, null, 0, 0), node(2, 1, 300, 0), node(3, null, 0, 300)];
    expect(listBranchMoveParentCandidates(nodes, nodes[0]).map(({ id }) => id)).toEqual([3]);
  });
});

describe("moveNodeBranch", () => {
  const nodes = [
    node(1, null, 0, 0),
    node(3, 2, 600, 80, { label: "隠れた孫", importance: "high", illustration: "data:image/png;base64,AAA" }),
    node(2, 1, 300, 20),
    node(4, null, 0, 300),
    node(5, 4, 300, 300),
  ];

  it("非連続の枝を任意の親の最後へ移し、ID・属性・枝内順序を保持する", () => {
    const result = moveNodeBranch(nodes, 2, 4, "manual");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rootId).toBe(2);
    expect(result.nodes.map(({ id }) => id)).toEqual([1, 4, 5, 3, 2]);
    expect(result.nodes.find(({ id }) => id === 2)!.parentId).toBe(4);
    expect(result.nodes.find(({ id }) => id === 3)).toMatchObject({
      id: 3, parentId: 2, label: "隠れた孫", importance: "high", illustration: "data:image/png;base64,AAA",
    });
    const movedRoot = result.nodes.find(({ id }) => id === 2)!;
    const movedChild = result.nodes.find(({ id }) => id === 3)!;
    expect(movedChild.x - movedRoot.x).toBe(300);
    expect(movedChild.y - movedRoot.y).toBe(60);
    // 親(4)の右 0+100+120=220、既存の子(5)の下 300+60+40=400 へ根を置き、子は同じ差(-80, +380)だけ動く
    expect([movedRoot.x, movedRoot.y]).toEqual([220, 400]);
    expect([movedChild.x, movedChild.y]).toEqual([520, 460]);
  });

  it("ルートへ移す枝を残ったノードの下へ平行移動し、最後のルートにする", () => {
    const result = moveNodeBranch(nodes, 2, null, "manual");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nodes.map(({ id }) => id)).toEqual([1, 4, 5, 3, 2]);
    const root = result.nodes.find(({ id }) => id === 2)!;
    const child = result.nodes.find(({ id }) => id === 3)!;
    expect(root.parentId).toBeNull();
    expect(root.x).toBe(300);
    expect(root.y).toBeGreaterThan(360);
    expect(child.y - root.y).toBe(60);
  });

  it("autoでは枝を末尾へ移してforest全体を再配置する", () => {
    const initial = layoutNodeForest(nodes)!;
    const result = moveNodeBranch(initial, 2, 4, "auto");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nodes).toEqual(layoutNodeForest(result.nodes));
    expect(result.nodes.map(({ id }) => id)).toEqual([1, 4, 5, 3, 2]);
  });

  it.each([
    ["不存在", 99, 4, "missing-node"],
    ["親不存在", 2, 99, "invalid-parent"],
    ["子孫を親", 2, 3, "invalid-parent"],
    ["同じ親", 2, 1, "same-parent"],
  ] as const)("%sを拒否して入力を変えない", (_name, rootId, parentId, reason) => {
    const before = nodes.map((item) => ({ ...item }));
    expect(moveNodeBranch(nodes, rootId, parentId, "manual")).toEqual({ ok: false, reason });
    expect(nodes).toEqual(before);
  });

  it("有限座標を作れないとplacement-failedで入力を変えない", () => {
    const invalid = [node(1, null, 1e308, 0, { width: 1e308 }), node(2, null, 0, 0)];
    const before = invalid.map((item) => ({ ...item }));
    expect(moveNodeBranch(invalid, 2, 1, "manual")).toEqual({ ok: false, reason: "placement-failed" });
    expect(invalid).toEqual(before);
  });

  it("移動対象を含む親子循環をinvalid-parentとして拒否する", () => {
    const cyclic = [node(1, 2, 0, 0), node(2, 1, 300, 0), node(3, null, 0, 300)];
    expect(moveNodeBranch(cyclic, 1, 3, "manual")).toEqual({ ok: false, reason: "invalid-parent" });
  });

  it("移動先の親が locked なら拒否する", () => {
    const lockedParent = [
      node(1, null, 0, 0),
      node(2, 1, 300, 20),
      { ...node(4, null, 0, 300), locked: true as const },
      node(5, 4, 300, 300),
    ];
    expect(moveNodeBranch(lockedParent, 2, 4, "manual")).toEqual({ ok: false, reason: "locked" });
  });

  it("現在の親が locked なら拒否する", () => {
    const lockedCurrentParent = [
      { ...node(1, null, 0, 0), locked: true as const },
      node(2, 1, 300, 20),
      node(4, null, 0, 300),
      node(5, 4, 300, 300),
    ];
    expect(moveNodeBranch(lockedCurrentParent, 2, 4, "manual")).toEqual({ ok: false, reason: "locked" });
  });

  it("移動先の親が配列に無ければ、枝が locked でも移動先の不正として拒否する", () => {
    const lockedRoot = [{ ...node(1, null, 0, 0), locked: true as const }];
    expect(moveNodeBranch(lockedRoot, 1, 99, "manual")).toEqual({ ok: false, reason: "invalid-parent" });
  });

  it("枝の中に locked があるなら拒否する", () => {
    const lockedChild = [
      node(1, null, 0, 0),
      node(2, 1, 300, 20),
      { ...node(3, 2, 600, 80), locked: true as const },
    ];
    expect(moveNodeBranch(lockedChild, 2, null, "manual")).toEqual({ ok: false, reason: "locked" });
  });
});

const MAP_IDS = { sourceMapId: "map-src", targetMapId: "map-dst" };

describe("transferNodeBranch", () => {
  const allocateIds: AllocateEntityIds = (occupied, count) => {
    let nextId = 100;
    return createNodeIdAllocator(() => () => nextId++).nextAvailableEntityIds(occupied, count);
  };

  beforeEach(() => {
    const actual = jest.requireActual<typeof import("@/domain/nodes/nodeAutoLayout")>(
      "@/domain/nodes/nodeAutoLayout",
    );
    jest.mocked(layoutNodeForest).mockReset().mockImplementation(actual.layoutNodeForest);
  });

  it("枝に locked があるなら拒否する", () => {
    const source = {
      layoutMode: "manual" as const,
      nodes: [
        node(1, null, 0, 0),
        { ...node(2, 1, 300, 0), locked: true as const },
      ],
    };
    const target = { layoutMode: "manual" as const, nodes: [node(100, null, 0, 0)] };
    expect(transferNodeBranch(source, target, 1, allocateIds, MAP_IDS)).toEqual({ ok: false, reason: "locked" });
  });

  it("IDは渡された採番で決まり、時計に依存しない", () => {
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0), node(2, 1, 300, 0)] };
    const target = { layoutMode: "manual" as const, nodes: [node(100, null, 0, 0)] };
    const nowSpy = jest.spyOn(Date, "now");

    const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

    expect(nowSpy).not.toHaveBeenCalled();
    nowSpy.mockRestore();
    expect(result).toMatchObject({ ok: true, rootId: 101 });
    if (!result.ok) return;
    expect(result.target.nodes.map(({ id, parentId }) => [id, parentId])).toEqual([[100, null], [101, null], [102, 101]]);
  });

  it("別マップへ移した枝の URL も写る", () => {
    const links = ["https://example.com/a"];
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0), node(2, 1, 300, 0, { links })] };
    const target = { layoutMode: "manual" as const, nodes: [node(1, null, 10, 10)] };

    const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.target.nodes.find((item) => item.label === "ノード2")?.links).toEqual(links);
  });

  it("別マップへ移した枝のタグも写る", () => {
    const tags = ["重要"];
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0), node(2, 1, 300, 0, { tags })] };
    const target = { layoutMode: "manual" as const, nodes: [node(1, null, 10, 10)] };

    const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.target.nodes.find((item) => item.label === "ノード2")?.tags).toEqual(tags);
  });

  describe("マップ間リンクの付け替え", () => {
    // 枝: 1（根）→ 2、3。枝の外: 9（移動元に残る）
    function sourceWithLinks(links: Partial<Record<number, Node["mapLinks"]>>) {
      return {
        layoutMode: "manual" as const,
        nodes: [
          node(1, null, 0, 0, { mapLinks: links[1] }),
          node(2, 1, 300, 0, { mapLinks: links[2] }),
          node(3, 1, 300, 100, { mapLinks: links[3] }),
          node(9, null, 0, 400, { mapLinks: links[9] }),
        ],
      };
    }
    const target = { layoutMode: "manual" as const, nodes: [node(100, null, 0, 0)] };
    const byLabel = (nodes: readonly Node[], label: string) => nodes.find((item) => item.label === label)!;

    it("枝の中のノードを指すリンクは、移動先のマップと振り直した新しい ID へ付け替える", () => {
      const source = sourceWithLinks({ 2: [{ targetMapId: "map-src", targetNodeId: 3 }, { targetMapId: "map-src", targetNodeId: 1 }] });

      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const moved = result.target.nodes;
      expect(byLabel(moved, "ノード2").mapLinks).toEqual([
        { targetMapId: "map-dst", targetNodeId: byLabel(moved, "ノード3").id },
        { targetMapId: "map-dst", targetNodeId: byLabel(moved, "ノード1").id },
      ]);
    });

    it("枝の外のノード・マップ全体・ほかのマップを指すリンクは値のまま写す", () => {
      const keep = [
        { targetMapId: "map-src", targetNodeId: 9 },
        { targetMapId: "map-src" },
        { targetMapId: "map-other", targetNodeId: 3 },
        { targetMapId: "map-dst", targetNodeId: 100 },
      ];
      const source = sourceWithLinks({ 3: keep });

      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(byLabel(result.target.nodes, "ノード3").mapLinks).toEqual(keep);
    });

    it("付け替えた結果が既存のリンクと重複したら 1 件にまとめる", () => {
      // 新しい ID は 101（根 1）。移動先マップの 101 を指すリンクを先に持っていると、付け替え後に重複する
      const source = sourceWithLinks({
        2: [{ targetMapId: "map-dst", targetNodeId: 101 }, { targetMapId: "map-src", targetNodeId: 1 }],
      });

      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(byLabel(result.target.nodes, "ノード1").id).toBe(101);
      expect(byLabel(result.target.nodes, "ノード2").mapLinks).toEqual([{ targetMapId: "map-dst", targetNodeId: 101 }]);
    });

    it("枝の外から枝を指すリンクは書き換えない（リンク切れの確認で利用者が直す）", () => {
      const source = sourceWithLinks({ 9: [{ targetMapId: "map-src", targetNodeId: 2 }] });

      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(byLabel(result.source.nodes, "ノード9").mapLinks).toEqual([{ targetMapId: "map-src", targetNodeId: 2 }]);
    });
  });

  it("別マップへ移した枝の出典も写る", () => {
    const sources = [{ title: "出典A", page: "5" }];
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0), node(2, 1, 300, 0, { sources })] };
    const target = { layoutMode: "manual" as const, nodes: [node(1, null, 10, 10)] };

    const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.target.nodes.find((item) => item.label === "ノード2")?.sources).toEqual(sources);
  });

  it("衝突IDを再採番して全属性を保ち、移動先layoutを使う", () => {
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0), node(2, 1, 300, 0, { illustration: "img" })] };
    const target = { layoutMode: "auto" as const, nodes: [node(1, null, 10, 10)] };
    const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source.nodes).toEqual([]);
    expect(result.source.layoutMode).toBe("manual");
    expect(result.target.layoutMode).toBe("auto");
    expect(new Set(result.target.nodes.map(({ id }) => id)).size).toBe(3);
    expect(result.rootId).not.toBe(1);
    expect(result.target.nodes.some(({ illustration }) => illustration === "img")).toBe(true);
    expect(result.target.nodes).toEqual(layoutNodeForest(result.target.nodes));
  });

  it("最後の枝を空に移し、targetのmanual layoutを保持する", () => {
    const source = { layoutMode: "auto" as const, nodes: layoutNodeForest([node(7, null, 0, 0)])! };
    const target = { layoutMode: "manual" as const, nodes: [] as Node[] };
    const result = transferNodeBranch(source, target, 7, allocateIds, MAP_IDS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source.nodes).toEqual([]);
    expect(result.target.layoutMode).toBe("manual");
    expect(result.target.nodes).toHaveLength(1);
  });

  it("元マップのautoで別の枝が残ると、そのforestを再配置する", () => {
    const source = {
      layoutMode: "auto" as const,
      nodes: [node(1, null, 999, 999), node(2, 1, 999, 999), node(3, null, 999, 999), node(4, 3, 999, 999)],
    };
    const target = { layoutMode: "manual" as const, nodes: [] as Node[] };
    const expectedRemainder = layoutNodeForest(source.nodes.filter(({ id }) => id === 3 || id === 4))!;

    const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source.nodes).toEqual(expectedRemainder);
    expect(result.source.nodes).not.toEqual(source.nodes.filter(({ id }) => id === 3 || id === 4));
  });

  it("移動先manualの配置不能では両入力を変えない", () => {
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0)] };
    const target = { layoutMode: "manual" as const, nodes: [node(2, null, 0, 1e308, { height: 1e308 })] };
    const sourceBefore = source.nodes;
    const targetBefore = target.nodes;

    expect(transferNodeBranch(source, target, 1, allocateIds, MAP_IDS)).toEqual({ ok: false, reason: "placement-failed" });
    expect(source.nodes).toBe(sourceBefore);
    expect(target.nodes).toBe(targetBefore);
    expect(source.nodes).toEqual([node(1, null, 0, 0)]);
    expect(target.nodes).toEqual([node(2, null, 0, 1e308, { height: 1e308 })]);
  });

  it("移動先autoの配置不能では両入力を変えない", () => {
    const source = { layoutMode: "manual" as const, nodes: [node(1, null, 0, 0)] };
    const target = { layoutMode: "auto" as const, nodes: [node(2, null, 0, 0)] };
    const sourceBefore = source.nodes;
    const targetBefore = target.nodes;
    const sourceSnapshot = source.nodes.map((item) => ({ ...item }));
    const targetSnapshot = target.nodes.map((item) => ({ ...item }));
    jest.mocked(layoutNodeForest).mockReturnValueOnce(null);

    expect(transferNodeBranch(source, target, 1, allocateIds, MAP_IDS)).toEqual({ ok: false, reason: "placement-failed" });
    expect(source.nodes).toBe(sourceBefore);
    expect(target.nodes).toBe(targetBefore);
    expect(source.nodes).toEqual(sourceSnapshot);
    expect(target.nodes).toEqual(targetSnapshot);
  });

  it("元マップautoの配置不能では移動先を計算せず両入力を変えない", () => {
    const source = { layoutMode: "auto" as const, nodes: [node(1, null, 0, 0), node(2, null, 0, 200)] };
    const target = { layoutMode: "manual" as const, nodes: [node(3, null, 0, 0)] };
    const sourceBefore = source.nodes;
    const targetBefore = target.nodes;
    const sourceSnapshot = source.nodes.map((item) => ({ ...item }));
    const targetSnapshot = target.nodes.map((item) => ({ ...item }));
    jest.mocked(layoutNodeForest).mockReturnValueOnce(null);

    expect(transferNodeBranch(source, target, 1, allocateIds, MAP_IDS)).toEqual({ ok: false, reason: "placement-failed" });
    expect(layoutNodeForest).toHaveBeenCalledTimes(1);
    expect(source.nodes).toBe(sourceBefore);
    expect(target.nodes).toBe(targetBefore);
    expect(source.nodes).toEqual(sourceSnapshot);
    expect(target.nodes).toEqual(targetSnapshot);
  });

  describe("閉じた relations / groups の同行と境界 GC", () => {
    // 移動枝: 1→2。残す: 9。閉じた relation/group は同行、境界横断・分割は捨てる
    function sourceWithClosed(): NodeMapState {
      return {
        layoutMode: "manual",
        nodes: [
          node(1, null, 0, 0),
          node(2, 1, 300, 0),
          node(9, null, 0, 400),
        ],
        relations: [
          relation({ id: 10, fromId: 1, toId: 2 }),
          relation({ id: 11, fromId: 1, toId: 9 }),
        ],
        groups: [
          group({ id: 20, nodeIds: [1, 2], label: "closed" }),
          group({ id: 21, nodeIds: [1, 2, 9], label: "split" }),
          group({ id: 22, nodeIds: [1, 9], label: "boundary" }),
        ],
      };
    }
    const target: NodeMapState = { layoutMode: "manual", nodes: [node(100, null, 0, 0)] };

    it("閉じた relation/group は新 entity ID で移動先へ写し、元は prune する", () => {
      const result = transferNodeBranch(sourceWithClosed(), target, 1, allocateIds, MAP_IDS);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.source.nodes.map(({ id }) => id)).toEqual([9]);
      expect(result.source.relations).toBeUndefined();
      expect(result.source.groups).toBeUndefined();

      const movedByLabel = (label: string) => result.target.nodes.find((item) => item.label === label)!;
      const root = movedByLabel("ノード1");
      const child = movedByLabel("ノード2");
      expect(result.target.relations).toHaveLength(1);
      expect(result.target.relations![0]).toMatchObject({ fromId: root.id, toId: child.id, kind: "related", directed: false });
      expect(result.target.relations![0]!.id).not.toBe(10);
      expect(result.target.groups).toEqual([
        group({ id: result.target.groups![0]!.id, nodeIds: [root.id, child.id], label: "closed" }),
      ]);
      expect(result.target.groups![0]!.id).not.toBe(20);
      const entityIds = new Set([
        ...result.target.nodes.map((item) => item.id),
        ...(result.target.relations ?? []).map((item) => item.id),
        ...(result.target.groups ?? []).map((item) => item.id),
      ]);
      expect(entityIds.size).toBe(
        result.target.nodes.length
          + (result.target.relations ?? []).length
          + (result.target.groups ?? []).length,
      );
    });

    it("境界横断 relation と分割 group は移動先にも残さない", () => {
      const result = transferNodeBranch(sourceWithClosed(), target, 1, allocateIds, MAP_IDS);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.target.relations).toHaveLength(1);
      expect((result.target.groups ?? []).map((item) => item.label)).toEqual(["closed"]);
    });

    it("枝だけに閉じた関係が無いとき、元マップの境界外 relation/group は残る", () => {
      const source: NodeMapState = {
        layoutMode: "manual",
        nodes: [
          node(1, null, 0, 0),
          node(2, 1, 300, 0),
          node(8, null, 0, 200),
          node(9, null, 0, 400),
        ],
        relations: [
          relation({ id: 11, fromId: 1, toId: 9 }),
          relation({ id: 12, fromId: 8, toId: 9 }),
        ],
        groups: [
          group({ id: 21, nodeIds: [1, 9], label: "split" }),
          group({ id: 23, nodeIds: [8, 9], label: "stay" }),
        ],
      };
      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.source.relations).toEqual([relation({ id: 12, fromId: 8, toId: 9 })]);
      expect(result.source.groups).toEqual([group({ id: 23, nodeIds: [8, 9], label: "stay" })]);
      expect(result.target.relations).toBeUndefined();
      expect(result.target.groups).toBeUndefined();
    });

    it("閉じた branchLayouts は remap して移動先へ写し、元は prune する", () => {
      const source: NodeMapState = {
        layoutMode: "manual",
        nodes: [
          node(1, null, 0, 0),
          node(2, 1, 300, 0),
          node(9, null, 0, 400),
        ],
        branchLayouts: [
          { nodeId: 1, direction: "rl" },
          { nodeId: 2, direction: "tb" },
          { nodeId: 9, direction: "bt" },
        ],
      };
      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.source.branchLayouts).toEqual([{ nodeId: 9, direction: "bt" }]);
      const root = result.target.nodes.find((item) => item.label === "ノード1")!;
      const child = result.target.nodes.find((item) => item.label === "ノード2")!;
      expect(result.target.branchLayouts).toEqual([
        { nodeId: root.id, direction: "rl" },
        { nodeId: child.id, direction: "tb" },
      ]);
    });

    it("分割 group は残メンバーが 2 以上でも元マップから丸ごと削除する", () => {
      // 枝: 1。残す: 8, 9。group [1,8,9] は境界分割 → 縮めて [8,9] を残さず削除
      const source: NodeMapState = {
        layoutMode: "manual",
        nodes: [
          node(1, null, 0, 0),
          node(8, null, 0, 200),
          node(9, null, 0, 400),
        ],
        groups: [
          group({ id: 30, nodeIds: [1, 8, 9], label: "split-keep2" }),
          group({ id: 31, nodeIds: [8, 9], label: "outside" }),
        ],
      };
      const result = transferNodeBranch(source, target, 1, allocateIds, MAP_IDS);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.source.nodes.map(({ id }) => id).sort((a, b) => a - b)).toEqual([8, 9]);
      expect(result.source.groups).toEqual([group({ id: 31, nodeIds: [8, 9], label: "outside" })]);
      expect(result.target.groups).toBeUndefined();
    });
  });
});
