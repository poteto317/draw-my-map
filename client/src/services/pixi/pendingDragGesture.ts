import { createDragActivation } from "@/services/pixi/dragActivation";
import type { PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";
import { hasFinitePointerCoordinates } from "@/services/pixi/pointerSample";

type PendingDragGestureOptions = {
  nodeId: number;
  startSample: PointerSample;
  dragThreshold: number;
  /** null を返す間は、しきい値を判定し直さずに move のたびに呼び直す */
  onActivate: () => PointerGesture | null;
  /** しきい値を超えていても、内側のジェスチャーが無ければ呼ぶ */
  onEndWithoutDrag: () => void;
};

/** しきい値を超えるまで保留し、超えたら内側のジェスチャーへ任せる */
export function createPendingDragGesture({
  nodeId,
  startSample,
  dragThreshold,
  onActivate,
  onEndWithoutDrag,
}: PendingDragGestureOptions): PointerGesture | null {
  if (!hasFinitePointerCoordinates(startSample)) return null;
  const dragActivation = createDragActivation(startSample.screen, dragThreshold);
  let activated = false;
  let dragGesture: PointerGesture | null = null;
  let finished = false;

  return {
    move(sample) {
      if (finished) return;
      if (dragGesture) {
        dragGesture.move(sample);
        return;
      }
      if (!hasFinitePointerCoordinates(sample)) return;
      if (!dragActivation.update(sample.screen)) return;
      activated = true;
      dragGesture = onActivate();
      dragGesture?.move(sample);
    },
    end(sample) {
      if (finished) return;
      finished = true;
      if (dragGesture) {
        dragGesture.end(sample);
        return;
      }
      onEndWithoutDrag();
    },
    cancel() {
      if (finished) return;
      finished = true;
      dragGesture?.cancel();
    },
    isActivated: () => activated,
    activeNodeIds: () => dragGesture?.activeNodeIds?.() ?? [nodeId],
  };
}
