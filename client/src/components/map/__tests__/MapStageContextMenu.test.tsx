const inactiveLearnDisplay = { learningActive: false, revealedNodeIds: new Set<number>() };

import { act, fireEvent, waitFor } from "@testing-library/react";
import { MapStage } from "@/components/map/MapStage";
import { NODE_CONTEXT_MENU_SIZE } from "@/components/map/nodeContextMenuLayout";
import {
  mockNodePointerHandlers,
  mockStage,
  mockStageHandlers,
  mockStageBounds,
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

describe("MapStage context menu boundary", () => {
  it("ノードを右クリックすると選択してメニューを表示する", async () => {
    const onSelectNode = jest.fn();
    const { getByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onSelectNode={onSelectNode}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(onSelectNode).toHaveBeenCalledWith(1);
    expect(getByRole("menu")).toHaveStyle({ left: "100px", top: "60px" });
  });

  it("illustrationを持つノードを右クリックすると、メニューの項目が「イラストを再生成」になる", async () => {
    const nodes = [
      createTestNode({ id: 1, x: 50, y: 30, label: "ノード1", illustration: "data:image/jpeg;base64,AAAA", height: 116 }),
    ];
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={nodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(getByRole("menuitem", { name: "イラストを再生成" })).toBeInTheDocument();
    expect(queryByRole("menuitem", { name: "イラストを生成" })).not.toBeInTheDocument();
  });

  it("イラストなしのノード1とイラストありのノード2では、右クリックした対象ノードでラベルが決まる", async () => {
    const nodes = [
      createTestNode({ id: 1, x: 50, y: 30, label: "ノード1" }),
      createTestNode({ id: 2, x: 200, y: 100, label: "ノード2", illustration: "data:image/jpeg;base64,AAAA", height: 116 }),
    ];
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={nodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    expect(getByRole("menuitem", { name: "イラストを生成" })).toBeInTheDocument();
    expect(queryByRole("menuitem", { name: "イラストを再生成" })).not.toBeInTheDocument();

    fireEvent.contextMenu(container, { clientX: 250, clientY: 130 });
    expect(getByRole("menuitem", { name: "イラストを再生成" })).toBeInTheDocument();
    expect(queryByRole("menuitem", { name: "イラストを生成" })).not.toBeInTheDocument();
  });

  it("illustrationを持たないノードを右クリックすると、項目は「イラストを生成」のまま", async () => {
    const { getByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(getByRole("menuitem", { name: "イラストを生成" })).toBeInTheDocument();
  });

  it("メニュー項目の選択で対象ノードIDを通知してメニューを閉じる", async () => {
    const onGenerateIllustration = jest.fn();
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onGenerateIllustration={onGenerateIllustration}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    fireEvent.click(getByRole("menuitem", { name: "イラストを生成" }));

    expect(onGenerateIllustration).toHaveBeenCalledWith(1);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("空白の右クリックは標準メニューを抑止し、開いているメニューを閉じる", async () => {
    const { queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    const notPrevented = fireEvent.contextMenu(container, { clientX: 700, clientY: 500 });

    expect(notPrevented).toBe(false);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("非表示ノードの右クリックではメニューを開かない", async () => {
    const onSelectNode = jest.fn();
    const { queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        visibleNodeIds={new Set([2])}
        onSelectNode={onSelectNode}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(onSelectNode).not.toHaveBeenCalled();
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("画面端の右クリックではメニューをコンテナ内へ寄せる", async () => {
    const { getByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={[{ ...sampleNodes[0], x: 760, y: 560 }]}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 790, clientY: 590 });

    expect(getByRole("menu")).toHaveStyle({
      left: `${800 - NODE_CONTEXT_MENU_SIZE.width}px`,
      top: `${600 - NODE_CONTEXT_MENU_SIZE.height}px`,
    });
  });

  it("開いているメニュー上の右クリックではメニューを維持し再選択しない", async () => {
    const onSelectNode = jest.fn();
    const { getByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onSelectNode={onSelectNode}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    onSelectNode.mockClear();

    fireEvent.contextMenu(getByRole("menu"), { clientX: 100, clientY: 60 });

    expect(getByRole("menu")).toBeInTheDocument();
    expect(onSelectNode).not.toHaveBeenCalled();
  });

  it("ラベル編集中の入力欄の右クリックでは標準メニューを抑止せず独自メニューも開かない", async () => {
    const onSelectNode = jest.fn();
    const { getByTestId, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onSelectNode={onSelectNode}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.doubleClick(container, { clientX: 100, clientY: 60 });
    onSelectNode.mockClear();

    const notPrevented = fireEvent.contextMenu(getByTestId("node-label-input"), {
      clientX: 100,
      clientY: 60,
    });

    expect(notPrevented).toBe(true);
    expect(queryByRole("menu")).not.toBeInTheDocument();
    expect(onSelectNode).not.toHaveBeenCalled();
  });

  it("gesture中のノード右クリックではメニューを開かない", async () => {
    const { queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    act(() => {
      mockNodePointerHandlers.at(-2)?.pointerdown?.(pointer(100, 60));
    });
    const notPrevented = fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(notPrevented).toBe(false);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("macOSのCtrl+クリック（gesture中のcontextmenu）ではメニューを開く", async () => {
    const { getByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    act(() => {
      mockNodePointerHandlers.at(-2)?.pointerdown?.(pointer(100, 60));
    });
    const notPrevented = fireEvent.contextMenu(container, {
      clientX: 100,
      clientY: 60,
      ctrlKey: true,
    });

    expect(notPrevented).toBe(false);
    expect(getByRole("menu")).toBeInTheDocument();
  });

  it("Ctrl+クリックでメニューを開いた後のpointermoveではノードを移動しない", async () => {
    const onMoveNode = jest.fn();
    const { getByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onMoveNode={onMoveNode}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    act(() => {
      mockNodePointerHandlers.at(-2)?.pointerdown?.(pointer(100, 60));
    });
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60, ctrlKey: true });
    act(() => {
      mockStageHandlers.pointermove?.(pointer(160, 120));
    });

    expect(getByRole("menu")).toBeInTheDocument();
    expect(onMoveNode).not.toHaveBeenCalled();
  });

  it("フォーカスがメニュー外へ移るとメニューを閉じる", async () => {
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    fireEvent.focusOut(getByRole("menuitem"), { relatedTarget: document.body });

    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("relatedTargetがnullのfocusoutではメニューを維持し、続くクリックで生成を通知する（Safari）", async () => {
    const onGenerateIllustration = jest.fn();
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onGenerateIllustration={onGenerateIllustration}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    const item = getByRole("menuitem");

    fireEvent.focusOut(item, { relatedTarget: null });
    expect(queryByRole("menu")).toBeInTheDocument();
    fireEvent.click(item);

    expect(onGenerateIllustration).toHaveBeenCalledWith(1);
  });

  it("ステージgesture中の空白Ctrl+右クリックは標準メニューを抑止し、開いているメニューを閉じる", async () => {
    const { queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onGenerateIllustration={jest.fn()} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    act(() => {
      mockStageHandlers.pointerdown?.(pointer(700, 500, { target: mockStage }));
    });

    const notPrevented = fireEvent.contextMenu(container, {
      clientX: 700,
      clientY: 500,
      ctrlKey: true,
    });

    expect(notPrevented).toBe(false);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("onGenerateIllustration未指定でもノード右クリックは選択し、標準メニューを抑止する", async () => {
    const onSelectNode = jest.fn();
    const { queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...defaultProps} nodes={sampleNodes} onSelectNode={onSelectNode} />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    const notPrevented = fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(notPrevented).toBe(false);
    expect(onSelectNode).toHaveBeenCalledWith(1);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("イラスト未配線でも onCreateGroup があればメニューを開きグループ化を出す", async () => {
    const onCreateGroup = jest.fn();
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        selectedNodeId={1}
        selectedNodeIds={[1, 2]}
        onCreateGroup={onCreateGroup}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    expect(getByRole("menu")).toBeInTheDocument();
    expect(queryByRole("menuitem", { name: "イラストを生成" })).not.toBeInTheDocument();
    expect(getByRole("menuitem", { name: "グループ化" })).toBeInTheDocument();
  });
});

describe("MapStage context menu shortcutsEnabled", () => {
  it("shortcutsEnabledがfalseのとき右クリックではメニューを開かない", async () => {
    const onSelectNode = jest.fn();
    const { queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        shortcutsEnabled={false}
        onSelectNode={onSelectNode}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    expect(onSelectNode).toHaveBeenCalledWith(1);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("shortcutsEnabledがfalseの間は開いているメニューがEscapeで閉じず、trueへ戻すと閉じる", async () => {
    const props = { ...defaultProps, nodes: sampleNodes, onGenerateIllustration: jest.fn() };
    const { getByRole, queryByRole, rerender } = await renderReady(<MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...props} />);
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    expect(getByRole("menu")).toBeInTheDocument();

    rerender(<MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...props} shortcutsEnabled={false} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(getByRole("menu")).toBeInTheDocument();

    rerender(<MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} {...props} shortcutsEnabled />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("MapStage context menu double-click activation", () => {
  async function openAndActivate(label: string, props: Partial<Parameters<typeof MapStage>[0]>) {
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        {...props}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    fireEvent.click(rendered.getByRole("menuitem", { name: label }));
    return { ...rendered, container };
  }

  it("メニュー項目のダブルクリック2打目が空白に届いてもノードを作らない", async () => {
    const onGenerateIllustration = jest.fn();
    const onDoubleClick = jest.fn();
    const { container } = await openAndActivate("イラストを生成", { onGenerateIllustration, onDoubleClick });

    fireEvent.doubleClick(container, { clientX: 700, clientY: 500 });

    expect(onDoubleClick).not.toHaveBeenCalled();
    expect(onGenerateIllustration).toHaveBeenCalledTimes(1);
  });

  it("メニュー項目のダブルクリック2打目がノード上に届いてもラベル編集を開かない", async () => {
    const onGenerateIllustration = jest.fn();
    const onDoubleClick = jest.fn();
    const { container, queryByTestId } = await openAndActivate("イラストを生成", { onGenerateIllustration, onDoubleClick });

    fireEvent.doubleClick(container, { clientX: 100, clientY: 60 });

    expect(onDoubleClick).not.toHaveBeenCalled();
    expect(queryByTestId("node-label-input")).not.toBeInTheDocument();
    expect(onGenerateIllustration).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["グループ化", { selectedNodeIds: [1, 2], onCreateGroup: jest.fn() }],
    ["位置を固定", { onGenerateIllustration: jest.fn(), onSetNodeLayoutPinned: jest.fn() }],
  ])("%s の直後に届いたダブルクリックでは、ノードを作らない", async (label, menuProps) => {
    const onDoubleClick = jest.fn();
    const { container } = await openAndActivate(label, { selectedNodeId: 1, onDoubleClick, ...menuProps });

    fireEvent.doubleClick(container, { clientX: 700, clientY: 500 });

    expect(onDoubleClick).not.toHaveBeenCalled();
  });

  it("ウィンドウ経過後の空白ダブルクリックはノードを追加する", async () => {
    const base = 1_000_000;
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(base);
    const onDoubleClick = jest.fn();
    const { container } = await openAndActivate("イラストを生成", { onGenerateIllustration: jest.fn(), onDoubleClick });

    nowSpy.mockReturnValue(base + 500);
    fireEvent.doubleClick(container, { clientX: 700, clientY: 500 });

    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    nowSpy.mockRestore();
  });
});

describe("MapStage onContextMenuOpenChange", () => {
  it("メニューを開くと onContextMenuOpenChange(true) を呼ぶ", async () => {
    const onContextMenuOpenChange = jest.fn();
    await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onGenerateIllustration={jest.fn()}
        onContextMenuOpenChange={onContextMenuOpenChange}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);

    onContextMenuOpenChange.mockClear();
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    await waitFor(() => {
      expect(onContextMenuOpenChange).toHaveBeenCalledWith(true);
    });
  });

  it("メニューを閉じると onContextMenuOpenChange(false) を呼ぶ", async () => {
    const onContextMenuOpenChange = jest.fn();
    const { getByRole, queryByRole } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onGenerateIllustration={jest.fn()}
        onContextMenuOpenChange={onContextMenuOpenChange}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    await waitFor(() => expect(onContextMenuOpenChange).toHaveBeenCalledWith(true));
    onContextMenuOpenChange.mockClear();

    fireEvent.focusOut(getByRole("menuitem"), { relatedTarget: document.body });

    await waitFor(() => {
      expect(queryByRole("menu")).not.toBeInTheDocument();
      expect(onContextMenuOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("アンマウント時に onContextMenuOpenChange(false) を呼ぶ", async () => {
    const onContextMenuOpenChange = jest.fn();
    const { unmount } = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onGenerateIllustration={jest.fn()}
        onContextMenuOpenChange={onContextMenuOpenChange}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    await waitFor(() => expect(onContextMenuOpenChange).toHaveBeenCalledWith(true));
    onContextMenuOpenChange.mockClear();

    unmount();

    expect(onContextMenuOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("MapStage context menu follow-up press", () => {
  async function activateMenuAt(base: number, onClearSelection: jest.Mock) {
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(base);
    const rendered = await renderReady(
      <MapStage
        learnDisplay={inactiveLearnDisplay} taskProgress={new Map()}
        {...defaultProps}
        nodes={sampleNodes}
        onSelectNode={jest.fn()}
        onClearSelection={onClearSelection}
        onGenerateIllustration={jest.fn()}
      />,
    );
    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    fireEvent.click(rendered.getByRole("menuitem", { name: "イラストを生成" }));
    onClearSelection.mockClear();
    return { container, nowSpy };
  }
  const pressCanvas = () => act(() => {
    mockStageHandlers.pointerdown?.(pointer(700, 500, { target: mockStage }));
  });
  const releaseCanvas = () => act(() => {
    mockStageHandlers.pointerup?.(pointer(700, 500));
  });

  it("メニュー項目の直後（500ms以内）のキャンバス押下は選択解除せず、mousedownの既定動作も抑止する", async () => {
    const base = 1_000_000;
    const onClearSelection = jest.fn();
    const { container, nowSpy } = await activateMenuAt(base, onClearSelection);

    nowSpy.mockReturnValue(base + 499);
    pressCanvas();
    releaseCanvas();
    const notPrevented = fireEvent.mouseDown(container, { clientX: 700, clientY: 500 });

    expect(onClearSelection).not.toHaveBeenCalled();
    expect(notPrevented).toBe(false);
  });

  it("メニュー項目から500msを過ぎたキャンバス押下は選択解除し、mousedownの既定動作も抑止しない", async () => {
    const base = 1_000_000;
    const onClearSelection = jest.fn();
    const { container, nowSpy } = await activateMenuAt(base, onClearSelection);

    nowSpy.mockReturnValue(base + 500);
    pressCanvas();
    releaseCanvas();
    const notPrevented = fireEvent.mouseDown(container, { clientX: 700, clientY: 500 });

    expect(onClearSelection).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(true);
  });
});

describe("MapStage の配置・構造メニュー", () => {
  it.each(["関連線で結ぶ", "グループ化"])("複数選択を維持したまま「%s」を実行する", async (label) => {
    const onSelectNode = jest.fn();
    const onConnectRelation = jest.fn();
    const onCreateGroup = jest.fn();
    const { getByLabelText, getByRole, queryByRole } = await renderReady(
      <MapStage
        {...defaultProps}
        learnDisplay={inactiveLearnDisplay}
        taskProgress={new Map()}
        nodes={sampleNodes}
        selectedNodeId={1}
        selectedNodeIds={[1, 2]}
        onSelectNode={onSelectNode}
        onConnectRelation={onConnectRelation}
        onCreateGroup={onCreateGroup}
      />,
    );
    const container = getByLabelText("マップキャンバス");
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    fireEvent.click(getByRole("menuitem", { name: label }));

    expect(onSelectNode).not.toHaveBeenCalled();
    if (label === "関連線で結ぶ") {
      expect(onConnectRelation.mock.calls).toEqual([[1, 2]]);
      expect(onCreateGroup).not.toHaveBeenCalled();
    } else {
      expect(onCreateGroup.mock.calls).toEqual([[[1, 2]]]);
      expect(onConnectRelation).not.toHaveBeenCalled();
    }
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it("選択した枝の子孫だけをグループ化し、別ルートを含めない", async () => {
    const onCreateGroup = jest.fn();
    const { getByLabelText, getByRole, queryByRole } = await renderReady(
      <MapStage
        {...defaultProps}
        learnDisplay={inactiveLearnDisplay}
        taskProgress={new Map()}
        nodes={[
          sampleNodes[0]!,
          { ...sampleNodes[1]!, parentId: 1 },
          createTestNode({ id: 3, parentId: 2, x: 400, y: 100 }),
          createTestNode({ id: 4, x: 400, y: 300 }),
        ]}
        selectedNodeId={1}
        onCreateGroup={onCreateGroup}
      />,
    );
    const container = getByLabelText("マップキャンバス");
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    fireEvent.click(getByRole("menuitem", { name: "この枝をグループ化" }));

    expect(onCreateGroup.mock.calls).toEqual([[[1, 2, 3]]]);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  it.each([
    ["位置を固定", false, true],
    ["固定を解除", true, false],
  ] as const)("「%s」で選択ノードの固定を切り替える", async (label, pinnedBefore, pinnedAfter) => {
    const onSetNodeLayoutPinned = jest.fn();
    const { getByLabelText, getByRole, queryByRole } = await renderReady(
      <MapStage
        {...defaultProps}
        learnDisplay={inactiveLearnDisplay}
        taskProgress={new Map()}
        nodes={[{ ...sampleNodes[0]!, layoutPinned: pinnedBefore ? true : undefined }]}
        selectedNodeId={1}
        onGenerateIllustration={jest.fn()}
        onSetNodeLayoutPinned={onSetNodeLayoutPinned}
      />,
    );
    const container = getByLabelText("マップキャンバス");
    mockStageBounds(container);

    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    fireEvent.click(getByRole("menuitem", { name: label }));

    expect(onSetNodeLayoutPinned.mock.calls).toEqual([[1, pinnedAfter]]);
    expect(queryByRole("menu")).not.toBeInTheDocument();
  });

  describe("親のあるノードのメニュー", () => {
    async function openChildNodeMenu() {
      const operations = {
        onBeginBranchExtract: jest.fn(),
        onBeginRelationAdd: jest.fn(),
        onSetNodeLayoutPinned: jest.fn(),
        onSetBranchLayout: jest.fn(),
      };
      const props = {
        ...defaultProps,
        ...operations,
        learnDisplay: inactiveLearnDisplay,
        taskProgress: new Map(),
        nodes: [{ ...sampleNodes[0]!, parentId: 2 }, sampleNodes[1]!],
        selectedNodeId: 1,
      };
      const rendered = await renderReady(<MapStage {...props} />);
      const container = rendered.getByLabelText("マップキャンバス");
      mockStageBounds(container);
      fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
      return { ...rendered, operations, props };
    }

    it.each([
      ["枝を別マップに切り出す", "onBeginBranchExtract", []],
      ["関連線を追加", "onBeginRelationAdd", [1]],
      ["右へ（lr）", "onSetBranchLayout", [1, "lr"]],
    ] as const)("「%s」を実行してメニューを閉じる", async (label, operation, args) => {
      const { getByText, queryByRole, operations } = await openChildNodeMenu();

      fireEvent.click(getByText(label));

      expect(operations[operation].mock.calls).toEqual([args]);
      expect(queryByRole("menu")).not.toBeInTheDocument();
    });

    it.each([
      ["保護", { isProtectedMode: true }],
      ["競合", { hasMapConflict: true }],
      ["外部削除", { isExternallyDeleted: true }],
    ])("%s では、文書を変える項目を無効にする", async (_reason, blocked) => {
      const { getByText, props, rerender } = await openChildNodeMenu();
      const labels = ["枝を別マップに切り出す", "関連線を追加", "位置を固定", "右へ（lr）"];
      const disabledLabels = () => labels.filter(
        (label) => (getByText(label) as HTMLButtonElement).disabled,
      );
      expect(disabledLabels()).toEqual([]);

      rerender(<MapStage {...props} {...blocked} />);

      expect(disabledLabels()).toEqual(labels);
    });
  });
});
