import {
  layoutNodeForest,
  type LayoutNodeForestOptions,
} from "@/domain/nodes/nodeAutoLayout";
import { isRejectedByLock } from "@/domain/nodes/nodeEditLock";
import {
  buildNodeForestRelations,
  type NodeForestRelations,
} from "@/domain/nodes/nodeLayoutForestRelations";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";

export type ReorderAllSiblingsFailureReason =
  | "invalid-structure"
  | "parent-missing"
  | "invalid-order"
  | "locked"
  | "placement-failed"
  | "unchanged";

export type ReorderAllSiblingsResult =
  | { ok: true; nodes: Node[] }
  | { ok: false; reason: ReorderAllSiblingsFailureReason };

export function directChildIdsInArrayOrder(nodes: readonly Node[], parentId: number): number[] {
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const node of nodes) {
    if (node.parentId !== parentId || seen.has(node.id)) continue;
    seen.add(node.id);
    ids.push(node.id);
  }
  return ids;
}

export function sameIdMultiset(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<number, number>();
  for (const id of a) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const id of b) {
    const next = (counts.get(id) ?? 0) - 1;
    if (next < 0) return false;
    if (next === 0) counts.delete(id);
    else counts.set(id, next);
  }
  return counts.size === 0;
}

function reorderSubtrees(
  { nodes, childrenByParent }: NodeForestRelations,
  parentId: number,
  childIds: readonly number[],
): Node[] | null {
  // 指定順に空のブロックを作り、探索では所属だけを決める。
  const blocks: Node[][] = [];
  const blockById = new Map<number, Node[]>();
  for (const childId of childIds) {
    const block: Node[] = [];
    blocks.push(block);
    const pending = [childId];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (id === parentId || blockById.has(id)) return null;
      blockById.set(id, block);
      for (const child of childrenByParent.get(id) ?? []) pending.push(child.id);
    }
  }

  // 子孫が親より先に現れる場合も、ブロック内は入力順に保つ。
  const before: Node[] = [];
  const after: Node[] = [];
  let outside = before;
  for (const node of nodes) {
    const block = blockById.get(node.id);
    if (block === undefined) {
      outside.push(node);
    } else {
      block.push(node);
      outside = after;
    }
  }
  return [before, ...blocks, after].flat();
}

export function reorderAllSiblings(
  nodes: readonly Node[],
  parentId: number,
  childIds: readonly number[],
  mode: NodeLayoutMode,
  layoutOptions: LayoutNodeForestOptions,
): ReorderAllSiblingsResult {
  const relations = buildNodeForestRelations(nodes);
  if (relations === null) return { ok: false, reason: "invalid-structure" };
  if (!nodes.some((node) => node.id === parentId)) return { ok: false, reason: "parent-missing" };

  const current = (relations.childrenByParent.get(parentId) ?? []).map((node) => node.id);
  if (!sameIdMultiset(current, childIds)) return { ok: false, reason: "invalid-order" };

  if (isRejectedByLock([parentId, ...childIds], nodes)) return { ok: false, reason: "locked" };
  if (current.every((id, index) => id === childIds[index])) {
    return { ok: false, reason: "unchanged" };
  }

  const reordered = reorderSubtrees(relations, parentId, childIds);
  if (reordered === null) {
    return { ok: false, reason: mode === "auto" ? "placement-failed" : "invalid-structure" };
  }

  if (mode === "auto") {
    const laid = layoutNodeForest(reordered, layoutOptions);
    if (laid === null) return { ok: false, reason: "placement-failed" };
    return { ok: true, nodes: laid };
  }
  return { ok: true, nodes: reordered };
}
