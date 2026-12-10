import type { PixiConstructors } from "@/components/map/pixi/pixiTypes";
import type { ResizeHandle } from "@/domain/nodes/nodeResize";
import type { Node } from "@/types/node";
import type { Container, FederatedPointerEvent, Graphics } from "pixi.js";

/** ハンドル正方形の一辺。外側半分がノード矩形外に出るため hitArea も同量拡張する */
export const RESIZE_HANDLE_SIZE = 8;

const RESIZE_HANDLE_FILL = 0xffffff;
const RESIZE_HANDLE_STROKE = 0x2563eb;
const RESIZE_HANDLES: readonly ResizeHandle[] = [
  "n", "e", "s", "w", "ne", "nw", "se", "sw",
];

function resizeHandleCursor(handle: ResizeHandle): string {
  switch (handle) {
    case "n":
    case "s":
      return "ns-resize";
    case "e":
    case "w":
      return "ew-resize";
    case "ne":
    case "sw":
      return "nesw-resize";
    case "nw":
    case "se":
      return "nwse-resize";
  }
}

function resizeHandleCenter(node: Node, handle: ResizeHandle): { x: number; y: number } {
  const right = node.x + node.width;
  const bottom = node.y + node.height;
  const midX = node.x + node.width / 2;
  const midY = node.y + node.height / 2;
  switch (handle) {
    case "n":
      return { x: midX, y: node.y };
    case "s":
      return { x: midX, y: bottom };
    case "e":
      return { x: right, y: midY };
    case "w":
      return { x: node.x, y: midY };
    case "ne":
      return { x: right, y: node.y };
    case "nw":
      return { x: node.x, y: node.y };
    case "se":
      return { x: right, y: bottom };
    case "sw":
      return { x: node.x, y: bottom };
  }
}

type ResizeHandleGraphics = Graphics & {
  resizeHandle?: ResizeHandle;
};

export type ResizeHandlePointerDown = (
  nodeId: number,
  handle: ResizeHandle,
  event: FederatedPointerEvent,
) => void;

function createNodeResizeHandle(
  constructors: PixiConstructors,
  node: Node,
  handle: ResizeHandle,
  onResizeHandlePointerDown: ResizeHandlePointerDown,
): ResizeHandleGraphics {
  const center = resizeHandleCenter(node, handle);
  const half = RESIZE_HANDLE_SIZE / 2;
  const graphics = new constructors.Graphics() as ResizeHandleGraphics;
  graphics.resizeHandle = handle;
  graphics.rect(center.x - half, center.y - half, RESIZE_HANDLE_SIZE, RESIZE_HANDLE_SIZE)
    .fill({ color: RESIZE_HANDLE_FILL })
    .stroke({ width: 1, color: RESIZE_HANDLE_STROKE });
  graphics.eventMode = "static";
  graphics.cursor = resizeHandleCursor(handle);
  const nodeId = node.id;
  graphics.on("pointerdown", (event: FederatedPointerEvent) => {
    event.stopPropagation();
    onResizeHandlePointerDown(nodeId, handle, event);
  });
  return graphics;
}

/** 単一選択ノード用の 8 ハンドルを container 末尾へ追加する */
export function appendNodeResizeHandles(
  container: Container,
  constructors: PixiConstructors,
  node: Node,
  onResizeHandlePointerDown: ResizeHandlePointerDown,
): void {
  for (const handle of RESIZE_HANDLES) {
    container.addChild(
      createNodeResizeHandle(constructors, node, handle, onResizeHandlePointerDown),
    );
  }
}
