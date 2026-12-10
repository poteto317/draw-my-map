import type { MarqueeRect } from "@/components/map/pixi/marqueeSelectGesture";
import { INITIAL_VIEWPORT } from "@/components/map/mapViewport";
import { collectVisibleMapKeys } from "@/components/map/pixi/mapVisibilityKeys";
import { COMMENT_BADGE_RADIUS } from "@/components/map/pixi/renderMapNodes";
import { createMapSceneRenderer, type RenderMapSceneOptions } from "@/components/map/pixi/renderMapScene";
import { createPixiTestHarness } from "../testing/pixiTestHarness";
import type { Node } from "@/types/node";
import { createTestNode } from "@/testing/createTestNode";

const inactiveLearnDisplay = { learningActive: false, revealedNodeIds: new Set<number>() };
const emptyTaskProgress = new Map<number, { percent: number; remaining: number }>();

const nodes: Node[] = [
  createTestNode({
    id: 1, parentId: null, x: 50, y: 30,
    width: 100, height: 60, label: "親",
  }),
  createTestNode({
    id: 2, parentId: 1, x: 270, y: 30,
    width: 100, height: 60, label: "子",
  }),
];

type Harness = ReturnType<typeof createPixiTestHarness>;
type RenderedObject = { alpha: number; visible: boolean; eventMode: string };

function draw(harness: Harness, options: RenderMapSceneOptions, marqueeRect: MarqueeRect | null = null) {
  const renderer = createMapSceneRenderer(harness.app as never, harness.constructors as never);
  const scene = renderer.update(options);
  renderer.updateMarquee(marqueeRect);
  return scene;
}

function sceneLayers(harness: Harness): Array<Harness["containers"][number]> {
  return harness.containers[0].children as Harness["containers"];
}

describe("createMapSceneRenderer", () => {
  it("外部の描画を保ち、world 内のエッジをノードより背面に配置する", () => {
    const harness = createPixiTestHarness();
    const previousChild = { destroy: jest.fn() };
    harness.children.push(previousChild);

    const scene = draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    });

    const world = harness.containers[0];
    expect(scene.worldContainer).toBe(world);
    expect([...scene.visibilityTargets.keys()]).toEqual(["edge:2", "node:1", "node:2"]);
    expect(previousChild.destroy).not.toHaveBeenCalled();
    expect(harness.children[0]).toBe(previousChild);
    expect(harness.stage.addChild).toHaveBeenCalledWith(world);
    const [, , edgeLayer, , nodeLayer] = sceneLayers(harness);
    expect(edgeLayer?.children).toEqual([harness.Graphics.mock.results[1].value]);
    expect(nodeLayer?.children).toHaveLength(2);
  });

  it("viewportを適用したworld containerへエッジとノードを描画する", () => {
    const harness = createPixiTestHarness();
    const viewport = { offsetX: 30, offsetY: -10, scale: 2 };

    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport,
    });

    const world = harness.containers[0];
    expect(world.position.set).toHaveBeenCalledWith(30, -10);
    expect(world.scale.set).toHaveBeenCalledWith(2);
    expect(harness.stage.addChild).toHaveBeenCalledWith(world);
  });

  it("ノードが空でもworld containerをstageへ追加する", () => {
    const harness = createPixiTestHarness();

    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes: [],
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    });

    expect(harness.stage.removeChildren).not.toHaveBeenCalled();
    expect(harness.stage.addChild).toHaveBeenCalledTimes(1);
    expect(harness.stage.addChild).toHaveBeenCalledWith(harness.containers[0]);
  });

  it("visibleNodeIdsをノードとエッジの描画へ反映する", () => {
    const harness = createPixiTestHarness();
    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes, taskProgress: emptyTaskProgress, selectedNodeIds: [], editingNodeId: null, connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null, siblingReorderIndicator: null, onNodePointerDown: jest.fn(), viewport: INITIAL_VIEWPORT, visibleNodeIds: new Set([2]),
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
    });

    expect(harness.Graphics).toHaveBeenCalledTimes(4);
    expect(sceneLayers(harness)[4]?.children[0]).toMatchObject({ alpha: 0, visible: false, eventMode: "none" });
  });

  it("全targetの初期状態を共通visible key policyと一致させる", () => {
    const harness = createPixiTestHarness();
    const hiddenChild = { ...nodes[1], id: 3 };
    const sceneNodes = [...nodes, hiddenChild];
    const visibleNodeIds = new Set([1, 2]);

    const scene = draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes: sceneNodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
      visibleNodeIds,
    });
    const [, , edgeLayer, , nodeLayer] = sceneLayers(harness);
    const renderedObjects = new Map<string, RenderedObject>([
      ["edge:2", edgeLayer!.children[0] as RenderedObject],
      ["edge:3", edgeLayer!.children[1] as RenderedObject],
      ["node:1", nodeLayer!.children[0] as RenderedObject],
      ["node:2", nodeLayer!.children[1] as RenderedObject],
      ["node:3", nodeLayer!.children[2] as RenderedObject],
    ]);
    const visibleKeys = collectVisibleMapKeys(sceneNodes, visibleNodeIds);

    expect([...scene.visibilityTargets.keys()]).toEqual([...renderedObjects.keys()]);
    for (const [key, renderedObject] of renderedObjects) {
      const isVisible = visibleKeys.has(key);
      expect(renderedObject).toMatchObject({
        alpha: isVisible ? 1 : 0,
        visible: isVisible,
        eventMode: key.startsWith("node:") && isVisible ? "static" : "none",
      });
    }
  });

  it("挿入位置の線をノードより後にworldへ追加し、可視性のターゲットには入れない", () => {
    const harness = createPixiTestHarness();

    const scene = draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: 2,
      siblingReorderIndicator: { left: 262, right: 378, y: 110 },
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    });

    const layers = sceneLayers(harness);
    const nodeLayer = layers[4]!;
    const reorderLayer = layers[6]!;
    const line = reorderLayer.children[0] as { rect: jest.Mock };
    expect(line.rect).toHaveBeenCalledWith(262, 107, 116, 6);
    expect(reorderLayer.children).toEqual([line]);
    expect(layers.indexOf(nodeLayer)).toBeLessThan(layers.indexOf(reorderLayer));
    expect([...scene.visibilityTargets.keys()]).toEqual(["edge:2", "node:1", "node:2"]);
  });

  it("siblingReorderIndicatorがnullなら線を追加しない", () => {
    const harness = createPixiTestHarness();

    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: 2,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    });

    expect(harness.Graphics).toHaveBeenCalledTimes(4);
    expect(sceneLayers(harness)[6]?.children).toEqual([]);
  });

  it("marqueeRect があるときラバーバンドをノードより後に重ねる", () => {
    const harness = createPixiTestHarness();

    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    }, { x: 10, y: 20, width: 100, height: 40 });

    const world = harness.containers[0];
    const band = harness.Graphics.mock.results[0].value;
    expect(band.rect).toHaveBeenCalledWith(10, 20, 100, 40);
    expect(world.children.at(-1)).toBe(band);
  });

  it("presence 線は通常 nodes の前、点は通常 nodes の後に載せる", () => {
    const harness = createPixiTestHarness();

    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
      pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
      presenceNodeIds: new Set([2]),
      presenceEdgeChildIds: [2],
    });

    const layers = sceneLayers(harness);
    const [, , fullEdges, presenceEdges, nodeLayer, presenceMarkers] = layers;
    expect(presenceEdges?.eventMode).toBe("none");
    expect(presenceMarkers?.eventMode).toBe("none");
    expect(presenceEdges?.children).toHaveLength(1);
    expect(presenceMarkers?.children).toHaveLength(1);
    expect(layers.indexOf(fullEdges!)).toBeLessThan(layers.indexOf(presenceEdges!));
    expect(layers.indexOf(presenceEdges!)).toBeLessThan(layers.indexOf(nodeLayer!));
    expect(layers.indexOf(nodeLayer!)).toBeLessThan(layers.indexOf(presenceMarkers!));
  });

  it("presence オプション欠落時はマーカー層を描かない", () => {
    const harness = createPixiTestHarness();

    draw(harness, {
      commentNodeCounts: new Map(),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
      pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    });

    expect(sceneLayers(harness)[3]?.children).toEqual([]);
    expect(sceneLayers(harness)[5]?.children).toEqual([]);
  });

  it("commentNodeCounts をノードの描画へ渡し、件数のあるノードにだけバッジを描く", () => {
    const harness = createPixiTestHarness();

    draw(harness, {
      commentNodeCounts: new Map([[2, 5]]),
      learnDisplay: inactiveLearnDisplay,
      nodes,
      taskProgress: emptyTaskProgress,
      selectedNodeIds: [],
      editingNodeId: null,
      connectionTargetNodeId: null,
      siblingReorderSourceNodeId: null,
      siblingReorderIndicator: null,
      highlightNodeIds: new Set<number>(),
      pinnedNodeIds: new Set<number>(),
      onNodePointerDown: jest.fn(),
      viewport: INITIAL_VIEWPORT,
    });

    const circles = harness.Graphics.mock.results
      .map((result) => result.value as { circle: jest.Mock })
      .filter((graphics) => graphics.circle.mock.calls.length > 0);
    expect(circles).toHaveLength(1);
    expect(circles[0].circle).toHaveBeenCalledWith(0, 60, COMMENT_BADGE_RADIUS);
    const texts = harness.Text.mock.calls.map(([options]: [{ text: string }]) => options.text);
    expect(texts).toContain("5");
  });
});

function createAuxiliaryScene() {
  const harness = createPixiTestHarness();
  const renderer = createMapSceneRenderer(harness.app as never, harness.constructors as never);
  const options: RenderMapSceneOptions = {
    commentNodeCounts: new Map(),
    learnDisplay: inactiveLearnDisplay,
    nodes: [
      ...nodes,
      createTestNode({ id: 3, x: 155, y: 30 }),
      createTestNode({ id: 4, x: 500, y: 30 }),
    ],
    taskProgress: emptyTaskProgress,
    selectedNodeIds: [],
    editingNodeId: null,
    connectionTargetNodeId: null,
    siblingReorderSourceNodeId: null,
    siblingReorderIndicator: null,
    highlightNodeIds: new Set<number>(),
    pinnedNodeIds: new Set<number>(),
    onNodePointerDown: jest.fn(),
    viewport: INITIAL_VIEWPORT,
    visibleNodeIds: new Set([1, 2, 3]),
    groups: [{ id: 5, nodeIds: [1, 2, 3], label: "枠" }],
    relations: [
      { id: 6, fromId: 1, toId: 2, kind: "related", directed: false },
      { id: 7, fromId: 1, toId: 4, kind: "related", directed: true },
    ],
  };
  renderer.update(options);
  return { harness, renderer, options };
}

it("グループの AABB が変わらない内側のノード移動では枠とラベルを再利用する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  const [groupLayer] = sceneLayers(harness);
  const group = groupLayer!.children[0];
  const graphicsCount = harness.Graphics.mock.calls.length;
  const textCount = harness.Text.mock.calls.length;
  renderer.update({ ...options, nodes: options.nodes.map((node) => node.id === 3 ? { ...node, x: 160 } : node) });
  expect(groupLayer!.children[0]).toBe(group);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount);
  expect(harness.Text).toHaveBeenCalledTimes(textCount);
});

it("非表示の関連線端点だけを移動しても描画中の関連線を再利用する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  const [, relationLayer] = sceneLayers(harness);
  const relation = relationLayer!.children[0];
  const graphicsCount = harness.Graphics.mock.calls.length;
  renderer.update({ ...options, nodes: options.nodes.map((node) => node.id === 4 ? { ...node, x: 600 } : node) });
  expect(relationLayer!.children[0]).toBe(relation);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount);
});

it.each(["x", "y", "width", "height"] as const)("矩形の %s が有限でない場合は再描画せずに消去する", (field) => {
  const { harness, renderer } = createAuxiliaryScene();
  const band = harness.Graphics.mock.results[0].value;
  const rect = { x: 10, y: 20, width: 100, height: 40 };
  const graphicsCount = harness.Graphics.mock.calls.length;
  renderer.updateMarquee(rect);
  renderer.updateMarquee({ ...rect, [field]: Infinity });

  expect(band.rect.mock.calls).toEqual([[10, 20, 100, 40]]);
  expect(band.clear).toHaveBeenCalledTimes(2);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount);
});

it("presence の中心が変わらないノードのサイズ変更では点と線を再利用する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  const current = { ...options, presenceNodeIds: new Set([2]), presenceEdgeChildIds: [2] };
  renderer.update(current);
  const [, , , lines, , points] = sceneLayers(harness);
  const line = lines!.children[0];
  const point = points!.children[0];

  renderer.update({
    ...current,
    nodes: current.nodes.map((node) => node.id === 2
      ? { ...node, x: node.x - 10, width: node.width + 20 }
      : node),
  });

  expect(lines!.children[0]).toBe(line);
  expect(points!.children[0]).toBe(point);
});

it("presence の半径と線幅が下限に達した後のズームでは Graphics を再利用する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  renderer.update({
    ...options,
    viewport: { ...options.viewport, scale: 2 },
    presenceNodeIds: new Set([2]),
    presenceEdgeChildIds: [2],
  });
  const [, , , lines, , points] = sceneLayers(harness);
  const line = lines!.children[0] as { stroke: jest.Mock };
  const point = points!.children[0] as { circle: jest.Mock };
  expect(line.stroke).toHaveBeenCalledWith(expect.objectContaining({ width: 0.5 }));
  expect(point.circle).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 2);
  const graphicsCount = harness.Graphics.mock.calls.length;

  renderer.updateViewport({ ...options.viewport, scale: 3 });

  expect(lines!.children[0]).toBe(line);
  expect(points!.children[0]).toBe(point);
  expect(harness.Graphics).toHaveBeenCalledTimes(graphicsCount);
});

it("selectedRelationId が変わると関連線を描き直して古い Graphics を破棄する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  const [, relationLayer] = sceneLayers(harness);
  const [oldRelation] = relationLayer!.children as Array<{ destroy: jest.Mock }>;

  renderer.update({ ...options, selectedRelationId: 6 });

  expect(oldRelation!.destroy).toHaveBeenCalledTimes(1);
  expect(relationLayer!.children[0]).not.toBe(oldRelation);
  const redrawn = relationLayer!.children[0] as { stroke: jest.Mock };
  expect(redrawn.stroke).toHaveBeenCalledWith(expect.objectContaining({ width: 4 }));
});

it("selectedGroupId が変わるとグループの枠を描き直して古い Graphics を破棄する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  const [groupLayer] = sceneLayers(harness);
  const oldGroup = groupLayer!.children[0] as { destroy: jest.Mock };
  const graphicsCount = harness.Graphics.mock.calls.length;

  renderer.update({ ...options, selectedGroupId: 5 });

  expect(oldGroup.destroy).toHaveBeenCalledTimes(1);
  expect(groupLayer!.children[0]).not.toBe(oldGroup);
  expect(harness.Graphics.mock.calls.length).toBeGreaterThan(graphicsCount);
});

it("siblingReorderIndicator が非 null から null になると古い線を取り除いて破棄する", () => {
  const { harness, renderer, options } = createAuxiliaryScene();
  renderer.update({ ...options, siblingReorderSourceNodeId: 2, siblingReorderIndicator: { left: 262, right: 378, y: 110 } });
  const reorderLayer = sceneLayers(harness)[6]!;
  const line = reorderLayer.children[0] as { destroy: jest.Mock };
  expect(line).toBeDefined();

  renderer.update(options);

  expect(reorderLayer.children).toEqual([]);
  expect(line.destroy).toHaveBeenCalledTimes(1);
});

it("destroy 後に update / updateViewport / updateMarquee を呼んでも例外を出さない", () => {
  const { renderer, options } = createAuxiliaryScene();
  const scene = renderer.update(options);

  renderer.destroy();

  expect(() => {
    expect(renderer.update(options)).toBe(scene);
    renderer.updateViewport({ ...options.viewport, scale: 2 });
    renderer.updateMarquee({ x: 0, y: 0, width: 10, height: 10 });
    renderer.destroy();
  }).not.toThrow();
});
