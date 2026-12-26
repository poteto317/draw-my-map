import { lockSubtree, toggleNodeLock, unlockSubtree } from "@/domain/nodes/nodeLockUpdate";
import { createTestNode } from "@/testing/createTestNode";

function node(id: number, locked?: true) {
  return createTestNode({
    id,
    parentId: id === 1 ? null : 1,
    x: id * 10,
    y: id * 10,
    width: 100,
    height: 60,
    label: `${id}`,
    ...(locked === undefined ? {} : { locked }),
  });
}

describe("nodeLockUpdate", () => {
  it("lockSubtree は未ロックのみ付与する", () => {
    const nodes = [node(1), node(2), { ...node(3, true), parentId: 2 }];
    const next = lockSubtree(nodes, 1);
    expect(next?.find((item) => item.id === 1)?.locked).toBe(true);
    expect(next?.find((item) => item.id === 2)?.locked).toBe(true);
    expect(next?.find((item) => item.id === 3)?.locked).toBe(true);
  });

  it("unlockSubtree は部分木内の locked をすべて解除する", () => {
    const nodes = [
      { ...node(1), locked: true as const },
      { ...node(2), locked: true as const },
    ];
    const next = unlockSubtree(nodes, 1);
    expect(next?.every((item) => item.locked === undefined)).toBe(true);
  });

  it("toggleNodeLock は単一ノードを切り替える", () => {
    const nodes = [node(1)];
    const locked = toggleNodeLock(nodes, 1);
    expect(locked?.find((item) => item.id === 1)?.locked).toBe(true);
    const unlocked = toggleNodeLock(locked!, 1);
    expect(unlocked?.find((item) => item.id === 1)?.locked).toBeUndefined();
  });
});
