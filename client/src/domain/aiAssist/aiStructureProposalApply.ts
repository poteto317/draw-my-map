import type { AiAssistKind } from "@/domain/aiAssist/aiAssistEntryAvailability";
import type {
  AcceptedAiStructureProposal,
  ApplyAiStructureProposalsResult,
  StructureAiProposal,
} from "@/domain/aiAssist/aiStructureProposal";
import { rewriteAfterNodeMerge } from "@/domain/map/relationGroupLifecycle";
import { rewriteBranchLayoutsAfterNodeMerge } from "@/domain/map/branchLayoutLifecycle";
import {
  layoutNodeForest,
  type LayoutNodeForestOptions,
} from "@/domain/nodes/nodeAutoLayout";
import { assertNodesEditable } from "@/domain/nodes/nodeEditLock";
import { insertSiblingAfter } from "@/domain/nodes/insertSiblingAfter";
import { layoutNodesIfHeightsChanged } from "@/domain/nodes/layoutNodesIfChanged";
import { moveNodeBranch } from "@/domain/nodes/nodeBranchMove";
import {
  isSameNodeMergePlan,
  mergeNodes as computeNodeMerge,
  planNodeMerge,
} from "@/domain/nodes/nodeMerge";
import {
  resolveLayoutNodeForestOptions,
  resolveLayoutSpacing,
} from "@/domain/nodes/nodeMapLayoutContext";
import {
  fitNodeHeightToLabel,
  fitNodeHeightToLabelIfContentChanged,
} from "@/domain/nodes/nodeLabelLayout";
import { createChildNode } from "@/domain/nodes/nodePlacement";
import {
  directChildIdsInArrayOrder,
  reorderAllSiblings,
} from "@/domain/nodes/reorderAllSiblings";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

const STRUCTURE_KIND_SORT: Record<StructureAiProposal["kind"], number> = {
  "merge-pair": 0,
  reparent: 1,
  "reorder-siblings": 2,
  "add-child": 3,
  "add-sibling": 3,
};

function fingerprintRootForKind(proposal: StructureAiProposal): number {
  switch (proposal.kind) {
    case "add-child":
      return proposal.baseline.parentId;
    case "add-sibling":
      return proposal.baseline.anchorId;
    case "reparent":
      return proposal.baseline.nodeId;
    case "reorder-siblings":
      return proposal.baseline.parentId;
    case "merge-pair":
      return proposal.baseline.primaryId;
    default: {
      const neverKind: never = proposal;
      return neverKind;
    }
  }
}

function isStructureProposalStale(
  proposal: StructureAiProposal,
  state: NodeMapState,
  rebuildInputFingerprint: (rootId: number, kind: AiAssistKind) => string | null,
): boolean {
  const { nodes } = state;
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const rootId = fingerprintRootForKind(proposal);
  const fingerprint = rebuildInputFingerprint(rootId, proposal.baseline.assistKind);
  if (fingerprint !== proposal.baseline.inputFingerprint) return true;

  switch (proposal.kind) {
    case "add-child": {
      const parent = nodesById.get(proposal.baseline.parentId);
      if (parent === undefined || !assertNodesEditable([proposal.baseline.parentId], nodes).ok) return true;
      return false;
    }
    case "add-sibling": {
      const anchor = nodesById.get(proposal.baseline.anchorId);
      if (anchor === undefined || !assertNodesEditable([proposal.baseline.anchorId], nodes).ok) return true;
      return anchor.parentId !== proposal.baseline.parentId;
    }
    case "reparent": {
      const node = nodesById.get(proposal.baseline.nodeId);
      if (node === undefined || !assertNodesEditable([proposal.baseline.nodeId], nodes).ok) return true;
      return node.parentId !== proposal.baseline.oldParentId || node.label !== proposal.baseline.label;
    }
    case "reorder-siblings": {
      const parent = nodesById.get(proposal.baseline.parentId);
      if (parent === undefined || !assertNodesEditable([proposal.baseline.parentId], nodes).ok) return true;
      const current = directChildIdsInArrayOrder(nodes, proposal.baseline.parentId);
      return current.length !== proposal.baseline.childIdsBefore.length
        || current.some((id, index) => id !== proposal.baseline.childIdsBefore[index]);
    }
    case "merge-pair": {
      const primary = nodesById.get(proposal.baseline.primaryId);
      const secondary = nodesById.get(proposal.baseline.secondaryId);
      if (
        primary === undefined
        || secondary === undefined
        || !assertNodesEditable([proposal.baseline.primaryId, proposal.baseline.secondaryId], nodes).ok
      ) {
        return true;
      }
      if (
        primary.label !== proposal.baseline.primaryLabel
        || secondary.label !== proposal.baseline.secondaryLabel
        || primary.parentId !== proposal.baseline.parentId
        || secondary.parentId !== proposal.baseline.parentId
      ) {
        return true;
      }
      return false;
    }
    default: {
      const neverKind: never = proposal;
      return neverKind;
    }
  }
}

export function findStaleAiStructureProposals(
  state: NodeMapState,
  proposals: readonly StructureAiProposal[],
  rebuildInputFingerprint: (rootId: number, kind: AiAssistKind) => string | null,
): string[] {
  return proposals
    .filter((proposal) => isStructureProposalStale(proposal, state, rebuildInputFingerprint))
    .map((proposal) => proposal.key);
}

function sortStructureProposals(accepted: readonly AcceptedAiStructureProposal[]): AcceptedAiStructureProposal[] {
  return accepted
    .map((item, originalIndex) => ({ item, originalIndex, sort: STRUCTURE_KIND_SORT[item.proposal.kind] }))
  .sort((a, b) => a.sort - b.sort || a.originalIndex - b.originalIndex)
    .map(({ item }) => item);
}

function insertChildNode(
  nodes: readonly Node[],
  parentId: number,
  newId: number,
  label: string,
  spacing: ReturnType<typeof resolveLayoutSpacing>,
  mode: NodeMapState["layoutMode"],
  layoutOptions: LayoutNodeForestOptions,
): { ok: true; nodes: Node[] } | { ok: false } {
  if (!assertNodesEditable([parentId], nodes).ok) return { ok: false };
  const parent = nodes.find((node) => node.id === parentId);
  if (parent === undefined) return { ok: false };
  const created = createChildNode(nodes, parentId, newId, spacing);
  if (created === null) return { ok: false };
  // layout の入力は高さなので、配置前に commit fit する
  const newNode: Node = fitNodeHeightToLabel({ ...created, label }, "commit");
  const next = [...nodes, newNode];
  if (mode === "auto") {
    const laid = layoutNodeForest(next, layoutOptions);
    if (laid === null) return { ok: false };
    return { ok: true, nodes: laid };
  }
  return { ok: true, nodes: next };
}

type StructureApplyContext = {
  readonly spacing: ReturnType<typeof resolveLayoutSpacing>;
  readonly layoutOptions: LayoutNodeForestOptions;
  readonly mergeJoiner: string;
  readonly visibleNodeIds: ReadonlySet<number>;
  readonly currentMapId: string;
  /** 確保した新規 ID を順に 1 つ取り出す。足りなければ undefined */
  readonly takeNodeId: () => number | undefined;
};

type StructureApplyStepResult =
  | { ok: true; state: NodeMapState }
  | { ok: false; reason: "unchanged" | "placement-failed" };

type StructureProposalOf<K extends StructureAiProposal["kind"]> = Extract<StructureAiProposal, { kind: K }>;

function applyMergePair(
  working: NodeMapState,
  proposal: StructureProposalOf<"merge-pair">,
  context: StructureApplyContext,
): StructureApplyStepResult {
  const { mergeJoiner, visibleNodeIds, currentMapId } = context;
  const fresh = planNodeMerge(
    working.nodes,
    [proposal.primaryId, proposal.secondaryId],
    proposal.primaryId,
    mergeJoiner,
    visibleNodeIds,
    currentMapId,
  );
  if (!fresh.ok || !isSameNodeMergePlan(fresh, proposal.expectedPlan)) {
    return { ok: false, reason: "placement-failed" };
  }
  const merged = computeNodeMerge(
    working.nodes,
    [proposal.primaryId, proposal.secondaryId],
    proposal.primaryId,
    mergeJoiner,
    visibleNodeIds,
    working.layoutMode,
    currentMapId,
  );
  if (!merged.ok) return { ok: false, reason: "placement-failed" };
  const rewritten = rewriteAfterNodeMerge(
    merged.survivorId,
    merged.absorbedIds,
    working.relations,
    working.groups,
  );
  const rewrittenBranchLayouts = rewriteBranchLayoutsAfterNodeMerge(
    merged.survivorId,
    merged.absorbedIds,
    working.branchLayouts,
  );
  return {
    ok: true,
    state: {
      ...working,
      nodes: merged.nodes,
      relations: rewritten.relations,
      groups: rewritten.groups,
      branchLayouts: rewrittenBranchLayouts,
    },
  };
}

function applyReparent(
  working: NodeMapState,
  proposal: StructureProposalOf<"reparent">,
  context: StructureApplyContext,
): StructureApplyStepResult {
  const moved = moveNodeBranch(
    working.nodes,
    proposal.nodeId,
    proposal.newParentId,
    working.layoutMode,
    context.spacing,
    context.layoutOptions,
  );
  if (!moved.ok) return { ok: false, reason: "placement-failed" };
  return { ok: true, state: { ...working, nodes: moved.nodes } };
}

function applyReorderSiblings(
  working: NodeMapState,
  proposal: StructureProposalOf<"reorder-siblings">,
  context: StructureApplyContext,
): StructureApplyStepResult {
  const reordered = reorderAllSiblings(
    working.nodes,
    proposal.parentId,
    proposal.childIds,
    working.layoutMode,
    context.layoutOptions,
  );
  if (!reordered.ok) {
    return { ok: false, reason: reordered.reason === "unchanged" ? "unchanged" : "placement-failed" };
  }
  return { ok: true, state: { ...working, nodes: reordered.nodes } };
}

function applyAddChild(
  working: NodeMapState,
  proposal: StructureProposalOf<"add-child">,
  context: StructureApplyContext,
): StructureApplyStepResult {
  const newId = context.takeNodeId();
  if (newId === undefined) return { ok: false, reason: "placement-failed" };
  const inserted = insertChildNode(
    working.nodes,
    proposal.parentId,
    newId,
    proposal.label,
    context.spacing,
    working.layoutMode,
    context.layoutOptions,
  );
  if (!inserted.ok) return { ok: false, reason: "placement-failed" };
  return { ok: true, state: { ...working, nodes: inserted.nodes } };
}

function applyAddSibling(
  working: NodeMapState,
  proposal: StructureProposalOf<"add-sibling">,
  context: StructureApplyContext,
): StructureApplyStepResult {
  const newId = context.takeNodeId();
  if (newId === undefined) return { ok: false, reason: "placement-failed" };
  const inserted = insertSiblingAfter(
    working.nodes,
    proposal.anchorId,
    newId,
    proposal.label,
    working.layoutMode,
    context.spacing,
    context.layoutOptions,
  );
  if (!inserted.ok) return { ok: false, reason: "placement-failed" };
  return { ok: true, state: { ...working, nodes: inserted.nodes } };
}

function applyStructureProposal(
  working: NodeMapState,
  proposal: StructureAiProposal,
  context: StructureApplyContext,
): StructureApplyStepResult {
  switch (proposal.kind) {
    case "merge-pair":
      return applyMergePair(working, proposal, context);
    case "reparent":
      return applyReparent(working, proposal, context);
    case "reorder-siblings":
      return applyReorderSiblings(working, proposal, context);
    case "add-child":
      return applyAddChild(working, proposal, context);
    case "add-sibling":
      return applyAddSibling(working, proposal, context);
    default: {
      const neverKind: never = proposal;
      return neverKind;
    }
  }
}

export function applyAiStructureProposals(args: {
  state: NodeMapState;
  accepted: readonly AcceptedAiStructureProposal[];
  rebuildInputFingerprint: (rootId: number, kind: AiAssistKind) => string | null;
  allocateNodeIds: (count: number) => readonly number[];
  mergeJoiner: string;
  visibleNodeIds: ReadonlySet<number>;
  currentMapId: string;
}): ApplyAiStructureProposalsResult {
  const {
    state,
    accepted,
    rebuildInputFingerprint,
    allocateNodeIds,
    mergeJoiner,
    visibleNodeIds,
    currentMapId,
  } = args;
  if (accepted.length === 0) return { ok: false, reason: "nothing-to-apply" };

  const proposals = accepted.map((item) => item.proposal);
  const staleKeys = findStaleAiStructureProposals(state, proposals, rebuildInputFingerprint);
  if (staleKeys.length > 0) return { ok: false, reason: "stale", staleKeys };

  const sorted = sortStructureProposals(accepted);
  const layoutOptions = resolveLayoutNodeForestOptions(state);
  let working: NodeMapState = {
    ...state,
    nodes: [...state.nodes],
    relations: state.relations ? [...state.relations] : undefined,
    groups: state.groups ? [...state.groups] : undefined,
    branchLayouts: state.branchLayouts ? [...state.branchLayouts] : undefined,
  };

  const addIdsNeeded = sorted.filter((item) => item.proposal.kind === "add-child" || item.proposal.kind === "add-sibling").length;
  const allocatedIds = [...allocateNodeIds(addIdsNeeded)];
  let nextAddIndex = 0;
  const context: StructureApplyContext = {
    spacing: resolveLayoutSpacing(state),
    layoutOptions,
    mergeJoiner,
    visibleNodeIds,
    currentMapId,
    takeNodeId: () => {
      const newId = allocatedIds[nextAddIndex];
      nextAddIndex += 1;
      return newId;
    },
  };
  let appliedCount = 0;

  for (const { proposal } of sorted) {
    const applied = applyStructureProposal(working, proposal, context);
    if (!applied.ok) {
      if (applied.reason === "unchanged") continue;
      return { ok: false, reason: "placement-failed" };
    }
    working = applied.state;
    appliedCount += 1;
  }

  if (appliedCount === 0) return { ok: false, reason: "nothing-to-apply" };
  if (
    working.nodes === state.nodes
    && working.relations === state.relations
    && working.groups === state.groups
    && working.branchLayouts === state.branchLayouts
  ) {
    return { ok: false, reason: "nothing-to-apply" };
  }

  const previousById = new Map(state.nodes.map((node) => [node.id, node]));
  const fittedNodes = working.nodes.map((node) =>
    fitNodeHeightToLabelIfContentChanged(previousById.get(node.id), node, "commit"),
  );
  // merge 等で高さだけ伸びたあと、auto なら兄弟間隔も layout で閉じる
  const laid = layoutNodesIfHeightsChanged(
    working.nodes,
    fittedNodes,
    working.layoutMode,
    layoutOptions,
  );
  if (laid === null) return { ok: false, reason: "placement-failed" };
  return { ok: true, state: { ...working, nodes: laid }, appliedCount };
}
