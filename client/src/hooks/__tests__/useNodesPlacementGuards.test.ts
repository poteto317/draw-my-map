import { act, renderHook } from "@testing-library/react";
import { useNodes } from "@/hooks/useNodes";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { NodeMapState } from "@/types/nodeMapState";

type Hook = ReturnType<typeof useNodes>;

type PlacementOperation = {
  name: string;
  layoutMode: NodeLayoutMode;
  run: (hook: Hook) => unknown;
  accepted: unknown;
  rejected: unknown;
};

// 1: 根、2: 固定した子、3: 2 の子、4: 固定していない子。
// 座標は自動配置の結果とずらし、再配置だけの操作でも状態が変わるようにする
function initialMap(layoutMode: NodeLayoutMode): NodeMapState {
  return {
    layoutMode,
    nodes: [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, x: 220, y: 100, label: "固定", layoutPinned: true }),
      createTestNode({ id: 3, parentId: 2, x: 900, y: 900, label: "孫" }),
      createTestNode({ id: 4, parentId: 1, x: 700, y: 700, label: "子" }),
    ],
    relations: [{ id: 10, fromId: 2, toId: 4, kind: "related", directed: false }],
  };
}

// 取り消した編集を 1 つ残し、Redo が消えないことも見られるようにする
function renderNodes(layoutMode: NodeLayoutMode) {
  const { result } = renderHook(() => useNodes());
  act(() => result.current.replaceMap(initialMap(layoutMode)));
  act(() => { result.current.updateNodeLabel(1, "根2"); });
  act(() => { result.current.undo(); });
  return result;
}

function snapshotOf(hook: Hook) {
  return {
    state: hook.getCurrentState(),
    contentRevision: hook.getContentRevision(),
    documentRevision: hook.documentRevision,
    canUndo: hook.canUndo,
    canRedo: hook.canRedo,
  };
}

const operations: PlacementOperation[] = [
  {
    name: "commitManualNodes",
    layoutMode: "manual",
    run: (hook) => hook.commitManualNodes([createTestNode({ id: 4, x: 30, y: 40 })]),
    accepted: true,
    rejected: false,
  },
  {
    name: "moveNode",
    layoutMode: "manual",
    run: (hook) => hook.moveNode(4, 30, 40),
    accepted: undefined,
    rejected: undefined,
  },
  {
    name: "setNodeLayoutPinned",
    layoutMode: "auto",
    run: (hook) => hook.setNodeLayoutPinned(4, true),
    accepted: { ok: true },
    rejected: { ok: false, reason: "invalid" },
  },
  {
    name: "setTreeDirection",
    layoutMode: "auto",
    run: (hook) => hook.setTreeDirection("tb"),
    accepted: undefined,
    rejected: undefined,
  },
  {
    name: "setLayoutSpacing",
    layoutMode: "auto",
    run: (hook) => hook.setLayoutSpacing({ childGap: 120, siblingGap: 80 }),
    accepted: undefined,
    rejected: undefined,
  },
  {
    name: "setLayoutStyle",
    layoutMode: "auto",
    run: (hook) => hook.setLayoutStyle("radial"),
    accepted: undefined,
    rejected: undefined,
  },
  {
    name: "setBranchLayout",
    layoutMode: "auto",
    run: (hook) => hook.setBranchLayout(1, "tb"),
    accepted: { ok: true },
    rejected: { ok: false, reason: "invalid" },
  },
  {
    name: "movePinnedNode",
    layoutMode: "auto",
    run: (hook) => hook.movePinnedNode(2, 220, 400),
    accepted: true,
    rejected: false,
  },
  {
    name: "finalizePinnedNodeMove",
    layoutMode: "auto",
    run: (hook) => hook.finalizePinnedNodeMove(),
    accepted: true,
    rejected: false,
  },
];

describe("useNodes の配置の操作の拒否", () => {
  it.each(operations)("$name: 関連線の選択中とリサイズ中は拒み、状態と履歴を変えない", ({
    layoutMode, run, accepted, rejected,
  }) => {
    const free = renderNodes(layoutMode);
    const freeBefore = free.current.getCurrentState();
    let outcome: unknown;
    act(() => { outcome = run(free.current); });
    expect(outcome).toEqual(accepted);
    expect(free.current.getCurrentState()).not.toEqual(freeBefore);
    expect(free.current.canUndo).toBe(true);

    const blocks: ((hook: Hook) => void)[] = [
      (hook) => hook.selectRelation(10),
      (hook) => hook.beginNodeResize(4),
    ];
    for (const block of blocks) {
      const blocked = renderNodes(layoutMode);
      act(() => block(blocked.current));
      const before = snapshotOf(blocked.current);
      expect(before.canRedo).toBe(true);

      act(() => { outcome = run(blocked.current); });

      expect(outcome).toEqual(rejected);
      const after = snapshotOf(blocked.current);
      expect(after).toEqual(before);
      expect(after.state).toBe(before.state);
    }
  });
});
