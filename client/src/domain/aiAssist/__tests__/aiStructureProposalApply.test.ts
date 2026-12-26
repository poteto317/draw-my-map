import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import {
  classifyReorderSimLayoutFromState,
  validateClassifyReorderOutput,
} from "@/domain/aiAssist/aiClassifyReorderValidation";
import type { AiProposal } from "@/domain/aiAssist/aiProposal";
import type {
  AcceptedAiStructureProposal,
  StructureAiProposal,
} from "@/domain/aiAssist/aiStructureProposal";
import {
  applyAiStructureProposals,
  findStaleAiStructureProposals,
} from "@/domain/aiAssist/aiStructureProposalApply";
import {
  addChildProposalKey,
  addSiblingProposalKey,
  buildChildCandidateProposals,
  buildClassifyReorderProposals,
  buildMissingPerspectiveProposals,
  reorderSiblingsProposalKey,
  structureInputFingerprintOf,
} from "@/domain/aiAssist/aiStructureProposalBuild";
import { layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import { fitNodeHeightToLabel } from "@/domain/nodes/nodeLabelLayout";
import { MERGE_DEFAULT_SEPARATOR } from "@/domain/nodes/nodeSeparator";
import { collectSubtreeIds } from "@/domain/nodes/nodeTree";
import { directChildIdsInArrayOrder } from "@/domain/nodes/reorderAllSiblings";
import {
  mergeProposal,
  PROPOSAL_MAP_ID as MAP_ID,
  PROPOSAL_VISIBLE_NODE_IDS as ALL,
  reparentProposal,
} from "@/testing/aiStructureProposalFixtures";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

function baseState(nodes: Node[]): NodeMapState {
  return { layoutMode: "manual", nodes };
}

function fingerprint(nodes: readonly Node[], rootId: number) {
  return structureInputFingerprintOf(nodes, rootId, "classify-reorder")!;
}

describe("findStaleAiStructureProposals", () => {
  const nodes = [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "A" }),
    createTestNode({ id: 3, parentId: 1, label: "B" }),
  ];
  const rebuild = (rootId: number, kind: Parameters<typeof structureInputFingerprintOf>[2]) =>
    structureInputFingerprintOf(nodes, rootId, kind);

  it("reparent は親またはラベルが変わると古い", () => {
    const proposal = reparentProposal(nodes, 2, 1);
    expect(findStaleAiStructureProposals(baseState(nodes), [proposal], rebuild)).toEqual([]);
    const relabeled = nodes.map((node) => (node.id === 2 ? { ...node, label: "A2" } : node));
    expect(findStaleAiStructureProposals(baseState(relabeled), [proposal], rebuild)).toEqual([proposal.key]);
  });
});

describe("applyAiStructureProposals", () => {
  function apply(state: NodeMapState, accepted: AcceptedAiStructureProposal[], nextId = 50) {
    let cursor = nextId;
    return applyAiStructureProposals({
      state,
      accepted,
      rebuildInputFingerprint: (rootId, kind) => structureInputFingerprintOf(state.nodes, rootId, kind),
      allocateNodeIds: (count) => Array.from({ length: count }, () => cursor += 1),
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds: ALL,
      currentMapId: MAP_ID,
    });
  }

  it("1 件でも古ければ全体を変えない", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "A" }),
      createTestNode({ id: 3, parentId: 1, label: "B" }),
    ];
    const stale = reparentProposal(nodes, 2, 1);
  const changed = nodes.map((node) => (node.id === 2 ? { ...node, label: "A*" } : node));
    const result = applyAiStructureProposals({
      state: baseState(changed),
      accepted: [{ proposal: stale }, { proposal: reparentProposal(changed, 3, 2) }],
      rebuildInputFingerprint: (rootId, kind) => structureInputFingerprintOf(changed, rootId, kind),
      allocateNodeIds: () => [9],
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds: ALL,
      currentMapId: MAP_ID,
    });
    expect(result).toEqual({ ok: false, reason: "stale", staleKeys: [stale.key] });
  });

  it("merge → reparent → reorder → add-child の順で適用する", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "似た" }),
      createTestNode({ id: 3, parentId: 1, label: "似た" }),
      createTestNode({ id: 4, parentId: 1, label: "枝", x: 100, y: 220 }),
      createTestNode({ id: 5, parentId: 4, label: "葉" }),
    ];
    const state = baseState(nodes);
    const merge = mergeProposal(nodes, 2, 3);
    const reparent = reparentProposal(nodes, 5, 1);
    const reorder: Extract<AiProposal, { kind: "reorder-siblings" }> = {
      key: reorderSiblingsProposalKey(1, [2, 4]),
      kind: "reorder-siblings",
      parentId: 1,
      childIds: [4, 5, 2],
      baseline: {
        parentId: 1,
        childIdsBefore: directChildIdsInArrayOrder(nodes, 1),
        inputFingerprint: fingerprint(nodes, 1),
        assistKind: "classify-reorder",
      },
    };
    const addChild: Extract<AiProposal, { kind: "add-child" }> = {
      key: addChildProposalKey(1, "追加", 0),
      kind: "add-child",
      parentId: 1,
      label: "追加",
      baseline: {
        parentId: 1,
        inputFingerprint: structureInputFingerprintOf(nodes, 1, "child-candidates")!,
        assistKind: "child-candidates",
      },
    };

    const result = apply(state, [
      { proposal: addChild },
      { proposal: reorder },
      { proposal: reparent },
      { proposal: merge },
    ]);

    if (!result.ok) throw new Error(JSON.stringify(result));
    const mergedIds = result.state.nodes.map((node) => node.id);
    expect(mergedIds).toContain(2);
    expect(mergedIds).not.toContain(3);
    expect(result.state.nodes.find((node) => node.id === 5)?.parentId).toBe(1);
    expect(directChildIdsInArrayOrder(result.state.nodes, 1)).toEqual([4, 5, 2, 51]);
    expect(result.state.nodes.find((node) => node.id === 51)?.label).toBe("追加");
    expect(result.appliedCount).toBe(4);
  });

  it("reorder が unchanged でも後続の add-child を適用する", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "A" }),
      createTestNode({ id: 3, parentId: 1, label: "B" }),
    ];
    const childIds = directChildIdsInArrayOrder(nodes, 1);
    const reorder: Extract<AiProposal, { kind: "reorder-siblings" }> = {
      key: reorderSiblingsProposalKey(1, childIds),
      kind: "reorder-siblings",
      parentId: 1,
      childIds,
      baseline: {
        parentId: 1,
        childIdsBefore: childIds,
        inputFingerprint: fingerprint(nodes, 1),
        assistKind: "classify-reorder",
      },
    };
    const addChild: Extract<AiProposal, { kind: "add-child" }> = {
      key: addChildProposalKey(1, "追加", 0),
      kind: "add-child",
      parentId: 1,
      label: "追加",
      baseline: {
        parentId: 1,
        inputFingerprint: structureInputFingerprintOf(nodes, 1, "child-candidates")!,
        assistKind: "child-candidates",
      },
    };

    const result = apply(baseState(nodes), [{ proposal: reorder }, { proposal: addChild }]);

    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.appliedCount).toBe(1);
    expect(result.state.nodes.find((node) => node.id === 51)?.label).toBe("追加");
  });

  it("add-sibling は基準の直後に挿入する", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "A", x: 100, y: 80 }),
      createTestNode({ id: 3, parentId: 1, label: "B", x: 100, y: 160 }),
    ];
    const proposal: Extract<AiProposal, { kind: "add-sibling" }> = {
      key: addSiblingProposalKey(2, "弟", 0),
      kind: "add-sibling",
      anchorId: 2,
      label: "弟",
      baseline: {
        anchorId: 2,
        parentId: 1,
        inputFingerprint: structureInputFingerprintOf(nodes, 2, "missing-perspectives")!,
        assistKind: "missing-perspectives",
      },
    };
    const result = apply(baseState(nodes), [{ proposal }]);
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.state.nodes.map((node) => node.id)).toEqual([1, 2, 51, 3]);
  });

  it("失敗すると部分適用しない", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "A" }),
    ];
    const proposal = reparentProposal(nodes, 2, 99);
    const result = apply(baseState(nodes), [{ proposal }]);
    expect(result).toEqual({ ok: false, reason: "placement-failed" });
  });

  it("auto で merge 後の一括 fit が高さ変化したら layout で兄弟間隔を閉じる", () => {
    const labelA = "あいうえおかきくけこ";
    const labelB = "さしすせそたちつてとなにぬねのはひふへほ";
    const laidOut = layoutNodeForest([
      createTestNode({
        id: 1, label: "根", x: 40, y: 40, width: RECT_WIDTH, height: RECT_HEIGHT,
      }),
      createTestNode({
        id: 2, parentId: 1, label: labelA, x: 260, y: 40, width: RECT_WIDTH, height: RECT_HEIGHT,
      }),
      createTestNode({
        id: 3, parentId: 1, label: labelB, x: 260, y: 140, width: RECT_WIDTH, height: RECT_HEIGHT,
      }),
      createTestNode({
        id: 4, parentId: 1, label: "下の兄弟", x: 260, y: 240, width: RECT_WIDTH, height: RECT_HEIGHT,
      }),
    ]);
    if (laidOut === null) throw new Error("layout 前提");
    const mergedLabel = `${labelA}${MERGE_DEFAULT_SEPARATOR}${labelB}`;
    const expectedHeight = fitNodeHeightToLabel(
      createTestNode({ label: mergedLabel, width: RECT_WIDTH, height: RECT_HEIGHT }),
      "commit",
    ).height;
    expect(expectedHeight).toBeGreaterThan(RECT_HEIGHT);

    const proposal = mergeProposal(laidOut, 2, 3);
    const applyArgs = {
      accepted: [{ proposal }] as AcceptedAiStructureProposal[],
      rebuildInputFingerprint: (rootId: number, kind: Parameters<typeof structureInputFingerprintOf>[2]) =>
        structureInputFingerprintOf(laidOut, rootId, kind),
      allocateNodeIds: () => [99],
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds: ALL,
      currentMapId: MAP_ID,
    };
    const manual = applyAiStructureProposals({
      ...applyArgs,
      state: { layoutMode: "manual", nodes: laidOut },
    });
    const auto = applyAiStructureProposals({
      ...applyArgs,
      state: { layoutMode: "auto", nodes: laidOut },
    });
    if (!manual.ok || !auto.ok) throw new Error(JSON.stringify({ manual, auto }));

    const manualSurvivor = manual.state.nodes.find((node) => node.id === 2)!;
    const autoSurvivor = auto.state.nodes.find((node) => node.id === 2)!;
    const manualSibling = manual.state.nodes.find((node) => node.id === 4)!;
    const autoSibling = auto.state.nodes.find((node) => node.id === 4)!;
    expect(manualSurvivor.height).toBe(expectedHeight);
    expect(autoSurvivor.height).toBe(expectedHeight);
    // manual は高さだけ伸び座標据え置き。auto は末尾 layout で間隔を閉じて座標が変わる
    expect(manualSibling.y).toBe(laidOut.find((node) => node.id === 4)!.y);
    expect(autoSibling.y).not.toBe(manualSibling.y);
    expect(autoSibling.y).toBeGreaterThanOrEqual(autoSurvivor.y + autoSurvivor.height);

    const expectedAuto = layoutNodeForest(manual.state.nodes);
    if (expectedAuto === null) throw new Error("layout 期待値");
    expect(
      auto.state.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, height: node.height })),
    ).toEqual(
      expectedAuto.map((node) => ({ id: node.id, x: node.x, y: node.y, height: node.height })),
    );
  });

  it("079 検証済みの reparent+reorder を一括適用できる", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "子A" }),
      createTestNode({ id: 3, parentId: 1, label: "子B" }),
    ];
    const branchIds = collectSubtreeIds(nodes, 1);
    const validated = validateClassifyReorderOutput({
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "reorder", parentId: 1, childIds: [2] },
      ],
    }, branchIds, nodes, classifyReorderSimLayoutFromState({ layoutMode: "manual" }));
    if (!validated.ok) throw new Error("validated");
    const proposals = buildClassifyReorderProposals(nodes, validated.moves);
    const result = apply(
      baseState(nodes),
      proposals.map((proposal) => ({ proposal })) as AcceptedAiStructureProposal[],
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(directChildIdsInArrayOrder(result.state.nodes, 1)).toEqual([2]);
    expect(result.state.nodes.find((node) => node.id === 3)?.parentId).toBe(2);
  });
});

describe("findStaleAiStructureProposals と applyAiStructureProposals の境界条件", () => {
  const nodes = [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "先" }),
    createTestNode({ id: 3, parentId: 1, label: "後" }),
    createTestNode({ id: 4, label: "別の根" }),
  ];

  function missingPerspectives(rootId = 2) {
    return buildMissingPerspectiveProposals(nodes, rootId, [
      { label: "視点", placement: "child" }, { label: "   ", placement: "sibling" },
    ]);
  }

  function apply(
    proposals: ReturnType<typeof buildMissingPerspectiveProposals>,
    state = baseState(nodes),
    allocateNodeIds = jest.fn(() => [9, 10]),
  ) {
    const result = applyAiStructureProposals({
      state,
      accepted: proposals.map((proposal) => ({ proposal })) as AcceptedAiStructureProposal[],
      rebuildInputFingerprint: (rootId, kind) => structureInputFingerprintOf(state.nodes, rootId, kind),
      allocateNodeIds,
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds: ALL,
      currentMapId: MAP_ID,
    });
    return { result, allocateNodeIds };
  }

  it("指紋が一致しても、ロック・親の変更・兄弟順変更を検知する", () => {
    const [child, sibling] = missingPerspectives();
    const [reorder] = buildClassifyReorderProposals(nodes, [
      { type: "reorder", parentId: 1, childIds: [3, 2] },
    ]);
    const merge = mergeProposal(nodes, 2, 3);
    const proposals = [child!, sibling!, reorder!, merge];
    const rebuild = (id: number, kind: Parameters<typeof structureInputFingerprintOf>[2]) =>
      structureInputFingerprintOf(nodes, id, kind);
    const locked = nodes.map<Node>((node) => node.id === 2 ? { ...node, locked: true } : node);
    expect(findStaleAiStructureProposals(baseState(locked), proposals, rebuild)).toEqual([
      child!.key, sibling!.key, merge.key,
    ]);
    const moved = nodes.map((node) => node.id === 2 ? { ...node, parentId: 4 } : node);
    expect(findStaleAiStructureProposals(baseState(moved), proposals, rebuild)).toEqual([
      sibling!.key, reorder!.key, merge.key,
    ]);
    const reordered = [nodes[0]!, nodes[2]!, nodes[1]!, nodes[3]!];
    expect(findStaleAiStructureProposals(baseState(reordered), proposals, rebuild)).toEqual([reorder!.key]);
  });

  it("空の受付と実質同順の並べ替えは何も適用しない", () => {
    const empty = apply([]);
    expect(empty.result).toEqual({ ok: false, reason: "nothing-to-apply" });
    expect(empty.allocateNodeIds).not.toHaveBeenCalled();
    const unchanged = apply(buildClassifyReorderProposals(nodes, [
      { type: "reorder", parentId: 1, childIds: [2, 3] },
    ]));
    expect(unchanged.result).toEqual({ ok: false, reason: "nothing-to-apply" });
  });

  it("並びに存在しない兄弟が含まれれば一括適用を拒否する", () => {
    const { result } = apply(buildClassifyReorderProposals(nodes, [
      { type: "reorder", parentId: 1, childIds: [3, 99] },
    ]));
    expect(result).toEqual({ ok: false, reason: "placement-failed" });
  });

  it.each(["add-child", "add-sibling"] as const)("新規 ID が割り当てられない %s を拒否する", (kind) => {
    const allocateNodeIds = jest.fn(() => []);
    const proposals = missingPerspectives().filter((proposal) => proposal.kind === kind);
    const { result } = apply(proposals, baseState(nodes), allocateNodeIds);
    expect(result).toEqual({ ok: false, reason: "placement-failed" });
    expect(allocateNodeIds).toHaveBeenCalledWith(1);
  });

  it("自動配置で子を追加し、同じ優先順位の提案を受付順の新規 ID に対応させる", () => {
    const proposals = buildChildCandidateProposals(nodes, 2, [{ label: "一つ目" }, { label: "二つ目" }]);
    const state: NodeMapState = { layoutMode: "auto", nodes };
    const { result } = apply(proposals, state);
    expect(result).toMatchObject({ ok: true, appliedCount: 2 });
    if (!result.ok) throw new Error("適用失敗");
    expect(result.state.nodes.slice(-2)).toMatchObject([
      { id: 9, parentId: 2, label: "一つ目" }, { id: 10, parentId: 2, label: "二つ目" },
    ]);
    const [first, second] = result.state.nodes.slice(-2);
    expect(second!.y).toBeGreaterThan(first!.y + first!.height);
    expect(state.nodes).toHaveLength(4);
  });

  it("統合対象の順序が先行提案で変わると、後続の計画をそのまま適用しない", () => {
    const first = mergeProposal(nodes, 2, 3);
    const second = mergeProposal(nodes, 3, 2);
    expect(apply([first, second]).result).toEqual({ ok: false, reason: "placement-failed" });
    expect(nodes.map((node) => node.id)).toEqual([1, 2, 3, 4]);
  });
});

describe("種類の混ざった提案の適用", () => {
  const nodes = [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "似た", x: 100, y: 80 }),
    createTestNode({ id: 3, parentId: 1, label: "似た", x: 100, y: 160 }),
    createTestNode({ id: 4, parentId: 1, label: "枝", x: 100, y: 240 }),
    createTestNode({ id: 5, parentId: 4, label: "葉", x: 220, y: 240 }),
    createTestNode({ id: 6, parentId: 3, label: "孫", x: 220, y: 160 }),
  ];
  const state: NodeMapState = { layoutMode: "manual", nodes };

  function applyMixed(
    proposals: readonly StructureAiProposal[],
    allocateNodeIds: (count: number) => readonly number[],
    target: NodeMapState = state,
  ) {
    return applyAiStructureProposals({
      state: target,
      accepted: proposals.map((proposal) => ({ proposal })) as AcceptedAiStructureProposal[],
      rebuildInputFingerprint: (rootId, kind) => structureInputFingerprintOf(target.nodes, rootId, kind),
      allocateNodeIds,
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds: ALL,
      currentMapId: MAP_ID,
    });
  }

  const [addChild] = buildChildCandidateProposals(nodes, 4, [{ label: "子" }]);
  const [addSibling] = buildMissingPerspectiveProposals(nodes, 4, [{ label: "弟", placement: "sibling" }]);
  const [reorder] = buildClassifyReorderProposals(nodes, [
    { type: "reorder", parentId: 1, childIds: [4, 3, 2] },
  ]);
  const [unchangedReorder] = buildClassifyReorderProposals(nodes, [
    { type: "reorder", parentId: 1, childIds: [2, 3, 4] },
  ]);

  it("子と兄弟の追加は、並べ替えを挟んでも受付順に新規 ID を割り当てる", () => {
    const allocateNodeIds = jest.fn(() => [70, 50, 60]);
    const [secondChild] = buildChildCandidateProposals(nodes, 5, [{ label: "葉の子" }]);

    const result = applyMixed([addSibling!, secondChild!, reorder!, addChild!], allocateNodeIds);

    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(allocateNodeIds.mock.calls).toEqual([[3]]);
    expect(result.appliedCount).toBe(4);
    expect(directChildIdsInArrayOrder(result.state.nodes, 1)).toEqual([4, 70, 3, 2]);
    const added = [70, 50, 60].map((id) => result.state.nodes.find((node) => node.id === id));
    expect(added).toMatchObject([
      { parentId: 1, label: "弟" },
      { parentId: 5, label: "葉の子" },
      { parentId: 4, label: "子" },
    ]);
  });

  it("並びの変わらない並べ替えは件数に数えず、新規 ID も使わない", () => {
    const allocateNodeIds = jest.fn(() => [50]);

    const result = applyMixed([unchangedReorder!, addChild!, reparentProposal(nodes, 6, 5)], allocateNodeIds);

    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(allocateNodeIds.mock.calls).toEqual([[1]]);
    expect(result.appliedCount).toBe(2);
    expect(result.state.nodes.find((node) => node.id === 50)?.label).toBe("子");
    expect(result.state.nodes.find((node) => node.id === 6)?.parentId).toBe(5);
  });

  it("統合すると、関連線・グループ・枝の配置の参照も残る側へ移す", () => {
    const result = applyMixed([mergeProposal(nodes, 2, 3)], () => [], {
      ...state,
      relations: [{ id: 20, fromId: 3, toId: 5, kind: "related", directed: false }],
      groups: [{ id: 21, nodeIds: [3, 4], label: "組" }],
      branchLayouts: [{ nodeId: 3, direction: "rl" }],
    });

    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.state.relations).toEqual([{ id: 20, fromId: 2, toId: 5, kind: "related", directed: false }]);
    expect(result.state.groups).toEqual([{ id: 21, nodeIds: [2, 4], label: "組" }]);
    expect(result.state.branchLayouts).toEqual([{ nodeId: 2, direction: "rl" }]);
  });

  it.each<[string, StructureAiProposal]>([
    ["移動", reparentProposal(nodes, 3, 4)],
    ["並べ替え", buildClassifyReorderProposals(nodes, [{ type: "reorder", parentId: 3, childIds: [6] }])[0]!],
    ["子の追加", buildChildCandidateProposals(nodes, 3, [{ label: "子" }])[0]!],
    ["兄弟の追加", buildMissingPerspectiveProposals(nodes, 3, [{ label: "弟", placement: "sibling" }])[0]!],
  ])("先の統合で消えたノードへの%sは placement-failed で全体を拒否する", (_name, proposal) => {
    const before = nodes.map((node) => ({ ...node }));
    expect(applyMixed([proposal, mergeProposal(nodes, 2, 3)], (count) => [50, 60].slice(0, count)))
      .toEqual({ ok: false, reason: "placement-failed" });
    expect(nodes).toEqual(before);
  });

  it("先の統合で中身が変わり、提案した時の計画と食い違う統合は placement-failed で全体を拒否する", () => {
    const later = mergeProposal(nodes, 4, 2);
    expect(applyMixed([later], () => [])).toMatchObject({ ok: true, appliedCount: 1 });
    expect(applyMixed([mergeProposal(nodes, 2, 3), later], () => [])).toEqual({ ok: false, reason: "placement-failed" });
  });

  it("新規 ID が途中で足りなくなれば placement-failed で全体を拒否する", () => {
    const allocateNodeIds = jest.fn(() => [50]);
    expect(applyMixed([addChild!, addSibling!], allocateNodeIds)).toEqual({ ok: false, reason: "placement-failed" });
    expect(allocateNodeIds.mock.calls).toEqual([[2]]);
  });
});
