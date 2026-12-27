import { NODE_CONTEXT_MENU_MAX_ITEM_COUNT } from "@/components/map/nodeContextMenuItems";
import type { Point } from "@/domain/map/mapGeometry";

const NODE_CONTEXT_MENU_ITEM_HEIGHT = 36;
export const NODE_CONTEXT_MENU_WIDTH = 220;
const NODE_CONTEXT_MENU_VERTICAL_PADDING = 8;

export function measureNodeContextMenuHeight(visibleItemCount: number): number {
  return NODE_CONTEXT_MENU_VERTICAL_PADDING + visibleItemCount * NODE_CONTEXT_MENU_ITEM_HEIGHT;
}

/** クリップ用の最大高さ（すべての項目が出たときの高さ） */
export const NODE_CONTEXT_MENU_SIZE = {
  width: NODE_CONTEXT_MENU_WIDTH,
  height: measureNodeContextMenuHeight(NODE_CONTEXT_MENU_MAX_ITEM_COUNT),
} as const;

export function clampNodeContextMenuPosition(
  anchor: Point,
  container: { width: number; height: number },
): Point {
  return {
    x: Math.max(0, Math.min(anchor.x, container.width - NODE_CONTEXT_MENU_SIZE.width)),
    y: Math.max(0, Math.min(anchor.y, container.height - NODE_CONTEXT_MENU_SIZE.height)),
  };
}
