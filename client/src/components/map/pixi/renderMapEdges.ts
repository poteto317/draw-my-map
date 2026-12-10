import { getEdgeCurve } from "@/components/map/mapGeometry";
import type { MapVisibilityTarget } from "@/components/map/pixi/mapVisibilityAnimator";
import { edgeVisibilityKey } from "@/components/map/pixi/mapVisibilityKeys";
import type { PixiConstructors } from "@/components/map/pixi/pixiTypes";
import { createEdgeVisibilityTarget } from "@/components/map/pixi/pixiVisibilityTarget";
import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";
import type { Node } from "@/types/node";
import { createRetainedLayer } from "@/components/map/pixi/retainedLayer";
import type { Container, Graphics } from "pixi.js";

function resolveEdgeAlpha(
  isVisible: boolean,
  parentId: number,
  childId: number,
  highlightNodeIds: ReadonlySet<number>,
): number {
  if (!isVisible) return 0;
  if (highlightNodeIds.size === 0) return 1;
  const bothHighlighted = highlightNodeIds.has(parentId) && highlightNodeIds.has(childId);
  return bothHighlighted ? 1 : HIGHLIGHT_DIM_ALPHA;
}

/** 保持レイヤーを 1 回だけ更新する一括描画のラッパー。描画ロジックは createRetainedMapEdges に集約している。本番は createMapSceneRenderer 経由で createRetainedMapEdges を使い、このラッパーはエッジ描画の単体テスト用に残している。 */
export function renderMapEdges(
  stage: Container,
  constructors: Pick<PixiConstructors, "Graphics">,
  nodes: readonly Node[],
  visibleKeys: ReadonlySet<string> | undefined,
  highlightNodeIds: ReadonlySet<number>,
): Map<string, MapVisibilityTarget> {
  return createRetainedMapEdges(stage, constructors).update(nodes, visibleKeys, highlightNodeIds);
}

function drawEdge(edge: Graphics, curve: ReturnType<typeof getEdgeCurve>) {
  edge.moveTo(curve.start.x, curve.start.y).bezierCurveTo(
    curve.control1.x,
    curve.control1.y,
    curve.control2.x,
    curve.control2.y,
    curve.end.x,
    curve.end.y,
  ).stroke({ width: 2, color: 0x64748b });
}

function edgeGeometryInputs(parent: Node, child: Node) {
  return [parent.x, parent.y, parent.width, parent.height, child.x, child.y, child.width, child.height];
}

function createRetainedEdge(
  key: string,
  display: Graphics,
  geometry: number[],
  visible: boolean,
  initialBaseAlpha: number,
) {
  const visibilityTarget = createEdgeVisibilityTarget(key, display);
  let baseAlpha = initialBaseAlpha;
  let fadeAlpha = visible ? 1 : 0;
  const applyAlpha = () => visibilityTarget.setOpacity(baseAlpha * fadeAlpha);
  display.visible = visible;
  display.eventMode = "none";
  applyAlpha();

  return {
    display,
    inputs: {
      geometry,
      setBaseAlpha(value: number) {
        if (value === baseAlpha) return;
        baseAlpha = value;
        applyAlpha();
      },
    },
    target: {
      ...visibilityTarget,
      setOpacity(value: number) {
        fadeAlpha = value;
        applyAlpha();
      },
    },
  };
}

export function createRetainedMapEdges(layer: Container, constructors: Pick<PixiConstructors, "Graphics">) {
  const retained = createRetainedLayer<ReturnType<typeof createRetainedEdge>["inputs"]>(layer);

  return {
    update(
      nodes: readonly Node[],
      visibleKeys: ReadonlySet<string> | undefined,
      highlightNodeIds: ReadonlySet<number>,
    ): Map<string, MapVisibilityTarget> {
      const nodesById = new Map<number, Node>();
      for (const node of nodes) {
        if (!nodesById.has(node.id)) nodesById.set(node.id, node);
      }

      return retained.update(nodes, (child, previous) => {
        const parent = child.parentId === null ? undefined : nodesById.get(child.parentId);
        if (!parent) return null;

        const geometry = edgeGeometryInputs(parent, child);
        const baseAlpha = resolveEdgeAlpha(true, parent.id, child.id, highlightNodeIds);
        if (previous) {
          if (!previous.inputs.geometry.every((value, index) => value === geometry[index])) {
            const display = previous.display as Graphics;
            display.clear();
            drawEdge(display, getEdgeCurve(parent, child));
            previous.inputs.geometry = geometry;
          }
          previous.inputs.setBaseAlpha(baseAlpha);
          return previous;
        }

        const key = edgeVisibilityKey(child.id);
        const display = new constructors.Graphics();
        drawEdge(display, getEdgeCurve(parent, child));
        return createRetainedEdge(key, display, geometry, visibleKeys?.has(key) ?? true, baseAlpha);
      }, (child) => edgeVisibilityKey(child.id));
    },
  };
}
