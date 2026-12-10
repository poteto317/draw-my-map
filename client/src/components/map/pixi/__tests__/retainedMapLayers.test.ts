import * as nodeRenderers from "@/components/map/pixi/renderMapNodes";
import * as edgeRenderers from "@/components/map/pixi/renderMapEdges";
import { createPixiTestHarness } from "../testing/pixiTestHarness";
import { createTestNode } from "@/testing/createTestNode";
import type { Texture } from "pixi.js";
import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";
import {
  resetFederatedPointerTypeForHitTest,
  setFederatedPointerTypeForHitTest,
} from "@/components/map/pixi/federatedPointerTypeScope";

const parent = createTestNode({ id: 1, x: 30, y: 40, width: 100, height: 50 });
const child = createTestNode({ id: 2, parentId: 1, x: 250, y: 140, width: 100, height: 50 });

function nodeOptions(): nodeRenderers.RenderMapNodesOptions {
  return {
    nodes: [parent, child],
    learnDisplay: { learningActive: false, revealedNodeIds: new Set() },
    taskProgress: new Map(),
    selectedNodeIds: [],
    editingNodeId: null,
    connectionTargetNodeId: null,
    siblingReorderSourceNodeId: null,
    onNodePointerDown: jest.fn(),
    highlightNodeIds: new Set(),
    pinnedNodeIds: new Set(),
    commentNodeCounts: new Map(),
  };
}

describe("retained Pixi layers", () => {
  it("位置だけの変更は同じノードとターゲットを移動し、イベントは最新の処理を呼ぶ", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const original = nodeOptions();
    const targets = renderer.update(original);
    const [parentContainer, childContainer] = layer.children;
    const textCount = pixi.Text.mock.calls.length;
    const graphicsCount = pixi.Graphics.mock.calls.length;

    const onNodePointerDown = jest.fn();
    const updated = renderer.update({
      ...original,
      nodes: [{ ...parent, x: 75 }, child],
      onNodePointerDown,
    });

    expect(updated).toBe(targets);
    expect(layer.children[0]).toBe(parentContainer);
    expect(parentContainer.position.set).toHaveBeenLastCalledWith(75, 40);
    expect(childContainer.position.set).toHaveBeenCalledTimes(1);
    expect(pixi.Text).toHaveBeenCalledTimes(textCount);
    expect(pixi.Graphics).toHaveBeenCalledTimes(graphicsCount);
    expect(pixi.Graphics.mock.results[0].value.rect).toHaveBeenCalledWith(0, 0, 100, 50);
    const pointer = {};
    pixi.containerHandlers[1].pointerdown(pointer);
    expect(onNodePointerDown).toHaveBeenCalledWith(1, pointer);
    expect(original.onNodePointerDown).not.toHaveBeenCalled();
  });

  it("選択したノードだけ差し替え、並び順とローカル座標のヒット範囲を保つ", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const options = nodeOptions();
    const previous = renderer.update(options);
    const [oldParent, oldChild] = layer.children;
    const onResizeHandlePointerDown = jest.fn();

    const selected = renderer.update({ ...options, nodes: [child, parent], selectedNodeIds: [1], resizeHandlesEnabled: true, onResizeHandlePointerDown });
    expect(layer.children[0]).toBe(oldChild);
    expect(layer.children[1]).not.toBe(oldParent);
    expect(oldParent.destroy).toHaveBeenCalledTimes(1);
    expect(selected.get("node:2")).toBe(previous.get("node:2"));
    const [newChild, selectedParent] = layer.children;
    expect(selectedParent.hitArea.contains(-3, 25)).toBe(true);
    try {
      setFederatedPointerTypeForHitTest("touch");
      expect(selectedParent.hitArea.contains(-5, 25)).toBe(true);
    } finally {
      resetFederatedPointerTypeForHitTest();
    }
    previous.get("node:1")?.setOpacity(0.25);
    previous.get("node:1")?.setInteractive(false);
    previous.get("node:1")?.setRendered(false);
    expect(oldParent).toMatchObject({ alpha: 1, visible: true, eventMode: "static" });

    const onlyChild = renderer.update({ ...options, nodes: [child] });
    expect(layer.children).toEqual([newChild]);
    expect(onlyChild.has("node:1")).toBe(false);
    expect(selectedParent.destroy).toHaveBeenCalledTimes(1);
  });

  it("テクスチャが差し替わったノードだけ描き直し、共有テクスチャは破棄しない", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const originalTexture = { destroy: jest.fn() } as unknown as Texture;
    const replacementTexture = {} as Texture;
    const childTexture = {} as Texture;
    const options = {
      ...nodeOptions(),
      nodes: [{ ...parent, illustration: "parent" }, { ...child, illustration: "child" }],
      illustrationTextures: new Map([["parent", originalTexture], ["child", childTexture]]),
    };
    const previous = renderer.update(options);
    const [originalParent, originalChild] = layer.children;

    const next = renderer.update({
      ...options,
      illustrationTextures: new Map([["parent", replacementTexture], ["child", childTexture]]),
    });

    expect(next.get("node:1")).not.toBe(previous.get("node:1"));
    expect(next.get("node:2")).toBe(previous.get("node:2"));
    expect(layer.children[1]).toBe(originalChild);
    expect(originalParent.destroy).toHaveBeenCalledWith({ children: true, context: true });
    expect(originalTexture.destroy).not.toHaveBeenCalled();
    expect(pixi.Sprite.mock.calls).toEqual([[originalTexture], [childTexture], [replacementTexture]]);
  });

  it("親子線の Graphics は端点移動で再利用し、強調の透過とフェードを合成する", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = edgeRenderers.createRetainedMapEdges(layer, pixi.constructors as never);
    const highlights = new Set<number>();
    const targets = renderer.update([parent, child], undefined, highlights);
    const edge = pixi.Graphics.mock.results[0].value;
    expect(edge.bezierCurveTo).toHaveBeenLastCalledWith(190, 65, 190, 165, 250, 165);
    const target = targets.get("edge:2")!;
    target.setOpacity(0.5);

    expect(renderer.update([parent, { ...child, x: 370 }], undefined, new Set([1]))).toBe(targets);
    expect(pixi.Graphics).toHaveBeenCalledTimes(1);
    expect(edge.clear).toHaveBeenCalledTimes(1);
    expect(edge.bezierCurveTo).toHaveBeenLastCalledWith(250, 65, 250, 165, 370, 165);
    expect(edge.alpha).toBe(0.5 * HIGHLIGHT_DIM_ALPHA);
    target.setOpacity(0.2);
    expect(edge.alpha).toBe(0.2 * HIGHLIGHT_DIM_ALPHA);

    expect(renderer.update([child], undefined, highlights).size).toBe(0);
    expect(edge.destroy).toHaveBeenCalledTimes(1);
    target.setOpacity(1);
    target.setRendered(false);
    expect(edge).toMatchObject({ alpha: 0.2 * HIGHLIGHT_DIM_ALPHA, visible: true });
  });
});
