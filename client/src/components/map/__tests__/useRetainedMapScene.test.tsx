import { renderHook } from "@testing-library/react";
import { INITIAL_VIEWPORT } from "@/components/map/mapViewport";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";
import { createPixiTestHarness } from "@/components/map/pixi/testing/pixiTestHarness";
import { useRenderedMapScene, type UseRenderedMapSceneOptions } from "@/components/map/useRenderedMapScene";
import { createTestNode } from "@/testing/createTestNode";

function setup() {
  const harness = createPixiTestHarness();
  const initial: UseRenderedMapSceneOptions = {
    runtime: harness as unknown as PixiRuntime,
    viewport: INITIAL_VIEWPORT,
    viewportRef: { current: INITIAL_VIEWPORT },
    screenSize: null,
    options: {
      nodes: [createTestNode({ id: 1 }), createTestNode({ id: 2, x: 250, parentId: 1 })],
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      highlightNodeIds: new Set(),
      pinnedNodeIds: new Set(),
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      taskProgress: new Map(),
      commentNodeCounts: new Map(),
      learnDisplay: { learningActive: false, revealedNodeIds: new Set() },
      createNodePointerDownHandler: () => jest.fn(),
    },
  };
  return { harness, initial };
}

it("ノードの移動と矩形選択では world、本体 Graphics、Text を再利用する", () => {
  const { harness, initial } = setup();
  const { result, rerender } = renderHook(useRenderedMapScene, { initialProps: initial });
  const scene = result.current!;
  const textCount = harness.Text.mock.calls.length;
  const graphicsCount = harness.Graphics.mock.calls.length;
  const edge = harness.Graphics.mock.results.find(({ value }) => value.bezierCurveTo.mock.calls.length)!.value;
  const [parent, child] = initial.options.nodes;
  const moving = { ...initial.options, nodes: [parent!, { ...child!, x: 320 }] };
  rerender({ ...initial, options: moving });
  expect(result.current).toBe(scene);
  expect(harness.Text).toHaveBeenCalledTimes(textCount);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount);
  expect(edge.bezierCurveTo).toHaveBeenCalledTimes(2);

  const marquee = scene.worldContainer.children.at(-1)! as unknown as {
    rect: jest.Mock;
    clear: jest.Mock;
  };
  const grid = new harness.Graphics();
  scene.worldContainer.addChildAt(grid, 0);
  const rect = { x: 10, y: 20, width: 30, height: 40 };
  rerender({ ...initial, options: { ...moving, marqueeRect: rect } });
  rerender({ ...initial, options: { ...moving, marqueeRect: { ...rect, x: 15 } } });
  rerender({ ...initial, options: { ...moving, marqueeRect: { ...rect, x: Infinity } } });
  rerender({ ...initial, options: moving });
  expect(marquee.rect.mock.calls).toEqual([[10, 20, 30, 40], [15, 20, 30, 40]]);
  expect(marquee.clear).toHaveBeenCalledTimes(4);
  expect(scene.worldContainer.children[0]).toBe(grid);
  expect(result.current).toBe(scene);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount + 1);
  expect(harness.Text).toHaveBeenCalledTimes(textCount);
});

it("runtime の交換と解放で world を一度だけ破棄する", () => {
  const { harness, initial } = setup();
  const { result, rerender, unmount } = renderHook(useRenderedMapScene, { initialProps: initial });
  const oldWorld = result.current!.worldContainer;
  const grid = new harness.Graphics();
  oldWorld.addChildAt(grid, 0);
  const next = createPixiTestHarness();
  rerender({ ...initial, runtime: next as unknown as PixiRuntime });
  expect(result.current!.worldContainer).not.toBe(oldWorld);
  expect(oldWorld.destroy).toHaveBeenCalledTimes(1);
  expect(harness.children).not.toContain(oldWorld);
  expect(oldWorld.children).not.toContain(grid);
  expect(grid.destroy).not.toHaveBeenCalled();
  const newWorld = result.current!.worldContainer;
  newWorld.destroy({ children: true });
  unmount();
  expect(newWorld.destroy).toHaveBeenCalledTimes(1);
});

it("ズームで presence の半径と線幅だけを更新する", () => {
  const { harness, initial } = setup();
  const visibleNodeIds = new Set([1]);
  const inputs: UseRenderedMapSceneOptions = {
    ...initial,
    options: { ...initial.options, visibleNodeIds },
    presenceVisibility: {
      resolutionMode: "auto",
      collapseVisibleNodeIds: new Set([1, 2]),
      depthVisibleNodeIds: new Set([1, 2]),
      focusVisibleNodeIds: null,
    },
  };
  const { result, rerender } = renderHook(useRenderedMapScene, { initialProps: inputs });
  const scene = result.current;
  const textCount = harness.Text.mock.calls.length;
  const graphicsCount = harness.Graphics.mock.calls.length;
  const viewport = { ...INITIAL_VIEWPORT, scale: 0.5 };
  inputs.viewportRef.current = viewport;
  rerender({ ...inputs, viewport });
  expect(result.current).toBe(scene);
  expect(harness.Text).toHaveBeenCalledTimes(textCount);
  const [edge, marker] = harness.Graphics.mock.results.slice(graphicsCount).map(({ value }) => value);
  expect(edge.stroke).toHaveBeenCalledWith(expect.objectContaining({ width: 2 }));
  expect(marker.circle).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 6);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount + 2);
});

function setupPan(count = 1) {
  const { initial, harness } = setup();
  const nodes = Array.from({ length: count + 1 }, (_, i) =>
    createTestNode({ id: i + 1, x: i === count ? 5000 : 10, y: 10 }));
  initial.options.nodes = nodes;
  initial.screenSize = { width: 500, height: 500 };
  const hook = renderHook(useRenderedMapScene, { initialProps: initial });
  const layer = hook.result.current!.worldContainer.children[4]!;
  function pan(offsetX: number, options = initial.options) {
    const viewport = { ...INITIAL_VIEWPORT, offsetX };
    initial.viewportRef.current = viewport;
    hook.rerender({ ...initial, viewport, options });
  }
  return { ...hook, harness, initial, nodes, layer, pan };
}

it("パン往復2周目は Text を生成せず、待機ノードを描画・入力対象から外す", () => {
  const { harness, result, layer, pan } = setupPan();
  const first = layer.children[0]!;
  pan(-5000);
  expect(layer.children).not.toContain(first);
  expect(result.current!.visibilityTargets.has("node:1")).toBe(false);
  pan(0);
  harness.Text.mockClear();
  pan(-5000);
  pan(0);
  expect(harness.Text).not.toHaveBeenCalled();
  expect(layer.children[0]).toBe(first);
  expect(first.eventMode).toBe("static");
});

it("待機128件を超えた古い順に解放し、復帰対象を先に確保する", () => {
  const { layer, pan } = setupPan(129);
  const originals = [...layer.children];
  pan(-5000);
  expect(originals.filter(node => node.destroyed)).toEqual([originals[0]]);
  pan(0);
  expect(layer.children[0]).not.toBe(originals[0]);
  originals.slice(1).forEach((node, i) => expect(layer.children[i + 1]).toBe(node));
});

it("待機中の削除で解放し、変更したラベルは復帰時に差し替える", () => {
  const { layer, pan, initial, nodes, harness } = setupPan(2);
  const [removed, changed] = layer.children;
  pan(-5000);
  const options = { ...initial.options, nodes: [{ ...nodes[1]!, label: "更新" }, nodes[2]!] };
  pan(-5000, options);
  expect(removed!.destroyed).toBe(true);
  expect(changed!.destroyed).toBe(false);
  pan(0, options);
  expect(changed!.destroyed).toBe(true);
  expect(harness.Text).toHaveBeenLastCalledWith(expect.objectContaining({ text: "更新" }));
});

it("親が先に破棄されても待機分を解放する", () => {
  const { result, layer, pan, unmount } = setupPan();
  const first = layer.children[0]!;
  pan(-5000);
  expect(first.destroyed).toBe(false);
  result.current!.worldContainer.destroy({ children: true });
  unmount();
  expect(first.destroy).toHaveBeenCalledTimes(1);
});

it("同じ runtime でもマップ切替で待機ノードを解放する", () => {
  const { initial, layer, pan, rerender } = setupPan();
  const first = layer.children[0]!;
  pan(-5000);
  expect(first.destroyed).toBe(false);
  rerender({ ...initial, mapId: "next" });
  expect(first.destroy).toHaveBeenCalledTimes(1);
});
