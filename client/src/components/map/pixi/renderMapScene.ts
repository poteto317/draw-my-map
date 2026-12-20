import type { Viewport } from "@/components/map/mapViewport";
import { applyViewportTransform } from "@/components/map/pixi/applyViewportTransform";
import type { MapVisibilityTarget } from "@/components/map/pixi/mapVisibilityAnimator";
import { collectVisibleMapKeys } from "@/components/map/pixi/mapVisibilityKeys";
import type { MarqueeRect } from "@/components/map/pixi/marqueeSelectGesture";
import type { PixiConstructors } from "@/components/map/pixi/pixiTypes";
import { createRetainedMapEdges } from "@/components/map/pixi/renderMapEdges";
import { projectMapGroups, renderMapGroups } from "@/components/map/pixi/renderMapGroups";
import { createRetainedMapNodes, type RenderMapNodesOptions } from "@/components/map/pixi/renderMapNodes";
import { projectMapPresenceMarkers, renderMapPresenceMarkers } from "@/components/map/pixi/renderMapPresenceMarkers";
import { projectMapRelations, renderMapRelations } from "@/components/map/pixi/renderMapRelations";
import { drawMarquee, isDrawableMarquee } from "@/components/map/pixi/renderMarquee";
import { renderSiblingReorderIndicator } from "@/components/map/pixi/renderSiblingReorderIndicator";
import type { SiblingReorderIndicator } from "@/components/map/siblingReorderDropSlot";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import type { Node } from "@/types/node";
import type { Application, Container, FederatedPointerEvent } from "pixi.js";

export type RenderMapSceneOptions = Omit<RenderMapNodesOptions, "visibleKeys"> & {
  existingNodeKeys?: ReadonlySet<string>;
  viewport: Viewport;
  visibleNodeIds?: ReadonlySet<number>;
  siblingReorderIndicator: SiblingReorderIndicator | null;
  relations?: readonly MapRelation[];
  selectedRelationId?: number | null;
  onRelationPointerDown?: (relationId: number, event: FederatedPointerEvent) => void;
  groups?: readonly MapGroup[];
  selectedGroupId?: number | null;
  onGroupPointerDown?: (groupId: number, event: FederatedPointerEvent) => void;
  /** 非完備時は省略＝描かない（L-002）。両方揃ったときだけマーカー層を追加 */
  presenceNodeIds?: ReadonlySet<number>;
  /** child id 配列のみ（keys 文字列は作らない） */
  presenceEdgeChildIds?: readonly number[];
  /**
   * presence 座標用の表示座標全体。省略時は `nodes`（後方互換）。
   * フル描画の `nodes` は cull 済みのままにし、presence 端点を混ぜない。
   */
  presenceNodes?: readonly Node[];
};

export type RenderedMapScene = {
  worldContainer: Container;
  visibilityTargets: Map<string, MapVisibilityTarget>;
};

const destroyOptions = { children: true, context: true };

function clearLayer(layer: Container): void {
  for (const child of layer.removeChildren()) child.destroy(destroyOptions);
}

function changed(previous: readonly unknown[], current: readonly unknown[]): boolean {
  return previous.length !== current.length || previous.some((value, i) => !Object.is(value, current[i]));
}

export function createMapSceneRenderer(app: Application, constructors: PixiConstructors) {
  const worldContainer = new constructors.Container();
  const groups = new constructors.Container();
  const relations = new constructors.Container();
  const edges = new constructors.Container();
  const presence = { edges: new constructors.Container(), markers: new constructors.Container() };
  const nodes = new constructors.Container();
  const reorder = new constructors.Container();
  const marquee = new constructors.Graphics();
  marquee.eventMode = "none";
  const ownedChildren = [groups, relations, edges, presence.edges, nodes, presence.markers, reorder, marquee];
  worldContainer.addChild(...ownedChildren);
  app.stage.addChild(worldContainer);

  const retainedNodes = createRetainedMapNodes(nodes, constructors);
  const retainedEdges = createRetainedMapEdges(edges, constructors);
  let nodeTargets: ReturnType<typeof retainedNodes.update> | undefined;
  let edgeTargets: ReturnType<typeof retainedEdges.update> | undefined;
  let scene: RenderedMapScene = { worldContainer, visibilityTargets: new Map() };
  let options: RenderMapSceneOptions | undefined;
  let viewport: Viewport | undefined;
  let groupInputs: unknown[] = [];
  let relationInputs: unknown[] = [];
  let presenceInputs: unknown[] = [];
  let reorderInputs: unknown[] = [];
  let marqueeInputs: unknown[] = [];

  function updatePresence(current: RenderMapSceneOptions, scale: number): void {
    const { presenceNodeIds, presenceEdgeChildIds, presenceNodes = current.nodes } = current;
    const drawable = presenceNodeIds !== undefined && presenceEdgeChildIds !== undefined
      ? projectMapPresenceMarkers({ nodes: presenceNodes, presenceNodeIds, presenceEdgeChildIds, scale })
      : { edges: [], markers: [] };
    const inputs = [
      ...drawable.edges.flatMap(({ from, to, strokeWidth }) => ["edge", from.x, from.y, to.x, to.y, strokeWidth]),
      ...drawable.markers.flatMap(({ center, radius }) => ["point", center.x, center.y, radius]),
    ];
    if (!changed(presenceInputs, inputs)) return;
    presenceInputs = inputs;
    clearLayer(presence.edges);
    clearLayer(presence.markers);
    renderMapPresenceMarkers(constructors, drawable, presence);
  }

  function updateTransform(next: Viewport): boolean {
    const scaleChanged = viewport?.scale !== next.scale;
    if (scaleChanged || viewport?.offsetX !== next.offsetX || viewport?.offsetY !== next.offsetY) {
      applyViewportTransform(worldContainer, next);
    }
    viewport = next;
    return scaleChanged;
  }

  return {
    update(current: RenderMapSceneOptions): RenderedMapScene {
      if (worldContainer.destroyed) return scene;
      options = current;
      updateTransform(current.viewport);
      const { visibleNodeIds = new Set(current.nodes.map((node) => node.id)) } = current;
      const visibleKeys = current.visibleNodeIds === undefined ? undefined : collectVisibleMapKeys(current.nodes, visibleNodeIds);
      const drawableGroups = projectMapGroups({
        groups: current.groups, nodes: current.nodes, visibleNodeIds,
        selectedGroupId: current.selectedGroupId ?? null,
      });
      const nextGroupInputs = drawableGroups.flatMap(({ id, label, selected, aabb }) => [
        id, label, selected, aabb.x, aabb.y, aabb.width, aabb.height,
      ]);
      if (changed(groupInputs, nextGroupInputs)) {
        groupInputs = nextGroupInputs;
        clearLayer(groups);
        renderMapGroups(groups, constructors, drawableGroups, (id, event) => options?.onGroupPointerDown?.(id, event));
      }

      const drawableRelations = projectMapRelations({
        relations: current.relations, nodes: current.nodes, visibleNodeIds,
        highlightNodeIds: current.highlightNodeIds, selectedRelationId: current.selectedRelationId ?? null,
      });
      const nextRelationInputs = drawableRelations.flatMap(({ id, directed, segment, color, strokeWidth, alpha }) => [
        id, directed, segment.start.x, segment.start.y, segment.end.x, segment.end.y, color, strokeWidth, alpha,
      ]);
      if (changed(relationInputs, nextRelationInputs)) {
        relationInputs = nextRelationInputs;
        clearLayer(relations);
        renderMapRelations(relations, constructors, drawableRelations, (id, event) => options?.onRelationPointerDown?.(id, event));
      }

      updatePresence(current, current.viewport.scale);
      const indicator = current.siblingReorderIndicator;
      const nextReorderInputs = indicator ? [indicator.left, indicator.right, indicator.y] : [];
      if (changed(reorderInputs, nextReorderInputs)) {
        reorderInputs = nextReorderInputs;
        clearLayer(reorder);
        renderSiblingReorderIndicator(reorder, constructors, indicator);
      }

      const newEdgeTargets = retainedEdges.update(current.nodes, visibleKeys, current.highlightNodeIds);
      const newNodeTargets = retainedNodes.update({ ...current, visibleKeys }, current.existingNodeKeys);
      if (newEdgeTargets !== edgeTargets || newNodeTargets !== nodeTargets) {
        edgeTargets = newEdgeTargets;
        nodeTargets = newNodeTargets;
        scene = { worldContainer, visibilityTargets: new Map([...edgeTargets, ...nodeTargets]) };
      }
      return scene;
    },
    updateViewport(next: Viewport): void {
      if (worldContainer.destroyed) return;
      if (updateTransform(next) && options) updatePresence(options, next.scale);
    },
    updateMarquee(rect: MarqueeRect | null): void {
      if (worldContainer.destroyed) return;
      const next = rect ? [rect.x, rect.y, rect.width, rect.height] : [];
      if (!changed(marqueeInputs, next)) return;
      marqueeInputs = next;
      marquee.clear();
      if (isDrawableMarquee(rect)) drawMarquee(marquee, rect);
    },
    destroy(): void {
      retainedNodes.clearWaiting();
      if (worldContainer.destroyed) return;
      // スナップグリッドなど、外部で所有する子の破棄は所有者に任せる。
      for (const child of [...worldContainer.children]) {
        if (!ownedChildren.includes(child)) worldContainer.removeChild(child);
      }
      worldContainer.parent?.removeChild(worldContainer);
      worldContainer.destroy(destroyOptions);
    },
  };
}
