import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import {
  appendNodeResizeHandles,
  RESIZE_HANDLE_SIZE,
} from "@/components/map/pixi/renderNodeResizeHandles";
import { createPixiTestHarness } from "@/components/map/pixi/testing/pixiTestHarness";
import type { ResizeHandle } from "@/domain/nodes/nodeResize";
import { createTestNode } from "@/testing/createTestNode";

describe("appendNodeResizeHandles", () => {
  it("8 ハンドルを追加し pointerdown で handle を渡す", () => {
    const harness = createPixiTestHarness();
    const node = createTestNode({
      id: 7,
      x: 40,
      y: 50,
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    });
    const children: Array<{ resizeHandle?: ResizeHandle; on: jest.Mock }> = [];
    const container = {
      addChild: jest.fn((child: { resizeHandle?: ResizeHandle; on: jest.Mock }) => {
        children.push(child);
      }),
    };
    const seen: Array<{ nodeId: number; handle: ResizeHandle }> = [];
    appendNodeResizeHandles(
      container as never,
      harness.constructors as never,
      node,
      (nodeId, handle) => {
        seen.push({ nodeId, handle });
      },
    );

    expect(children).toHaveLength(8);
    expect(RESIZE_HANDLE_SIZE).toBe(8);
    expect(children.map((child) => child.resizeHandle).sort()).toEqual(
      ["e", "n", "ne", "nw", "s", "se", "sw", "w"],
    );

    const east = children.find((child) => child.resizeHandle === "e")!;
    const stopPropagation = jest.fn();
    const pointerdown = (east.on as jest.Mock).mock.calls.find(
      ([eventName]: [string]) => eventName === "pointerdown",
    )?.[1] as ((event: { stopPropagation: () => void }) => void) | undefined;
    expect(pointerdown).toBeDefined();
    pointerdown!({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalled();
    expect(seen).toEqual([{ nodeId: 7, handle: "e" }]);
  });
});
