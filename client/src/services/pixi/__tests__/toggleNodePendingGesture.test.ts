import type { PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";
import { createToggleNodePendingGesture } from "@/services/pixi/toggleNodePendingGesture";

const pointer = (
  screenX: number,
  screenY: number,
  worldX = screenX,
  worldY = screenY,
): PointerSample => ({
  pointerId: 1,
  pointerType: "mouse",
  screen: { x: screenX, y: screenY },
  world: { x: worldX, y: worldY },
});

describe("createToggleNodePendingGesture", () => {
  function createGesture(createActivatedDragGesture?: () => PointerGesture | null) {
    const onToggleNodeSelectionRef = { current: jest.fn() };
    const dragGesture = {
      move: jest.fn(),
      end: jest.fn(),
      cancel: jest.fn(),
      isActivated: () => true,
      activeNodeIds: () => [2],
    };
    const createActivatedDragGestureFn = jest.fn(
      createActivatedDragGesture ?? (() => dragGesture),
    );
    const gesture = createToggleNodePendingGesture({
      nodeId: 2,
      startSample: pointer(50, 50),
      onToggleNodeSelectionRef,
      createActivatedDragGesture: createActivatedDragGestureFn,
      dragThreshold: 4,
    });
    return {
      gesture,
      onToggleNodeSelectionRef,
      createActivatedDragGestureFn,
      dragGesture,
    };
  }

  it("未 activated の end は選択をトグルし、ドラッグ生成しない", () => {
    const { gesture, onToggleNodeSelectionRef, createActivatedDragGestureFn } = createGesture();

    gesture?.move(pointer(52, 50));
    expect(gesture?.isActivated?.()).toBe(false);
    gesture?.end(pointer(52, 50));

    expect(onToggleNodeSelectionRef.current).toHaveBeenCalledWith(2);
    expect(createActivatedDragGestureFn).not.toHaveBeenCalled();
  });

  it("しきい値超なら渡された生成関数でドラッグを始め、トグルしない", () => {
    const { gesture, onToggleNodeSelectionRef, createActivatedDragGestureFn, dragGesture } =
      createGesture();

    gesture?.move(pointer(50, 60));
    expect(gesture?.isActivated?.()).toBe(true);
    expect(createActivatedDragGestureFn).toHaveBeenCalledTimes(1);
    expect(dragGesture.move).toHaveBeenCalled();

    gesture?.end(pointer(50, 80));
    expect(dragGesture.end).toHaveBeenCalled();
    expect(onToggleNodeSelectionRef.current).not.toHaveBeenCalled();
  });

  it("cancel は未 activated でもトグルしない", () => {
    const { gesture, onToggleNodeSelectionRef, createActivatedDragGestureFn } = createGesture();
    gesture?.cancel();
    expect(onToggleNodeSelectionRef.current).not.toHaveBeenCalled();
    expect(createActivatedDragGestureFn).not.toHaveBeenCalled();
  });

  it("cancel は activated 後に内側ドラッグを cancel する", () => {
    const { gesture, createActivatedDragGestureFn, dragGesture } = createGesture();
    gesture?.move(pointer(50, 60));
    expect(createActivatedDragGestureFn).toHaveBeenCalled();
    gesture?.cancel();
    expect(dragGesture.cancel).toHaveBeenCalled();
  });

  it("内側が null の間は move のたびに作り直し、しきい値は判定し直さない", () => {
    const { gesture, createActivatedDragGestureFn, dragGesture } = createGesture();
    createActivatedDragGestureFn.mockReturnValueOnce(null).mockReturnValueOnce(null);

    gesture?.move(pointer(50, 60));
    gesture?.move(pointer(50, 50));
    expect(createActivatedDragGestureFn).toHaveBeenCalledTimes(2);
    expect(gesture?.isActivated?.()).toBe(true);
    expect(dragGesture.move).not.toHaveBeenCalled();

    gesture?.move(pointer(51, 50));
    gesture?.move(pointer(52, 50));
    expect(createActivatedDragGestureFn).toHaveBeenCalledTimes(3);
    expect(dragGesture.move.mock.calls).toEqual([[pointer(51, 50)], [pointer(52, 50)]]);
  });

  it("しきい値を超えても内側が null なら、end でトグルする", () => {
    const { gesture, onToggleNodeSelectionRef } = createGesture(() => null);

    gesture?.move(pointer(50, 60));
    gesture?.end(pointer(50, 60));

    expect(onToggleNodeSelectionRef.current.mock.calls).toEqual([[2]]);
  });

  it.each(["end", "cancel"] as const)("%s の後の呼び出しは何もしない", (finish) => {
    const { gesture, onToggleNodeSelectionRef, createActivatedDragGestureFn } = createGesture();
    gesture?.[finish](pointer(50, 50));
    const toggleCalls = onToggleNodeSelectionRef.current.mock.calls.length;

    gesture?.move(pointer(50, 90));
    gesture?.end(pointer(50, 90));
    gesture?.cancel();

    expect(onToggleNodeSelectionRef.current).toHaveBeenCalledTimes(toggleCalls);
    expect(createActivatedDragGestureFn).not.toHaveBeenCalled();
  });

  it("非有限座標の move ではドラッグへ移らず、移った後は内側へ渡す", () => {
    const { gesture, createActivatedDragGestureFn, dragGesture } = createGesture();

    gesture?.move(pointer(Number.NaN, 90));
    expect(gesture?.isActivated?.()).toBe(false);
    expect(createActivatedDragGestureFn).not.toHaveBeenCalled();

    gesture?.move(pointer(50, 60));
    gesture?.move(pointer(Number.NaN, 90));
    expect(dragGesture.move).toHaveBeenLastCalledWith(pointer(Number.NaN, 90));
  });
});
