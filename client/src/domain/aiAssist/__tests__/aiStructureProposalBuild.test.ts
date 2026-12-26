import {
  addChildProposalKey,
  buildChildCandidateProposals,
  buildDuplicatePairProposals,
  buildMissingPerspectiveProposals,
} from "@/domain/aiAssist/aiStructureProposalBuild";
import { planNodeMerge } from "@/domain/nodes/nodeMerge";
import { MERGE_DEFAULT_SEPARATOR } from "@/domain/nodes/nodeSeparator";
import {
  PROPOSAL_MAP_ID as MAP_ID,
  PROPOSAL_VISIBLE_NODE_IDS as ALL,
} from "@/testing/aiStructureProposalFixtures";
import { createTestNode } from "@/testing/createTestNode";

const nodes = [
  createTestNode({ id: 1, label: "根" }),
  createTestNode({ id: 2, parentId: 1, label: "先" }),
  createTestNode({ id: 3, parentId: 1, label: "後" }),
  createTestNode({ id: 4, label: "別の根" }),
];

describe("buildChildCandidateProposals", () => {
  it("同一ラベルでも key は index で一意になる", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "子" }),
    ];
    const proposals = buildChildCandidateProposals(nodes, 1, [{ label: "同じ" }, { label: "同じ" }]);
    expect(proposals.map((item) => item.key)).toEqual([
      addChildProposalKey(1, "同じ", 0),
      addChildProposalKey(1, "同じ", 1),
    ]);
  });

  it("根が無ければ空を返す", () => {
    expect(buildChildCandidateProposals(nodes, 99, [{ label: "候補" }])).toEqual([]);
  });
});

describe("buildMissingPerspectiveProposals", () => {
  function missingPerspectives(rootId: number) {
    return buildMissingPerspectiveProposals(nodes, rootId, [
      { label: "視点", placement: "child" }, { label: "   ", placement: "sibling" },
    ]);
  }

  it("同じ観点の子・兄弟提案を順に作る", () => {
    expect(missingPerspectives(2)).toEqual([
      expect.objectContaining({ key: "add-child:2:0:視点", kind: "add-child", parentId: 2, label: "視点" }),
      expect.objectContaining({
        key: "add-sibling:2:1:   ", kind: "add-sibling", anchorId: 2,
        baseline: expect.objectContaining({ anchorId: 2, parentId: 1 }),
      }),
    ]);
  });

  it("根が無ければ空を返す", () => {
    expect(missingPerspectives(99)).toEqual([]);
  });
});

describe("buildDuplicatePairProposals", () => {
  it("expectedPlan の joiner は MERGE_DEFAULT_SEPARATOR と一致する", () => {
    const nodes = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "似た" }),
      createTestNode({ id: 3, parentId: 1, label: "似た" }),
    ];
    const [proposal] = buildDuplicatePairProposals(
      nodes,
      [{ primaryId: 2, secondaryId: 3, reason: "類似" }],
      ALL,
      MAP_ID,
    );
    if (proposal === undefined) throw new Error("前提");
    expect(proposal.kind).toBe("merge-pair");
    if (proposal.kind !== "merge-pair") return;
    const plan = planNodeMerge(nodes, [2, 3], 2, MERGE_DEFAULT_SEPARATOR, ALL, MAP_ID);
    expect(proposal.expectedPlan).toEqual(plan);
  });

  it("入力に無いノードや統合できないペアは重複提案から除く", () => {
    const pairs = [
      { primaryId: 99, secondaryId: 2, reason: "" },
      { primaryId: 2, secondaryId: 99, reason: "" },
      { primaryId: 1, secondaryId: 2, reason: "" },
      { primaryId: 2, secondaryId: 3, reason: "残す" },
    ];
    expect(buildDuplicatePairProposals(nodes, pairs, ALL, MAP_ID)).toEqual([
      expect.objectContaining({ kind: "merge-pair", primaryId: 2, secondaryId: 3, reason: "残す" }),
    ]);
  });
});
