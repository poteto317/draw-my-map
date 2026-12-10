import type { PixiConstructors } from "@/components/map/pixi/pixiTypes";
import { relationSegmentOutsideNodes } from "@/domain/map/relationSegmentGeometry";
import { RELATION_KIND_COLORS } from "@/domain/map/relationKindColors";
import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";
import type { MapRelation } from "@/types/mapRelation";
import type { Node } from "@/types/node";
import type { Container, FederatedPointerEvent, Graphics } from "pixi.js";

export type ProjectMapRelationsOptions = {
  relations: readonly MapRelation[] | undefined;
  nodes: readonly Node[];
  visibleNodeIds: ReadonlySet<number>;
  highlightNodeIds: ReadonlySet<number>;
  selectedRelationId: number | null;
};

function resolveRelationAlpha(
  fromId: number,
  toId: number,
  highlightNodeIds: ReadonlySet<number>,
): number {
  if (highlightNodeIds.size === 0) return 1;
  const both = highlightNodeIds.has(fromId) && highlightNodeIds.has(toId);
  return both ? 1 : HIGHLIGHT_DIM_ALPHA;
}

/** tip は end（対象ノード外周）。本体は外周の外側に描き、ノード描画の下に隠れない */
function drawArrowHead(
  graphics: Graphics,
  from: { x: number; y: number },
  to: { x: number; y: number },
  color: number,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const ux = dx / length;
  const uy = dy / length;
  const size = 10;
  const tipX = to.x;
  const tipY = to.y;
  const leftX = tipX - ux * size + uy * (size * 0.45);
  const leftY = tipY - uy * size - ux * (size * 0.45);
  const rightX = tipX - ux * size - uy * (size * 0.45);
  const rightY = tipY - uy * size + ux * (size * 0.45);
  graphics
    .moveTo(tipX, tipY)
    .lineTo(leftX, leftY)
    .lineTo(rightX, rightY)
    .lineTo(tipX, tipY)
    .fill({ color });
}

export function projectMapRelations({
  relations, nodes, visibleNodeIds, highlightNodeIds, selectedRelationId,
}: ProjectMapRelationsOptions) {
  if (relations === undefined || relations.length === 0) return [];

  const nodesById = new Map<number, Node>();
  for (const node of nodes) {
    if (!nodesById.has(node.id)) nodesById.set(node.id, node);
  }

  return relations.flatMap((relation) => {
    const { id, fromId, toId, directed, kind } = relation;
    if (!visibleNodeIds.has(fromId) || !visibleNodeIds.has(toId)) return [];
    const fromNode = nodesById.get(fromId);
    const toNode = nodesById.get(toId);
    if (!fromNode || !toNode) return [];
    const segment = relationSegmentOutsideNodes(fromNode, toNode);
    if (!segment) return [];

    return [{
      id, directed, segment,
      color: RELATION_KIND_COLORS[kind],
      strokeWidth: selectedRelationId === id ? 4 : 2.5,
      alpha: resolveRelationAlpha(fromId, toId, highlightNodeIds),
    }];
  });
}

/** 親子線と別。両端が見える線を描画し、ヒットを有効にする。 */
export function renderMapRelations(
  stage: Container,
  constructors: Pick<PixiConstructors, "Graphics">,
  drawable: ReturnType<typeof projectMapRelations>,
  onRelationPointerDown: (relationId: number, event: FederatedPointerEvent) => void,
): void {
  for (const { id, directed, segment: { start: from, end: to }, color, strokeWidth, alpha } of drawable) {
    const graphics = new constructors.Graphics();
    graphics.alpha = alpha;
    graphics.eventMode = "static";
    graphics.cursor = "pointer";
    // ヒット用の太めの透明線 → 可視ストローク
    graphics
      .moveTo(from.x, from.y)
      .lineTo(to.x, to.y)
      .stroke({ width: Math.max(12, strokeWidth + 8), color, alpha: 0.001 });
    graphics
      .moveTo(from.x, from.y)
      .lineTo(to.x, to.y)
      .stroke({ width: strokeWidth, color });
    if (directed) {
      drawArrowHead(graphics, from, to, color);
    }
    graphics.on("pointerdown", (event: FederatedPointerEvent) => {
      event.stopPropagation();
      onRelationPointerDown(id, event);
    });
    stage.addChild(graphics);
  }
}
