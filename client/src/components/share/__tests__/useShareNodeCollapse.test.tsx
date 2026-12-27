import { act, renderHook } from "@testing-library/react";
import { useShareNodeCollapse } from "@/components/share/useShareNodeCollapse";
import { createTestNode } from "@/testing/createTestNode";

const root = createTestNode({ id: 1, parentId: null, label: "根" });
const child = createTestNode({ id: 2, parentId: 1, label: "子" });
const grandchild = createTestNode({ id: 3, parentId: 2, label: "孫" });

describe("useShareNodeCollapse", () => {
  it("切り替えると子孫が隠れ、もう一度で戻る", () => {
    const nodes = [root, child, grandchild];
    const { result } = renderHook(() => useShareNodeCollapse(nodes));
    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2, 3]);

    act(() => result.current.toggle(1));
    expect([...result.current.derived.visibleNodeIds]).toEqual([1]);
    expect([...result.current.derived.collapsedNodeIds]).toEqual([1]);
    expect(result.current.derived.hiddenCountById.get(1)).toBe(2);

    act(() => result.current.toggle(1));
    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2, 3]);
    expect([...result.current.derived.collapsedNodeIds]).toEqual([]);
  });

  it("親子が壊れた文書では全部を表示し、切り替えても変わらない", () => {
    const nodes = [root, child, createTestNode({ id: 2, parentId: 1, label: "同じ ID" })];
    const { result } = renderHook(() => useShareNodeCollapse(nodes));
    expect(result.current.index).toBeNull();
    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2]);

    act(() => result.current.toggle(1));

    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2]);
    expect([...result.current.derived.collapsedNodeIds]).toEqual([]);
    expect(result.current.derived.hiddenCountById.size).toBe(0);
  });
});
