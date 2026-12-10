import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS } from "@/domain/collab/collabRoomPolicy";
import { useCollabAwarenessThrottle } from "@/hooks/useCollabAwarenessThrottle";

const INTERVAL = COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS;

function createFakeStore() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => listeners.forEach((l) => l()),
    listenerCount: () => listeners.size,
  };
}

type Props = { active: boolean; revision: number };

function setup(initial: Props, wrapper?: ({ children }: { children: ReactNode }) => ReactNode) {
  const store = createFakeStore();
  const publish = jest.fn();
  const resolvePublish = () => publish;
  const hook = renderHook(
    (props: Props) =>
      useCollabAwarenessThrottle({
        active: props.active,
        resolvePublish,
        awarenessRevision: props.revision,
        viewportFrameStore: store,
      }),
    { initialProps: initial, wrapper },
  );
  return { store, publish, ...hook };
}

describe("useCollabAwarenessThrottle", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("active になった直後に 1 回送る", () => {
    const { publish } = setup({ active: true, revision: 0 });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("active でない間は、ストア通知・revision 変更があっても送らない", () => {
    const { publish, store, rerender } = setup({ active: false, revision: 0 });
    act(() => store.notify());
    rerender({ active: false, revision: 1 });
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).not.toHaveBeenCalled();
    expect(store.listenerCount()).toBe(0);
  });

  it("連続した通知は、先頭の 1 回と末尾の 1 回にまとまる", () => {
    const { publish, store } = setup({ active: true, revision: 0 });
    publish.mockClear();
    act(() => {
      store.notify();
      store.notify();
      store.notify();
    });
    expect(publish).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(publish).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("送信する値は送る時点で publish が読む", () => {
    let value = "a";
    const sent: string[] = [];
    const store = createFakeStore();
    const publish = () => sent.push(value);
    renderHook(() =>
      useCollabAwarenessThrottle({
        active: true,
        resolvePublish: () => publish,
        awarenessRevision: 0,
        viewportFrameStore: store,
      }),
    );
    value = "b";
    act(() => store.notify());
    value = "c";
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(sent).toEqual(["a", "c"]);
  });

  it("revision が変わると要求し、同じ revision の再レンダーでは要求しない", () => {
    const { publish, rerender } = setup({ active: true, revision: 0 });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    publish.mockClear();
    rerender({ active: true, revision: 0 });
    expect(publish).not.toHaveBeenCalled();
    rerender({ active: true, revision: 1 });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("active 化と revision 変更が同じコミットでも、送信は 1 回だけ", () => {
    const { publish, rerender } = setup({ active: false, revision: 0 });
    rerender({ active: true, revision: 1 });
    expect(publish).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("flush は間引き待ちを即送り、待ちがなければ送らない", () => {
    const { publish, store, result } = setup({ active: true, revision: 0 });
    act(() => result.current.flush());
    expect(publish).toHaveBeenCalledTimes(1);
    act(() => store.notify());
    expect(publish).toHaveBeenCalledTimes(1);
    act(() => result.current.flush());
    expect(publish).toHaveBeenCalledTimes(2);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("active を外れると破棄され、待ちのタイマーは送らない（flush も送らない）", () => {
    const { publish, store, rerender, result } = setup({ active: true, revision: 0 });
    publish.mockClear();
    act(() => store.notify());
    rerender({ active: false, revision: 0 });
    act(() => result.current.flush());
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).not.toHaveBeenCalled();
    expect(store.listenerCount()).toBe(0);
  });

  it("アンマウントでも待ちのタイマーは送らない", () => {
    const { publish, store, unmount } = setup({ active: true, revision: 0 });
    publish.mockClear();
    act(() => store.notify());
    unmount();
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).not.toHaveBeenCalled();
  });

  it("active でも resolvePublish が null を返すなら、何も送らず例外も出さない", () => {
    const store = createFakeStore();
    const resolvePublish = jest.fn(() => null);
    const { rerender } = renderHook(
      (props: Props) =>
        useCollabAwarenessThrottle({
          active: props.active,
          resolvePublish,
          awarenessRevision: props.revision,
          viewportFrameStore: store,
        }),
      { initialProps: { active: true, revision: 0 } as Props },
    );
    expect(() => {
      act(() => store.notify());
      rerender({ active: true, revision: 1 });
      act(() => {
        jest.advanceTimersByTime(INTERVAL * 3);
      });
    }).not.toThrow();
    expect(resolvePublish).toHaveBeenCalledTimes(1);
  });

  it("StrictMode でも、active 化の送信は 1 回だけ", () => {
    const { publish } = setup({ active: true, revision: 0 }, ({ children }) => (
      <StrictMode>{children}</StrictMode>
    ));
    expect(publish).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });
});
