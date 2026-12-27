import { createPendingDragGesture } from "@/services/pixi/pendingDragGesture";
import type { PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";

const pointer = (x: number, y: number): PointerSample => ({
  pointerId: 1,
  pointerType: "mouse",
  screen: { x, y },
  world: { x, y },
});

function createGesture(startSample = pointer(50, 50)) {
  const dragGesture = {
    move: jest.fn(),
    end: jest.fn(),
    cancel: jest.fn(),
    activeNodeIds: () => [2, 3],
  };
  const onActivate = jest.fn<PointerGesture | null, []>(() => dragGesture);
  const onEndWithoutDrag = jest.fn();
  const gesture = createPendingDragGesture({
    nodeId: 2,
    startSample,
    dragThreshold: 4,
    onActivate,
    onEndWithoutDrag,
  })!;
  return { gesture, dragGesture, onActivate, onEndWithoutDrag };
}

describe("createPendingDragGesture", () => {
  it("しきい値未満は保留し、end で onEndWithoutDrag を呼ぶ", () => {
    const { gesture, onActivate, onEndWithoutDrag } = createGesture();

    gesture.move(pointer(53, 50));
    expect(gesture.isActivated?.()).toBe(false);
    expect(gesture.activeNodeIds?.()).toEqual([2]);
    expect(onEndWithoutDrag).not.toHaveBeenCalled();
    gesture.end(pointer(53, 50));

    expect(onActivate).not.toHaveBeenCalled();
    expect(onEndWithoutDrag).toHaveBeenCalledTimes(1);
  });

  it("しきい値を超えたら内側を 1 度だけ作り、同じ move から任せる", () => {
    const { gesture, dragGesture, onActivate, onEndWithoutDrag } = createGesture();

    gesture.move(pointer(54, 50));
    gesture.move(pointer(50, 50));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(dragGesture.move.mock.calls).toEqual([[pointer(54, 50)], [pointer(50, 50)]]);
    expect(gesture.activeNodeIds?.()).toEqual([2, 3]);

    gesture.end(pointer(60, 50));
    expect(dragGesture.end.mock.calls).toEqual([[pointer(60, 50)]]);
    expect(onEndWithoutDrag).not.toHaveBeenCalled();
  });

  it("onActivate の中では、もう isActivated が true", () => {
    const { gesture, onActivate } = createGesture();
    const seen: unknown[] = [];
    onActivate.mockImplementation(() => {
      seen.push(gesture.isActivated?.());
      return null;
    });

    gesture.move(pointer(54, 50));

    expect(seen).toEqual([true]);
  });

  it("内側が null の間は有限な座標の move のたびに作り直し、しきい値は判定し直さない", () => {
    const { gesture, dragGesture, onActivate } = createGesture();
    onActivate.mockReturnValueOnce(null).mockReturnValueOnce(null);

    gesture.move(pointer(54, 50));
    gesture.move(pointer(50, 50));
    gesture.move(pointer(Number.NaN, 50));
    expect(onActivate).toHaveBeenCalledTimes(2);

    gesture.move(pointer(51, 50));
    expect(onActivate).toHaveBeenCalledTimes(3);
    expect(dragGesture.move.mock.calls).toEqual([[pointer(51, 50)]]);
  });

  it("しきい値を超えても内側が null なら、end で onEndWithoutDrag を呼ぶ", () => {
    const { gesture, onActivate, onEndWithoutDrag } = createGesture();
    onActivate.mockReturnValue(null);

    gesture.move(pointer(54, 50));
    gesture.end(pointer(54, 50));

    expect(onEndWithoutDrag).toHaveBeenCalledTimes(1);
  });

  it("非有限座標の move は、保留中は捨て、任せた後は内側へ渡す", () => {
    const { gesture, dragGesture, onActivate } = createGesture();

    gesture.move(pointer(Number.NaN, 90));
    expect(gesture.isActivated?.()).toBe(false);
    expect(onActivate).not.toHaveBeenCalled();

    gesture.move(pointer(54, 50));
    gesture.move(pointer(Number.NaN, 90));
    expect(dragGesture.move).toHaveBeenLastCalledWith(pointer(Number.NaN, 90));
  });

  it.each(["end", "cancel"] as const)("保留中の %s の後は何もしない", (finish) => {
    const { gesture, onActivate, onEndWithoutDrag } = createGesture();
    gesture[finish](pointer(50, 50));

    gesture.move(pointer(90, 50));
    gesture.end(pointer(90, 50));
    gesture.cancel();

    expect(onActivate).not.toHaveBeenCalled();
    expect(onEndWithoutDrag).toHaveBeenCalledTimes(finish === "end" ? 1 : 0);
  });

  it.each(["end", "cancel"] as const)("任せた後の %s は内側へ 1 度だけ渡す", (finish) => {
    const { gesture, dragGesture, onEndWithoutDrag } = createGesture();
    gesture.move(pointer(54, 50));
    gesture[finish](pointer(54, 50));

    gesture.move(pointer(90, 50));
    gesture.end(pointer(90, 50));
    gesture.cancel();

    expect(dragGesture.move).toHaveBeenCalledTimes(1);
    expect(dragGesture.end).toHaveBeenCalledTimes(finish === "end" ? 1 : 0);
    expect(dragGesture.cancel).toHaveBeenCalledTimes(finish === "cancel" ? 1 : 0);
    expect(onEndWithoutDrag).not.toHaveBeenCalled();
  });

  it("終端の callback から再入しても 2 度は終わらない", () => {
    const { gesture, onEndWithoutDrag } = createGesture();
    onEndWithoutDrag.mockImplementation(() => {
      gesture.end(pointer(50, 50));
      gesture.cancel();
    });

    gesture.end(pointer(50, 50));

    expect(onEndWithoutDrag).toHaveBeenCalledTimes(1);
  });

  it("非有限座標の startSample では null", () => {
    expect(createGesture(pointer(Number.NaN, 0)).gesture).toBeNull();
  });
});
