import { createPendingDragGesture } from "@/services/pixi/pendingDragGesture";
import type { LatestValue, PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";

type ToggleNodePendingGestureOptions = {
  nodeId: number;
  startSample: PointerSample;
  onToggleNodeSelectionRef?: LatestValue<(id: number) => void>;
  /** しきい値を超えたときに、移動か並べ替えのジェスチャーを作る */
  createActivatedDragGesture: () => PointerGesture | null;
  dragThreshold: number;
};

/** Meta/Ctrl+ノード: しきい値超で移動／並べ替え、未 activated の終端で選択トグル */
export function createToggleNodePendingGesture({
  nodeId,
  startSample,
  onToggleNodeSelectionRef,
  createActivatedDragGesture,
  dragThreshold,
}: ToggleNodePendingGestureOptions): PointerGesture | null {
  return createPendingDragGesture({
    nodeId,
    startSample,
    dragThreshold,
    onActivate: createActivatedDragGesture,
    onEndWithoutDrag: () => {
      onToggleNodeSelectionRef?.current(nodeId);
    },
  });
}
