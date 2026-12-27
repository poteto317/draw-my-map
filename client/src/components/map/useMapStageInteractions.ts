import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Viewport } from "@/domain/map/mapViewport";
import type { MarqueeRect, MarqueeSelectionMode } from "@/services/pixi/marqueeSelectGesture";
import { createStageInteractions } from "@/services/pixi/stageInteractions";
import type { TouchLongPressContextRequest } from "@/services/pixi/touchLongPressGesture";
import type { LatestValue } from "@/services/pixi/pointerGesture";
import type { PixiRuntime } from "@/services/pixi/pixiTypes";
import type { SiblingReorderPreview } from "@/domain/map/siblingReorderDropSlot";
import { useLatestRef } from "@/hooks/useLatestRef";
import { useStageInteractionValues } from "@/components/map/useStageInteractionValues";
import type { MapHistoryGroupLease } from "@/domain/history/mapHistory";
import type { SiblingReorderRequest } from "@/domain/nodes/nodeSiblingOrder";
import type { Node } from "@/types/node";
import type { LayoutSnapGesturePrefs } from "@/services/pixi/nodeMoveGesture";
import type { NodeLayoutMode } from "@/types/nodeLayout";

type NodeRect = Pick<Node, "x" | "y" | "width" | "height">;

type UseMapStageInteractionsOptions = {
  runtime: PixiRuntime | null;
  nodes: readonly Node[];
  visibleNodeIds?: ReadonlySet<number>;
  viewportRef: LatestValue<Viewport>;
  onViewportChange: (viewport: Viewport) => void;
  onSelectNode: (id: number | null) => void;
  onToggleNodeSelection?: (id: number) => void;
  onSelectNodeRange?: (targetId: number, visibleNodeIdsOrdered: readonly number[]) => void;
  onSetSelectionFromMarquee?: (args: {
    mode: MarqueeSelectionMode;
    ids: readonly number[];
  }) => void;
  onClearSelection?: () => void;
  onMoveNode: (id: number, x: number, y: number) => void;
  onBeginNodeMove: () => MapHistoryGroupLease;
  onMovePinnedNode?: (id: number, x: number, y: number) => void;
  onFinalizePinnedNodeMove?: () => boolean;
  onBeginNodeResize?: (id: number) => void;
  onPreviewNodeResize?: (id: number, next: NodeRect) => void;
  onCommitNodeResize?: (id: number, next: NodeRect) => boolean;
  onCancelNodeResize?: () => void;
  onConnectNodes: (parentId: number, childId: number) => void;
  layoutMode: NodeLayoutMode;
  onReorderSibling: (nodeId: number, request: SiblingReorderRequest) => void;
  layoutSnapPrefs?: LayoutSnapGesturePrefs;
  shouldIgnorePointerDown?: () => boolean;
  /** false のときノード移動・並べ替え・接続・リサイズドラッグを始めない（パンは別経路で有効） */
  structureEditEnabled?: boolean;
  onLongPressContextMenu?: (request: TouchLongPressContextRequest) => void;
};

export type { TouchLongPressContextRequest };

function bindPixiStage(
  runtime: PixiRuntime,
  bind: ReturnType<typeof createStageInteractions>["bind"],
) {
  // Pixi の stage は React の不変 props ではなく、命令的に設定する描画ホスト
  const stage = runtime.app.stage;
  stage.eventMode = "static";
  stage.hitArea = runtime.app.screen;
  return bind(stage);
}

export function useMapStageInteractions({
  runtime,
  nodes,
  visibleNodeIds,
  viewportRef,
  onViewportChange,
  onSelectNode,
  onToggleNodeSelection = () => {},
  onSelectNodeRange = () => {},
  onSetSelectionFromMarquee = () => {},
  onClearSelection,
  onMoveNode,
  onBeginNodeMove,
  onMovePinnedNode,
  onFinalizePinnedNodeMove,
  onBeginNodeResize,
  onPreviewNodeResize,
  onCommitNodeResize,
  onCancelNodeResize,
  onConnectNodes,
  layoutMode,
  onReorderSibling,
  layoutSnapPrefs,
  shouldIgnorePointerDown = () => false,
  structureEditEnabled = true,
  onLongPressContextMenu,
}: UseMapStageInteractionsOptions) {
  const shouldIgnorePointerDownRef = useLatestRef(shouldIgnorePointerDown);
  const onLongPressContextMenuLiveRef = useLatestRef(onLongPressContextMenu);
  const structureEditEnabledRef = useLatestRef(structureEditEnabled);
  const onToggleNodeSelectionRef = useLatestRef(onToggleNodeSelection);
  const onSelectNodeRangeRef = useLatestRef(onSelectNodeRange);
  const onSetSelectionFromMarqueeRef = useLatestRef(onSetSelectionFromMarquee);
  const resolvedOnClearSelection = onClearSelection ?? (() => onSelectNode(null));
  const onClearSelectionRef = useLatestRef(resolvedOnClearSelection);
  const [connectionTargetNodeId, setConnectionTargetNodeId] = useState<number | null>(null);
  const onConnectionTargetChangeRef = useRef(setConnectionTargetNodeId);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const onMarqueeRectChangeRef = useRef(setMarqueeRect);
  const [siblingReorderPreview, setSiblingReorderPreview] = useState<SiblingReorderPreview | null>(null);
  const onSiblingReorderPreviewChangeRef = useRef(setSiblingReorderPreview);
  const resizeHandlersWired = onBeginNodeResize !== undefined
    && onPreviewNodeResize !== undefined
    && onCommitNodeResize !== undefined
    && onCancelNodeResize !== undefined;
  const {
    nodesRef,
    visibleNodeIdsRef,
    onSelectNodeRef,
    onMoveNodeRef,
    onBeginNodeMoveRef,
    onMovePinnedNodeRef,
    onFinalizePinnedNodeMoveRef,
    onBeginNodeResizeRef,
    onPreviewNodeResizeRef,
    onCommitNodeResizeRef,
    onCancelNodeResizeRef,
    onConnectNodesRef,
    onViewportChangeRef,
    layoutModeRef,
    onReorderSiblingRef,
    layoutSnapPrefsRef,
  } = useStageInteractionValues({
    nodes,
    visibleNodeIds,
    onViewportChange,
    onSelectNode,
    onMoveNode,
    onBeginNodeMove,
    onMovePinnedNode,
    onFinalizePinnedNodeMove,
    onBeginNodeResize,
    onPreviewNodeResize,
    onCommitNodeResize,
    onCancelNodeResize,
    onConnectNodes,
    layoutMode,
    onReorderSibling,
    layoutSnapPrefs,
  });

  // ジェスチャー本体は一度だけ作る。渡す refs は保持するだけで、.current の読み取りはイベント／effect 側。
  // eslint-disable-next-line react-hooks/refs -- create 時は LatestValue を保持するだけ。.current はイベント／effect で読む
  const [interactions] = useState(() =>
    createStageInteractions({
      nodesRef,
      visibleNodeIdsRef,
      viewportRef,
      onSelectNodeRef,
      onToggleNodeSelectionRef,
      onSelectNodeRangeRef,
      onClearSelectionRef,
      onSetSelectionFromMarqueeRef,
      onMarqueeRectChangeRef,
      onMoveNodeRef,
      onBeginNodeMoveRef,
      onMovePinnedNodeRef,
      onFinalizePinnedNodeMoveRef,
      ...(resizeHandlersWired
        ? {
          onBeginNodeResizeRef: onBeginNodeResizeRef as LatestValue<(id: number) => void>,
          onPreviewNodeResizeRef: onPreviewNodeResizeRef as LatestValue<(id: number, next: NodeRect) => void>,
          onCommitNodeResizeRef: onCommitNodeResizeRef as LatestValue<(id: number, next: NodeRect) => boolean>,
          onCancelNodeResizeRef: onCancelNodeResizeRef as LatestValue<() => void>,
        }
        : {}),
      layoutSnapPrefsRef,
      onConnectNodesRef,
      onConnectionTargetChangeRef,
      onViewportChangeRef,
      layoutModeRef,
      onReorderSiblingRef,
      onSiblingReorderPreviewChangeRef,
      shouldIgnorePointerDownRef,
      structureEditEnabledRef,
      ...(onLongPressContextMenu !== undefined
        ? {
          onLongPressContextMenuRef: {
            get current() {
              return onLongPressContextMenuLiveRef.current!;
            },
          } satisfies LatestValue<(request: TouchLongPressContextRequest) => void>,
        }
        : {}),
    }),
  );

  useLayoutEffect(() => {
    if (interactions.activeNodeIds().some((nodeId) => !visibleNodeIdsRef.current.has(nodeId))) {
      interactions.cancelActiveGesture();
    }
  }, [interactions, nodes, visibleNodeIds, visibleNodeIdsRef]);

  useEffect(() => {
    if (!runtime) return;
    return bindPixiStage(runtime, interactions.bind);
  }, [runtime, interactions]);

  return {
    connectionTargetNodeId,
    marqueeRect,
    siblingReorderPreview,
    createNodePointerDownHandler: interactions.createNodePointerDownHandler,
    createResizeHandlePointerDownHandler: interactions.createResizeHandlePointerDownHandler,
    cancelActiveGesture: interactions.cancelActiveGesture,
    hasActiveGesture: interactions.hasActiveGesture,
    isSiblingReorderActive: interactions.isSiblingReorderActive,
  };
}
