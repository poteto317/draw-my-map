import { createNodeGestureFactory } from "@/services/pixi/nodeGestureFactory";
import type { PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";
import { createTestMapHistoryLease } from "@/testing/createTestMapHistoryLease";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";

const upper = createTestNode({ id: 1, parentId: null, x: 0, y: 0 });
const lower = createTestNode({ id: 2, parentId: null, x: 0, y: 100 });
const plain = { shiftKey: false, metaKey: false, ctrlKey: false, altKey: false };
const shift = { ...plain, shiftKey: true };
const toggle = { ...plain, ctrlKey: true };

const at = (x: number, y: number, pointerType = "mouse"): PointerSample => ({
  pointerId: 1,
  pointerType,
  screen: { x, y },
  world: { x, y },
});

function createFactory({
  layoutMode = "manual",
  onLongPressContextMenu,
}: { layoutMode?: NodeLayoutMode; onLongPressContextMenu?: jest.Mock } = {}) {
  const lease: { gesture: PointerGesture | null } = { gesture: null };
  const refs = {
    nodesRef: { current: [upper, lower] as readonly Node[] },
    layoutModeRef: { current: layoutMode },
    onSelectNodeRef: { current: jest.fn() },
    onSelectNodeRangeRef: { current: jest.fn() },
    onToggleNodeSelectionRef: { current: jest.fn() },
    onMoveNodeRef: { current: jest.fn() },
    onBeginNodeMoveRef: { current: jest.fn(createTestMapHistoryLease) },
    onConnectNodesRef: { current: jest.fn() },
    onConnectionTargetChangeRef: { current: jest.fn() },
    onReorderSiblingRef: { current: jest.fn() },
    onSiblingReorderPreviewChangeRef: { current: jest.fn() },
  };
  const structureEditEnabled = jest.fn(() => true);
  const factory = createNodeGestureFactory({
    ...refs,
    onLongPressContextMenuRef: onLongPressContextMenu && { current: onLongPressContextMenu },
    dragThreshold: 4,
    isToggleModifier: (modifiers) => modifiers.ctrlKey,
    structureEditEnabled,
    shouldAbortLongPressRef: { current: () => false },
    currentLeaseGesture: () => lease.gesture,
  });
  return { factory, lease, structureEditEnabled, ...refs };
}

describe("createNodeGestureFactory", () => {
  it("修飾キーなしは、手動配置なら移動を選び、並べ替えを記録しない", () => {
    const { factory, onMoveNodeRef } = createFactory();

    factory.createNodeGesture(1, at(50, 30), plain)?.move(at(60, 30));

    expect(onMoveNodeRef.current).toHaveBeenCalledWith(1, 10, 0);
    expect(factory.siblingReorderLeaseGesture()).toBeNull();
  });

  it("配置のモードは、作るときの値を読む", () => {
    const { factory, layoutModeRef, onMoveNodeRef, onSiblingReorderPreviewChangeRef } = createFactory();
    layoutModeRef.current = "auto";

    factory.createNodeGesture(1, at(50, 30), plain)?.move(at(50, 140));

    expect(onSiblingReorderPreviewChangeRef.current).toHaveBeenCalledTimes(1);
    expect(onMoveNodeRef.current).not.toHaveBeenCalled();
  });

  it("修飾キーなしの並べ替えは、並べ替え本体を記録する", () => {
    const { factory } = createFactory({ layoutMode: "auto" });

    const gesture = factory.createNodeGesture(1, at(50, 30), plain);

    expect(gesture).not.toBeNull();
    expect(factory.siblingReorderLeaseGesture()).toBe(gesture);
  });

  it("トグル経由の並べ替えは、そのときの lease のジェスチャーを記録する", () => {
    const { factory, lease } = createFactory({ layoutMode: "auto" });
    const outer = factory.createNodeGesture(1, at(50, 30), toggle);
    lease.gesture = outer;
    expect(factory.siblingReorderLeaseGesture()).toBeNull();

    outer?.move(at(50, 140));

    expect(factory.siblingReorderLeaseGesture()).toBe(outer);
  });

  it("タッチの長押し経由の並べ替えは、外側ではなく並べ替え本体を記録する", () => {
    const { factory, lease } = createFactory({
      layoutMode: "auto",
      onLongPressContextMenu: jest.fn(),
    });
    const outer = factory.createTouchNodeGesture(1, at(50, 30, "touch"), plain);
    lease.gesture = outer;

    outer?.move(at(50, 140, "touch"));

    expect(factory.siblingReorderLeaseGesture()).not.toBeNull();
    expect(factory.siblingReorderLeaseGesture()).not.toBe(outer);
    outer?.cancel();
  });

  it("コールバックの無いピンのノードは、何も始めず前の並べ替えの記録を消す", () => {
    const { factory, nodesRef } = createFactory({ layoutMode: "auto" });
    factory.createNodeGesture(1, at(50, 30), plain);
    nodesRef.current = [{ ...upper, layoutPinned: true }, lower];

    expect(factory.createNodeGesture(1, at(50, 30), plain)).toBeNull();
    expect(factory.siblingReorderLeaseGesture()).toBeNull();
  });

  it("Shift は範囲選択を、トグルは選択の切り替えを、動かさずに離したときに行う", () => {
    const { factory, onSelectNodeRangeRef, onToggleNodeSelectionRef } = createFactory();

    factory.createNodeGesture(2, at(50, 130), shift)?.end(at(50, 130));
    expect(onSelectNodeRangeRef.current).toHaveBeenCalledWith(2, [1, 2]);
    expect(onToggleNodeSelectionRef.current).not.toHaveBeenCalled();

    factory.createNodeGesture(2, at(50, 130), toggle)?.end(at(50, 130));
    expect(onToggleNodeSelectionRef.current).toHaveBeenCalledWith(2);
  });

  it.each([["なし", plain], ["Shift", shift], ["トグル", toggle]] as const)(
    "編集できないときは、修飾キー%sのどの操作も始めない",
    (_name, modifiers) => {
      const { factory, structureEditEnabled } = createFactory();
      structureEditEnabled.mockReturnValue(false);

      expect(factory.createNodeGesture(1, at(50, 30), modifiers)).toBeNull();
    },
  );

  it("長押しの保留の間に編集できなくなったら、しきい値を超えても動かさない", () => {
    const { factory, structureEditEnabled, onMoveNodeRef } = createFactory({
      onLongPressContextMenu: jest.fn(),
    });
    const gesture = factory.createTouchNodeGesture(1, at(50, 30, "touch"), plain);
    structureEditEnabled.mockReturnValue(false);

    gesture?.move(at(80, 30, "touch"));

    expect(gesture?.isActivated?.()).toBe(true);
    expect(onMoveNodeRef.current).not.toHaveBeenCalled();
  });

  it("タッチは、長押しの callback が無ければ保留せずに移動を選ぶ", () => {
    const { factory, onMoveNodeRef } = createFactory();

    const gesture = factory.createTouchNodeGesture(1, at(50, 30, "touch"), plain);
    gesture?.move(at(60, 30, "touch"));

    expect(onMoveNodeRef.current).toHaveBeenCalledWith(1, 10, 0);
  });

  it("タッチでも修飾キーがあれば、長押しではなく修飾キーの操作を選ぶ", () => {
    const { factory, onToggleNodeSelectionRef } = createFactory({ onLongPressContextMenu: jest.fn() });

    factory.createTouchNodeGesture(1, at(50, 30, "touch"), toggle)?.end(at(50, 30, "touch"));

    expect(onToggleNodeSelectionRef.current).toHaveBeenCalledWith(1);
  });
});
