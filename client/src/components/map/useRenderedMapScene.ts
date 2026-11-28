"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  type ScreenSize,
  type Viewport,
} from "@/components/map/mapViewport";
import { applyViewportTransform } from "@/components/map/pixi/applyViewportTransform";
import {
  renderMapScene,
  type RenderedMapScene,
  type RenderMapSceneOptions,
} from "@/components/map/pixi/renderMapScene";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";
import { useMapPresenceRenderOptions } from "@/components/map/useMapPresenceRenderOptions";
import { useLatestRef } from "@/hooks/useLatestRef";
import { useViewportCulledRenderNodes } from "@/hooks/useViewportCulledRenderNodes";
import type { PresenceVisibilityInput } from "@/domain/nodes/mapPresenceVisibility";

export type UseRenderedMapSceneOptions = {
  runtime: PixiRuntime | null;
  options: Omit<
    RenderMapSceneOptions,
    | "viewport"
    | "onNodePointerDown"
    | "onResizeHandlePointerDown"
    | "presenceNodeIds"
    | "presenceEdgeChildIds"
    | "presenceNodes"
  > & {
    createNodePointerDownHandler: () => RenderMapSceneOptions["onNodePointerDown"];
    createResizeHandlePointerDownHandler?: () => NonNullable<
      RenderMapSceneOptions["onResizeHandlePointerDown"]
    >;
  };
  /** presence 算出入力（RenderMapSceneOptions には混ぜない）。省略時は非完備扱い。 */
  presenceVisibility?: PresenceVisibilityInput | null;
  viewport: Viewport;
  viewportRef: RefObject<Viewport>;
  /** 未計測時は null。必須（L-060: 省略でカリング配線漏れを隠さない） */
  screenSize: ScreenSize | null;
};

export function useRenderedMapScene({
  runtime,
  options,
  presenceVisibility = null,
  viewport,
  viewportRef,
  screenSize,
}: UseRenderedMapSceneOptions): RenderedMapScene | null {
  const {
    learnDisplay,
    taskProgress,
    commentNodeCounts,
    nodes,
    selectedNodeIds,
    editingNodeId,
    connectionTargetNodeId,
    marqueeRect = null,
    siblingReorderSourceNodeId,
    siblingReorderIndicator,
    createNodePointerDownHandler,
    createResizeHandlePointerDownHandler,
    resizeHandlesEnabled = false,
    visibleNodeIds,
    highlightNodeIds,
    pinnedNodeIds,
    illustrationTextures,
    relations,
    selectedRelationId = null,
    onRelationPointerDown,
    groups,
    selectedGroupId = null,
    onGroupPointerDown,
  } = options;
  const sceneRef = useRef<RenderedMapScene | null>(null);
  const appliedViewportRef = useRef<Viewport | null>(null);
  const [scene, setScene] = useState<RenderedMapScene | null>(null);
  // 親の callback 差し替えだけで scene を再生成しない（keydown 登録と同様）
  const onRelationPointerDownRef = useLatestRef(onRelationPointerDown);
  const onGroupPointerDownRef = useLatestRef(onGroupPointerDown);

  const requiredCullNodeIds = useMemo(() => {
    const ids = new Set<number>();
    for (const id of selectedNodeIds) ids.add(id);
    if (editingNodeId !== null) ids.add(editingNodeId);
    if (connectionTargetNodeId !== null) ids.add(connectionTargetNodeId);
    if (siblingReorderSourceNodeId !== null) ids.add(siblingReorderSourceNodeId);
    // 関連線の両端・グループメンバーはカリングで落とさない（描画・ヒットに座標が必要）
    for (const relation of relations ?? []) {
      ids.add(relation.fromId);
      ids.add(relation.toId);
    }
    for (const group of groups ?? []) {
      for (const id of group.nodeIds) ids.add(id);
    }
    return ids;
  }, [
    connectionTargetNodeId,
    editingNodeId,
    selectedNodeIds,
    siblingReorderSourceNodeId,
    relations,
    groups,
  ]);

  const renderNodes = useViewportCulledRenderNodes(
    nodes,
    viewport,
    screenSize,
    requiredCullNodeIds,
  );

  const presenceOptions = useMapPresenceRenderOptions({
    nodes,
    resolutionMode: presenceVisibility?.resolutionMode,
    collapseVisibleNodeIds: presenceVisibility?.collapseVisibleNodeIds,
    focusVisibleNodeIds: presenceVisibility?.focusVisibleNodeIds,
    depthVisibleNodeIds: presenceVisibility?.depthVisibleNodeIds,
    displayVisibleNodeIds: visibleNodeIds,
    viewport,
    screenSize,
  });

  useEffect(() => {
    if (!runtime) return;

    const renderedViewport = viewportRef.current;
    const renderedScene = renderMapScene(runtime.app, runtime.constructors, {
      learnDisplay,
      nodes: renderNodes,
      taskProgress,
      commentNodeCounts,
      selectedNodeIds,
      editingNodeId,
      connectionTargetNodeId,
      marqueeRect,
      siblingReorderSourceNodeId,
      siblingReorderIndicator,
      visibleNodeIds,
      highlightNodeIds,
      pinnedNodeIds,
      illustrationTextures,
      relations,
      selectedRelationId,
      onRelationPointerDown: onRelationPointerDownRef.current === undefined
        ? undefined
        : (relationId, event) => onRelationPointerDownRef.current?.(relationId, event),
      groups,
      selectedGroupId,
      onGroupPointerDown: onGroupPointerDownRef.current === undefined
        ? undefined
        : (groupId, event) => onGroupPointerDownRef.current?.(groupId, event),
      onNodePointerDown: createNodePointerDownHandler(),
      resizeHandlesEnabled,
      onResizeHandlePointerDown: createResizeHandlePointerDownHandler?.(),
      viewport: renderedViewport,
      ...(presenceOptions ?? {}),
    });
    sceneRef.current = renderedScene;
    appliedViewportRef.current = renderedViewport;
    setScene(renderedScene);

    return () => {
      if (sceneRef.current !== renderedScene) return;
      sceneRef.current = null;
      appliedViewportRef.current = null;
      setScene(null);
    };
  }, [
    runtime,
    learnDisplay,
    renderNodes,
    nodes,
    taskProgress,
    commentNodeCounts,
    selectedNodeIds,
    editingNodeId,
    connectionTargetNodeId,
    marqueeRect,
    siblingReorderSourceNodeId,
    siblingReorderIndicator,
    createNodePointerDownHandler,
    createResizeHandlePointerDownHandler,
    resizeHandlesEnabled,
    visibleNodeIds,
    highlightNodeIds,
    pinnedNodeIds,
    illustrationTextures,
    relations,
    selectedRelationId,
    onRelationPointerDownRef,
    groups,
    selectedGroupId,
    onGroupPointerDownRef,
    presenceOptions,
  ]);

  useEffect(() => {
    const worldContainer = sceneRef.current?.worldContainer;
    if (!worldContainer || appliedViewportRef.current === viewport) return;
    applyViewportTransform(worldContainer, viewport);
    appliedViewportRef.current = viewport;
  }, [viewport]);

  return scene;
}
