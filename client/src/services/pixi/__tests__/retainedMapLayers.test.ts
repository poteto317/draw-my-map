import * as nodeRenderers from "@/services/pixi/renderMapNodes";
import * as edgeRenderers from "@/services/pixi/renderMapEdges";
import { createPixiTestHarness } from "../testing/pixiTestHarness";
import { createTestNode } from "@/testing/createTestNode";
import type { Texture } from "pixi.js";
import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";
import {
  resetFederatedPointerTypeForHitTest,
  setFederatedPointerTypeForHitTest,
} from "@/services/pixi/federatedPointerTypeScope";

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

  const redrawCases: Array<[string, (options: nodeRenderers.RenderMapNodesOptions) => nodeRenderers.RenderMapNodesOptions]> = [
    ["幅", (o) => ({ ...o, nodes: [{ ...parent, width: 120 }] })],
    ["高さ", (o) => ({ ...o, nodes: [{ ...parent, height: 70 }] })],
    ["ラベル", (o) => ({ ...o, nodes: [{ ...parent, label: "変更後" }] })],
    ["文字サイズ", (o) => ({ ...o, nodes: [{ ...parent, labelFontSize: 24 }] })],
    ["太字", (o) => ({ ...o, nodes: [{ ...parent, labelBold: true }] })],
    ["下線", (o) => ({ ...o, nodes: [{ ...parent, labelUnderline: true }] })],
    ["イラストの有無", (o) => ({ ...o, nodes: [{ ...parent, illustration: "parent" }] })],
    ["種別", (o) => ({ ...o, nodes: [{ ...parent, kind: "idea" }] })],
    ["アイコン", (o) => ({ ...o, nodes: [{ ...parent, icon: "★" }] })],
    ["リンクの有無", (o) => ({ ...o, nodes: [{ ...parent, links: ["https://example.com/"] }] })],
    ["ピン留め", (o) => ({ ...o, pinnedNodeIds: new Set([1]) })],
    ["タスク進捗", (o) => ({ ...o, taskProgress: new Map([[1, { percent: 50, remaining: 2 }]]) })],
    ["コメント件数", (o) => ({ ...o, commentNodeCounts: new Map([[1, 3]]) })],
    ["編集中", (o) => ({ ...o, editingNodeId: 1 })],
    ["選択", (o) => ({ ...o, selectedNodeIds: [1] })],
    ["接続先", (o) => ({ ...o, connectionTargetNodeId: 1 })],
    ["ロック", (o) => ({ ...o, nodes: [{ ...parent, locked: true }] })],
    ["兄弟並べ替えの移動元", (o) => ({ ...o, siblingReorderSourceNodeId: 1 })],
    ["強調による減光", (o) => ({ ...o, highlightNodeIds: new Set([99]) })],
    ["学習モードの伏せ字", (o) => ({ ...o, learnDisplay: { learningActive: true, revealedNodeIds: new Set<number>() } })],
    ["リサイズハンドル", (o) => ({
      ...o,
      selectedNodeIds: [1],
      resizeHandlesEnabled: true,
      onResizeHandlePointerDown: jest.fn(),
    })],
  ];

  it.each(redrawCases)("描画に使う入力（%s）が変わったノードは表示を作り直して古い表示を破棄する", (_name, change) => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const base = { ...nodeOptions(), nodes: [parent] };
    const previous = renderer.update(base);
    const [original] = layer.children;

    const next = renderer.update(change(base));

    expect(layer.children).toHaveLength(1);
    expect(layer.children[0]).not.toBe(original);
    expect(original.destroy).toHaveBeenCalledTimes(1);
    expect(next.get("node:1")).not.toBe(previous.get("node:1"));
  });

  it.each([
    ["割合", { percent: 60, remaining: 2 }],
    ["残り", { percent: 50, remaining: 1 }],
  ])("進捗の%sだけが変わっても表示を作り直す", (_name, progress) => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const base = { ...nodeOptions(), nodes: [parent], taskProgress: new Map([[1, { percent: 50, remaining: 2 }]]) };
    renderer.update(base);
    const [original] = layer.children;

    renderer.update({ ...base, taskProgress: new Map([[1, progress]]) });

    expect(layer.children[0]).not.toBe(original);
  });

  it("学習モードで答えを表示したノードは表示を作り直す", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const hidden = {
      ...nodeOptions(),
      nodes: [parent],
      learnDisplay: { learningActive: true, revealedNodeIds: new Set<number>() },
    };
    renderer.update(hidden);
    const [original] = layer.children;

    renderer.update({ ...hidden, learnDisplay: { learningActive: true, revealedNodeIds: new Set([1]) } });

    expect(layer.children[0]).not.toBe(original);
    expect(original.destroy).toHaveBeenCalledTimes(1);
  });

  it("描画に関係しない変更（位置のみ）では表示を作り直さない", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const base = { ...nodeOptions(), nodes: [parent] };
    renderer.update(base);
    const [original] = layer.children;

    renderer.update({ ...base, nodes: [{ ...parent, x: 500, y: 600 }] });

    expect(layer.children[0]).toBe(original);
    expect(original.destroy).not.toHaveBeenCalled();
    expect(original.position.set).toHaveBeenLastCalledWith(500, 600);
  });

  it("表示の可否だけが変わる通常のノードは同じ Container を使い回し、可視性はターゲットで切り替える", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const base = { ...nodeOptions(), nodes: [parent] };
    const shown = renderer.update({ ...base, visibleKeys: new Set(["node:1"]) });
    const [original] = layer.children;

    const hidden = renderer.update({ ...base, visibleKeys: new Set<string>() });

    expect(layer.children[0]).toBe(original);
    expect(original.destroy).not.toHaveBeenCalled();
    expect(hidden.get("node:1")).toBe(shown.get("node:1"));
    hidden.get("node:1")?.setRendered(false);
    hidden.get("node:1")?.setOpacity(0);
    expect(original).toMatchObject({ alpha: 0, visible: false });
  });

  it("表示の可否が変わると、進捗やコメント件数を持つノードは表示を作り直す", () => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const base = {
      ...nodeOptions(),
      nodes: [parent],
      taskProgress: new Map([[1, { percent: 50, remaining: 2 }]]),
      commentNodeCounts: new Map([[1, 3]]),
    };
    renderer.update({ ...base, visibleKeys: new Set(["node:1"]) });
    const [shown] = layer.children;
    expect(shown).toMatchObject({ alpha: 1, visible: true });

    renderer.update({ ...base, visibleKeys: new Set<string>() });
    const [hidden] = layer.children;
    expect(hidden).not.toBe(shown);
    expect(shown.destroy).toHaveBeenCalledTimes(1);
    expect(hidden).toMatchObject({ alpha: 0, visible: false, eventMode: "none" });

    renderer.update({ ...base, visibleKeys: new Set(["node:1"]) });
    expect(layer.children[0]).not.toBe(hidden);
    expect(hidden.destroy).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Partial<nodeRenderers.RenderMapNodesOptions>]>([
    ["進捗", { taskProgress: new Map([[1, { percent: 50, remaining: 2 }]]) }],
    ["コメント件数", { commentNodeCounts: new Map([[1, 3]]) }],
  ])("見えていないノードは、%sが変わっても表示を作り直さない", (_name, change) => {
    const pixi = createPixiTestHarness();
    const layer = new pixi.Container();
    const renderer = nodeRenderers.createRetainedMapNodes(layer, pixi.constructors as never);
    const base = { ...nodeOptions(), nodes: [parent], visibleKeys: new Set<string>() };
    renderer.update(base);
    const [original] = layer.children;

    renderer.update({ ...base, ...change });

    expect(layer.children[0]).toBe(original);
    expect(original.destroy).not.toHaveBeenCalled();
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
