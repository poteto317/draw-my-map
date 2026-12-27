import type { MapHistoryGroupLease } from "@/domain/history/mapHistory";
import type { SiblingReorderPreview } from "@/domain/map/siblingReorderDropSlot";
import type { SiblingReorderRequest } from "@/domain/nodes/nodeSiblingOrder";
import { createNodeMoveGesture, type LayoutSnapGesturePrefs } from "@/services/pixi/nodeMoveGesture";
import type { LatestValue, PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";
import { resolveAutoNodeDragKind } from "@/services/pixi/resolveAutoNodeDragKind";
import { createShiftNodePendingGesture } from "@/services/pixi/shiftNodePendingGesture";
import { createSiblingReorderGesture } from "@/services/pixi/siblingReorderGesture";
import { createToggleNodePendingGesture } from "@/services/pixi/toggleNodePendingGesture";
import {
  createTouchLongPressGesture,
  type TouchLongPressContextRequest,
} from "@/services/pixi/touchLongPressGesture";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";

export type ModifierKeys = {
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
};

export type NodeGestureInputs = {
  nodesRef: LatestValue<readonly Node[]>;
  visibleNodeIdsRef?: LatestValue<ReadonlySet<number>>;
  onSelectNodeRef: LatestValue<(id: number | null) => void>;
  onToggleNodeSelectionRef?: LatestValue<(id: number) => void>;
  onSelectNodeRangeRef?: LatestValue<(targetId: number, visibleOrdered: readonly number[]) => void>;
  onMoveNodeRef: LatestValue<(id: number, x: number, y: number) => void>;
  onBeginNodeMoveRef: LatestValue<() => MapHistoryGroupLease>;
  /** auto+ピン座標ドラッグ。current 未定義ならピンは無操作（並べ替えへ落とさない） */
  onMovePinnedNodeRef?: LatestValue<((id: number, x: number, y: number) => void) | undefined>;
  /** ピンドラッグ終了時の再配置（履歴 finish 前）。未定義ならピンは無操作 */
  onFinalizePinnedNodeMoveRef?: LatestValue<(() => boolean) | undefined>;
  layoutSnapPrefsRef?: LatestValue<LayoutSnapGesturePrefs>;
  onConnectNodesRef: LatestValue<(parentId: number, childId: number) => void>;
  onConnectionTargetChangeRef: LatestValue<(id: number | null) => void>;
  layoutModeRef: LatestValue<NodeLayoutMode>;
  onReorderSiblingRef: LatestValue<(nodeId: number, request: SiblingReorderRequest) => void>;
  onSiblingReorderPreviewChangeRef: LatestValue<(preview: SiblingReorderPreview | null) => void>;
  onLongPressContextMenuRef?: LatestValue<(request: TouchLongPressContextRequest) => void>;
};

type NodeGestureFactoryOptions = NodeGestureInputs & {
  dragThreshold: number;
  isToggleModifier: (modifiers: ModifierKeys) => boolean;
  structureEditEnabled: () => boolean;
  shouldAbortLongPressRef: LatestValue<() => boolean>;
  currentLeaseGesture: () => PointerGesture | null;
};

/** 修飾キー・ポインターの種類・配置のモードから、ノードで始めるジェスチャーを選ぶ */
export function createNodeGestureFactory({
  nodesRef,
  visibleNodeIdsRef,
  onSelectNodeRef,
  onToggleNodeSelectionRef,
  onSelectNodeRangeRef,
  onMoveNodeRef,
  onBeginNodeMoveRef,
  onMovePinnedNodeRef,
  onFinalizePinnedNodeMoveRef,
  layoutSnapPrefsRef,
  onConnectNodesRef,
  onConnectionTargetChangeRef,
  layoutModeRef,
  onReorderSiblingRef,
  onSiblingReorderPreviewChangeRef,
  onLongPressContextMenuRef,
  dragThreshold,
  isToggleModifier,
  structureEditEnabled,
  shouldAbortLongPressRef,
  currentLeaseGesture,
}: NodeGestureFactoryOptions) {
  // 省略時は全件が見えている扱い（resolveEffectiveVisibleNodeIds と同じ意味）
  const siblingReorderVisibleNodeIdsRef: LatestValue<ReadonlySet<number>> = visibleNodeIdsRef ?? {
    get current() {
      return new Set(nodesRef.current.map((node) => node.id));
    },
  };
  // Escape / isSiblingReorderActive 用。lease に載っているジェスチャー
  // （プレーンなら並べ替え本体、トグル経由なら外側 pending wrapper）。
  // タッチの長押しから始めた並べ替えでは、記録するのは並べ替え本体で、lease に載るのは長押しの外側なので一致しない
  let siblingReorderLeaseGesture: PointerGesture | null = null;

  const markSiblingReorderActive = (leaseGesture: PointerGesture | null) => {
    siblingReorderLeaseGesture = leaseGesture;
  };

  const createPlainNodeGesture = (
    nodeId: number,
    sample: PointerSample,
    options?: {
      dragThreshold?: number;
      /** 並べ替え時の Escape 判定対象。省略時は並べ替え本体、トグル経由は現在の lease */
      siblingReorderLease?: "self" | "currentLease";
    },
  ): PointerGesture | null => {
    if (!structureEditEnabled()) return null;
    const threshold = options?.dragThreshold ?? dragThreshold;
    if (layoutModeRef.current === "auto") {
      const target = nodesRef.current.find((node) => node.id === nodeId);
      const hasPinnedMoveCallbacks = onMovePinnedNodeRef?.current !== undefined
        && onFinalizePinnedNodeMoveRef?.current !== undefined;
      const dragKind = resolveAutoNodeDragKind(target, hasPinnedMoveCallbacks);

      if (dragKind.kind === "noop") {
        markSiblingReorderActive(null);
        return null;
      }

      if (dragKind.kind === "pinned-move") {
        markSiblingReorderActive(null);
        // ジェスチャ中にコールバックが外れても throw しない
        const onMovePinnedNodeLiveRef: LatestValue<(id: number, x: number, y: number) => void> = {
          get current() {
            return (id: number, x: number, y: number) => {
              onMovePinnedNodeRef?.current?.(id, x, y);
            };
          },
        };
        const onFinalizePinnedLiveRef: LatestValue<() => boolean> = {
          get current() {
            return () => onFinalizePinnedNodeMoveRef?.current?.() ?? false;
          },
        };
        return createNodeMoveGesture({
          nodeId,
          startSample: sample,
          nodesRef,
          onMoveNodeRef: onMovePinnedNodeLiveRef,
          onBeginNodeMoveRef,
          onBeforeFinishRef: onFinalizePinnedLiveRef,
          layoutSnapPrefsRef,
          dragThreshold: threshold,
        });
      }

      const reorder = createSiblingReorderGesture({
        nodeId,
        startSample: sample,
        nodesRef,
        visibleNodeIdsRef: siblingReorderVisibleNodeIdsRef,
        layoutModeRef,
        onReorderSiblingRef,
        onSiblingReorderPreviewChangeRef,
        dragThreshold: threshold,
      });
      if (reorder === null) {
        markSiblingReorderActive(null);
      } else if (options?.siblingReorderLease === "currentLease") {
        // トグル pending の外側が lease に載るため、現在の lease.gesture を判定基準にする
        markSiblingReorderActive(currentLeaseGesture());
      } else {
        markSiblingReorderActive(reorder);
      }
      return reorder;
    }
    return createNodeMoveGesture({
      nodeId,
      startSample: sample,
      nodesRef,
      onMoveNodeRef,
      onBeginNodeMoveRef,
      layoutSnapPrefsRef,
      dragThreshold: threshold,
    });
  };

  const createNodeGesture = (
    nodeId: number,
    sample: PointerSample,
    modifiers: ModifierKeys,
  ): PointerGesture | null => {
    if (!structureEditEnabled() && (modifiers.shiftKey || isToggleModifier(modifiers))) {
      return null;
    }
    if (modifiers.shiftKey) {
      return createShiftNodePendingGesture({
        nodeId,
        startSample: sample,
        nodesRef,
        visibleNodeIdsRef,
        onSelectNodeRef,
        onSelectNodeRangeRef,
        onConnectNodesRef,
        onConnectionTargetChangeRef,
        dragThreshold,
      });
    }
    if (isToggleModifier(modifiers)) {
      return createToggleNodePendingGesture({
        nodeId,
        startSample: sample,
        onToggleNodeSelectionRef,
        createActivatedDragGesture: () => createPlainNodeGesture(nodeId, sample, {
          dragThreshold: 0,
          siblingReorderLease: "currentLease",
        }),
        dragThreshold,
      });
    }
    return createPlainNodeGesture(nodeId, sample);
  };

  const createTouchNodeGesture = (
    nodeId: number,
    sample: PointerSample,
    modifiers: ModifierKeys,
  ): PointerGesture | null => {
    if (modifiers.shiftKey || isToggleModifier(modifiers)) {
      return createNodeGesture(nodeId, sample, modifiers);
    }
    if (onLongPressContextMenuRef?.current === undefined) {
      return createPlainNodeGesture(nodeId, sample);
    }
    return createTouchLongPressGesture({
      nodeId,
      startSample: sample,
      onLongPressContextMenuRef: onLongPressContextMenuRef as LatestValue<
        (request: TouchLongPressContextRequest) => void
      >,
      createActivatedDragGesture: () => createPlainNodeGesture(nodeId, sample),
      dragThreshold,
      shouldAbortLongPressRef,
      schedule: setTimeout,
      clearScheduled: clearTimeout,
    });
  };

  return {
    createNodeGesture,
    createTouchNodeGesture,
    siblingReorderLeaseGesture: () => siblingReorderLeaseGesture,
  };
}
