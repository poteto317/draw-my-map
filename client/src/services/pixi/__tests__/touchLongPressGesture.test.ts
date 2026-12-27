import type { PointerGesture, PointerSample } from "@/services/pixi/pointerGesture";
import { createTouchLongPressGesture } from "@/services/pixi/touchLongPressGesture";
import { TOUCH_LONG_PRESS_CONTEXT_MS } from "@/domain/map/touchTabletConstants";

function touch(pointerId: number, x: number, y: number): PointerSample {
  return {
    pointerId,
    pointerType: "touch",
    screen: { x, y },
    world: { x, y },
  };
}

describe("createTouchLongPressGesture", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("長押し完了でコンテキストを開き、ドラッグ閾値未満なら移動ジェスチャを開始しない", () => {
    const onLongPressContextMenu = jest.fn();
    const createActivatedDragGesture = jest.fn(() => ({
      move: jest.fn(),
      end: jest.fn(),
      cancel: jest.fn(),
      isActivated: () => true,
    }));
    const gesture = createTouchLongPressGesture({
      nodeId: 1,
      startSample: touch(1, 50, 60),
      onLongPressContextMenuRef: { current: onLongPressContextMenu },
      createActivatedDragGesture,
      dragThreshold: 4,
      shouldAbortLongPressRef: { current: () => false },
      schedule: setTimeout,
      clearScheduled: clearTimeout,
    });
    expect(gesture).not.toBeNull();

    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS - 1);
    expect(onLongPressContextMenu).not.toHaveBeenCalled();
    expect(createActivatedDragGesture).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(onLongPressContextMenu).toHaveBeenCalledWith({
      nodeId: 1,
      client: { x: 50, y: 60 },
    });
    gesture?.end(touch(1, 50, 60));
    expect(createActivatedDragGesture).not.toHaveBeenCalled();
  });

  it("移動閾値超過で長押しをやめドラッグへ", () => {
    const onLongPressContextMenu = jest.fn();
    const innerMove = jest.fn();
    const createActivatedDragGesture = jest.fn(() => ({
      move: innerMove,
      end: jest.fn(),
      cancel: jest.fn(),
      isActivated: () => true,
    }));
    const gesture = createTouchLongPressGesture({
      nodeId: 1,
      startSample: touch(1, 0, 0),
      onLongPressContextMenuRef: { current: onLongPressContextMenu },
      createActivatedDragGesture,
      dragThreshold: 4,
      shouldAbortLongPressRef: { current: () => false },
      schedule: setTimeout,
      clearScheduled: clearTimeout,
    });
    gesture?.move(touch(1, 10, 0));
    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);
    expect(onLongPressContextMenu).not.toHaveBeenCalled();
    expect(createActivatedDragGesture).toHaveBeenCalledTimes(1);
    expect(innerMove).toHaveBeenCalled();
  });

  it("shouldAbort が真なら長押しを発火しない", () => {
    const onLongPressContextMenu = jest.fn();
    const gesture = createTouchLongPressGesture({
      nodeId: 1,
      startSample: touch(1, 0, 0),
      onLongPressContextMenuRef: { current: onLongPressContextMenu },
      createActivatedDragGesture: jest.fn(() => null),
      dragThreshold: 4,
      shouldAbortLongPressRef: { current: () => true },
      schedule: setTimeout,
      clearScheduled: clearTimeout,
    });
    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);
    expect(onLongPressContextMenu).not.toHaveBeenCalled();
    expect(gesture).not.toBeNull();
  });

  function createObservedGesture(onLongPressContextMenu: jest.Mock = jest.fn()) {
    const dragGesture = { move: jest.fn(), end: jest.fn(), cancel: jest.fn() };
    const createActivatedDragGesture = jest.fn<PointerGesture | null, []>(() => dragGesture);
    // 実際には解除しない。解除の呼び出しそのものを見る
    const clearScheduled = jest.fn();
    const shouldAbortLongPressRef = { current: jest.fn(() => false) };
    const gesture = createTouchLongPressGesture({
      nodeId: 1,
      startSample: touch(1, 0, 0),
      onLongPressContextMenuRef: { current: onLongPressContextMenu },
      createActivatedDragGesture,
      dragThreshold: 4,
      shouldAbortLongPressRef,
      schedule: setTimeout,
      clearScheduled,
    })!;
    return {
      gesture,
      dragGesture,
      createActivatedDragGesture,
      clearScheduled,
      shouldAbortLongPressRef,
      onLongPressContextMenu,
    };
  }

  it("成立の後の move・end・cancel は何もしない", () => {
    const { gesture, createActivatedDragGesture, clearScheduled, onLongPressContextMenu } =
      createObservedGesture();
    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);

    gesture.move(touch(1, 50, 0));
    gesture.end(touch(1, 50, 0));
    gesture.cancel();

    expect(onLongPressContextMenu).toHaveBeenCalledTimes(1);
    expect(createActivatedDragGesture).not.toHaveBeenCalled();
    expect(clearScheduled).toHaveBeenCalledTimes(1);
    expect(gesture.isActivated?.()).toBe(false);
    expect(gesture.activeNodeIds?.()).toEqual([1]);
  });

  it.each(["end", "cancel"] as const)(
    "メニューの callback の中から %s を呼んでも何も起きず、ドラッグへも移らない",
    (finish) => {
      const onLongPressContextMenu = jest.fn();
      const { gesture, createActivatedDragGesture, clearScheduled } =
        createObservedGesture(onLongPressContextMenu);
      onLongPressContextMenu.mockImplementation(() => {
        gesture.move(touch(1, 50, 0));
        gesture[finish](touch(1, 50, 0));
      });

      jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);

      expect(onLongPressContextMenu).toHaveBeenCalledTimes(1);
      expect(createActivatedDragGesture).not.toHaveBeenCalled();
      expect(clearScheduled).toHaveBeenCalledTimes(1);
    },
  );

  it.each<[string, (gesture: PointerGesture) => void]>([
    ["しきい値を超えたとき", (gesture) => gesture.move(touch(1, 10, 0))],
    ["終了", (gesture) => gesture.end(touch(1, 0, 0))],
    ["取り消し", (gesture) => gesture.cancel()],
  ])("%s にタイマーを 1 度だけ解除し、残ったタイマーが来てもメニューを開かない", (_name, act) => {
    const { gesture, clearScheduled, onLongPressContextMenu } = createObservedGesture();

    act(gesture);
    expect(clearScheduled).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);
    gesture.end(touch(1, 0, 0));
    gesture.cancel();
    expect(clearScheduled).toHaveBeenCalledTimes(1);
    expect(onLongPressContextMenu).not.toHaveBeenCalled();
  });

  it("しきい値を超えたら、ドラッグを作る前にタイマーを解除する", () => {
    const { gesture, createActivatedDragGesture, clearScheduled } = createObservedGesture();

    gesture.move(touch(1, 10, 0));

    expect(clearScheduled.mock.invocationCallOrder[0])
      .toBeLessThan(createActivatedDragGesture.mock.invocationCallOrder[0]);
  });

  it("成立ではメニューを開く前にタイマーを解除する", () => {
    const { clearScheduled, onLongPressContextMenu } = createObservedGesture();

    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);

    expect(clearScheduled).toHaveBeenCalledTimes(1);
    expect(clearScheduled.mock.invocationCallOrder[0])
      .toBeLessThan(onLongPressContextMenu.mock.invocationCallOrder[0]);
  });

  it("長押しを見送った後も、しきい値を超えればドラッグへ移る", () => {
    const { gesture, dragGesture, shouldAbortLongPressRef } = createObservedGesture();
    shouldAbortLongPressRef.current.mockReturnValue(true);
    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);

    gesture.move(touch(1, 10, 0));

    expect(dragGesture.move.mock.calls).toEqual([[touch(1, 10, 0)]]);
  });

  it("内側が null の間は move のたびに作り直し、end は何も渡さない", () => {
    const { gesture, dragGesture, createActivatedDragGesture, onLongPressContextMenu } =
      createObservedGesture();
    createActivatedDragGesture.mockReturnValue(null);

    gesture.move(touch(1, 10, 0));
    gesture.move(touch(1, 0, 0));
    gesture.end(touch(1, 0, 0));
    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);

    expect(createActivatedDragGesture).toHaveBeenCalledTimes(2);
    expect(gesture.isActivated?.()).toBe(true);
    expect(dragGesture.end).not.toHaveBeenCalled();
    expect(onLongPressContextMenu).not.toHaveBeenCalled();
  });

  it.each(["end", "cancel"] as const)("ドラッグの %s を内側へ 1 度だけ渡し、その後は何もしない", (finish) => {
    const { gesture, dragGesture } = createObservedGesture();
    gesture.move(touch(1, 10, 0));
    gesture[finish](touch(1, 20, 0));

    gesture.move(touch(1, 30, 0));
    gesture.end(touch(1, 30, 0));
    gesture.cancel();

    expect(dragGesture.move).toHaveBeenCalledTimes(1);
    expect(dragGesture.end).toHaveBeenCalledTimes(finish === "end" ? 1 : 0);
    expect(dragGesture.cancel).toHaveBeenCalledTimes(finish === "cancel" ? 1 : 0);
  });

  it("非有限座標の move ではドラッグへ移らず、長押しは続く", () => {
    const { gesture, createActivatedDragGesture, clearScheduled, onLongPressContextMenu } =
      createObservedGesture();

    gesture.move(touch(1, Number.NaN, 0));
    expect(createActivatedDragGesture).not.toHaveBeenCalled();
    expect(clearScheduled).not.toHaveBeenCalled();

    jest.advanceTimersByTime(TOUCH_LONG_PRESS_CONTEXT_MS);
    expect(onLongPressContextMenu).toHaveBeenCalledTimes(1);
  });

  it("mouse サンプルでは null", () => {
    expect(createTouchLongPressGesture({
      nodeId: 1,
      startSample: { ...touch(1, 0, 0), pointerType: "mouse" },
      onLongPressContextMenuRef: { current: jest.fn() },
      createActivatedDragGesture: jest.fn(() => null),
      dragThreshold: 4,
      shouldAbortLongPressRef: { current: () => false },
      schedule: setTimeout,
      clearScheduled: clearTimeout,
    })).toBeNull();
  });
});