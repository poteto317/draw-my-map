import { TOUCH_LONG_PRESS_CONTEXT_MS } from "@/domain/map/touchTabletConstants";
import { createPendingDragGesture } from "@/services/pixi/pendingDragGesture";
import type { LatestValue, PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";

export type TouchLongPressContextRequest = {
  nodeId: number;
  client: { x: number; y: number };
};

type TouchLongPressGestureOptions = {
  nodeId: number;
  startSample: PointerSample;
  onLongPressContextMenuRef: LatestValue<(request: TouchLongPressContextRequest) => void>;
  createActivatedDragGesture: () => PointerGesture | null;
  dragThreshold: number;
  longPressMs?: number;
  shouldAbortLongPressRef: LatestValue<() => boolean>;
  schedule: typeof setTimeout;
  clearScheduled: typeof clearTimeout;
};

export function createTouchLongPressGesture({
  nodeId,
  startSample,
  onLongPressContextMenuRef,
  createActivatedDragGesture,
  dragThreshold,
  longPressMs = TOUCH_LONG_PRESS_CONTEXT_MS,
  shouldAbortLongPressRef,
  schedule,
  clearScheduled,
}: TouchLongPressGestureOptions): PointerGesture | null {
  if (startSample.pointerType !== "touch") return null;

  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const clearLongPressTimer = () => {
    if (longPressTimer === null) return;
    clearScheduled(longPressTimer);
    longPressTimer = null;
  };

  const pending = createPendingDragGesture({
    nodeId,
    startSample,
    dragThreshold,
    onActivate: () => {
      clearLongPressTimer();
      return createActivatedDragGesture();
    },
    onEndWithoutDrag: () => {},
  });
  if (pending === null) return null;

  const tryFireLongPress = () => {
    // しきい値を超えたとき・終わったときは必ず解除するので、登録中なら保留が続いている
    if (longPressTimer === null || shouldAbortLongPressRef.current()) return;
    clearLongPressTimer();
    // メニューの callback から再入しても動かないよう、開く前に終わった状態にする
    pending.cancel();
    onLongPressContextMenuRef.current({
      nodeId,
      client: { ...startSample.screen },
    });
  };

  longPressTimer = schedule(tryFireLongPress, longPressMs);

  return {
    ...pending,
    end(sample) {
      clearLongPressTimer();
      pending.end(sample);
    },
    cancel() {
      clearLongPressTimer();
      pending.cancel();
    },
  };
}
