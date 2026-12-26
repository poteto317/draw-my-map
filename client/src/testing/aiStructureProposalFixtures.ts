import type { AiProposal } from "@/domain/aiAssist/aiProposal";
import {
  mergePairProposalKey,
  reparentProposalKey,
  structureInputFingerprintOf,
} from "@/domain/aiAssist/aiStructureProposalBuild";
import { planNodeMerge } from "@/domain/nodes/nodeMerge";
import { MERGE_DEFAULT_SEPARATOR } from "@/domain/nodes/nodeSeparator";
import type { Node } from "@/types/node";

export const PROPOSAL_MAP_ID = "map-1";
export const PROPOSAL_VISIBLE_NODE_IDS: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, 6, 9]);

export function reparentProposal(
  nodes: readonly Node[],
  nodeId: number,
  newParentId: number,
): Extract<AiProposal, { kind: "reparent" }> {
  const node = nodes.find((item) => item.id === nodeId)!;
  return {
    key: reparentProposalKey(nodeId, newParentId),
    kind: "reparent",
    nodeId,
    newParentId,
    baseline: {
      nodeId,
      oldParentId: node.parentId,
      label: node.label,
      inputFingerprint: structureInputFingerprintOf(nodes, nodeId, "classify-reorder")!,
      assistKind: "classify-reorder",
    },
  };
}

export function mergeProposal(
  nodes: readonly Node[],
  primaryId: number,
  secondaryId: number,
): Extract<AiProposal, { kind: "merge-pair" }> {
  const primary = nodes.find((node) => node.id === primaryId)!;
  const secondary = nodes.find((node) => node.id === secondaryId)!;
  const expectedPlan = planNodeMerge(
    nodes,
    [primaryId, secondaryId],
    primaryId,
    MERGE_DEFAULT_SEPARATOR,
    PROPOSAL_VISIBLE_NODE_IDS,
    PROPOSAL_MAP_ID,
  );
  if (!expectedPlan.ok) throw new Error("前提");
  return {
    key: mergePairProposalKey(primaryId, secondaryId),
    kind: "merge-pair",
    primaryId,
    secondaryId,
    reason: "類似",
    baseline: {
      primaryId,
      secondaryId,
      primaryLabel: primary.label,
      secondaryLabel: secondary.label,
      parentId: primary.parentId,
      inputFingerprint: structureInputFingerprintOf(nodes, primaryId, "duplicates")!,
      assistKind: "duplicates",
    },
    expectedPlan,
  };
}
