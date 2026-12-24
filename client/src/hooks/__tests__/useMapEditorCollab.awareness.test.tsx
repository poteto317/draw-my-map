import {
  mockSetLocalAwareness,
  mockReadPresenceMaps,
  mockReadDocument,
  mockFlushPendingUpdates,
  createApi,
  createTransport,
  baseGuard,
  restoreTimersAfterEach,
  resetRemotePresence,
  setRemoteUsers,
  type RemoteUser,
} from "../testing/useMapEditorCollabSetup";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useMapEditorCollab, type UseMapEditorCollabOptions } from "@/hooks/useMapEditorCollab";
import { COLLAB_AWARENESS_UPDATE_LIMIT, COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS } from "@/domain/collab/collabRoomPolicy";
import { classifyCollabMessage, encodeSyncUpdate } from "@/services/collab/collabYjsProtocol";
import { StrictMode } from "react";

describe("useMapEditorCollab の awareness 送信の間引き", () => {
  const INTERVAL = COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS;
  const session = { userId: "u1", email: "a@example.com", displayName: null };

  /** リスナー数を数えられる偽のストア */
  function createFakeStore() {
    const listeners = new Set<() => void>();
    return {
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      notify: () => Array.from(listeners).forEach((l) => l()),
      listenerCount: () => listeners.size,
    };
  }

  function setup(overrides: Partial<UseMapEditorCollabOptions> = {}, strict = false) {
    const store = createFakeStore();
    const transport = createTransport();
    const selection = { center: { x: 1, y: 2 } };
    const api = createApi();
    const { result, rerender, unmount } = renderHook(
      (options: Partial<UseMapEditorCollabOptions>) => useMapEditorCollab({
        mapId: "m1",
        shareSession: session,
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        createTransport: () => transport,
        api,
        viewportFrameStore: store,
        getAwarenessProfile: () => ({ userId: "u1", displayName: "自分" }),
        getAwarenessSelection: () => ({
          selectedNodeIds: [],
          viewportCenter: { ...selection.center },
        }),
        ...options,
      }),
      { initialProps: overrides, ...(strict ? { wrapper: StrictMode } : {}) },
    );
    const acceptTicket = () => act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    const start = async () => {
      await act(async () => result.current.onStartCollab());
      acceptTicket();
    };
    return { result, rerender, unmount, store, transport, selection, start, acceptTicket };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    mockSetLocalAwareness.mockClear();
    mockFlushPendingUpdates.mockReset();
    mockReadDocument.mockReset().mockReturnValue(null);
    resetRemotePresence();
  });

  restoreTimersAfterEach();

  it("viewportFrameStore を渡さない呼び出しは型で拒否される", () => {
    // @ts-expect-error viewportFrameStore は必須
    const options: UseMapEditorCollabOptions = {
      mapId: "m1",
      shareSession: session,
      getDocumentJson: () => "{}",
      getSharedMapId: () => null,
      getStartGuard: () => baseGuard,
    };
    expect(options.mapId).toBe("m1");
  });

  it("active 直後に 1 回だけ送り、間隔以上進めても 2 回目が出ない", async () => {
    const { result, start } = setup();
    await start();
    expect(result.current.collabSession.status).toBe("active");
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
  });

  it("60Hz のストア通知を 1 秒続けても上限以下で、最後の viewportCenter は最後に読まれた値になる", async () => {
    const { store, selection, start } = setup();
    await start();
    mockSetLocalAwareness.mockClear();
    for (let i = 0; i < 60; i++) {
      selection.center = { x: 100 + i, y: 0 };
      act(() => {
        store.notify();
        jest.advanceTimersByTime(1000 / 60);
      });
    }
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    const max = Math.ceil(
      COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS,
    );
    expect(mockSetLocalAwareness.mock.calls.length).toBeGreaterThan(1);
    expect(mockSetLocalAwareness.mock.calls.length).toBeLessThanOrEqual(max);
    expect(mockSetLocalAwareness.mock.lastCall?.[0].viewportCenter).toEqual({ x: 159, y: 0 });
  });

  it("inactive の間に awarenessRevision が変わってから active になっても 1 回で、時計を進めても 1 回のまま", async () => {
    const { rerender, start } = setup({ awarenessRevision: "a" });
    rerender({ awarenessRevision: "b" });
    await start();
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
  });

  it("選択の変化と active 化が同じコミットで起きても 1 回で、時計を進めても 1 回のまま", async () => {
    const { result, rerender, transport } = setup({ awarenessRevision: "a" });
    await act(async () => result.current.onStartCollab());
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
      rerender({ awarenessRevision: "b" });
    });
    expect(result.current.collabSession.status).toBe("active");
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
  });

  it("選択の変化（awarenessRevision）も同じ間引きを通る", async () => {
    const { rerender, start } = setup({ awarenessRevision: "a" });
    await start();
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    rerender({ awarenessRevision: "b" });
    // 間隔内なので即時には送らない
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(2);
  });

  it("active を離れて再び active になると、部品が作り直され初回の request() で最新値が 1 回送られる", async () => {
    // 非同期の再接続（setState を伴う）を act で待つため、このテストだけ実タイマーで進める
    jest.useRealTimers();
    const { result, selection, start, acceptTicket, transport } = setup();
    const connect = jest.spyOn(transport, "connect");
    await start();
    const connectsBefore = connect.mock.calls.length;
    mockSetLocalAwareness.mockClear();
    act(() => {
      transport.handlers.onClose?.();
    });
    expect(result.current.collabSession.status).toBe("reconnecting");
    // 再接続の connect() がハンドラを差し替えるまで待つ
    await waitFor(() => {
      expect(connect.mock.calls.length).toBeGreaterThan(connectsBefore);
    });
    selection.center = { x: 77, y: 88 };
    acceptTicket();
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });
    expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    expect(mockSetLocalAwareness.mock.lastCall?.[0].viewportCenter).toEqual({ x: 77, y: 88 });
  });

  it("active でないとき（idle）は購読せず、pagehide でも何も送らない", () => {
    const { store } = setup();
    expect(store.listenerCount()).toBe(0);
    act(() => {
      store.notify();
      window.dispatchEvent(new Event("pagehide"));
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(mockSetLocalAwareness).not.toHaveBeenCalled();
  });

  it("error のときも購読せず、pagehide でも何も送らない", async () => {
    const api = createApi({
      startSession: jest.fn(async () => ({ ok: false as const, reason: "seed-failed" })),
    });
    const { result, store } = setup({ api });
    await act(async () => result.current.onStartCollab());
    expect(result.current.collabSession.status).toBe("error");
    expect(store.listenerCount()).toBe(0);
    act(() => {
      store.notify();
      window.dispatchEvent(new Event("pagehide"));
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(mockSetLocalAwareness).not.toHaveBeenCalled();
  });

  it("アンマウント後は掛かっていたタイマーが満了しても送らず、リスナーも解除される", async () => {
    const { store, unmount, start } = setup();
    await start();
    expect(store.listenerCount()).toBe(1);
    mockSetLocalAwareness.mockClear();
    act(() => {
      store.notify();
    });
    unmount();
    expect(store.listenerCount()).toBe(0);
    act(() => {
      jest.advanceTimersByTime(INTERVAL * 3);
    });
    expect(mockSetLocalAwareness).not.toHaveBeenCalled();
  });

  it("StrictMode の再マウントでも購読が 1 つだけ残る", async () => {
    const { store, start } = setup({}, true);
    await start();
    expect(store.listenerCount()).toBe(1);
  });

  describe("pagehide の flush", () => {
    /** 間隔内に 2 回目の通知を入れ、タイマーが掛かっている状態にする */
    async function setupPending() {
      const ctx = setup();
      await ctx.start();
      act(() => {
        ctx.store.notify();
      });
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
      return ctx;
    }

    it("pagehide ではその場で 1 回増える", async () => {
      await setupPending();
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(2);
    });

    it("onLeaveCollab では flush せず、時計を進めても増えない", async () => {
      const { result } = await setupPending();
      await act(async () => {
        await result.current.onLeaveCollab();
      });
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(INTERVAL * 3);
      });
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    });

    it("onEndCollab では flush せず、時計を進めても増えない", async () => {
      const { result } = await setupPending();
      await act(async () => {
        await result.current.onEndCollab();
      });
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(INTERVAL * 3);
      });
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    });
  });
});

describe("useMapEditorCollab の受信ごとの再レンダー", () => {
  const AWARENESS = Uint8Array.of(1);
  const SYNC = encodeSyncUpdate(Uint8Array.of(0, 0));
  const u2: RemoteUser = { userId: "u2", displayName: "相手", selected: [1], center: { x: 10, y: 20 } };
  const u3: RemoteUser = { userId: "u3", displayName: "三人目", selected: [], center: { x: 0, y: 0 } };

  beforeEach(() => {
    setRemoteUsers([u2]);
  });

  afterEach(() => {
    resetRemotePresence();
  });

  async function setupActive(extra: Partial<UseMapEditorCollabOptions> = {}) {
    const transport = createTransport();
    const api = createApi();
    const viewportFrameStore = { subscribe: () => () => {} };
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useMapEditorCollab({
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        createTransport: () => transport,
        api,
        viewportFrameStore,
        ...extra,
      });
    });
    const receive = (data: Uint8Array) => act(() => {
      transport.handlers.onMessage?.(data);
    });
    await act(async () => result.current.onStartCollab());
    act(() => {
      transport.handlers.onOpen?.();
    });
    receive(AWARENESS);
    expect(result.current.collabSession.status).toBe("active");
    // state が変わった直後の 1 回だけ React が hook を余分に実行しうるので、変化のない受信を挟んでから数える
    receive(AWARENESS);
    const onPresence = jest.fn();
    result.current.presenceStore.subscribe(onPresence);
    const base = renders;
    return { result, receive, onPresence, rendersSince: () => renders - base };
  }

  it("使うバイト列は awareness と sync に判定される", () => {
    expect(classifyCollabMessage(AWARENESS)).toBe("awareness");
    expect(classifyCollabMessage(SYNC)).toBe("sync");
  });

  it("他者の選択・表示位置だけの変化は、ストアだけを更新して再レンダーしない", async () => {
    const { result, receive, onPresence, rendersSince } = await setupActive();
    setRemoteUsers([{ ...u2, selected: [1, 2] }]);
    receive(AWARENESS);
    expect(result.current.presenceStore.getSnapshot().remoteSelections.get("u2")).toEqual([1, 2]);
    setRemoteUsers([{ ...u2, selected: [1, 2], center: { x: 11, y: 20 } }]);
    receive(AWARENESS);
    expect(result.current.presenceStore.getSnapshot().remoteViewports.get("u2")).toEqual({ x: 11, y: 20 });
    expect(onPresence).toHaveBeenCalledTimes(2);
    expect(rendersSince()).toBe(0);
  });

  it.each([["awareness", AWARENESS], ["sync", SYNC]])(
    "内容の変わらない %s の受信では、再レンダーもストアの通知もしない",
    async (_name, data) => {
      const { receive, onPresence, rendersSince } = await setupActive();
      receive(data);
      receive(data);
      expect(rendersSince()).toBe(0);
      expect(onPresence).not.toHaveBeenCalled();
    },
  );

  it("presence を読むときに自分の userId を渡して除外する", async () => {
    const { receive } = await setupActive({
      getAwarenessProfile: () => ({ userId: "u1", displayName: "自分" }),
    });
    mockReadPresenceMaps.mockClear();
    receive(AWARENESS);
    expect(mockReadPresenceMaps).toHaveBeenCalledTimes(1);
    expect(mockReadPresenceMaps).toHaveBeenCalledWith("u1");
  });

  it("参加・離脱・改名で一覧が更新される", async () => {
    const { result, receive } = await setupActive();
    const names = () => result.current.participants.map((p) => p.displayName);
    expect(names()).toEqual(["相手"]);
    setRemoteUsers([u2, u3]);
    receive(AWARENESS);
    expect(names()).toEqual(["相手", "三人目"]);
    setRemoteUsers([{ ...u2, displayName: "改名" }, u3]);
    receive(AWARENESS);
    expect(names()).toEqual(["改名", "三人目"]);
    setRemoteUsers([u3]);
    receive(AWARENESS);
    expect(names()).toEqual(["三人目"]);
  });

  it("期限切れで消えた参加者は、次の sync の受信で一覧と presence から消える", async () => {
    const { result, receive } = await setupActive();
    setRemoteUsers([]);
    receive(SYNC);
    expect(result.current.participants).toEqual([]);
    expect(result.current.presenceStore.getSnapshot().remoteSelections.size).toBe(0);
    expect(result.current.presenceStore.getSnapshot().remoteViewports.size).toBe(0);
  });
});
