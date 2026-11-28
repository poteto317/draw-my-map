import { createNodeResizeGesture } from "@/components/map/pixi/nodeResizeGesture";
import type { ResizeHandle } from "@/domain/nodes/nodeResize";
import { resizeNodeFromHandle } from "@/domain/nodes/nodeResize";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const node: Node = createTestNode({
  id: 1,
  parentId: null,
  x: 20,
  y: 40,
  width: 100,
  height: 60,
  label: "Node",
});

const pointer = (
  screenX: number,
  screenY: number,
  worldX = screenX,
  worldY = screenY,
  shiftKey = false,
) => ({
  pointerId: 1,
  pointerType: "mouse",
  screen: { x: screenX, y: screenY },
  world: { x: worldX, y: worldY },
  shiftKey,
});

function createGesture(
  handle: ResizeHandle = "e",
  startSample = pointer(120, 70),
  nodes: readonly Node[] = [node],
) {
  const onBeginNodeResize = jest.fn();
  const onPreviewNodeResize = jest.fn();
  const onCommitNodeResize = jest.fn(() => true);
  const onCancelNodeResize = jest.fn();
  const gesture = createNodeResizeGesture({
    nodeId: 1,
    handle,
    startSample,
    nodesRef: { current: nodes },
    onBeginNodeResizeRef: { current: onBeginNodeResize },
    onPreviewNodeResizeRef: { current: onPreviewNodeResize },
    onCommitNodeResizeRef: { current: onCommitNodeResize },
    onCancelNodeResizeRef: { current: onCancelNodeResize },
    dragThreshold: 4,
  });
  return {
    gesture,
    onBeginNodeResize,
    onPreviewNodeResize,
    onCommitNodeResize,
    onCancelNodeResize,
  };
}

describe("createNodeResizeGesture", () => {
  it("returns null when the source node is missing", () => {
    expect(createNodeResizeGesture({
      nodeId: 1,
      handle: "e",
      startSample: pointer(120, 70),
      nodesRef: { current: [] },
      onBeginNodeResizeRef: { current: jest.fn() },
      onPreviewNodeResizeRef: { current: jest.fn() },
      onCommitNodeResizeRef: { current: jest.fn(() => true) },
      onCancelNodeResizeRef: { current: jest.fn() },
      dragThreshold: 4,
    })).toBeNull();
  });

  it("returns null when the source node is locked", () => {
    expect(createNodeResizeGesture({
      nodeId: 1,
      handle: "e",
      startSample: pointer(120, 70),
      nodesRef: { current: [{ ...node, locked: true as const }] },
      onBeginNodeResizeRef: { current: jest.fn() },
      onPreviewNodeResizeRef: { current: jest.fn() },
      onCommitNodeResizeRef: { current: jest.fn(() => true) },
      onCancelNodeResizeRef: { current: jest.fn() },
      dragThreshold: 4,
    })).toBeNull();
  });

  it("ignores movement below the threshold", () => {
    const { gesture, onBeginNodeResize, onPreviewNodeResize } = createGesture();

    gesture?.move(pointer(122, 71));

    expect(onBeginNodeResize).not.toHaveBeenCalled();
    expect(onPreviewNodeResize).not.toHaveBeenCalled();
  });

  it("begins once then previews after the threshold", () => {
    const { gesture, onBeginNodeResize, onPreviewNodeResize } = createGesture("e");

    gesture?.move(pointer(124, 70, 124, 70));
    gesture?.move(pointer(140, 70, 140, 70));

    expect(onBeginNodeResize).toHaveBeenCalledTimes(1);
    expect(onBeginNodeResize).toHaveBeenCalledWith(1);
    expect(onBeginNodeResize.mock.invocationCallOrder[0])
      .toBeLessThan(onPreviewNodeResize.mock.invocationCallOrder[0]);

    const expected = resizeNodeFromHandle({
      start: node,
      handle: "e",
      pointer: { x: 140, y: 70 },
      shiftKey: false,
    });
    expect(onPreviewNodeResize).toHaveBeenLastCalledWith(1, expected);
  });

  it("commits the last preview on end after activation", () => {
    const { gesture, onPreviewNodeResize, onCommitNodeResize, onCancelNodeResize } =
      createGesture("e");

    gesture?.move(pointer(140, 70, 140, 70));
    const last = onPreviewNodeResize.mock.calls.at(-1)![1];
    gesture?.end(pointer(140, 70, 140, 70));

    expect(onCommitNodeResize).toHaveBeenCalledTimes(1);
    expect(onCommitNodeResize).toHaveBeenCalledWith(1, last);
    expect(onCancelNodeResize).not.toHaveBeenCalled();
  });

  it("cancels to restore start rect without commit", () => {
    const { gesture, onCommitNodeResize, onCancelNodeResize } = createGesture("e");

    gesture?.move(pointer(140, 70, 140, 70));
    gesture?.cancel();

    expect(onCancelNodeResize).toHaveBeenCalledTimes(1);
    expect(onCommitNodeResize).not.toHaveBeenCalled();
  });

  it("does not begin/commit/cancel on click below threshold", () => {
    const {
      gesture,
      onBeginNodeResize,
      onCommitNodeResize,
      onCancelNodeResize,
    } = createGesture();

    gesture?.end(pointer(120, 70));

    expect(onBeginNodeResize).not.toHaveBeenCalled();
    expect(onCommitNodeResize).not.toHaveBeenCalled();
    expect(onCancelNodeResize).not.toHaveBeenCalled();
  });

  it("uses shiftKey from the current move sample", () => {
    const { gesture, onPreviewNodeResize } = createGesture("e");

    gesture?.move(pointer(140, 70, 140, 70, true));

    const expected = resizeNodeFromHandle({
      start: node,
      handle: "e",
      pointer: { x: 140, y: 70 },
      shiftKey: true,
    });
    expect(onPreviewNodeResize).toHaveBeenCalledWith(1, expected);
  });

  it("リサイズジェスチャは fitNodeHeightToLabel を import / 呼び出さない", () => {
    const source = readFileSync(
      join(__dirname, "../nodeResizeGesture.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/fitNodeHeightToLabel|fitNodesHeightToLabels|nodeLabelLayout/);

    const { gesture, onPreviewNodeResize, onCommitNodeResize } = createGesture("s");
    gesture?.move(pointer(120, 100, 120, 100));
    gesture?.end(pointer(120, 100, 120, 100));

    expect(onPreviewNodeResize).toHaveBeenCalled();
    expect(onCommitNodeResize).toHaveBeenCalled();
  });

  it("stops after end and ignores later moves", () => {
    const { gesture, onPreviewNodeResize } = createGesture("e");

    gesture?.move(pointer(140, 70, 140, 70));
    gesture?.end(pointer(140, 70, 140, 70));
    onPreviewNodeResize.mockClear();
    gesture?.move(pointer(160, 70, 160, 70));

    expect(onPreviewNodeResize).not.toHaveBeenCalled();
  });

  it.each([
    pointer(Number.NaN, 70),
    pointer(120, 70, Number.POSITIVE_INFINITY, 70),
  ])("returns null for non-finite start coordinates", (startSample) => {
    expect(createNodeResizeGesture({
      nodeId: 1,
      handle: "e",
      startSample,
      nodesRef: { current: [node] },
      onBeginNodeResizeRef: { current: jest.fn() },
      onPreviewNodeResizeRef: { current: jest.fn() },
      onCommitNodeResizeRef: { current: jest.fn(() => true) },
      onCancelNodeResizeRef: { current: jest.fn() },
      dragThreshold: 4,
    })).toBeNull();
  });
});
