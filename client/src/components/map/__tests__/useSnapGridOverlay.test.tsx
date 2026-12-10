import { renderHook } from "@testing-library/react";
import { useSnapGridOverlay } from "@/components/map/useSnapGridOverlay";
import type { RenderedMapScene } from "@/components/map/pixi/renderMapScene";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";

class GridGraphics {
  parent: GridWorld | null = null;
  readonly clear = jest.fn();
  readonly moveTo = jest.fn().mockReturnThis();
  readonly lineTo = jest.fn().mockReturnThis();
  readonly stroke = jest.fn();
  readonly destroy = jest.fn();
}

class GridWorld {
  readonly addChildAt = jest.fn<void, [GridGraphics, number]>((graphics) => {
    graphics.parent = this;
  });
  readonly removeChild = jest.fn((graphics: GridGraphics) => {
    graphics.parent = null;
  });
}

function setup() {
  const world = new GridWorld();
  const props: Parameters<typeof useSnapGridOverlay>[0] = {
    runtime: { constructors: { Graphics: GridGraphics } } as unknown as PixiRuntime,
    scene: { worldContainer: world } as unknown as RenderedMapScene,
    viewport: { offsetX: 0, offsetY: 0, scale: 1 },
    screenSize: { width: 16, height: 8 },
    layoutMode: "manual",
    snapPrefs: { enabled: true, showGrid: true, gridStep: 8 },
  };
  return { world, props };
}

it("draws world-aligned lines behind the map and reuses geometry for an unchanged transform", () => {
  const { world, props } = setup();
  const { rerender } = renderHook(useSnapGridOverlay, { initialProps: props });
  const [[graphic, layer]] = world.addChildAt.mock.calls;

  expect(layer).toBe(0);
  expect(graphic).toMatchObject({ label: "snap-grid", eventMode: "none" });
  expect(graphic.moveTo.mock.calls).toEqual([[0, 0], [8, 0], [16, 0], [0, 0], [0, 8]]);
  expect(graphic.lineTo.mock.calls).toEqual([[0, 8], [8, 8], [16, 8], [16, 0], [16, 8]]);

  rerender({ ...props, viewport: { ...props.viewport } });
  expect(graphic.clear).toHaveBeenCalledTimes(1);

  rerender({ ...props, viewport: { ...props.viewport, offsetX: 8 } });
  expect(graphic.clear).toHaveBeenCalledTimes(2);
  expect(graphic.moveTo.mock.calls.slice(5)).toEqual([[-8, 0], [0, 0], [8, 0], [-8, 0], [-8, 8]]);

  rerender({ ...props, snapPrefs: { ...props.snapPrefs, gridStep: 16 } });
  expect(graphic.clear).toHaveBeenCalledTimes(3);
  expect(graphic.moveTo.mock.calls.slice(10)).toEqual([[0, 0], [16, 0], [0, 0], [0, 16]]);
});

it("moves the grid to a replacement world and destroys it when switching to auto layout", () => {
  const { world, props } = setup();
  const { rerender } = renderHook(useSnapGridOverlay, { initialProps: props });
  const [[graphic]] = world.addChildAt.mock.calls;
  const destination = new GridWorld();
  const scene = { worldContainer: destination } as unknown as RenderedMapScene;

  rerender({ ...props, scene });
  expect(world.removeChild).toHaveBeenCalledWith(graphic);
  expect(destination.addChildAt).toHaveBeenCalledWith(graphic, 0);
  expect(graphic.destroy).not.toHaveBeenCalled();

  rerender({ ...props, scene, layoutMode: "auto" });
  expect(destination.removeChild).toHaveBeenCalledWith(graphic);
  expect(graphic.destroy).toHaveBeenCalledTimes(1);

  rerender({ ...props, scene });
  expect(destination.addChildAt).toHaveBeenCalledTimes(2);
  expect(destination.addChildAt.mock.calls[1][0]).not.toBe(graphic);
});

it("clears stale grid geometry when the grid step cannot produce a valid line range", () => {
  const { world, props } = setup();
  const { rerender } = renderHook(useSnapGridOverlay, { initialProps: props });
  const [[graphic]] = world.addChildAt.mock.calls;
  graphic.stroke.mockClear();

  rerender({ ...props, snapPrefs: { ...props.snapPrefs, gridStep: 0 } });

  expect(graphic.clear).toHaveBeenCalledTimes(2);
  expect(graphic.stroke).not.toHaveBeenCalled();
});

it("unmount 時にグリッドを world から外して破棄する", () => {
  const { world, props } = setup();
  const { unmount } = renderHook(useSnapGridOverlay, { initialProps: props });
  const [[graphic]] = world.addChildAt.mock.calls;

  unmount();

  expect(world.removeChild).toHaveBeenCalledWith(graphic);
  expect(graphic.destroy).toHaveBeenCalledTimes(1);
});
