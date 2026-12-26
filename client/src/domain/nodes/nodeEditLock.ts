import type { Node } from "@/types/node";

export type NodesEditableResult =
  | { ok: true }
  | { ok: false; reason: "locked" | "node-missing" };

export function assertNodesEditable(
  nodeIds: ReadonlyArray<number>,
  nodes: readonly Node[],
): NodesEditableResult {
  const uniqueIds = [...new Set(nodeIds)];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const id of uniqueIds) {
    if (!byId.has(id)) return { ok: false, reason: "node-missing" };
  }
  for (const id of uniqueIds) {
    if (byId.get(id)!.locked === true) return { ok: false, reason: "locked" };
  }
  return { ok: true };
}

// assertNodesEditable がロックを理由に拒否するか。無い ID があれば false。編集できるかは assertNodesEditable で判定する
export function isRejectedByLock(nodeIds: ReadonlyArray<number>, nodes: readonly Node[]): boolean {
  const result = assertNodesEditable(nodeIds, nodes);
  return !result.ok && result.reason === "locked";
}

export function assertManualPositionCommitAllowed(
  current: readonly Node[],
  next: readonly Node[],
): NodesEditableResult {
  const nextById = new Map(next.map((node) => [node.id, node]));
  for (const node of current) {
    if (node.locked !== true) continue;
    const updated = nextById.get(node.id);
    if (updated === undefined) return { ok: false, reason: "locked" };
    const positionChanged = node.x !== updated.x || node.y !== updated.y;
    if (positionChanged) return { ok: false, reason: "locked" };
  }
  return { ok: true };
}