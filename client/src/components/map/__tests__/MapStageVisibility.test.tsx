const inactiveLearnDisplay = { learningActive: false, revealedNodeIds: new Set<number>() };

import { act, fireEvent } from "@testing-library/react";
import { MapStage } from "@/components/map/MapStage";
import {
  renderedNodeContainers,
  mockNodePointerHandlers,
  mockStageBounds,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";
import { createTestMapHistoryLease } from "@/testing/createTestMapHistoryLease";

jest.mock("pixi.js", () => {
  const runtime = jest.requireActual<typeof import("@/components/map/testing/mapStageTestRuntime")>(
    "@/components/map/testing/mapStageTestRuntime",
  );
  return runtime.createMockPixiModule();
});

const defaultProps = {
  nodes: [] as Node[],
  focusRequest: null,
  selectedNodeId: null as number | null,
  onDoubleClick: jest.fn(),
  onAddChildNode: jest.fn(() => null),
  onAddSiblingNode: jest.fn(() => null),
  onSelectNode: jest.fn(),
  onUpdateLabel: jest.fn(() => true),
  onMoveNode: jest.fn(),
  onBeginNodeMove: createTestMapHistoryLease,
  documentRevision: 0,
  onConnectNodes: jest.fn(),
  onDeleteNode: jest.fn(),
  onCopySubtree: jest.fn(() => ({ ok: false, reason: "invalid" }) as const),
  onPasteSubtree: jest.fn(() => null),
  onClipboardNotice: jest.fn(),
  shortcutsEnabled: true,
  dialogMouseClickedAtRef: { current: null },
  layoutMode: "manual" as const,
  onReorderSibling: jest.fn(),
  onChangeNodeIndent: jest.fn(),
  onInsertParentNode: jest.fn(),
  labelEditRequest: null,
  highlightNodeIds: new Set<number>(),
  pinnedNodeIds: new Set<number>(),
  commentNodeCounts: new Map<number, number>(),
  layoutSnapPrefs: {
    enabled: false,
    showGrid: false,
    gridStep: 8,
  },
};

const sampleNodes: Node[] = [
  createTestNode({ id: 1, x: 50, y: 30, label: "ノード1" }),
  createTestNode({ id: 2, x: 200, y: 100, label: "ノード2" }),
];

beforeEach(() => {
  resetMapStageTestRuntime();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("MapStage visibility boundary", () => {
  it("visibility transitionでnodeとedgeを開始・80ms・160msに補間する", async () => {
    let now = 0;
    let nextFrameId = 1;
    const callbacks = new Map<number, FrameRequestCallback>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    });
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: jest.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        callbacks.set(id, callback);
        return id;
      }),
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true,
      value: jest.fn((id: number) => callbacks.delete(id)),
    });
    jest.spyOn(performance, "now").mockImplementation(() => now);
    const connectedNodes = [sampleNodes[0], { ...sampleNodes[1], parentId: 1 }];
    await renderReady(<MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={connectedNodes} visibleNodeIds={new Set([1, 2])} />);
    const pixi = jest.requireMock("pixi.js") as { Graphics: jest.Mock };
    const edge = pixi.Graphics.mock.results.find(({ value }) => value.bezierCurveTo.mock.calls.length)!.value as { alpha: number };

    expect(renderedNodeContainers()[0].alpha).toBe(0);
    expect(edge.alpha).toBe(0);
    now = 80;
    act(() => callbacks.get(1)?.(80));
    expect(renderedNodeContainers()[0].alpha).toBe(0.875);
    expect(edge.alpha).toBe(0.875);
    now = 160;
    act(() => callbacks.get(2)?.(160));
    expect(renderedNodeContainers()[0].alpha).toBe(1);
    expect(edge.alpha).toBe(1);
  });

  it("80ms途中のvisible反転は現在opacityを起点にfadeする", async () => {
    let now = 0;
    let nextFrameId = 1;
    const callbacks = new Map<number, FrameRequestCallback>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    });
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: jest.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        callbacks.set(id, callback);
        return id;
      }),
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true,
      value: jest.fn((id: number) => callbacks.delete(id)),
    });
    jest.spyOn(performance, "now").mockImplementation(() => now);
    const connectedNodes = [sampleNodes[0], { ...sampleNodes[1], parentId: 1 }];
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={connectedNodes} visibleNodeIds={new Set([1, 2])} />,
    );
    now = 80;
    act(() => callbacks.get(1)?.(80));
    expect(renderedNodeContainers()[0].alpha).toBe(0.875);

    rendered.rerender(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={connectedNodes} visibleNodeIds={new Set()} />,
    );

    expect(renderedNodeContainers()[0]?.alpha).toBe(0.875);
    expect(renderedNodeContainers()[0]?.eventMode).toBe("none");
    now = 160;
    act(() => callbacks.get(2)?.(160));
    expect(renderedNodeContainers()[0]?.alpha).toBe(0.109375);
  });

  it("80ms途中のノード差し替えは進行中opacityを引き継ぐ", async () => {
    let now = 0;
    let nextFrameId = 1;
    const callbacks = new Map<number, FrameRequestCallback>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    });
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: jest.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        callbacks.set(id, callback);
        return id;
      }),
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true,
      value: jest.fn((id: number) => callbacks.delete(id)),
    });
    jest.spyOn(performance, "now").mockImplementation(() => now);
    const connectedNodes = [sampleNodes[0], { ...sampleNodes[1], parentId: 1 }];
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={connectedNodes} visibleNodeIds={new Set([1, 2])} />,
    );
    now = 80;
    act(() => callbacks.get(1)?.(80));

    rendered.rerender(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={[{ ...connectedNodes[0], label: "変更" }, connectedNodes[1]]} visibleNodeIds={new Set([1, 2])} />,
    );

    expect(renderedNodeContainers()[0]?.alpha).toBe(0.875);
    now = 120;
    act(() => callbacks.get(2)?.(120));
    expect(renderedNodeContainers()[0]?.alpha).toBe(0.984375);
  });

  it("prefers-reduced-motionではMapStage targetを即時endpointへ適用する", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    });
    Object.defineProperty(window, "requestAnimationFrame", { configurable: true, value: jest.fn() });
    await renderReady(<MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} visibleNodeIds={new Set([1, 2])} />);

    expect(renderedNodeContainers()[0].alpha).toBe(1);
    expect(window.requestAnimationFrame).not.toHaveBeenCalled();
  });

  it("hiddenへのrerenderは最初のframe前に選択を同期解除しeventModeをnoneにする", async () => {
    const onSelectNode = jest.fn();
    let nextFrameId = 1;
    const callbacks = new Map<number, FrameRequestCallback>();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    });
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: jest.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        callbacks.set(id, callback);
        return id;
      }),
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true,
      value: jest.fn((id: number) => callbacks.delete(id)),
    });
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} selectedNodeId={1}
        visibleNodeIds={new Set([1, 2])} onSelectNode={onSelectNode} />,
    );

    rendered.rerender(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} selectedNodeId={1}
        visibleNodeIds={new Set([2])} onSelectNode={onSelectNode} />,
    );

    expect(onSelectNode).toHaveBeenCalledWith(null);
    expect(renderedNodeContainers()[0]).toMatchObject({ eventMode: "none" });
    expect(callbacks.get(1)).toBeDefined();
  });

  it("編集中ノードがhiddenになるとeditorを破棄する", async () => {
    const onSelectNode = jest.fn();
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} selectedNodeId={1}
        visibleNodeIds={new Set([1, 2])} onSelectNode={onSelectNode} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.doubleClick(container, { clientX: 60, clientY: 40 });
    expect(rendered.getByTestId("node-label-input")).toBeInTheDocument();

    rendered.rerender(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} selectedNodeId={1}
        visibleNodeIds={new Set([2])} onSelectNode={onSelectNode} />,
    );

    expect(rendered.queryByTestId("node-label-input")).not.toBeInTheDocument();
    expect(onSelectNode).toHaveBeenCalledWith(null);
  });

  it("進行中gestureの対象ノードがhiddenになると以後の移動を止める", async () => {
    const onMoveNode = jest.fn();
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} visibleNodeIds={new Set([1, 2])}
        onMoveNode={onMoveNode} />,
    );
    act(() => {
      mockNodePointerHandlers.at(-2)?.pointerdown?.(pointer(100, 60));
      mockStageHandlers.pointermove?.(pointer(120, 80));
    });
    expect(onMoveNode).toHaveBeenCalledTimes(1);

    rendered.rerender(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} visibleNodeIds={new Set([2])}
        onMoveNode={onMoveNode} />,
    );
    act(() => mockStageHandlers.pointermove?.(pointer(140, 100)));

    expect(onMoveNode).toHaveBeenCalledTimes(1);
  });

  it("非表示ノードの位置は編集せず背景への追加として扱う", async () => {
    const onDoubleClick = jest.fn();
    const { queryByTestId } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} visibleNodeIds={new Set([2])}
        onDoubleClick={onDoubleClick} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.doubleClick(container, { clientX: 100, clientY: 60 });

    expect(queryByTestId("node-label-input")).not.toBeInTheDocument();
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    expect(onDoubleClick).toHaveBeenCalledWith(100, 60);
  });

  it("viewport scaleは初回だけ通知し、callback差し替えでは再通知しない", async () => {
    const firstCallback = jest.fn();
    const secondCallback = jest.fn();
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} onViewportScaleChange={firstCallback} />,
    );
    expect(firstCallback).toHaveBeenCalledWith(1);
    expect(firstCallback).toHaveBeenCalledTimes(1);

    rendered.rerender(<MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} onViewportScaleChange={secondCallback} />);

    expect(firstCallback).toHaveBeenCalledTimes(1);
    expect(secondCallback).not.toHaveBeenCalled();

    const canvas = document.querySelector("canvas")!;
    mockStageBounds(canvas);
    await act(async () => {
      canvas.dispatchEvent(new WheelEvent("wheel", {
        clientX: 100,
        clientY: 100,
        deltaY: -100,
        ctrlKey: true,
        cancelable: true,
      }));
    });

    expect(firstCallback).toHaveBeenCalledTimes(1);
    expect(secondCallback).toHaveBeenCalledWith(Math.exp(0.25));
  });

  it("auto ズームアウト相当では presence マーカーが残り、手動モードでは出ない", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: jest.fn(() => ({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() })),
    });
    Object.defineProperty(window, "requestAnimationFrame", { configurable: true, value: jest.fn() });

    // medium のみ・display 空 = auto で high までズームアウトした状態の契約
    const mediumTree: Node[] = [
      createTestNode({ id: 1, parentId: null, x: 50, y: 30, label: "親", importance: "medium" }),
      createTestNode({ id: 2, parentId: 1, x: 200, y: 100, label: "子", importance: "medium" }),
    ];
    const structuralIds = new Set([1, 2]);
    const displayEmpty = new Set<number>();
    const onSelectNode = jest.fn();
    const onDoubleClick = jest.fn();

    const presenceBase = {
      learnDisplay: inactiveLearnDisplay,
      taskProgress: new Map(),
      ...defaultProps,
      nodes: mediumTree,
      visibleNodeIds: displayEmpty,
      presenceVisibility: {
        collapseVisibleNodeIds: null as ReadonlySet<number> | null,
        focusVisibleNodeIds: null as ReadonlySet<number> | null,
        depthVisibleNodeIds: structuralIds,
      },
      onSelectNode,
      onDoubleClick,
    };

    const rendered = await renderReady(
      <MapStage
        {...presenceBase}
        presenceVisibility={{ ...presenceBase.presenceVisibility, resolutionMode: "auto" }}
      />,
    );

    const pixi = jest.requireMock("pixi.js") as { Graphics: jest.Mock };
    const circleGraphics = pixi.Graphics.mock.results
      .map((result) => result.value as { circle: jest.Mock; eventMode: string })
      .filter((graphic) => graphic.circle.mock.calls.length > 0);
    expect(circleGraphics).toHaveLength(2);
    for (const graphic of circleGraphics) {
      expect(graphic.eventMode).toBe("none");
    }

    // presence は visibleNodeIds に混ざらない → マーカー位置のダブルクリックは背景追加扱い
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.doubleClick(container, { clientX: 100, clientY: 60 });
    expect(onDoubleClick).toHaveBeenCalledWith(100, 60);
    expect(onSelectNode).not.toHaveBeenCalled();

    const graphicsBeforeManual = pixi.Graphics.mock.results.length;
    rendered.rerender(
      <MapStage
        {...presenceBase}
        presenceVisibility={{ ...presenceBase.presenceVisibility, resolutionMode: "high" }}
      />,
    );

    const manualCircles = pixi.Graphics.mock.results
      .slice(graphicsBeforeManual)
      .map((result) => result.value as { circle: jest.Mock })
      .filter((graphic) => graphic.circle.mock.calls.length > 0);
    expect(manualCircles).toHaveLength(0);
  });
});
