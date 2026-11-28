import { TOUCH_NODE_HIT_PADDING_PX } from "@/domain/map/touchTabletConstants";
import type { Node } from "@/types/node";
import { getFederatedPointerTypeForHitTest } from "@/components/map/pixi/federatedPointerTypeScope";

export type NodeHitArea = {
  contains: (x: number, y: number) => boolean;
};

export type CreateNodeHitAreaOptions = {
  /** タッチパディングと大きい方を採用（リサイズハンドル外側半分など） */
  extraPadding?: number;
};

export function createNodeHitArea(
  node: Node,
  options?: CreateNodeHitAreaOptions,
): NodeHitArea {
  return {
    contains(x, y) {
      const touchPadding = getFederatedPointerTypeForHitTest() === "touch"
        ? TOUCH_NODE_HIT_PADDING_PX
        : 0;
      const padding = Math.max(touchPadding, options?.extraPadding ?? 0);
      return x >= node.x - padding
        && x <= node.x + node.width + padding
        && y >= node.y - padding
        && y <= node.y + node.height + padding;
    },
  };
}