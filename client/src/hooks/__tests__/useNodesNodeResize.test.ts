import { act, renderHook } from "@testing-library/react";
import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import { fitNodeHeightToLabel } from "@/domain/nodes/nodeLabelLayout";
import { layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import { useNodes } from "@/hooks/useNodes";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeMapState } from "@/types/nodeMapState";

jest.mock("@/domain/nodes/nodeAutoLayout", () => {
  const actual = jest.requireActual<typeof import("@/domain/nodes/nodeAutoLayout")>(
    "@/domain/nodes/nodeAutoLayout",
  );
  return {
    ...actual,
    layoutNodeForest: jest.fn(actual.layoutNodeForest),
  };
});

/** 折り返しで複数行になる十分な長さ（CJK・空白なし） */
const LONG_WRAPPING_LABEL =
  "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん";

function renderNodes(initial: NodeMapState) {
  const view = renderHook(() => useNodes());
  act(() => view.result.current.replaceMap(initial));
  return view;
}

function expectedCommitHeight(
  label: string,
  extras: Partial<ReturnType<typeof createTestNode>> = {},
) {
  return fitNodeHeightToLabel(
    createTestNode({ label, width: RECT_WIDTH, height: RECT_HEIGHT, ...extras }),
    "commit",
  ).height;
}

describe("useNodes ノード手動リサイズ（Task2）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    const actual = jest.requireActual<typeof import("@/domain/nodes/nodeAutoLayout")>(
      "@/domain/nodes/nodeAutoLayout",
    );
    jest.mocked(layoutNodeForest).mockImplementation(actual.layoutNodeForest);
    jest.mocked(layoutNodeForest).mockClear();
  });

  it("begin→preview→commit は 1 Undo で開始寸法へ戻る", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "n",
          x: 40,
          y: 50,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });
    const start = result.current.nodes[0]!;

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 40,
        y: 50,
        width: 180,
        height: 120,
      });
      result.current.previewNodeResize(1, {
        x: 40,
        y: 50,
        width: 200,
        height: 140,
      });
      expect(result.current.commitNodeResize(1, {
        x: 40,
        y: 50,
        width: 200,
        height: 140,
      })).toBe(true);
    });

    expect(result.current.nodes[0]).toMatchObject({
      x: 40,
      y: 50,
      width: 200,
      height: 140,
    });
    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.canUndo).toBe(true);

    act(() => {
      expect(result.current.undo()).toBe(true);
    });
    expect(result.current.nodes[0]).toMatchObject({
      x: start.x,
      y: start.y,
      width: start.width,
      height: start.height,
    });
    expect(result.current.canUndo).toBe(false);
  });

  it("cancel は開始矩形へ戻し lease を破棄する", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "n",
          x: 10,
          y: 20,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 10,
        y: 20,
        width: 220,
        height: 160,
      });
      expect(result.current.isNodeResizeInProgress()).toBe(true);
      result.current.cancelNodeResize();
    });

    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.nodes[0]).toMatchObject({
      x: 10,
      y: 20,
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    });
    expect(result.current.canUndo).toBe(false);
  });

  it("auto+寸法変化で layout し、失敗時は寸法不変・false", () => {
    const { result } = renderNodes({
      layoutMode: "auto",
      nodes: [
        createTestNode({
          id: 1,
          parentId: null,
          label: "根",
          x: 0,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
        createTestNode({
          id: 2,
          parentId: 1,
          label: "子",
          x: 200,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });
    const before = result.current.nodes.map((node) => ({ ...node }));

    jest.mocked(layoutNodeForest).mockReturnValueOnce(null);

    let ok = true;
    act(() => {
      result.current.beginNodeResize(2);
      result.current.previewNodeResize(2, {
        x: 200,
        y: 0,
        width: 180,
        height: RECT_HEIGHT,
      });
      ok = result.current.commitNodeResize(2, {
        x: 200,
        y: 0,
        width: 180,
        height: RECT_HEIGHT,
      });
    });

    expect(ok).toBe(false);
    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.nodes).toEqual(before);
    expect(result.current.canUndo).toBe(false);
  });

  it("auto+寸法変化の成功経路は layoutNodeForest を呼び 1 Undo", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          parentId: null,
          label: "根",
          x: 40,
          y: 40,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
        createTestNode({
          id: 2,
          parentId: 1,
          label: "上",
          x: 260,
          y: 40,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
        createTestNode({
          id: 3,
          parentId: 1,
          label: "下",
          x: 260,
          y: 140,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });
    act(() => result.current.setLayoutMode("auto"));
    const beforeY3 = result.current.nodes.find((node) => node.id === 3)!.y;
    jest.mocked(layoutNodeForest).mockClear();

    act(() => {
      result.current.beginNodeResize(2);
      result.current.previewNodeResize(2, {
        x: 260,
        y: 40,
        width: RECT_WIDTH,
        height: 180,
      });
      expect(result.current.commitNodeResize(2, {
        x: 260,
        y: 40,
        width: RECT_WIDTH,
        height: 180,
      })).toBe(true);
    });

    expect(jest.mocked(layoutNodeForest)).toHaveBeenCalled();
    expect(result.current.nodes.find((node) => node.id === 2)!.height).toBe(180);
    expect(result.current.nodes.find((node) => node.id === 3)!.y).toBeGreaterThan(beforeY3);

    act(() => {
      expect(result.current.undo()).toBe(true);
    });
    expect(result.current.nodes.find((node) => node.id === 2)!.height).toBe(RECT_HEIGHT);
  });

  it("commit 時に apply が失敗したら cancel して false", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "a",
          x: 0,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
        createTestNode({
          id: 2,
          label: "b",
          x: 200,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    let relationId = 0;
    act(() => {
      const added = result.current.addRelation(1, 2);
      expect(added.ok).toBe(true);
      if (added.ok) relationId = added.relationId;
    });

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      });
      result.current.selectRelation(relationId);
      expect(result.current.commitNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      })).toBe(false);
    });

    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.nodes[0]).toMatchObject({
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    });
  });

  it("リサイズ中の他 mutation（updateNodeLabel）は拒否し lease を保つ", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "元",
          x: 0,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      });
      expect(result.current.updateNodeLabel(1, "割込")).toBe(false);
    });

    expect(result.current.isNodeResizeInProgress()).toBe(true);
    expect(result.current.nodes[0]).toMatchObject({
      label: "元",
      width: 180,
      height: 100,
    });

    act(() => {
      expect(result.current.commitNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      })).toBe(true);
      expect(result.current.updateNodeLabel(1, "確定後")).toBe(true);
    });

    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.nodes[0]!.label).toBe("確定後");
    expect(result.current.nodes[0]!.width).toBe(180);
  });

  it("リサイズ中の replaceMap は適用せず、確定後は適用する（L-775）", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "元",
          x: 0,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      });
      result.current.replaceMap({
        layoutMode: "manual",
        nodes: [
          createTestNode({
            id: 9,
            label: "remote",
            x: 99,
            y: 99,
            width: RECT_WIDTH,
            height: RECT_HEIGHT,
          }),
        ],
      });
    });

    expect(result.current.isNodeResizeInProgress()).toBe(true);
    expect(result.current.nodes).toHaveLength(1);
    expect(result.current.nodes[0]).toMatchObject({
      id: 1,
      width: 180,
      height: 100,
    });

    act(() => {
      expect(result.current.commitNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      })).toBe(true);
      result.current.replaceMap({
        layoutMode: "manual",
        nodes: [
          createTestNode({
            id: 9,
            label: "remote",
            x: 99,
            y: 99,
            width: RECT_WIDTH,
            height: RECT_HEIGHT,
          }),
        ],
      });
    });

    expect(result.current.nodes).toEqual([
      expect.objectContaining({ id: 9, label: "remote" }),
    ]);
  });

  it("preview の nodeId 不一致は cancel し開始寸法へ戻す（L-775）", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "n",
          x: 0,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      });
      result.current.previewNodeResize(999, {
        x: 0,
        y: 0,
        width: 200,
        height: 120,
      });
    });

    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.nodes[0]).toMatchObject({
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    });
    expect(result.current.canUndo).toBe(false);
  });

  it("commit の nodeId 不一致は cancel し開始寸法へ戻す（L-775）", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "n",
          x: 0,
          y: 0,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    let committed = true;
    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 0,
        y: 0,
        width: 180,
        height: 100,
      });
      committed = result.current.commitNodeResize(999, {
        x: 0,
        y: 0,
        width: 200,
        height: 120,
      });
    });

    expect(committed).toBe(false);
    expect(result.current.isNodeResizeInProgress()).toBe(false);
    expect(result.current.nodes[0]).toMatchObject({
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
    });
    expect(result.current.canUndo).toBe(false);
  });

  it("リサイズ後にラベル確定すると #51 commit fit が走る", () => {
    const { result } = renderNodes({
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "短い",
          x: 40,
          y: 40,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
      ],
    });

    act(() => {
      result.current.beginNodeResize(1);
      result.current.previewNodeResize(1, {
        x: 40,
        y: 40,
        width: RECT_WIDTH,
        height: 220,
      });
      expect(result.current.commitNodeResize(1, {
        x: 40,
        y: 40,
        width: RECT_WIDTH,
        height: 220,
      })).toBe(true);
    });
    expect(result.current.nodes[0]!.height).toBe(220);

    let ok = false;
    act(() => {
      ok = result.current.updateNodeLabel(1, LONG_WRAPPING_LABEL);
    });
    expect(ok).toBe(true);
    expect(result.current.nodes[0]!.height).toBe(expectedCommitHeight(LONG_WRAPPING_LABEL));

    act(() => {
      ok = result.current.updateNodeLabel(1, "短い");
    });
    expect(ok).toBe(true);
    expect(result.current.nodes[0]!.height).toBe(RECT_HEIGHT);
  });
});
