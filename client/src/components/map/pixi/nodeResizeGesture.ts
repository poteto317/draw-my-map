import type { LatestValue, PointerGesture, PointerSample } from "@/components/map/pixi/pointerGesture";
import { createDragActivation } from "@/components/map/pixi/dragActivation";
import { hasFinitePointerCoordinates } from "@/components/map/pixi/pointerSample";
import {
  resizeNodeFromHandle,
  type ResizeHandle,
} from "@/domain/nodes/nodeResize";
import type { Node } from "@/types/node";

type NodeRect = Pick<Node, "x" | "y" | "width" | "height">;

type NodeResizeGestureOptions = {
  nodeId: number;
  handle: ResizeHandle;
  startSample: PointerSample;
  nodesRef: LatestValue<readonly Node[]>;
  onBeginNodeResizeRef: LatestValue<(id: number) => void>;
  onPreviewNodeResizeRef: LatestValue<(id: number, next: NodeRect) => void>;
  onCommitNodeResizeRef: LatestValue<(id: number, next: NodeRect) => boolean>;
  onCancelNodeResizeRef: LatestValue<() => void>;
  dragThreshold: number;
};

export function createNodeResizeGesture({
  nodeId,
  handle,
  startSample,
  nodesRef,
  onBeginNodeResizeRef,
  onPreviewNodeResizeRef,
  onCommitNodeResizeRef,
  onCancelNodeResizeRef,
  dragThreshold,
}: NodeResizeGestureOptions): PointerGesture | null {
  const node = nodesRef.current.find((currentNode) => currentNode.id === nodeId);
  if (!node || node.locked === true || !hasFinitePointerCoordinates(startSample)) {
    return null;
  }

  const dragActivation = createDragActivation(startSample.screen, dragThreshold);
  const startRect: NodeRect & Pick<Node, "illustration"> = {
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    illustration: node.illustration,
  };
  let active = true;
  let begun = false;
  let finished = false;
  let lastPreview: NodeRect = {
    x: startRect.x,
    y: startRect.y,
    width: startRect.width,
    height: startRect.height,
  };

  const finishWithCommit = () => {
    if (!active) return;
    active = false;
    if (finished) return;
    finished = true;
    if (!begun) return;
    onCommitNodeResizeRef.current(nodeId, lastPreview);
  };

  const finishWithCancel = () => {
    if (!active) return;
    active = false;
    if (finished) return;
    finished = true;
    if (!begun) return;
    onCancelNodeResizeRef.current();
  };

  return {
    move(sample) {
      if (!active || !hasFinitePointerCoordinates(sample)) return;
      if (!dragActivation.update(sample.screen)) return;
      if (!begun) {
        begun = true;
        onBeginNodeResizeRef.current(nodeId);
      }
      const next = resizeNodeFromHandle({
        start: startRect,
        handle,
        pointer: sample.world,
        shiftKey: sample.shiftKey === true,
      });
      lastPreview = next;
      onPreviewNodeResizeRef.current(nodeId, next);
    },
    end: finishWithCommit,
    cancel: finishWithCancel,
    activeNodeIds: () => [nodeId],
  };
}
