import { act, render } from "@testing-library/react";
import type { ViewportFrame } from "@/components/map/useViewportFrameNotification";
import {
  createViewportFrameStore,
  useHasViewportFrame,
  useViewportFrame,
} from "@/components/map/viewportFrameStore";

function frame(offsetX = 0, width = 800): ViewportFrame {
  return {
    viewport: { offsetX, offsetY: 0, scale: 1 },
    screen: { width, height: 600 },
  };
}

describe("viewportFrameStore", () => {
  it("初期の getSnapshot は null", () => {
    expect(createViewportFrameStore().getSnapshot()).toBeNull();
  });

  it("publish の後、getSnapshot は同じ参照を返し続ける", () => {
    const store = createViewportFrameStore();
    const f = frame();
    store.publish(f);
    expect(store.getSnapshot()).toBe(f);
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it("値が同じ publish はリスナーも参照も変えず、違えば通知する", () => {
    const store = createViewportFrameStore();
    const listener = jest.fn();
    const first = frame();
    store.publish(first);
    store.subscribe(listener);
    store.publish(frame());
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(first);
    store.publish(frame(10));
    expect(listener).toHaveBeenCalledTimes(1);
    store.publish(frame(10, 900));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("NaN を含む等しいフレームの publish は、参照も通知も変えない", () => {
    const store = createViewportFrameStore();
    const listener = jest.fn();
    store.subscribe(listener);
    const first = frame(NaN);
    store.publish(first);
    store.publish(frame(NaN));
    expect(store.getSnapshot()).toBe(first);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("clear はフレームを捨てて一度だけ通知し、null のときは通知しない", () => {
    const store = createViewportFrameStore();
    const listener = jest.fn();
    store.subscribe(listener);
    store.clear();
    expect(listener).not.toHaveBeenCalled();
    store.publish(frame());
    listener.mockClear();
    store.clear();
    expect(store.getSnapshot()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("解除関数は冪等で、解除後は通知されない", () => {
    const store = createViewportFrameStore();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    unsubscribe();
    store.publish(frame());
    expect(listener).not.toHaveBeenCalled();
  });

  it("通知中の登録・解除はその回に影響せず、例外でも残りが呼ばれる", () => {
    const store = createViewportFrameStore();
    const calls: string[] = [];
    const late = jest.fn();
    let unsubB: () => void = () => {};
    store.subscribe(() => {
      calls.push("a");
      unsubB();
      store.subscribe(late);
    });
    unsubB = store.subscribe(() => calls.push("b"));
    store.subscribe(() => {
      throw new Error("boom");
    });
    store.subscribe(() => calls.push("d"));
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(() => store.publish(frame())).not.toThrow();
    expect(calls).toEqual(["a", "b", "d"]);
    expect(late).not.toHaveBeenCalled();
    store.publish(frame(5));
    expect(late).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["a", "b", "d", "a", "d"]);
    errorSpy.mockRestore();
  });
});

describe("viewportFrameStore のフック", () => {
  it("useViewportFrame は publish のたびに再レンダーされる", () => {
    const store = createViewportFrameStore();
    let renders = 0;
    function C() {
      useViewportFrame(store);
      renders += 1;
      return null;
    }
    render(<C />);
    const base = renders;
    act(() => store.publish(frame(1)));
    act(() => store.publish(frame(2)));
    expect(renders).toBe(base + 2);
  });

  it("useHasViewportFrame は最初の publish でだけ再レンダーされる", () => {
    const store = createViewportFrameStore();
    let renders = 0;
    let last = false;
    function C() {
      last = useHasViewportFrame(store);
      renders += 1;
      return null;
    }
    render(<C />);
    expect(last).toBe(false);
    const base = renders;
    act(() => store.publish(frame(1)));
    expect(last).toBe(true);
    expect(renders).toBe(base + 1);
    act(() => store.publish(frame(2)));
    act(() => store.publish(frame(3)));
    expect(renders).toBe(base + 1);
  });
});
