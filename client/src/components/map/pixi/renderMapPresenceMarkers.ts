import type { PixiConstructors } from "@/components/map/pixi/pixiTypes";
import type { Node } from "@/types/node";
import type { Container } from "pixi.js";

/** スクリーン上サイズ維持: ワールド半径 = max(MIN, CONST / scale) */
export const PRESENCE_MARKER_RADIUS_CONST = 3;
export const PRESENCE_MARKER_RADIUS_MIN = 2;

const PRESENCE_EDGE_STROKE_CONST = 1;
const PRESENCE_EDGE_STROKE_MIN = 0.5;

const PRESENCE_MARKER_COLOR = 0x64748b;

export type ProjectPresenceMarkersOptions = {
  /** 表示座標（折りたたみ投影後） */
  nodes: readonly Node[];
  presenceNodeIds: ReadonlySet<number>;
  /** child id 配列のみ（keys 文字列は作らない） */
  presenceEdgeChildIds: readonly number[];
  scale: number;
};

/** edges は通常 nodes の前、markers（点）は通常 nodes の後に載せる */
export type PresenceMarkerLayers = {
  edges: Container;
  markers: Container;
};

export function presenceMarkerWorldRadius(scale: number): number {
  const safeScale = scale > 0 ? scale : 1;
  return Math.max(PRESENCE_MARKER_RADIUS_MIN, PRESENCE_MARKER_RADIUS_CONST / safeScale);
}

function presenceEdgeStrokeWidth(scale: number): number {
  const safeScale = scale > 0 ? scale : 1;
  return Math.max(PRESENCE_EDGE_STROKE_MIN, PRESENCE_EDGE_STROKE_CONST / safeScale);
}

function nodeCenter(node: Node): { x: number; y: number } {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

function buildNodesById(nodes: readonly Node[]): Map<number, Node> {
  const nodesById = new Map<number, Node>();
  for (const node of nodes) {
    if (!nodesById.has(node.id)) nodesById.set(node.id, node);
  }
  return nodesById;
}

export function projectMapPresenceMarkers(options: ProjectPresenceMarkersOptions) {
  if (options.presenceNodeIds.size === 0 && options.presenceEdgeChildIds.length === 0) {
    return { edges: [], markers: [] };
  }
  const nodesById = buildNodesById(options.nodes);
  const strokeWidth = presenceEdgeStrokeWidth(options.scale);
  const radius = presenceMarkerWorldRadius(options.scale);
  const edges = options.presenceEdgeChildIds.flatMap((childId) => {
    const child = nodesById.get(childId);
    if (!child || child.parentId === null) return [];
    const parent = nodesById.get(child.parentId);
    return parent ? [{ from: nodeCenter(parent), to: nodeCenter(child), strokeWidth }] : [];
  });
  const markers = [...options.presenceNodeIds].flatMap((id) => {
    const node = nodesById.get(id);
    return node ? [{ center: nodeCenter(node), radius }] : [];
  });

  return { edges, markers };
}

/** 全 children eventMode none。ラベル無し。edge を先・点を後（線が点を覆わない） */
export function renderMapPresenceMarkers(
  constructors: PixiConstructors,
  drawable: ReturnType<typeof projectMapPresenceMarkers>,
  layers?: PresenceMarkerLayers,
): PresenceMarkerLayers {
  const edges = layers?.edges ?? new constructors.Container();
  edges.eventMode = "none";
  const markers = layers?.markers ?? new constructors.Container();
  markers.eventMode = "none";

  for (const { from, to, strokeWidth } of drawable.edges) {
    const edge = new constructors.Graphics();
    edge.eventMode = "none";
    edge.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({
      width: strokeWidth,
      color: PRESENCE_MARKER_COLOR,
    });
    edges.addChild(edge);
  }

  for (const { center, radius } of drawable.markers) {
    const marker = new constructors.Graphics();
    marker.eventMode = "none";
    marker.circle(center.x, center.y, radius).fill({ color: PRESENCE_MARKER_COLOR });
    markers.addChild(marker);
  }

  return { edges, markers };
}
