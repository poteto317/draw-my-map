import type { Viewport } from "@/domain/map/mapViewport";
import { createCanvasPanGesture } from "@/services/pixi/canvasPanGesture";
import {
  createMarqueeSelectGesture,
  type MarqueeRect,
  type MarqueeSelectionMode,
} from "@/services/pixi/marqueeSelectGesture";
import {
  createNodeGestureFactory,
  type ModifierKeys,
  type NodeGestureInputs,
} from "@/services/pixi/nodeGestureFactory";
import { createNodeResizeGesture } from "@/services/pixi/nodeResizeGesture";
import type { LatestValue, PointerSample } from "@/services/pixi/pointerGesture";
import { createPointerGestureSession } from "@/services/pixi/pointerGestureSession";
import {
  hasFinitePointerCoordinates,
  toPointerSample,
} from "@/services/pixi/pointerSample";
import { canStartTouchLongPressContext } from "@/services/pixi/touchTabletLongPressPolicy";
import { createTouchGestureCoordinator } from "@/services/pixi/touchGestureCoordinator";
import { wrapBackgroundGesture } from "@/services/pixi/wrapBackgroundGesture";
import type { ResizeHandle } from "@/domain/nodes/nodeResize";
import { isApplePlatform as detectApplePlatform } from "@/domain/platform/isApplePlatform";
import type { Node } from "@/types/node";
import type { Container, FederatedPointerEvent } from "pixi.js";

type NodeRect = Pick<Node, "x" | "y" | "width" | "height">;

type StageInteractionOptions = NodeGestureInputs & {
  viewportRef: LatestValue<Viewport>;
  onClearSelectionRef?: LatestValue<() => void>;
  onSetSelectionFromMarqueeRef?: LatestValue<(args: {
    mode: MarqueeSelectionMode;
    ids: readonly number[];
  }) => void>;
  onMarqueeRectChangeRef?: LatestValue<(rect: MarqueeRect | null) => void>;
  /** 未定義ならリサイズ開始不可 */
  onBeginNodeResizeRef?: LatestValue<(id: number) => void>;
  onPreviewNodeResizeRef?: LatestValue<(id: number, next: NodeRect) => void>;
  onCommitNodeResizeRef?: LatestValue<(id: number, next: NodeRect) => boolean>;
  onCancelNodeResizeRef?: LatestValue<() => void>;
  onViewportChangeRef: LatestValue<(viewport: Viewport) => void>;
  shouldIgnorePointerDownRef?: LatestValue<() => boolean>;
  structureEditEnabledRef?: LatestValue<boolean>;
  isApplePlatformRef?: LatestValue<() => boolean>;
  dragThreshold?: number;
};

export type { TouchLongPressContextRequest } from "@/services/pixi/touchLongPressGesture";

type InteractiveStage = Pick<Container, "on" | "off">;

type StageBinding = {
  stage: InteractiveStage;
};

const noopMarqueeRectChange: LatestValue<(rect: MarqueeRect | null) => void> = {
  current: () => {},
};
const noopSetSelectionFromMarquee: LatestValue<(args: {
  mode: MarqueeSelectionMode;
  ids: readonly number[];
}) => void> = {
  current: () => {},
};

export function createStageInteractions({
  viewportRef,
  onClearSelectionRef,
  onSetSelectionFromMarqueeRef = noopSetSelectionFromMarquee,
  onMarqueeRectChangeRef = noopMarqueeRectChange,
  onBeginNodeResizeRef,
  onPreviewNodeResizeRef,
  onCommitNodeResizeRef,
  onCancelNodeResizeRef,
  onViewportChangeRef,
  shouldIgnorePointerDownRef,
  structureEditEnabledRef,
  isApplePlatformRef,
  dragThreshold = 4,
  ...nodeGestureInputs
}: StageInteractionOptions) {
  const { nodesRef, visibleNodeIdsRef, onSelectNodeRef } = nodeGestureInputs;
  let activeBinding: StageBinding | null = null;
  const pointerGestures = createPointerGestureSession();

  const isApple = () => (isApplePlatformRef?.current ?? detectApplePlatform)();

  const isToggleModifier = (modifiers: ModifierKeys) =>
    isApple() ? modifiers.metaKey : modifiers.ctrlKey;

  const structureEditEnabled = () => structureEditEnabledRef?.current !== false;

  const clearSelection = () => {
    onClearSelectionRef?.current();
  };

  const activeTouchPointerIds = new Set<number>();

  const trackTouchPointerDown = (sample: PointerSample) => {
    if (sample.pointerType === "touch") activeTouchPointerIds.add(sample.pointerId);
  };

  const trackTouchPointerUp = (sample: PointerSample) => {
    if (sample.pointerType === "touch") activeTouchPointerIds.delete(sample.pointerId);
  };

  const shouldAbortLongPressRef: LatestValue<() => boolean> = {
    get current() {
      return () => !canStartTouchLongPressContext(touchGestures, activeTouchPointerIds.size)
        || (shouldIgnorePointerDownRef?.current?.() ?? false);
    },
  };

  const nodeGestures = createNodeGestureFactory({
    ...nodeGestureInputs,
    dragThreshold,
    isToggleModifier,
    structureEditEnabled,
    shouldAbortLongPressRef,
    currentLeaseGesture: () => pointerGestures.current()?.gesture ?? null,
  });

  const touchGestures = createTouchGestureCoordinator({
    viewportRef,
    onViewportChangeRef,
    onBeforePinch: () => {
      const bindingBeforeCancel = activeBinding;
      if (bindingBeforeCancel === null) return false;
      pointerGestures.cancel();
      return activeBinding === bindingBeforeCancel && !pointerGestures.hasActive();
    },
  });

  const cancelAllInteractions = () => {
    touchGestures.cancel();
    pointerGestures.cancel();
  };

  const hasActiveGesture = () => pointerGestures.hasActive() || touchGestures.hasActivePinch();

  const isSiblingReorderActive = () => {
    const lease = pointerGestures.current();
    return lease !== null && lease.gesture === nodeGestures.siblingReorderLeaseGesture();
  };

  const isNodeInteractive = (nodeId: number) =>
    nodesRef.current.some((node) => node.id === nodeId)
    && (visibleNodeIdsRef === undefined || visibleNodeIdsRef.current.has(nodeId));

  /**
   * 新しいジェスチャーを始めてよければ、進行中のものを取り消してその座標を返す。
   * null を返すときも、タッチの記録と進行中のジェスチャーの取り消しは済んでいることがある
   */
  const acceptNodePointerDown = (
    bindingAtEntry: StageBinding,
    nodeId: number,
    event: FederatedPointerEvent,
  ): PointerSample | null => {
    if (
      activeBinding !== bindingAtEntry
      || !event.composedPath().some((target: unknown) => target === bindingAtEntry.stage)
    ) {
      return null;
    }

    const sample = toPointerSample(event, viewportRef.current);
    if (!hasFinitePointerCoordinates(sample)) return null;
    trackTouchPointerDown(sample);
    if (!isNodeInteractive(nodeId)) {
      if (pointerGestures.owns(sample.pointerId)) pointerGestures.cancel();
      return null;
    }
    if (touchGestures.pointerDown(sample)) {
      pointerGestures.cancel();
      return null;
    }

    pointerGestures.cancel();
    if (hasActiveGesture() || activeBinding !== bindingAtEntry || !isNodeInteractive(nodeId)) {
      return null;
    }
    return sample;
  };

  const handleNodePointerDown = (
    bindingAtEntry: StageBinding,
    nodeId: number,
    event: FederatedPointerEvent,
  ) => {
    if (event.button !== 0 || shouldIgnorePointerDownRef?.current()) return;
    const sample = acceptNodePointerDown(bindingAtEntry, nodeId, event);
    if (sample === null) return;

    const modifiers: ModifierKeys = {
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
    };
    const gesture = sample.pointerType === "touch"
      ? nodeGestures.createTouchNodeGesture(nodeId, sample, modifiers)
      : nodeGestures.createNodeGesture(nodeId, sample, modifiers);
    if (!gesture) return;

    const nextGesture = pointerGestures.start(sample.pointerId, gesture);
    if (!nextGesture) return;

    // プレーン（非 Shift・非トグル）のみ pointerdown で単一選択。Shift/トグルは遅延。
    if (!modifiers.shiftKey && !isToggleModifier(modifiers)) {
      try {
        onSelectNodeRef.current(nodeId);
      } catch (error) {
        pointerGestures.clear(nextGesture);
        throw error;
      }
    }
  };

  const createNodePointerDownHandler = () => {
    const binding = activeBinding;

    return (nodeId: number, event: FederatedPointerEvent) => {
      if (binding === null || activeBinding !== binding) return;
      handleNodePointerDown(binding, nodeId, event);
    };
  };

  const handleResizeHandlePointerDown = (
    bindingAtEntry: StageBinding,
    nodeId: number,
    handle: ResizeHandle,
    event: FederatedPointerEvent,
  ) => {
    if (event.button !== 0 || shouldIgnorePointerDownRef?.current()) return;
    if (!structureEditEnabled()) return;
    if (
      onBeginNodeResizeRef === undefined
      || onPreviewNodeResizeRef === undefined
      || onCommitNodeResizeRef === undefined
      || onCancelNodeResizeRef === undefined
    ) {
      return;
    }
    const sample = acceptNodePointerDown(bindingAtEntry, nodeId, event);
    if (sample === null) return;

    const gesture = createNodeResizeGesture({
      nodeId,
      handle,
      startSample: sample,
      nodesRef,
      onBeginNodeResizeRef,
      onPreviewNodeResizeRef,
      onCommitNodeResizeRef,
      onCancelNodeResizeRef,
      dragThreshold,
    });
    if (!gesture) return;

    pointerGestures.start(sample.pointerId, gesture);
  };

  const createResizeHandlePointerDownHandler = () => {
    const binding = activeBinding;

    return (nodeId: number, handle: ResizeHandle, event: FederatedPointerEvent) => {
      if (binding === null || activeBinding !== binding) return;
      handleResizeHandlePointerDown(binding, nodeId, handle, event);
    };
  };

  const handlePointerMove = (event: FederatedPointerEvent) => {
    const sample = toPointerSample(event, viewportRef.current);
    if (!hasFinitePointerCoordinates(sample)) return;
    if (touchGestures.pointerMove(sample)) return;
    pointerGestures.move(sample);
  };

  const bind = (stage: InteractiveStage) => {
    if (activeBinding !== null) {
      throw new Error("Stage interactions are already bound");
    }
    const binding = { stage };
    activeBinding = binding;

    const handleStagePointerDown = (event: FederatedPointerEvent) => {
      if (activeBinding !== binding || event.target !== stage || event.button !== 0) return;
      if (shouldIgnorePointerDownRef?.current()) return;

      const sample = toPointerSample(event, viewportRef.current);
      if (!hasFinitePointerCoordinates(sample)) return;
      trackTouchPointerDown(sample);
      if (touchGestures.pointerDown(sample)) return;

      const gestureAtEntry = pointerGestures.current();
      if (gestureAtEntry !== null && event.pointerId !== gestureAtEntry.pointerId) return;
      // 背景 pointerdown では clear しない（未 activated 終端で clear）
      if (
        gestureAtEntry !== null
        && pointerGestures.current() === gestureAtEntry
        && activeBinding === binding
        && event.pointerId === gestureAtEntry.pointerId
      ) {
        pointerGestures.cancel();
      }
      if (activeBinding !== binding || hasActiveGesture()) return;

      const modifiers: ModifierKeys = {
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
      };
      const innerGesture = modifiers.altKey
        ? createMarqueeSelectGesture({
          startSample: sample,
          nodesRef,
          visibleNodeIdsRef,
          onMarqueeRectChangeRef,
          onSetSelectionFromMarqueeRef,
          mode: isToggleModifier(modifiers) ? "add" : "replace",
          dragThreshold,
        })
        : createCanvasPanGesture({
          startSample: sample,
          startViewport: viewportRef.current,
          onViewportChangeRef,
          dragThreshold,
        });
      if (!innerGesture) return;
      const gesture = wrapBackgroundGesture(innerGesture, clearSelection);
      pointerGestures.start(sample.pointerId, gesture);
    };
    const handlePointerUp = (event: FederatedPointerEvent) => {
      if (activeBinding !== binding) return;
      const sample = toPointerSample(event, viewportRef.current);
      trackTouchPointerUp(sample);
      touchGestures.pointerUp(sample);
      pointerGestures.end(sample);
    };
    const handlePointerAbort = (event: FederatedPointerEvent) => {
      if (activeBinding !== binding) return;
      const sample = toPointerSample(event, viewportRef.current);
      trackTouchPointerUp(sample);
      touchGestures.pointerUp(sample);
      if (pointerGestures.owns(event.pointerId)) pointerGestures.cancel();
    };
    const handleStagePointerMove = (event: FederatedPointerEvent) => {
      if (activeBinding === binding) handlePointerMove(event);
    };

    stage.on("pointerdown", handleStagePointerDown);
    stage.on("pointermove", handleStagePointerMove);
    stage.on("pointerup", handlePointerUp);
    stage.on("pointerupoutside", handlePointerAbort);
    stage.on("pointercancel", handlePointerAbort);

    let cleanedUp = false;
    return () => {
      if (cleanedUp) return;
      cleanedUp = true;
      const ownsBinding = activeBinding === binding;
      if (ownsBinding) activeBinding = null;

      let firstError: unknown;
      let hasError = false;
      const attemptCleanup = (cleanup: () => void) => {
        try {
          cleanup();
        } catch (error) {
          if (!hasError) {
            firstError = error;
            hasError = true;
          }
        }
      };

      if (ownsBinding) attemptCleanup(touchGestures.reset);
      attemptCleanup(() => { stage.off("pointerdown", handleStagePointerDown); });
      attemptCleanup(() => { stage.off("pointermove", handleStagePointerMove); });
      attemptCleanup(() => { stage.off("pointerup", handlePointerUp); });
      attemptCleanup(() => { stage.off("pointerupoutside", handlePointerAbort); });
      attemptCleanup(() => { stage.off("pointercancel", handlePointerAbort); });
      if (ownsBinding) {
        attemptCleanup(pointerGestures.cancel);
      }
      if (hasError) throw firstError;
    };
  };

  return {
    bind,
    createNodePointerDownHandler,
    createResizeHandlePointerDownHandler,
    cancelActiveGesture: cancelAllInteractions,
    hasActiveGesture,
    isSiblingReorderActive,
    activeNodeIds: () => pointerGestures.current()?.gesture.activeNodeIds?.() ?? [],
  };
}
