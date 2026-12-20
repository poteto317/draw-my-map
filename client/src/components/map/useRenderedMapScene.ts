"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  type ScreenSize,
  type Viewport,
} from "@/components/map/mapViewport";
import {
  createMapSceneRenderer,
  type RenderedMapScene,
  type RenderMapSceneOptions,
} from "@/components/map/pixi/renderMapScene";
import type { MarqueeRect } from "@/components/map/pixi/marqueeSelectGesture";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";
import { useMapPresenceRenderOptions } from "@/components/map/useMapPresenceRenderOptions";
import { sameId, useNodeProjection } from "@/hooks/useNodeProjection";
import type { Node } from "@/types/node";
import { nodeVisibilityKey } from "@/components/map/pixi/mapVisibilityKeys";
import { useLatestRef } from "@/hooks/useLatestRef";
import { useViewportCulledRenderNodes } from "@/hooks/useViewportCulledRenderNodes";
import type { PresenceVisibilityInput } from "@/domain/nodes/mapPresenceVisibility";

function collectNodeKeys(nodes: readonly Node[]) {
  return new Set(nodes.map((node) => nodeVisibilityKey(node.id)));
}

export type UseRenderedMapSceneOptions = {
  mapId?: string;
  runtime: PixiRuntime | null;
  options: Omit<
    RenderMapSceneOptions,
    | "existingNodeKeys"
    | "viewport"
    | "onNodePointerDown"
    | "onResizeHandlePointerDown"
    | "presenceNodeIds"
    | "presenceEdgeChildIds"
    | "presenceNodes"
  > & {
    marqueeRect?: MarqueeRect | null;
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
  mapId,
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
  const rendererRef = useRef<ReturnType<typeof createMapSceneRenderer> | null>(null);
  const [published, setPublished] = useState<{ runtime: PixiRuntime; scene: RenderedMapScene } | null>(null);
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

  const existingNodeKeys = useNodeProjection(nodes, sameId, collectNodeKeys);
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
    if (!runtime?.app.stage || runtime.app.stage.destroyed) return;

    const renderer = createMapSceneRenderer(runtime.app, runtime.constructors);
    rendererRef.current = renderer;
    return () => {
      rendererRef.current = null;
      renderer.destroy();
    };
  }, [runtime, mapId]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!runtime || !renderer) return;

    const scene = renderer.update({
      learnDisplay,
      nodes: renderNodes,
      existingNodeKeys,
      taskProgress,
      commentNodeCounts,
      selectedNodeIds,
      editingNodeId,
      connectionTargetNodeId,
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
      viewport: viewportRef.current,
      ...(presenceOptions ?? {}),
    });
    setPublished((previous) => previous?.scene === scene ? previous : { runtime, scene });
  }, [
    runtime,
    mapId,
    existingNodeKeys,
    learnDisplay,
    renderNodes,
    viewportRef,
    taskProgress,
    commentNodeCounts,
    selectedNodeIds,
    editingNodeId,
    connectionTargetNodeId,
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
    rendererRef.current?.updateMarquee(marqueeRect);
  }, [runtime, mapId, marqueeRect]);

  useEffect(() => {
    rendererRef.current?.updateViewport(viewport);
  }, [runtime, viewport]);

  // runtime が作り直された直後は published が古い runtime の scene を指したままになる。
  // runtime の一致を確認して、破棄済みの旧 runtime の scene を返さないようにする。
  return published?.runtime === runtime && !published.scene.worldContainer.destroyed ? published.scene : null;
}
