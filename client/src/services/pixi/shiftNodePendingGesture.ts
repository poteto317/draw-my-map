import { createNodeConnectionGesture } from "@/services/pixi/nodeConnectionGesture";
import { createPendingDragGesture } from "@/services/pixi/pendingDragGesture";
import type { LatestValue, PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";
import type { Node } from "@/types/node";

export function resolveVisibleOrderedIds(
  nodes: readonly Node[],
  visibleNodeIds: ReadonlySet<number> | undefined,
): readonly number[] {
  if (visibleNodeIds === undefined) return nodes.map((node) => node.id);
  return nodes.filter((node) => visibleNodeIds.has(node.id)).map((node) => node.id);
}

type ShiftNodePendingGestureOptions = {
  nodeId: number;
  startSample: PointerSample;
  nodesRef: LatestValue<readonly Node[]>;
  visibleNodeIdsRef?: LatestValue<ReadonlySet<number>>;
  onSelectNodeRef: LatestValue<(id: number | null) => void>;
  onSelectNodeRangeRef?: LatestValue<(targetId: number, visibleOrdered: readonly number[]) => void>;
  onConnectNodesRef: LatestValue<(parentId: number, childId: number) => void>;
  onConnectionTargetChangeRef: LatestValue<(id: number | null) => void>;
  dragThreshold: number;
};

/** Shift+ノード: しきい値超で接続、未 activated の終端で範囲選択 */
export function createShiftNodePendingGesture({
  nodeId,
  startSample,
  nodesRef,
  visibleNodeIdsRef,
  onSelectNodeRef,
  onSelectNodeRangeRef,
  onConnectNodesRef,
  onConnectionTargetChangeRef,
  dragThreshold,
}: ShiftNodePendingGestureOptions): PointerGesture | null {
  return createPendingDragGesture({
    nodeId,
    startSample,
    dragThreshold,
    onActivate: () => {
      onSelectNodeRef.current(nodeId);
      return createNodeConnectionGesture({
        sourceNodeId: nodeId,
        nodesRef,
        visibleNodeIdsRef,
        onConnectNodesRef,
        onConnectionTargetChangeRef,
      });
    },
    onEndWithoutDrag: () => {
      onSelectNodeRangeRef?.current(
        nodeId,
        resolveVisibleOrderedIds(nodesRef.current, visibleNodeIdsRef?.current),
      );
    },
  });
}
