import { nodeById } from "@/domain/aiAssist/aiAssistOutput";
import { STRUCTURE_KIND_SORT, type StructureAiProposal } from "@/domain/aiAssist/aiStructureProposal";
import {
  DEFAULT_LAYOUT_NODE_FOREST_OPTIONS,
  type LayoutNodeForestOptions,
} from "@/domain/nodes/nodeAutoLayout";
import { moveNodeBranch } from "@/domain/nodes/nodeBranchMove";
import {
  resolveLayoutNodeForestOptions,
  resolveLayoutSpacing,
  type NodeMapLayoutContext,
} from "@/domain/nodes/nodeMapLayoutContext";
import { collectSubtreeIds } from "@/domain/nodes/nodeTree";
import { reorderAllSiblings, sameIdMultiset } from "@/domain/nodes/reorderAllSiblings";
import { DEFAULT_LAYOUT_SPACING } from "@/domain/persistence/mapDocumentLayoutSpacing";
import { isSafeInteger } from "@/domain/shared/safeInteger";
import { hasOnlyKeys, hasOwn, isPlainRecord } from "@/domain/shared/unknownRecord";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { NodeMapState } from "@/types/nodeMapState";

export const AI_CLASSIFY_MOVE_MAX_COUNT = 30;

const CLASSIFY_KEYS: ReadonlySet<string> = new Set(["moves"]);

export type AiClassifyReparentMove = { type: "reparent"; nodeId: number; newParentId: number };
export type AiClassifyReorderMove = { type: "reorder"; parentId: number; childIds: number[] };
export type AiClassifyMove = AiClassifyReparentMove | AiClassifyReorderMove;

const MOVE_PROPOSAL_KIND = {
  reparent: "reparent",
  reorder: "reorder-siblings",
} as const satisfies Record<AiClassifyMove["type"], StructureAiProposal["kind"]>;

/** 079 検証の move 試行に使う配置（`applyAiStructureProposals` と揃える） */
export type ClassifyReorderSimLayout = {
  layoutMode: NodeLayoutMode;
  spacing: LayoutSpacing;
  layoutOptions: LayoutNodeForestOptions;
};

const DEFAULT_CLASSIFY_REORDER_SIM_LAYOUT: ClassifyReorderSimLayout = {
  layoutMode: "manual",
  spacing: DEFAULT_LAYOUT_SPACING,
  layoutOptions: DEFAULT_LAYOUT_NODE_FOREST_OPTIONS,
};

export function classifyReorderSimLayoutFromState(
  state: Pick<
    NodeMapState,
    "layoutMode" | "treeDirection" | "layoutSpacing" | "layoutStyle" | "branchLayouts"
  >,
): ClassifyReorderSimLayout {
  const layoutContext: NodeMapLayoutContext = {
    treeDirection: state.treeDirection,
    layoutSpacing: state.layoutSpacing,
    layoutStyle: state.layoutStyle,
    branchLayouts: state.branchLayouts,
  };
  return {
    layoutMode: state.layoutMode,
    spacing: resolveLayoutSpacing(state),
    layoutOptions: resolveLayoutNodeForestOptions(layoutContext),
  };
}

function branchChildren(parentId: number, nodes: readonly Node[], branchIds: ReadonlySet<number>): number[] {
  return nodes.filter((node) => node.parentId === parentId && branchIds.has(node.id)).map((node) => node.id);
}

function isValidReparentMove(
  move: { nodeId: number; newParentId: number },
  branchIds: ReadonlySet<number>,
  nodes: readonly Node[],
): boolean {
  const { nodeId, newParentId } = move;
  if (!branchIds.has(nodeId) || !branchIds.has(newParentId) || nodeId === newParentId) return false;
  const subtree = collectSubtreeIds(nodes, nodeId);
  if (subtree.has(newParentId)) return false;
  const target = nodeById(nodes, nodeId);
  const parent = nodeById(nodes, newParentId);
  if (target === undefined || parent === undefined) return false;
  if (target.locked === true || parent.locked === true) return false;
  return true;
}

function isValidReorderMove(
  move: { parentId: number; childIds: number[] },
  branchIds: ReadonlySet<number>,
  nodes: readonly Node[],
): boolean {
  const { parentId, childIds } = move;
  if (!branchIds.has(parentId)) return false;
  const parent = nodeById(nodes, parentId);
  if (parent === undefined || parent.locked === true) return false;
  if (childIds.length === 0 || childIds.length > branchChildren(parentId, nodes, branchIds).length) return false;
  if (!childIds.every((id) => isSafeInteger(id) && branchIds.has(id))) return false;
  if (new Set(childIds).size !== childIds.length) return false;
  if (childIds.some((id) => nodeById(nodes, id)?.locked === true)) return false;
  return sameIdMultiset(childIds, branchChildren(parentId, nodes, branchIds));
}

function readClassifyMove(item: unknown): AiClassifyMove | null {
  if (!isPlainRecord(item) || !hasOwn(item, "type")) return null;
  if (item.type === "reparent") {
    if (!hasOnlyKeys(item, new Set(["type", "nodeId", "newParentId"]))) return null;
    const { nodeId, newParentId } = item;
    if (!isSafeInteger(nodeId) || !isSafeInteger(newParentId)) return null;
    return { type: "reparent", nodeId, newParentId };
  }
  if (item.type === "reorder") {
    if (!hasOnlyKeys(item, new Set(["type", "parentId", "childIds"]))) return null;
    const { parentId, childIds } = item;
    if (!isSafeInteger(parentId) || !Array.isArray(childIds)) return null;
    if (!childIds.every((id) => isSafeInteger(id))) return null;
    return { type: "reorder", parentId, childIds };
  }
  return null;
}

function tryApplyClassifyMove(
  nodes: readonly Node[],
  move: AiClassifyMove,
  branchIds: ReadonlySet<number>,
  layout: ClassifyReorderSimLayout,
): readonly Node[] | null {
  if (move.type === "reparent") {
    if (!isValidReparentMove(move, branchIds, nodes)) return null;
    const moved = moveNodeBranch(
      nodes,
      move.nodeId,
      move.newParentId,
      layout.layoutMode,
      layout.spacing,
      layout.layoutOptions,
    );
    return moved.ok ? moved.nodes : null;
  }
  if (!isValidReorderMove(move, branchIds, nodes)) return null;
  const reordered = reorderAllSiblings(
    nodes,
    move.parentId,
    move.childIds,
    layout.layoutMode,
    layout.layoutOptions,
  );
  if (!reordered.ok) {
    if (reordered.reason === "unchanged") return nodes;
    return null;
  }
  return reordered.nodes;
}

// 構文不正な move は importance と同様に黙って除外する。意味不正は除外し、apply 順（reparent → reorder）で仮適用できない組み合わせも除外。残り 0 件なら不正。
export function validateClassifyReorderOutput(
  value: unknown,
  branchIds: ReadonlySet<number>,
  nodes: readonly Node[],
  layout: ClassifyReorderSimLayout = DEFAULT_CLASSIFY_REORDER_SIM_LAYOUT,
): { ok: true; moves: AiClassifyMove[] } | { ok: false } {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, CLASSIFY_KEYS)) return { ok: false };
  if (!Array.isArray(value.moves)) return { ok: false };
  if (value.moves.length === 0 || value.moves.length > AI_CLASSIFY_MOVE_MAX_COUNT) return { ok: false };
  const candidates: { move: AiClassifyMove; originalIndex: number }[] = [];
  value.moves.forEach((item, originalIndex) => {
    const move = readClassifyMove(item);
    if (move !== null) candidates.push({ move, originalIndex });
  });
  const sorted = [...candidates].sort((left, right) => (
    STRUCTURE_KIND_SORT[MOVE_PROPOSAL_KIND[left.move.type]] - STRUCTURE_KIND_SORT[MOVE_PROPOSAL_KIND[right.move.type]]
    || left.originalIndex - right.originalIndex
  ));

  let working: readonly Node[] = nodes;
  const acceptedIndices = new Set<number>();
  for (const { move, originalIndex } of sorted) {
    const next = tryApplyClassifyMove(working, move, branchIds, layout);
    if (next === null) continue;
    working = next;
    acceptedIndices.add(originalIndex);
  }

  const moves = candidates
    .filter((candidate) => acceptedIndices.has(candidate.originalIndex))
    .sort((left, right) => left.originalIndex - right.originalIndex)
    .map((candidate) => candidate.move);
  if (moves.length === 0) return { ok: false };
  return { ok: true, moves };
}
