import {
  buildClassifyReorderProposals,
  buildMissingPerspectiveProposals,
} from "@/domain/aiAssist/aiStructureProposalBuild";
import { describeStructureProposal } from "@/domain/aiAssist/aiStructureProposalMessages";
import { mergeProposal } from "@/testing/aiStructureProposalFixtures";
import { createTestNode } from "@/testing/createTestNode";

describe("describeStructureProposal", () => {
  const nodes = [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "先" }),
    createTestNode({ id: 3, parentId: 1, label: "後" }),
    createTestNode({ id: 4, label: "別の根" }),
  ];

  it("子・兄弟の追加のプレビューでは、空のラベルと無いノードのラベルを補う", () => {
    const proposals = buildMissingPerspectiveProposals(nodes, 2, [
      { label: "視点", placement: "child" }, { label: "   ", placement: "sibling" },
    ]);
    expect(proposals.map((proposal) => describeStructureProposal(nodes, proposal))).toEqual([
      "「先」の下に子「視点」を追加",
      "「先」の直後に兄弟「（ラベルなし）」を追加",
    ]);
    expect(describeStructureProposal([], proposals[0]!)).toBe("「（ラベルなし）」の下に子「視点」を追加");
  });

  it("移動・並べ替え・統合のプレビューに対象と必要な理由だけを表示する", () => {
    const moves = buildClassifyReorderProposals(nodes, [
      { type: "reparent", nodeId: 4, newParentId: 1 },
      { type: "reparent", nodeId: 2, newParentId: 4 },
      { type: "reorder", parentId: 1, childIds: [3, 2] },
      { type: "reparent", nodeId: 99, newParentId: 1 },
      { type: "reorder", parentId: 99, childIds: [] },
    ]);
    expect(moves.map((proposal) => describeStructureProposal(nodes, proposal))).toEqual([
      "「別の根」を （ルート） から「根」の下へ移動",
      "「先」を 根 から「別の根」の下へ移動",
      "「根」の子の並べ替え",
    ]);
    const merge = mergeProposal(nodes, 2, 3);
    expect(describeStructureProposal(nodes, merge)).toBe("「先」に「後」を統合（類似）");
    expect(describeStructureProposal(nodes, { ...merge, reason: "" })).toBe("「先」に「後」を統合");
  });
});
