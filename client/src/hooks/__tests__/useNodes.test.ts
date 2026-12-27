import { startTransition } from "react";
import { flushSync } from "react-dom";
import { renderHook, act } from "@testing-library/react";
import { useNodes } from "@/hooks/useNodes";
import {
  NODE_MAP_LINKS_MAX_COUNT,
  type AddNodeMapLinkOutcome,
  type NodeMapLinkFailureReason,
} from "@/domain/nodes/nodeMapLink";
import { ILLUSTRATED_NODE_HEIGHT, RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import type { NodeMapLink } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";
import { createTestNode } from "@/testing/createTestNode";

function importedMap(): NodeMapState {
  return {
    layoutMode: "manual",
    nodes: [
      { id: 1_000, parentId: null, x: 900, y: 800 },
      { id: 1_001, parentId: 1_000, x: 15, y: 25 },
      { id: 1_003, parentId: null, x: 450, y: 500 },
    ].map((node) => createTestNode({
      ...node,
      width: RECT_WIDTH,
      height: RECT_HEIGHT,
      label: "保存済み",
    })),
  };
}

describe("useNodes", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("初期状態では nodes は空で選択はない", () => {
    const { result } = renderHook(() => useNodes());

    expect(result.current.nodes).toEqual([]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("getContentRevision と onContentCommitted を公開する", () => {
    const onContentCommitted = jest.fn();
    const { result } = renderHook(() => useNodes({ onContentCommitted }));
    const initial = result.current.getContentRevision();

    act(() => {
      result.current.addNode(10, 20);
    });

    expect(onContentCommitted).toHaveBeenCalledTimes(1);
    expect(result.current.getContentRevision()).toBe(initial + 1);
    expect(result.current.contentRevision).toBe(initial + 1);

    onContentCommitted.mockClear();
    const committed = result.current.getContentRevision();
    act(() => {
      result.current.replaceMap({ layoutMode: "manual", nodes: [] });
    });

    expect(onContentCommitted).not.toHaveBeenCalled();
    expect(result.current.getContentRevision()).toBe(committed + 1);
  });

  it("インポートで全ノード・モードを座標維持で置き換え選択を解除する", () => {
    const { result } = renderHook(() => useNodes());
    const document = importedMap();
    document.layoutMode = "auto";
    const before = { ...document, nodes: document.nodes.map((node) => ({ ...node })) };
    act(() => {
      result.current.addNode(10, 20);
      result.current.selectNode(1_000);
    });

    act(() => result.current.replaceMap(document));

    expect(result.current.nodes).toEqual(before.nodes);
    expect(result.current.layoutMode).toBe("auto");
    expect(result.current.selectedNodeId).toBeNull();
    expect(document).toEqual(before);
  });

  it("空マップのインポートで既存ノードと選択と自動モードを置き換える", () => {
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.selectNode(result.current.addNode(10, 20));
      result.current.setLayoutMode("auto");
    });

    act(() => result.current.replaceMap({ layoutMode: "manual", nodes: [] }));

    expect(result.current.nodes).toEqual([]);
    expect(result.current.layoutMode).toBe("manual");
    expect(result.current.selectedNodeId).toBeNull();
  });

  it.each(["root", "child", "sibling"] as const)(
    "インポートと同じbatchの%s追加は使用中IDをすべて飛ばす",
    (kind) => {
      jest.spyOn(Date, "now").mockReturnValue(1_000);
      const { result } = renderHook(() => useNodes());
      const { addNode, addChildNode, addSiblingNode } = result.current;
      const document = importedMap();
      const before = { ...document, nodes: document.nodes.map((node) => ({ ...node })) };
      const add = () => {
        if (kind === "child") return addChildNode(1_000);
        if (kind === "sibling") return addSiblingNode(1_001);
        return addNode(50, 60);
      };
      let ids!: (number | null)[];

      act(() => {
        result.current.replaceMap(document);
        ids = [add(), add()];
      });

      expect(ids).toEqual([1_002, 1_004]);
      expect(result.current.nodes.map((node) => node.id)).toEqual([1_000, 1_001, 1_003, 1_002, 1_004]);
      expect(result.current.nodes.slice(3).map((node) => node.parentId))
        .toEqual(kind === "root" ? [null, null] : [1_000, 1_000]);
      expect(result.current.selectedNodeId).toBe(kind === "root" ? null : 1_004);
      expect(document).toEqual(before);
    },
  );

  it("再インポート後は初回の追加コールバックも再初期化されたID生成器を使う", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(5_000);
    const { result } = renderHook(() => useNodes());
    const { addNode, addChildNode, addSiblingNode, replaceMap } = result.current;
    act(() => addNode(0, 0));
    now.mockReturnValue(1_000);
    let firstId!: number;
    let resetId!: number;

    act(() => {
      replaceMap(importedMap());
      firstId = addNode(50, 60);
    });
    act(() => {
      replaceMap(importedMap());
      resetId = addNode(70, 80);
    });

    expect([firstId, resetId]).toEqual([1_002, 1_002]);
    expect(result.current.nodes.map((node) => node.id)).toEqual([1_000, 1_001, 1_003, 1_002]);
    expect(result.current.addNode).toBe(addNode);
    expect(result.current.addChildNode).toBe(addChildNode);
    expect(result.current.addSiblingNode).toBe(addSiblingNode);
    expect(result.current.replaceMap).toBe(replaceMap);
  });

  // Production break caught: addNode drops an update made in the same React batch.
  it("addNode は作成したIDを返し、同じ batch の追加を蓄積する", () => {
    let id = 100;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    let firstId!: number;
    let secondId!: number;

    act(() => {
      firstId = result.current.addNode(100, 100);
      secondId = result.current.addNode(200, 200);
    });

    expect([firstId, secondId]).toEqual([101, 102]);
    expect(result.current.nodes.map((node) => node.id)).toEqual([101, 102]);
    expect(result.current.nodes.every((node) => node.parentId === null)).toBe(true);
  });

  it("Date.now が同じ値でも一括作成したルート・子・兄弟に一意なIDを割り当てる", () => {
    jest.spyOn(Date, "now").mockReturnValue(1_000);
    const { result } = renderHook(() => useNodes());
    const createdIds: number[] = [];

    act(() => {
      createdIds.push(
        result.current.addNode(100, 100),
        result.current.addNode(500, 100),
      );
    });
    act(() => {
      createdIds.push(
        result.current.addChildNode(createdIds[0])!,
        result.current.addChildNode(createdIds[0])!,
      );
    });
    act(() => {
      createdIds.push(
        result.current.addSiblingNode(createdIds[2])!,
        result.current.addSiblingNode(createdIds[2])!,
      );
    });

    expect(createdIds).toEqual([1_000, 1_001, 1_002, 1_003, 1_004, 1_005]);
    expect(new Set(result.current.nodes.map((node) => node.id)).size).toBe(6);

    act(() => result.current.updateNodeLabel(createdIds[4], "対象だけ更新"));
    expect(result.current.nodes.filter((node) => node.label === "対象だけ更新"))
      .toEqual([expect.objectContaining({ id: createdIds[4] })]);

    act(() => result.current.deleteNode(createdIds[4]));
    expect(result.current.nodes.map((node) => node.id)).toEqual(createdIds.filter(
      (id) => id !== createdIds[4],
    ));
  });

  it("selectNode は選択を設定・解除する", () => {
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.selectNode(123);
    });
    expect(result.current.selectedNodeId).toBe(123);

    act(() => {
      result.current.selectNode(null);
    });
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("selectNode は単一集合にし、selectedNodeIds はノード配列順の readonly 配列で返す", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.addNode(300, 100);
    });

    act(() => result.current.selectNode(2));

    expect(result.current.selectedNodeId).toBe(2);
    expect(result.current.selectedNodeIds).toEqual([2]);
    const leaked = result.current.selectedNodeIds as number[];
    leaked.push(999);
    leaked[0] = -1;
    act(() => {
      result.current.selectNode(2);
    });
    expect(result.current.selectedNodeIds).toEqual([2]);
    expect(result.current.selectedNodeIds).not.toBe(leaked);
    expect(result.current.selectedNodeId).toBe(2);

    act(() => {
      result.current.toggleNodeSelection(3);
      result.current.toggleNodeSelection(1);
    });
    expect(result.current.selectedNodeIds).toEqual([1, 2, 3]);
    expect(result.current.selectedNodeId).toBe(1);
  });

  it("同一選択のまま nodes 参照が同じなら selectedNodeIds 参照も同じ", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result, rerender } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.selectNode(1);
    });

    const nodesRef = result.current.nodes;
    const selectedNodeIdsRef = result.current.selectedNodeIds;
    expect(selectedNodeIdsRef).toEqual([1]);

    rerender();

    expect(result.current.nodes).toBe(nodesRef);
    expect(result.current.selectedNodeIds).toBe(selectedNodeIdsRef);
  });

  it("公開選択 API が揃い、範囲・矩形・解除・可視 prune が動く", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.addNode(300, 100);
      result.current.addNode(400, 100);
    });

    expect(typeof result.current.toggleNodeSelection).toBe("function");
    expect(typeof result.current.selectNodeRange).toBe("function");
    expect(typeof result.current.setSelectionFromMarquee).toBe("function");
    expect(typeof result.current.clearSelection).toBe("function");
    expect(typeof result.current.pruneSelectionToVisible).toBe("function");

    act(() => result.current.selectNode(1));
    act(() => result.current.selectNodeRange(3, [1, 2, 3, 4]));
    expect(result.current.selectedNodeIds).toEqual([1, 2, 3]);
    expect(result.current.selectedNodeId).toBe(3);

    act(() => result.current.setSelectionFromMarquee({ mode: "replace", ids: [2, 4] }));
    expect(result.current.selectedNodeIds).toEqual([2, 4]);
    expect(result.current.selectedNodeId).toBe(4);

    act(() => result.current.setSelectionFromMarquee({ mode: "add", ids: [1] }));
    expect(result.current.selectedNodeIds).toEqual([1, 2, 4]);
    expect(result.current.selectedNodeId).toBe(1);

    act(() => result.current.pruneSelectionToVisible(new Set([1, 4])));
    expect(result.current.selectedNodeIds).toEqual([1, 4]);
    expect(result.current.selectedNodeId).toBe(1);

    act(() => result.current.clearSelection());
    expect(result.current.selectedNodeIds).toEqual([]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("selectNodeRange は範囲外の既存選択を置換せず加算する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.addNode(300, 100);
      result.current.addNode(400, 100);
      result.current.addNode(500, 100);
    });

    act(() => result.current.selectNode(1));
    act(() => result.current.toggleNodeSelection(5));
    expect(result.current.selectedNodeIds).toEqual([1, 5]);
    expect(result.current.selectedNodeId).toBe(5);

    // アンカーは 5。範囲 3〜5 を加算しても範囲外の 1 は残る（置換なら [3,4,5] になる）
    act(() => result.current.selectNodeRange(3, [1, 2, 3, 4, 5]));
    expect(result.current.selectedNodeIds).toEqual([1, 3, 4, 5]);
    expect(result.current.selectedNodeId).toBe(3);
  });

    it("削除は集合から消し、主選択だけ消えたら残りを付け替える", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.addNode(300, 100);
    });
    act(() => result.current.setSelectionFromMarquee({ mode: "replace", ids: [1, 2, 3] }));
    expect(result.current.selectedNodeId).toBe(3);

    act(() => result.current.deleteNode(3));
    expect(result.current.nodes.map((node) => node.id)).toEqual([1, 2]);
    expect(result.current.selectedNodeIds).toEqual([1, 2]);
    expect(result.current.selectedNodeId).toBe(1);

    act(() => result.current.deleteNodeOnly(1, new Set([1, 2])));
    expect(result.current.selectedNodeIds).toEqual([2]);
    expect(result.current.selectedNodeId).toBe(2);
  });

  it("replaceMap は選択集合を全解除する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.toggleNodeSelection(1);
      result.current.toggleNodeSelection(2);
    });
    expect(result.current.selectedNodeIds).toEqual([1, 2]);

    act(() => result.current.replaceMap(importedMap()));

    expect(result.current.selectedNodeIds).toEqual([]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("複数選択中でも selectedNodeId は primary のみを指す", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.addNode(300, 100);
      result.current.setSelectionFromMarquee({ mode: "replace", ids: [1, 3] });
    });

    expect(result.current.selectedNodeIds).toEqual([1, 3]);
    expect(result.current.selectedNodeId).toBe(3);

    act(() => result.current.deleteNode(result.current.selectedNodeId!));
    expect(result.current.nodes.map((node) => node.id)).toEqual([1, 2]);
    expect(result.current.selectedNodeIds).toEqual([1]);
    expect(result.current.selectedNodeId).toBe(1);
  });

  it("pruneSelectionToVisible は非主選択のみ隠れても全解除せず主選択を残す", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 100);
      result.current.addNode(300, 100);
      result.current.setSelectionFromMarquee({ mode: "replace", ids: [1, 2, 3] });
    });
    expect(result.current.selectedNodeId).toBe(3);

    act(() => result.current.pruneSelectionToVisible(new Set([3])));

    expect(result.current.selectedNodeIds).toEqual([3]);
    expect(result.current.selectedNodeId).toBe(3);
  });

  it("updateNodeLabel は指定ノードだけを更新する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 200);
    });
    act(() => {
      result.current.updateNodeLabel(1, "更新ラベル");
    });

    expect(result.current.nodes.map((node) => node.label)).toEqual(["更新ラベル", ""]);
  });

  it("指定ノードの重要度だけを非構造変更として更新する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(300, 100);
    });

    let updated = false;
    act(() => { updated = result.current.updateNodeImportance(1, "high"); });

    expect(updated).toBe(true);
    expect(result.current.nodes.map((node) => node.importance)).toEqual(["high", "medium"]);
  });

  it("存在しないノードの重要度更新ではstateを変更しない", () => {
    const { result } = renderHook(() => useNodes());
    act(() => { result.current.addNode(100, 100); });
    const before = result.current.nodes;
    let updated = true;

    act(() => { updated = result.current.updateNodeImportance(999, "low"); });

    expect(updated).toBe(false);
    expect(result.current.nodes).toBe(before);
  });

  it("自動レイアウト中の重要度更新では座標を変更しない", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(300, 100);
      result.current.setLayoutMode("auto");
    });
    const before = result.current.nodes.map(({ id: nodeId, x, y }) => ({ id: nodeId, x, y }));

    act(() => { result.current.updateNodeImportance(1, "low"); });

    expect(result.current.nodes.map(({ id: nodeId, x, y }) => ({ id: nodeId, x, y }))).toEqual(before);
  });

  it("葉または子孫のないノードだけを移動する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(200, 200);
    });
    const untouchedNode = result.current.nodes[1];
    act(() => {
      result.current.moveNode(1, 300, 250);
    });

    expect(result.current.nodes[0]).toMatchObject({ x: 300, y: 250 });
    expect(result.current.nodes[1]).toMatchObject({
      x: untouchedNode.x,
      y: untouchedNode.y,
    });
  });

  it("moveNodeは親と全子孫へ同じ差分を適用する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addChildNode(1);
      result.current.addChildNode(2);
      result.current.addNode(600, 100);
    });
    const before = result.current.nodes.map((node) => ({ ...node }));
    const root = before.find((node) => node.id === 1)!;

    act(() => result.current.moveNode(1, root.x + 25, root.y - 10));

    for (const nodeId of [1, 2, 3]) {
      const oldNode = before.find((node) => node.id === nodeId)!;
      const movedNode = result.current.nodes.find((node) => node.id === nodeId)!;
      expect(movedNode).toMatchObject({ x: oldNode.x + 25, y: oldNode.y - 10 });
    }
    expect(result.current.nodes.find((node) => node.id === 4)).toEqual(before[3]);
  });

  it("中間ノードから配下だけを移動する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addChildNode(1);
      result.current.addChildNode(2);
    });
    const before = result.current.nodes.map((node) => ({ ...node }));
    const middle = before[1];

    act(() => result.current.moveNode(2, middle.x + 10, middle.y + 15));

    expect(result.current.nodes[0]).toEqual(before[0]);
    expect(result.current.nodes[1]).toMatchObject({ x: middle.x + 10, y: middle.y + 15 });
    expect(result.current.nodes[2]).toMatchObject({
      x: before[2].x + 10,
      y: before[2].y + 15,
    });
  });

  it("同一batchの絶対移動先を子孫へ重複加算しない", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    act(() => {
      result.current.addNode(100, 100);
      result.current.addChildNode(1);
    });
    const root = { ...result.current.nodes[0] };
    const child = { ...result.current.nodes[1] };

    act(() => {
      result.current.moveNode(1, root.x + 10, root.y + 5);
      result.current.moveNode(1, root.x + 20, root.y + 15);
    });

    expect(result.current.nodes[0]).toMatchObject({ x: root.x + 20, y: root.y + 15 });
    expect(result.current.nodes[1]).toMatchObject({ x: child.x + 20, y: child.y + 15 });
  });

  it("初回取得したmoveNodeは最新ツリーの子孫を移動する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    const moveNode = result.current.moveNode;
    act(() => {
      result.current.addNode(100, 100);
      result.current.addChildNode(1);
    });
    const root = { ...result.current.nodes[0] };
    const child = { ...result.current.nodes[1] };

    act(() => moveNode(1, root.x + 30, root.y + 40));

    expect(result.current.nodes[1]).toMatchObject({
      x: child.x + 30,
      y: child.y + 40,
    });
    expect(result.current.moveNode).toBe(moveNode);
  });

  it("欠損ノードと非有限座標ではstateを変更しない", () => {
    const { result } = renderHook(() => useNodes());
    let nodeId!: number;
    act(() => {
      nodeId = result.current.addNode(100, 100);
    });
    const before = result.current.nodes;

    act(() => result.current.moveNode(nodeId + 1, 1, 1));
    expect(result.current.nodes).toBe(before);

    act(() => result.current.moveNode(nodeId, Number.NaN, 1));
    expect(result.current.nodes).toBe(before);
  });

  it("deleteNode は対象と子孫を削除し、選択中の子孫を解除する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    act(() => result.current.addChildNode(1));
    act(() => result.current.addChildNode(2));
    act(() => result.current.addNode(500, 100));
    act(() => result.current.selectNode(3));
    act(() => result.current.deleteNode(1));

    expect(result.current.nodes.map((node) => node.id)).toEqual([4]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("addChildNode は子を接続して作成ノードを選択する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    let childId!: number | null;
    act(() => {
      childId = result.current.addChildNode(1);
    });

    expect(childId).toBe(2);
    expect(result.current.nodes[1].parentId).toBe(1);
    expect(result.current.selectedNodeId).toBe(2);
  });

  it("addSiblingNode は兄弟を接続して作成ノードを選択する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    act(() => result.current.addChildNode(1));
    let siblingId!: number | null;
    act(() => {
      siblingId = result.current.addSiblingNode(2);
    });

    expect(siblingId).toBe(3);
    expect(result.current.nodes[2].parentId).toBe(1);
    expect(result.current.selectedNodeId).toBe(3);
  });

  it("存在しない親または兄弟の基点にはノードを作成しない", () => {
    const { result } = renderHook(() => useNodes());
    let childId!: number | null;
    let siblingId!: number | null;

    act(() => {
      childId = result.current.addChildNode(999);
      siblingId = result.current.addSiblingNode(999);
    });

    expect(childId).toBeNull();
    expect(siblingId).toBeNull();
    expect(result.current.nodes).toEqual([]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("locked な基点には子・兄弟を作成しない", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.addNode(100, 100);
      result.current.toggleNodeEditLock(1);
    });
    let childId!: number | null;
    let siblingId!: number | null;
    act(() => {
      childId = result.current.addChildNode(1);
      siblingId = result.current.addSiblingNode(1);
    });

    expect(childId).toBeNull();
    expect(siblingId).toBeNull();
    expect(result.current.nodes).toHaveLength(1);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("同じ batch のルート作成を後続の子・兄弟作成から参照する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    let rootId!: number;
    let childId!: number | null;
    let siblingId!: number | null;

    act(() => {
      rootId = result.current.addNode(100, 100);
      childId = result.current.addChildNode(rootId);
      siblingId = result.current.addSiblingNode(childId!);
    });

    expect([rootId, childId, siblingId]).toEqual([1, 2, 3]);
    expect(result.current.nodes.map((node) => node.parentId)).toEqual([null, 1, 1]);
    expect(result.current.selectedNodeId).toBe(3);
  });

  it("保留中のノード更新を緊急 render が上書きしない", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    let rootId!: number;
    let childId!: number | null;

    act(() => {
      startTransition(() => {
        rootId = result.current.addNode(100, 100);
      });
      flushSync(() => result.current.selectNode(999));
      childId = result.current.addChildNode(rootId);
    });

    expect(childId).toBe(2);
    expect(result.current.nodes.map((node) => node.id)).toEqual([1, 2]);
    expect(result.current.selectedNodeId).toBe(2);
  });

  it("同じ batch で削除した親には子を作成せず成功IDを返さない", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    let childId!: number | null;
    act(() => {
      result.current.deleteNode(1);
      childId = result.current.addChildNode(1);
    });

    expect(childId).toBeNull();
    expect(result.current.nodes).toEqual([]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("同じ batch で削除した基点には兄弟を作成せず成功IDを返さない", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    let siblingId!: number | null;
    act(() => {
      result.current.deleteNode(1);
      siblingId = result.current.addSiblingNode(1);
    });

    expect(siblingId).toBeNull();
    expect(result.current.nodes).toEqual([]);
    expect(result.current.selectedNodeId).toBeNull();
  });

  it("同じ batch 内で子ノードを追加しても両方を追加する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    act(() => {
      result.current.addChildNode(1);
      result.current.addChildNode(1);
    });

    expect(result.current.nodes.map((node) => node.parentId)).toEqual([null, 1, 1]);
    expect(result.current.selectedNodeId).toBe(3);
  });

  it("同じ batch 内で兄弟ノードを追加しても両方を追加する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => result.current.addNode(100, 100));
    act(() => {
      result.current.addSiblingNode(1);
      result.current.addSiblingNode(1);
    });

    expect(result.current.nodes.map((node) => node.parentId)).toEqual([null, null, null]);
    expect(result.current.selectedNodeId).toBe(3);
  });

  it("ノード更新後もツリー操作コールバックの参照を維持する", () => {
    jest.spyOn(Date, "now").mockReturnValue(1);
    const { result } = renderHook(() => useNodes());
    const initialCallbacks = {
      addChildNode: result.current.addChildNode,
      addSiblingNode: result.current.addSiblingNode,
      connectNodes: result.current.connectNodes,
      deleteNode: result.current.deleteNode,
    };

    act(() => result.current.addNode(100, 100));
    act(() => result.current.moveNode(1, 200, 200));

    expect(result.current.addChildNode).toBe(initialCallbacks.addChildNode);
    expect(result.current.addSiblingNode).toBe(initialCallbacks.addSiblingNode);
    expect(result.current.connectNodes).toBe(initialCallbacks.connectNodes);
    expect(result.current.deleteNode).toBe(initialCallbacks.deleteNode);
  });

  it("選択・配置・AI の提案の操作の参照は、再描画と更新の後も変わらない", () => {
    const { result, rerender } = renderHook(() => useNodes());
    const names = [
      "selectNode", "selectRelation", "selectGroup", "restoreSelection", "toggleNodeSelection",
      "selectNodeRange", "setSelectionFromMarquee", "clearSelection", "pruneSelectionToVisible",
      "commitManualNodes", "moveNode", "setNodeLayoutPinned", "setTreeDirection", "setLayoutSpacing",
      "setLayoutStyle", "setBranchLayout", "movePinnedNode", "finalizePinnedNodeMove",
      "applyAiProposals", "applyAiStructureProposals",
    ] as const;
    const initial = result.current;
    const changedNames = () => names.filter((name) => result.current[name] !== initial[name]);

    rerender();
    expect(changedNames()).toEqual([]);

    act(() => { result.current.selectNode(result.current.addNode(100, 100)); });
    act(() => result.current.setLayoutMode("auto"));
    expect(result.current.nodes).toHaveLength(1);
    expect(result.current.layoutMode).toBe("auto");
    expect(changedNames()).toEqual([]);
  });

  it("初回取得した作成コールバックは最新の確定済みノードを参照する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    const addChildNode = result.current.addChildNode;
    const addSiblingNode = result.current.addSiblingNode;

    act(() => result.current.addNode(100, 100));
    let childId!: number | null;
    act(() => {
      childId = addChildNode(1);
    });
    let siblingId!: number | null;
    act(() => {
      siblingId = addSiblingNode(2);
    });

    expect(childId).toBe(2);
    expect(siblingId).toBe(3);
    expect(result.current.nodes.map((node) => node.parentId)).toEqual([null, 1, 1]);
  });

  it("初回取得した削除コールバックは最新ツリーの子孫も削除する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    const deleteNode = result.current.deleteNode;

    act(() => result.current.addNode(100, 100));
    act(() => result.current.addChildNode(1));
    act(() => result.current.addChildNode(2));
    act(() => deleteNode(1));

    expect(result.current.nodes).toEqual([]);
  });

  it("connectNodes は既存ノードを親子接続し、子ノードを選択する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(300, 100);
    });
    let connected!: boolean;
    act(() => {
      connected = result.current.connectNodes(1, 2);
    });

    expect(connected).toBe(true);
    expect(result.current.nodes[1].parentId).toBe(1);
    expect(result.current.selectedNodeId).toBe(2);
  });

  it("connectNodes は子ノードの既存の親を新しい親へ付け替える", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.addNode(100, 100);
      result.current.addChildNode(1);
      result.current.addNode(500, 100);
    });
    act(() => result.current.connectNodes(3, 2));

    expect(result.current.nodes.find((node) => node.id === 2)?.parentId).toBe(3);
  });

  it("connectNodes は循環接続を拒否してノードと選択を維持する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());

    act(() => {
      result.current.addNode(100, 100);
      result.current.addChildNode(1);
      result.current.selectNode(1);
    });
    const nodesBeforeConnection = result.current.nodes;
    let connected!: boolean;
    act(() => {
      connected = result.current.connectNodes(2, 1);
    });

    expect(connected).toBe(false);
    expect(result.current.nodes).toBe(nodesBeforeConnection);
    expect(result.current.selectedNodeId).toBe(1);
  });

  it("connectNodes は同じ batch で作成したノードを接続できる", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    let connected!: boolean;

    act(() => {
      const parentId = result.current.addNode(100, 100);
      const childId = result.current.addNode(300, 100);
      connected = result.current.connectNodes(parentId, childId);
    });

    expect(connected).toBe(true);
    expect(result.current.nodes.map((node) => node.parentId)).toEqual([null, 1]);
  });

  it("初回取得した connectNodes は最新の確定済みノードを接続する", () => {
    let id = 0;
    jest.spyOn(Date, "now").mockImplementation(() => ++id);
    const { result } = renderHook(() => useNodes());
    const connectNodes = result.current.connectNodes;

    act(() => {
      result.current.addNode(100, 100);
      result.current.addNode(300, 100);
    });
    let connected!: boolean;
    act(() => {
      connected = connectNodes(1, 2);
    });

    expect(connected).toBe(true);
    expect(result.current.nodes[1].parentId).toBe(1);
  });
});

describe("useNodes の attachIllustration", () => {
  it("ノードにイラストを設定して、高さを伸ばす", () => {
    const { result } = renderHook(() => useNodes());
    let id!: number;
    act(() => { id = result.current.addNode(100, 100); });
    let attached = false;
    act(() => { attached = result.current.attachIllustration(id, "data:image/jpeg;base64,AAAA"); });
    expect(attached).toBe(true);
    expect(result.current.nodes[0]).toMatchObject({ illustration: "data:image/jpeg;base64,AAAA", height: ILLUSTRATED_NODE_HEIGHT });
  });

  it("存在しないノードには設定できず、false を返す", () => {
    const { result } = renderHook(() => useNodes());
    let attached = true;
    act(() => { attached = result.current.attachIllustration(99, "data:image/jpeg;base64,AAAA"); });
    expect(attached).toBe(false);
  });

  it("自動レイアウトのとき、高さが伸びた分、兄弟ノードが下へ再配置される", () => {
    const { result } = renderHook(() => useNodes());
    act(() => { result.current.setLayoutMode("auto"); });
    let rootId!: number; let a!: number; let b!: number;
    act(() => { rootId = result.current.addNode(0, 0); });
    act(() => { a = result.current.addChildNode(rootId)!; });
    act(() => { b = result.current.addSiblingNode(a)!; });
    const yBefore = result.current.nodes.find((n) => n.id === b)!.y;
    act(() => { result.current.attachIllustration(a, "data:image/jpeg;base64,AAAA"); });
    expect(result.current.nodes.find((n) => n.id === b)!.y).toBeGreaterThan(yBefore);
  });
});

describe("useNodes の removeIllustration", () => {
  it("removeIllustration は、イラストを外して、高さを元に戻す", () => {
    const { result } = renderHook(() => useNodes());
    let id!: number;
    act(() => { id = result.current.addNode(100, 100); });
    act(() => { result.current.attachIllustration(id, "data:image/jpeg;base64,AAAA"); });
    let removed = false;
    act(() => { removed = result.current.removeIllustration(id); });
    expect(removed).toBe(true);
    expect(result.current.nodes[0].height).toBe(RECT_HEIGHT);
    expect("illustration" in result.current.nodes[0]).toBe(false);
  });

  it("イラストが無いノード、存在しないノードには、false を返す", () => {
    const { result } = renderHook(() => useNodes());
    let id!: number;
    act(() => { id = result.current.addNode(100, 100); });
    let removed = true;
    act(() => { removed = result.current.removeIllustration(id); });
    expect(removed).toBe(false);
    act(() => { removed = result.current.removeIllustration(99); });
    expect(removed).toBe(false);
  });

  it("自動レイアウトのとき、削除で縮んだ分、兄弟ノードが設定前の位置へ戻る", () => {
    const { result } = renderHook(() => useNodes());
    act(() => { result.current.setLayoutMode("auto"); });
    let rootId!: number; let a!: number; let b!: number;
    act(() => { rootId = result.current.addNode(0, 0); });
    act(() => { a = result.current.addChildNode(rootId)!; });
    act(() => { b = result.current.addSiblingNode(a)!; });
    const yBefore = result.current.nodes.find((n) => n.id === b)!.y;
    act(() => { result.current.attachIllustration(a, "data:image/jpeg;base64,AAAA"); });
    expect(result.current.nodes.find((n) => n.id === b)!.y).toBeGreaterThan(yBefore);
    act(() => { result.current.removeIllustration(a); });
    expect(result.current.nodes.find((n) => n.id === b)!.y).toBe(yBefore);
  });
});

describe("useNodes の addNodeMapLink / removeNodeMapLink", () => {
  const CURRENT_MAP_ID = "current-map";

  function mapWithLinks(): NodeMapState {
    return {
      layoutMode: "manual",
      nodes: [
        createTestNode({ id: 1, label: "根" }),
        createTestNode({
          id: 2,
          parentId: 1,
          label: "リンクあり",
          x: 220,
          mapLinks: [{ targetMapId: "other-map", targetNodeId: 10 }],
        }),
        createTestNode({ id: 3, parentId: 1, label: "リンクなし", x: 220, y: 100 }),
      ],
    };
  }

  function renderNodes(initial: NodeMapState = mapWithLinks()) {
    const view = renderHook(() => useNodes());
    act(() => view.result.current.replaceMap(initial));
    return view;
  }

  it("addNodeMapLink はリンクを末尾に追加して { ok: true } を返し、1 回の Undo/Redo で往復し、documentRevision は進めない", () => {
    const { result } = renderNodes();
    const revision = result.current.documentRevision;
    let outcome!: AddNodeMapLinkOutcome;

    act(() => {
      outcome = result.current.addNodeMapLink(2, CURRENT_MAP_ID, { targetMapId: "map-2", targetNodeId: 5 });
    });

    expect(outcome).toEqual({ ok: true });
    expect(result.current.nodes.find((n) => n.id === 2)?.mapLinks).toEqual([
      { targetMapId: "other-map", targetNodeId: 10 },
      { targetMapId: "map-2", targetNodeId: 5 },
    ]);
    expect(result.current.canUndo).toBe(true);
    expect(result.current.documentRevision).toBe(revision);

    act(() => { result.current.undo(); });
    expect(result.current.nodes.find((n) => n.id === 2)?.mapLinks).toEqual([
      { targetMapId: "other-map", targetNodeId: 10 },
    ]);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);

    act(() => { result.current.redo(); });
    expect(result.current.nodes.find((n) => n.id === 2)?.mapLinks).toEqual([
      { targetMapId: "other-map", targetNodeId: 10 },
      { targetMapId: "map-2", targetNodeId: 5 },
    ]);
  });

  it("同じイベント内の連続 2 回の addNodeMapLink は最新 ref から判定する（L-453）", () => {
    const { result } = renderNodes();
    const outcomes: AddNodeMapLinkOutcome[] = [];

    act(() => {
      outcomes.push(result.current.addNodeMapLink(3, CURRENT_MAP_ID, { targetMapId: "map-a" }));
      outcomes.push(result.current.addNodeMapLink(3, CURRENT_MAP_ID, { targetMapId: "map-a" }));
      outcomes.push(result.current.addNodeMapLink(3, CURRENT_MAP_ID, { targetMapId: "map-b", targetNodeId: 2 }));
    });

    expect(outcomes).toEqual([{ ok: true }, { ok: false, reason: "duplicate" }, { ok: true }]);
    expect(result.current.nodes.find((n) => n.id === 3)?.mapLinks).toEqual([
      { targetMapId: "map-a" },
      { targetMapId: "map-b", targetNodeId: 2 },
    ]);
  });

  it.each<[string, number, { targetMapId: string; targetNodeId?: number }, NodeMapLinkFailureReason]>([
    ["対象ノード不在", 99, { targetMapId: "map-a" }, "node-missing"],
    ["不正なマップ ID", 3, { targetMapId: "" }, "invalid-map-id"],
    ["不正なノード ID", 3, { targetMapId: "map-a", targetNodeId: 0 }, "invalid-node-id"],
    ["自己ノード", 3, { targetMapId: CURRENT_MAP_ID, targetNodeId: 3 }, "self-node"],
    ["重複", 2, { targetMapId: "other-map", targetNodeId: 10 }, "duplicate"],
  ])("addNodeMapLink が %s で失敗したときは何も変えず履歴も積まない", (_name, nodeId, input, reason) => {
    const { result } = renderNodes();
    const before = result.current.nodes;
    let outcome!: AddNodeMapLinkOutcome;

    act(() => { outcome = result.current.addNodeMapLink(nodeId, CURRENT_MAP_ID, input); });

    expect(outcome).toEqual({ ok: false, reason });
    expect(result.current.nodes).toBe(before);
    expect(result.current.canUndo).toBe(false);
  });

  it("addNodeMapLink は上限 10 件に達していると too-many で何も変えない", () => {
    const full: NodeMapState = {
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "上限",
          mapLinks: Array.from({ length: NODE_MAP_LINKS_MAX_COUNT }, (_, i) => ({ targetMapId: `map-${i}` })),
        }),
      ],
    };
    const { result } = renderNodes(full);
    const before = result.current.nodes;
    let outcome!: AddNodeMapLinkOutcome;

    act(() => { outcome = result.current.addNodeMapLink(1, CURRENT_MAP_ID, { targetMapId: "map-extra" }); });

    expect(outcome).toEqual({ ok: false, reason: "too-many" });
    expect(result.current.nodes).toBe(before);
  });

  it("removeNodeMapLink は値一致で削除して true を返し、1 回の Undo/Redo で往復し、documentRevision は進めない（L-035）", () => {
    const twoLinks: NodeMapState = {
      layoutMode: "manual",
      nodes: [
        createTestNode({
          id: 1,
          label: "2件",
          mapLinks: [{ targetMapId: "map-a" }, { targetMapId: "map-b", targetNodeId: 2 }],
        }),
      ],
    };
    const { result } = renderNodes(twoLinks);
    const revision = result.current.documentRevision;
    let removed!: boolean;

    act(() => { removed = result.current.removeNodeMapLink(1, { targetMapId: "map-a" }); });

    expect(removed).toBe(true);
    expect(result.current.nodes[0].mapLinks).toEqual([{ targetMapId: "map-b", targetNodeId: 2 }]);
    expect(result.current.documentRevision).toBe(revision);
    expect(result.current.canUndo).toBe(true);

    act(() => { result.current.undo(); });
    expect(result.current.nodes[0].mapLinks).toEqual([
      { targetMapId: "map-a" },
      { targetMapId: "map-b", targetNodeId: 2 },
    ]);

    act(() => { result.current.redo(); });
    expect(result.current.nodes[0].mapLinks).toEqual([{ targetMapId: "map-b", targetNodeId: 2 }]);
  });

  it("removeNodeMapLink で最後の 1 件を消すと mapLinks キーごと外す", () => {
    const { result } = renderNodes();

    act(() => { result.current.removeNodeMapLink(2, { targetMapId: "other-map", targetNodeId: 10 }); });

    const node = result.current.nodes.find((n) => n.id === 2)!;
    expect("mapLinks" in node).toBe(false);
  });

  it.each<[string, number, NodeMapLink]>([
    ["対象ノード不在", 99, { targetMapId: "other-map", targetNodeId: 10 }],
    ["リンクなしノード", 3, { targetMapId: "other-map" }],
    ["一致リンク不在", 2, { targetMapId: "missing-map" }],
  ])("removeNodeMapLink が %s のときは false を返し何も変えず履歴も積まない", (_name, nodeId, target) => {
    const { result } = renderNodes();
    const before = result.current.nodes;
    let removed!: boolean;

    act(() => { removed = result.current.removeNodeMapLink(nodeId, target); });

    expect(removed).toBe(false);
    expect(result.current.nodes).toBe(before);
    expect(result.current.canUndo).toBe(false);
  });
});
