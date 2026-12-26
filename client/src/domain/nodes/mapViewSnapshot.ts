import { collectDisplayVisibleNodeIds } from "@/domain/nodes/mapDisplayVisibility";
import { resolveResolutionLevel } from "@/domain/nodes/nodeResolutionLevel";
import {
  collectAncestorIds,
  collectIndexedSubtreeIds,
  deriveNodeCollapse,
  type NodeCollapseIndex,
} from "@/domain/nodes/nodeCollapse";
import { collectVisibleNodeIds } from "@/domain/nodes/nodeVisibility";
import { pruneMissing } from "@/domain/selection/nodeSelection";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import type { Node } from "@/types/node";

function sameIds(left: readonly number[], right: readonly number[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((id) => rightSet.has(id));
}

export function isSameMapView(left: MapViewSnapshot, right: MapViewSnapshot): boolean {
  return left.viewport.offsetX === right.viewport.offsetX
    && left.viewport.offsetY === right.viewport.offsetY
    && left.viewport.scale === right.viewport.scale
    && left.selectedNodeId === right.selectedNodeId
    && sameIds(left.selectedNodeIds, right.selectedNodeIds)
    && left.focusRootId === right.focusRootId
    && sameIds(left.collapsedNodeIds, right.collapsedNodeIds)
    && left.resolutionMode === right.resolutionMode
    && left.autoResolutionLevel === right.autoResolutionLevel;
}

export function resolveRestoredMapView(snapshot: MapViewSnapshot, nodes: readonly Node[], index: NodeCollapseIndex | null) {
  const ancestors = index && snapshot.focusRootId !== null ? collectAncestorIds(index, snapshot.focusRootId) : null;
  const focusRootId = ancestors ? snapshot.focusRootId : null;
  const focusIds = index && focusRootId !== null ? collectIndexedSubtreeIds(index, focusRootId) : null;
  const collapsedIds = new Set(snapshot.collapsedNodeIds);
  ancestors?.forEach((id) => collapsedIds.delete(id));
  const collapse = index ? deriveNodeCollapse(index, collapsedIds) : null;
  const level = resolveResolutionLevel(snapshot.resolutionMode, snapshot.viewport.scale, snapshot.autoResolutionLevel);
  const resolutionIds = collectVisibleNodeIds(nodes, level);
  const allIds = new Set(nodes.map(({ id }) => id));
  const visibleIds = collectDisplayVisibleNodeIds(nodes.map(({ id }) => id), {
    collapseVisibleNodeIds: collapse?.visibleNodeIds ?? null,
    focusVisibleNodeIds: focusIds,
    resolutionVisibleNodeIds: resolutionIds,
    // 深さ制限はセッション専用でブックマークに含めない
    depthVisibleNodeIds: allIds,
    focusRootId,
  });

  const selection = pruneMissing({
    primaryId: snapshot.selectedNodeId,
    anchorId: snapshot.selectedNodeId,
    selectedIds: new Set(snapshot.selectedNodeIds),
  }, visibleIds, nodes.map(({ id }) => id));
  const validCollapsedIds = collapse?.collapsedNodeIds ?? new Set<number>();
  const normalized: MapViewSnapshot = {
    ...snapshot,
    focusRootId,
    collapsedNodeIds: [...validCollapsedIds],
    selectedNodeId: selection.primaryId,
    selectedNodeIds: [...selection.selectedIds],
    autoResolutionLevel: snapshot.resolutionMode === "auto" ? level : snapshot.autoResolutionLevel,
  };

  return { selection, collapsedIds: validCollapsedIds, normalized };
}
