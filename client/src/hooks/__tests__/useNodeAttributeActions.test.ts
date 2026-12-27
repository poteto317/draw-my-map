import { renderHook } from "@testing-library/react";
import {
  useNodeAttributeActions,
  type UseNodeAttributeActionsReturn,
} from "@/hooks/useNodeAttributeActions";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

function setup(layoutMode: NodeMapState["layoutMode"] = "auto") {
  let nodes = [createTestNode(), createTestNode({ id: 2 })];
  const apply = (update: (current: readonly Node[]) => Node[] | null) => {
    const next = update(nodes);
    if (!next) return false;
    nodes = next;
    return true;
  };
  const args = {
    getCurrentState: () => ({ nodes, layoutMode }),
    applyTreeChange: jest.fn(apply),
    applyNonStructuralChange: jest.fn(apply),
    applyNonStructuralPreview: jest.fn(apply),
  };
  return { ...renderHook(() => useNodeAttributeActions(args)), ...args };
}

describe("useNodeAttributeActions", () => {
  it("連続追加は直前のタグを参照し、重複と確定拒否を区別する", () => {
    const { result, getCurrentState, applyNonStructuralChange, rerender } = setup();
    const { addNodeTag } = result.current;
    expect(addNodeTag(1, "A")).toEqual({ ok: true });
    expect(addNodeTag(1, "A")).toEqual({ ok: false, reason: "duplicate" });
    expect(addNodeTag(1, "B")).toEqual({ ok: true });
    applyNonStructuralChange.mockReturnValueOnce(false);
    expect(addNodeTag(1, "C")).toEqual({ ok: false, reason: "locked" });
    expect(getCurrentState().nodes[0].tags).toEqual(["A", "B"]);
    rerender();
    expect(result.current.addNodeTag).toBe(addNodeTag);
  });

  it.each<[string, (actions: UseNodeAttributeActionsReturn) => unknown]>([
    ["addNodeLink", ({ addNodeLink }) => addNodeLink(1, "https://example.com/")],
    ["addNodeSource", ({ addNodeSource }) => addNodeSource(1, { title: "出典" })],
    ["addNodeMapLink", ({ addNodeMapLink }) => addNodeMapLink(1, "map-a", { targetMapId: "map-b" })],
  ])("%s は、計算が通っても確定が拒まれたら locked を返す", (_name, add) => {
    const { result, getCurrentState, applyNonStructuralChange } = setup();
    const before = getCurrentState().nodes;
    applyNonStructuralChange.mockReturnValueOnce(false);
    expect(add(result.current)).toEqual({ ok: false, reason: "locked" });
    expect(applyNonStructuralChange).toHaveBeenCalledTimes(1);
    expect(getCurrentState().nodes).toBe(before);
    // 同じ入力が次は通ることで、拒んだのが計算ではなく確定だけだと分かる
    expect(add(result.current)).toEqual({ ok: true });
  });

  it("高さが変わらないラベルを一括で非構造変更する", () => {
    const { result, getCurrentState, applyNonStructuralChange, applyTreeChange } = setup();
    expect(result.current.updateNodeLabels(new Map([[1, "A"], [2, "B"]]))).toBe(true);
    expect(getCurrentState().nodes.map(node => node.label)).toEqual(["A", "B"]);
    expect(applyNonStructuralChange).toHaveBeenCalledTimes(1);
    expect(applyTreeChange).not.toHaveBeenCalled();
  });

  it.each(["manual", "auto"] as const)("高さが増すラベルの配置を %s で判定する", mode => {
    const { result, getCurrentState, applyNonStructuralChange, applyTreeChange } = setup(mode);
    expect(result.current.updateNodeLabel(1, "A\nB\nC\nD\nE")).toBe(true);
    expect(getCurrentState().nodes[0].height).toBeGreaterThan(60);
    expect(applyTreeChange).toHaveBeenCalledTimes(mode === "auto" ? 1 : 0);
    expect(applyNonStructuralChange).toHaveBeenCalledTimes(mode === "manual" ? 1 : 0);
  });
});
