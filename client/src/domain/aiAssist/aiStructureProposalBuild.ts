import type { AiAssistKind } from "@/domain/aiAssist/aiAssistEntryAvailability";
import type {
  ChildCandidate,
  DuplicatePair,
  MissingPerspectiveItem,
} from "@/domain/aiAssist/aiAssistOutput";
import { aiStructureInputFingerprintOf } from "@/domain/aiAssist/aiBranchInput";
import type { AiClassifyMove } from "@/domain/aiAssist/aiClassifyReorderValidation";
import type { StructureAiProposal } from "@/domain/aiAssist/aiStructureProposal";
import { planNodeMerge } from "@/domain/nodes/nodeMerge";
import { MERGE_DEFAULT_SEPARATOR } from "@/domain/nodes/nodeSeparator";
import { directChildIdsInArrayOrder } from "@/domain/nodes/reorderAllSiblings";
import type { Node } from "@/types/node";

export function addChildProposalKey(parentId: number, label: string, index: number): string {
  return `add-child:${parentId}:${index}:${label}`;
}

export function addSiblingProposalKey(anchorId: number, label: string, index: number): string {
  return `add-sibling:${anchorId}:${index}:${label}`;
}

export function reparentProposalKey(nodeId: number, newParentId: number): string {
  return `reparent:${nodeId}:${newParentId}`;
}

export function reorderSiblingsProposalKey(parentId: number, childIds: readonly number[]): string {
  return `reorder:${parentId}:${childIds.join(",")}`;
}

export function mergePairProposalKey(primaryId: number, secondaryId: number): string {
  return `merge:${primaryId}:${secondaryId}`;
}

export function structureInputFingerprintOf(
  nodes: readonly Node[],
  rootId: number,
  kind: AiAssistKind,
): string | null {
  return aiStructureInputFingerprintOf(nodes, rootId, kind);
}

export function buildChildCandidateProposals(
  nodes: readonly Node[],
  rootId: number,
  candidates: readonly ChildCandidate[],
): StructureAiProposal[] {
  const fingerprint = aiStructureInputFingerprintOf(nodes, rootId, "child-candidates");
  if (fingerprint === null) return [];
  return candidates.map((candidate, index) => ({
    key: addChildProposalKey(rootId, candidate.label, index),
    kind: "add-child",
    parentId: rootId,
    label: candidate.label,
    baseline: { parentId: rootId, inputFingerprint: fingerprint, assistKind: "child-candidates" },
  }));
}

export function buildMissingPerspectiveProposals(
  nodes: readonly Node[],
  rootId: number,
  items: readonly MissingPerspectiveItem[],
): StructureAiProposal[] {
  const fingerprint = aiStructureInputFingerprintOf(nodes, rootId, "missing-perspectives");
  if (fingerprint === null) return [];
  const root = nodes.find((node) => node.id === rootId);
  if (root === undefined) return [];
  return items.flatMap((item, index): StructureAiProposal[] => {
    if (item.placement === "child") {
      return [{
        key: addChildProposalKey(rootId, item.label, index),
        kind: "add-child",
        parentId: rootId,
        label: item.label,
        baseline: { parentId: rootId, inputFingerprint: fingerprint, assistKind: "missing-perspectives" },
      }];
    }
    return [{
      key: addSiblingProposalKey(rootId, item.label, index),
      kind: "add-sibling",
      anchorId: rootId,
      label: item.label,
      baseline: {
        anchorId: rootId,
        parentId: root.parentId,
        inputFingerprint: fingerprint,
        assistKind: "missing-perspectives",
      },
    }];
  });
}

export function buildClassifyReorderProposals(
  nodes: readonly Node[],
  moves: readonly AiClassifyMove[],
): StructureAiProposal[] {
  return moves.flatMap((move): StructureAiProposal[] => {
    if (move.type === "reparent") {
      const target = nodes.find((node) => node.id === move.nodeId);
      if (target === undefined) return [];
      const fingerprint = aiStructureInputFingerprintOf(nodes, move.nodeId, "classify-reorder");
      if (fingerprint === null) return [];
      return [{
        key: reparentProposalKey(move.nodeId, move.newParentId),
        kind: "reparent",
        nodeId: move.nodeId,
        newParentId: move.newParentId,
        baseline: {
          nodeId: move.nodeId,
          oldParentId: target.parentId,
          label: target.label,
          inputFingerprint: fingerprint,
          assistKind: "classify-reorder",
        },
      }];
    }
    const fingerprint = aiStructureInputFingerprintOf(nodes, move.parentId, "classify-reorder");
    if (fingerprint === null) return [];
    return [{
      key: reorderSiblingsProposalKey(move.parentId, move.childIds),
      kind: "reorder-siblings",
      parentId: move.parentId,
      childIds: move.childIds,
      baseline: {
        parentId: move.parentId,
        childIdsBefore: directChildIdsInArrayOrder(nodes, move.parentId),
        inputFingerprint: fingerprint,
        assistKind: "classify-reorder",
      },
    }];
  });
}

export function buildDuplicatePairProposals(
  nodes: readonly Node[],
  pairs: readonly DuplicatePair[],
  visibleNodeIds: ReadonlySet<number>,
  currentMapId: string,
): StructureAiProposal[] {
  return pairs.flatMap((pair): StructureAiProposal[] => {
    const primary = nodes.find((node) => node.id === pair.primaryId);
    const secondary = nodes.find((node) => node.id === pair.secondaryId);
    if (primary === undefined || secondary === undefined) return [];
    const expectedPlan = planNodeMerge(
      nodes,
      [pair.primaryId, pair.secondaryId],
      pair.primaryId,
      MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds,
      currentMapId,
    );
    if (!expectedPlan.ok) return [];
    const fingerprint = aiStructureInputFingerprintOf(nodes, pair.primaryId, "duplicates");
    if (fingerprint === null) return [];
    return [{
      key: mergePairProposalKey(pair.primaryId, pair.secondaryId),
      kind: "merge-pair",
      primaryId: pair.primaryId,
      secondaryId: pair.secondaryId,
      reason: pair.reason,
      baseline: {
        primaryId: pair.primaryId,
        secondaryId: pair.secondaryId,
        primaryLabel: primary.label,
        secondaryLabel: secondary.label,
        parentId: primary.parentId,
        inputFingerprint: fingerprint,
        assistKind: "duplicates",
      },
      expectedPlan,
    }];
  });
}
