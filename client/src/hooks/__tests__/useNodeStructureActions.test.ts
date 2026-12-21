import { renderHook } from "@testing-library/react";
import { createNodeIdAllocator } from "@/domain/nodes/nodeIdAllocator";
import { layoutContextFromState } from "@/domain/nodes/nodeMapLayoutContext";
import type { AllocateNodeIds } from "@/domain/nodes/nodeSubtreeInsertion";
import { selectOnly } from "@/domain/selection/nodeSelection";
import type { StateChange, TreeChange } from "@/hooks/useNodeLayoutState";
import { useNodeStructureActions } from "@/hooks/useNodeStructureActions";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeMapState } from "@/types/nodeMapState";

function setup() {
  let state: NodeMapState = { nodes: [createTestNode({ label: "A" })], layoutMode: "manual" };
  const nodeIdAllocator = createNodeIdAllocator();
  const allocateEntityIds: AllocateNodeIds = (nodes, count) =>
    nodeIdAllocator.nextAvailableEntityIds({ nodes: [...nodes] }, count);
  const args = {
    allocateEntityIds,
    getCurrentState: () => state,
    setSelection: jest.fn(),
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
  return { ...renderHook(() => useNodeStructureActions(args)), ...args };
}

describe("useNodeStructureActions", () => {
  it("追加した子の上に親を挿入し、各操作を履歴に一度ずつ適用する", () => {
    const { result, rerender, applyTreeChange, setSelection, getCurrentState } = setup();
    const actions = result.current;
    const child = actions.addChildNode(1);
    expect(child).not.toBeNull();
    expect(setSelection).toHaveBeenCalledWith(selectOnly(child!));
    const parent = actions.insertParentNode(child!, new Set([1, child!]));
    if (!parent.ok) throw new Error(parent.reason);
    expect(getCurrentState().nodes.find(node => node.id === child)?.parentId).toBe(parent.insertedId);
    expect(setSelection).toHaveBeenLastCalledWith(selectOnly(parent.insertedId));
    expect(applyTreeChange).toHaveBeenCalledTimes(2);
    rerender();
    expect(result.current).toEqual(actions);
  });

  it("存在しない枝の移動を拒否し、状態と選択を維持する", () => {
    const { result, getCurrentState, setSelection } = setup();
    const before = getCurrentState();
    expect(result.current.moveBranch(99, 1)).toEqual({ ok: false, reason: "missing-node" });
    expect(getCurrentState()).toBe(before);
    expect(setSelection).not.toHaveBeenCalled();
  });

  it("枝の削除で子孫も一度に取り除き、選択を解除する", () => {
    const { result, getCurrentState, applyStateChange, setSelection } = setup();
    const child = result.current.addChildNode(1);
    result.current.deleteNode(1);
    expect(applyStateChange).toHaveBeenCalledTimes(1);
    expect(getCurrentState().nodes).toEqual([]);
    expect(setSelection.mock.calls[1][0](selectOnly(child!)).primaryId).toBeNull();
  });
});
