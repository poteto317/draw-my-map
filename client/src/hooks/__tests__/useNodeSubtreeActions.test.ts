import { renderHook } from "@testing-library/react";
import { decodeSubtreeClipboard } from "@/domain/clipboard/subtreeClipboardCodec";
import { createNodeIdAllocator } from "@/domain/nodes/nodeIdAllocator";
import { layoutContextFromState } from "@/domain/nodes/nodeMapLayoutContext";
import type { AllocateNodeIds } from "@/domain/nodes/nodeSubtreeInsertion";
import { selectOnly } from "@/domain/selection/nodeSelection";
import type { StateChange, TreeChange } from "@/hooks/useNodeLayoutState";
import { useNodeSubtreeActions } from "@/hooks/useNodeSubtreeActions";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeMapState } from "@/types/nodeMapState";

function setup() {
  let state: NodeMapState = { nodes: [createTestNode({ label: "A" })], layoutMode: "manual" };
  const nodeIdAllocator = createNodeIdAllocator();
  const allocateEntityIds: AllocateNodeIds = (nodes, count) =>
    nodeIdAllocator.nextAvailableEntityIds({ nodes: [...nodes] }, count);
  const args = {
    nodeIdAllocator,
    allocateEntityIds,
    getCurrentState: () => state,
    setSelection: jest.fn(),
    isNodeOpBlocked: jest.fn(() => false),
    applyStateChange: jest.fn((update: StateChange) => {
      const next = update(state, layoutContextFromState(state));
      if (!next) return false;
      state = next;
      return true;
    }),
    applyTreeChange: jest.fn((update: TreeChange) => {
      const nodes = update(state.nodes, state.layoutMode, layoutContextFromState(state));
      if (!nodes) return false;
      state = { ...state, nodes };
      return true;
    }),
  };
  return { ...renderHook(() => useNodeSubtreeActions(args)), ...args };
}

describe("useNodeSubtreeActions", () => {
  it("複製直後の枝を履歴変更なしでコピーし、貼り付けた根を選択する", () => {
    const { result, rerender, applyStateChange, setSelection, getCurrentState } = setup();
    const actions = result.current;
    const id = actions.duplicateSubtree(1);
    expect(id).not.toBeNull();
    const copy = actions.copySubtree(id!);
    if (!copy.ok) throw new Error(copy.reason);
    expect(applyStateChange).toHaveBeenCalledTimes(1);
    expect(setSelection).toHaveBeenCalledTimes(1);
    const data = decodeSubtreeClipboard(copy.value);
    if (!data.ok) throw new Error(data.reason);
    const pasted = actions.pasteSubtree(data.value);
    expect(pasted).not.toBeNull();
    expect(setSelection).toHaveBeenLastCalledWith(selectOnly(pasted!));
    expect(getCurrentState().nodes.map(node => node.id)).toEqual([1, id, pasted]);
    rerender();
    expect(result.current).toEqual(actions);
  });

  it("部分木の挿入直後にその下へ森を追加し、先頭を選択する", () => {
    const { result, applyTreeChange, setSelection, getCurrentState } = setup();
    const id = result.current.insertSubtree([createTestNode()], 1, 1);
    expect(id).not.toBeNull();
    const forest = result.current.insertForest(
      [{ label: "B", parentIndex: null }, { label: "C", parentIndex: null }],
      { kind: "child", parentId: id! },
    );
    if (!forest.ok) throw new Error(forest.reason);
    expect(forest.count).toBe(2);
    expect(applyTreeChange).toHaveBeenCalledTimes(2);
    expect(getCurrentState().nodes.slice(-2).map(node => node.parentId)).toEqual([id, id]);
    expect(setSelection).toHaveBeenLastCalledWith(selectOnly(forest.rootId));
  });

  it("操作制限や挿入失敗時は状態と選択を維持する", () => {
    const { result, getCurrentState, isNodeOpBlocked, setSelection, applyStateChange } = setup();
    const before = getCurrentState();
    isNodeOpBlocked.mockReturnValueOnce(true);
    expect(result.current.copySubtree(1)).toEqual({ ok: false, reason: "invalid" });
    applyStateChange.mockImplementationOnce(update => {
      expect(update(before, layoutContextFromState(before))).not.toBeNull();
      return false;
    });
    expect(result.current.duplicateSubtree(1)).toBeNull();
    expect(result.current.insertForest([], { kind: "root" })).toEqual({ ok: false, reason: "invalid-items" });
    expect(getCurrentState()).toBe(before);
    expect(setSelection).not.toHaveBeenCalled();
  });
});
