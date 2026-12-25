import { assertNodesEditable } from "@/domain/nodes/nodeEditLock";
import type { Node } from "@/types/node";

// 親 ID から、その子を配列順で引ける索引を作る
export function indexChildNodes(nodes: readonly Node[]): ReadonlyMap<number, readonly Node[]> {
  const childrenByParentId = new Map<number, Node[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const children = childrenByParentId.get(node.parentId);
    if (children) children.push(node);
    else childrenByParentId.set(node.parentId, [node]);
  }
  return childrenByParentId;
}

// ID ごとに、配列で最初に出会ったノードを引けるようにする
export function indexFirstNodes(nodes: readonly Node[]): Map<number, Node> {
  const nodesById = new Map<number, Node>();
  for (const node of nodes) {
    if (!nodesById.has(node.id)) nodesById.set(node.id, node);
  }
  return nodesById;
}

// 複数の根の枝の和を、1 回の索引と 1 つの訪問済みの集合で集める。
// 根は配列に無くても含める。親子関係が循環した不正な配列でも各ノードを一度だけ訪れて停止する
export function collectSubtreesIds(nodes: readonly Node[], rootIds: Iterable<number>): Set<number> {
  const childIdsByParentId = new Map<number, number[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const childIds = childIdsByParentId.get(node.parentId);
    if (childIds) childIds.push(node.id);
    else childIdsByParentId.set(node.parentId, [node.id]);
  }

  const ids = new Set(rootIds);
  const queue = [...ids];
  for (let index = 0; index < queue.length; index += 1) {
    for (const childId of childIdsByParentId.get(queue[index]) ?? []) {
      if (ids.has(childId)) continue;
      ids.add(childId);
      queue.push(childId);
    }
  }

  return ids;
}

export function collectSubtreeIds(nodes: readonly Node[], rootId: number): Set<number> {
  return collectSubtreesIds(nodes, [rootId]);
}

// nodeId から親をたどり、自分を含めて近い順に返す。循環した不正な配列でも停止する
export function collectSelfAndAncestorIds(nodes: readonly Node[], nodeId: number | null): number[] {
  const ids: number[] = [];
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  let currentId = nodeId;
  while (currentId !== null && !ids.includes(currentId)) {
    ids.push(currentId);
    currentId = nodesById.get(currentId)?.parentId ?? null;
  }
  return ids;
}

function hasAncestorOrCycle(
  nodesById: ReadonlyMap<number, Node>,
  nodeId: number,
  ancestorId: number,
): boolean {
  const visitedIds = new Set<number>();
  let currentId: number | null = nodeId;

  while (currentId !== null) {
    if (currentId === ancestorId) return true;
    if (visitedIds.has(currentId)) return true;
    visitedIds.add(currentId);
    currentId = nodesById.get(currentId)?.parentId ?? null;
  }

  return false;
}

export function canConnectNodes(
  nodes: readonly Node[],
  parentId: number,
  childId: number,
): boolean {
  if (parentId === childId) return false;

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  if (!nodesById.has(parentId) || !nodesById.has(childId)) return false;

  return !hasAncestorOrCycle(nodesById, parentId, childId);
}

export function connectNodeTree(
  nodes: readonly Node[],
  parentId: number,
  childId: number,
): Node[] | null {
  if (!canConnectNodes(nodes, parentId, childId)) return null;
  if (!assertNodesEditable([parentId, childId], nodes).ok) return null;

  return nodes.map((node) => (
    node.id === childId ? { ...node, parentId } : node
  ));
}

export function moveNodeSubtree(
  nodes: readonly Node[],
  rootId: number,
  x: number,
  y: number,
): Node[] | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  let root: Node | undefined;
  const childrenByParent = new Map<number, number[]>();
  const nodesById = new Map<number, Node>();
  for (const current of nodes) {
    nodesById.set(current.id, current);
    if (current.id === rootId) root = current;
    if (current.parentId !== null) {
      const children = childrenByParent.get(current.parentId);
      if (children) children.push(current.id);
      else childrenByParent.set(current.parentId, [current.id]);
    }
  }
  if (!root) return null;

  const dx = x - root.x;
  const dy = y - root.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;

  const subtreeIds = new Set<number>();
  const queue = [rootId];
  for (let index = 0; index < queue.length; index += 1) {
    const id = queue[index];
    if (subtreeIds.has(id)) continue;
    if (nodesById.get(id)?.locked === true) return null;
    subtreeIds.add(id);
    for (const childId of childrenByParent.get(id) ?? []) queue.push(childId);
  }

  const movedNodes: Node[] = [];
  for (const current of nodes) {
    if (!subtreeIds.has(current.id) || (dx === 0 && dy === 0)) {
      movedNodes.push(current);
      continue;
    }
    const nextX = current.x + dx;
    const nextY = current.y + dy;
    if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return null;
    movedNodes.push({ ...current, x: nextX, y: nextY });
  }
  return movedNodes;
}
