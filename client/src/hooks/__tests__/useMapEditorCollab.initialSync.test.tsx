import {
  emptyViewportFrameStore,
  mockDocumentSessionDestroy,
  mockReadDocument,
  mockHandleMessage,
  mockRequestSync,
  mockSyncStatus,
  createApi,
  createTransport,
  baseGuard,
  renderIdleCollab,
  createOpenSessionApi,
} from "../testing/useMapEditorCollabSetup";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useMapEditorCollab, type UseMapEditorCollabOptions } from "@/hooks/useMapEditorCollab";
import { COLLAB_RECONNECT_GRACE_MS } from "@/domain/collab/collabConnectionTypes";
import type { MapDocumentV3 } from "@/types/mapDocument";
import { COLLAB_SYNC_TIMEOUT_MS } from "@/domain/collab/collabRoomPolicy";

describe("useMapEditorCollab の初回同期", () => {
  const readyDocument: MapDocumentV3 = { version: 3, layoutMode: "manual", nodes: [] };

  beforeEach(() => {
    jest.useFakeTimers();
    mockSyncStatus.mockReset().mockReturnValue("pending");
    mockRequestSync.mockReset();
    mockReadDocument.mockReset().mockReturnValue(readyDocument);
    mockHandleMessage.mockReset();
  });

  afterEach(() => {
    mockSyncStatus.mockReset().mockReturnValue("ready");
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const flush = () => act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  async function setup(overrides: Partial<UseMapEditorCollabOptions> = {}) {
    const transport = createTransport();
    const api = createApi();
    const onYjsDocument = jest.fn();
    const rendered = renderHook(() => useMapEditorCollab({
      viewportFrameStore: emptyViewportFrameStore,
      mapId: "m1",
      shareSession: { userId: "u1", email: "a@example.com", displayName: null },
      getDocumentJson: () => "{}",
      getSharedMapId: () => null,
      getStartGuard: () => baseGuard,
      createTransport: () => transport,
      nowMs: () => 1_000_000,
      onYjsDocument,
      api,
      ...overrides,
    }));
    if (overrides.joinToken) {
      await waitFor(() => expect(transport.handlers.onOpen).toBeDefined());
    } else {
      await act(async () => {
        await rendered.result.current.onStartCollab();
      });
    }
    const receive = () => act(() => {
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    /** ticket 受理（最初の受信） */
    const open = () => {
      act(() => {
        transport.handlers.onOpen?.();
      });
      receive();
    };
    const close = () => act(() => {
      transport.handlers.onClose?.();
    });
    const advance = (ms: number) => act(() => {
      jest.advanceTimersByTime(ms);
    });
    return { ...rendered, transport, api, onYjsDocument, open, receive, close, advance };
  }

  it("step2 前は active にせず、step1 を 1 回送り、active の適用は 1 回にする", async () => {
    const t = await setup();
    t.open();
    expect(mockRequestSync).toHaveBeenCalledTimes(1);
    expect(t.result.current.collabSession.status).toBe("connecting");
    expect(t.onYjsDocument).not.toHaveBeenCalled();

    mockSyncStatus.mockReturnValue("ready");
    t.receive();
    t.receive();

    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.onYjsDocument).toHaveBeenCalledTimes(1);
  });

  const localDocument: MapDocumentV3 = {
    version: 3,
    layoutMode: "manual",
    nodes: [
      { id: 1, parentId: null, label: "ルート", importance: "high", x: 0, y: 0, width: 100, height: 60 },
    ],
  };
  /** キーの順と空白だけが違う手元の JSON */
  const reorderedJson = JSON.stringify({
    nodes: localDocument.nodes.map((node) => Object.fromEntries(Object.entries(node).reverse())),
    layoutMode: "manual",
    version: 3,
  });

  it("受け取った文書が手元と同じなら、開始でも再接続でも投影しない（Undo 履歴を残す）", async () => {
    mockReadDocument.mockReturnValue(localDocument);
    const t = await setup({ getDocumentJson: () => reorderedJson });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    t.close();
    await flush();
    t.open();

    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.onYjsDocument).not.toHaveBeenCalled();
  });

  it("受け取った文書が手元と違えば投影する", async () => {
    const remote: MapDocumentV3 = { ...localDocument, layoutMode: "auto" };
    mockReadDocument.mockReturnValue(remote);
    const t = await setup({ getDocumentJson: () => reorderedJson });
    mockSyncStatus.mockReturnValue("ready");
    t.open();

    expect(t.onYjsDocument).toHaveBeenCalledWith(remote);
  });

  it("空のルームは、所有者なら active にする", async () => {
    mockReadDocument.mockReturnValue(null);
    const t = await setup();
    mockSyncStatus.mockReturnValue("empty");
    t.open();
    expect(t.result.current.collabSession.status).toBe("active");
  });

  it("空のルームは、参加者なら内容が届くまで待つ", async () => {
    const t = await setup({ joinToken: "invite" });
    mockSyncStatus.mockReturnValue("empty");
    t.open();
    expect(t.result.current.collabSession.status).toBe("connecting");

    mockSyncStatus.mockReturnValue("ready");
    t.receive();
    expect(t.result.current.collabSession.status).toBe("active");
  });

  it("初回の準備完了が 30 秒で来なければ error にしてタイマーを残さない", async () => {
    const t = await setup();
    t.open();
    t.advance(COLLAB_SYNC_TIMEOUT_MS - 1);
    expect(t.result.current.collabSession.status).toBe("connecting");
    t.advance(1);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "connection-error" });
    expect(t.result.current.notice?.kind).toBe("error");
    expect(mockDocumentSessionDestroy).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);

    // エラー後は退出して idle に戻れる（画面の inert が解ける）
    await act(async () => {
      await t.result.current.onLeaveCollab();
    });
    expect(t.result.current.collabSession.status).toBe("idle");
  });

  it.each(["再試行", "別マップ", "通常開始"] as const)("成果物の初回同期失敗後、同じ再試行だけ除外件数を引き継ぐ（%s）", async (next) => {
    const { api, transport, result, rerender } = renderIdleCollab();
    jest.mocked(api.startSession).mockResolvedValueOnce({
      ok: true, value: { sessionId: "old", ticket: "t1", wsUrl: "wss://example.test", omittedNodeCount: 7 },
    });
    const open = () => act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await act(async () => result.current.onStartCollab(true));
    open();
    act(() => jest.advanceTimersByTime(COLLAB_SYNC_TIMEOUT_MS));
    expect(result.current.collabSession.status).toBe("error");
    if (next === "再試行") {
      const confirm = jest.spyOn(window, "confirm").mockReturnValueOnce(true);
      try {
        await act(async () => result.current.onRetryCollab());
      } finally {
        confirm.mockRestore();
      }
    } else {
      if (next === "別マップ") rerender({ mapId: "m2" });
      await act(async () => result.current.onStartCollab(next === "別マップ"));
    }
    expect(api.endSession).toHaveBeenCalledWith("old");
    mockSyncStatus.mockReturnValue("ready");
    open();
    expect(result.current.collabSession.status).toBe("active");
    expect(result.current.notice?.message.includes("7件") ?? false).toBe(next === "再試行");
  });

  it("所有者が初回同期でタイムアウトしたら、次の開始は残ったセッションを先に end する", async () => {
    const ledger = createOpenSessionApi();
    const t = await setup({ api: ledger.api });
    t.open();
    t.advance(COLLAB_SYNC_TIMEOUT_MS);
    await act(async () => {
      await t.result.current.onLeaveCollab();
    });

    let outcome: unknown;
    await act(async () => {
      outcome = await t.result.current.onStartCollab();
    });

    expect(outcome).toEqual({ ok: true, value: { sessionId: "sess-m1" } });
    expect(ledger.endSession).toHaveBeenCalledWith("sess-m1");
    expect(ledger.endSession.mock.invocationCallOrder[0]).toBeLessThan(
      ledger.startSession.mock.invocationCallOrder[1],
    );
  });

  it("破棄した接続が後から error / close を通知しても、今の接続に影響しない", async () => {
    const transports: ReturnType<typeof createTransport>[] = [];
    const api = createApi();
    const rendered = renderHook(
      (props: { mapId: string }) => useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: props.mapId,
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        createTransport: () => {
          const transport = createTransport();
          transports.push(transport);
          return transport;
        },
        api,
      }),
      { initialProps: { mapId: "m1" } },
    );
    await act(async () => {
      await rendered.result.current.onStartCollab();
    });
    // CONNECTING のまま破棄し、もう一度開始する
    rendered.rerender({ mapId: "m2" });
    await act(async () => {
      await rendered.result.current.onStartCollab();
    });
    mockDocumentSessionDestroy.mockClear();

    act(() => {
      transports[0].handlers.onError?.("late");
      transports[0].handlers.onClose?.();
      transports[0].handlers.onMessage?.(new Uint8Array([1]));
    });

    expect(rendered.result.current.collabSession.status).toBe("connecting");
    expect(mockDocumentSessionDestroy).not.toHaveBeenCalled();
    expect(mockHandleMessage).not.toHaveBeenCalled();
  });

  it("step2 前の切断は 30 秒を数え直さず、reconnecting 中でも error にする", async () => {
    const t = await setup();
    t.open();
    t.advance(20_000);
    t.close();
    await flush();
    t.open();
    expect(t.result.current.collabSession.status).toBe("reconnecting");
    t.advance(COLLAB_SYNC_TIMEOUT_MS - 20_000);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "connection-error" });
    expect(jest.getTimerCount()).toBe(0);
  });

  it("準備完了後の再接続はタイムアウトで破棄せず、次の step2 で 1 回だけ active にする", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    mockSyncStatus.mockReturnValue("pending");
    t.close();
    await flush();
    t.open();
    t.advance(COLLAB_SYNC_TIMEOUT_MS + 1_000);
    expect(t.result.current.collabSession).toMatchObject({ status: "reconnecting", since: 1_000_000 });
    expect(mockRequestSync).toHaveBeenCalledTimes(2);

    mockSyncStatus.mockReturnValue("ready");
    t.receive();
    t.receive();
    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.onYjsDocument).toHaveBeenCalledTimes(2);
  });

  it("再接続で step2 が遅れてもチケットの再発行は 1 回", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    mockSyncStatus.mockReturnValue("pending");
    t.close();
    await flush();
    await flush();
    t.open();
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);
  });

  it("回線断中に失効しても同じ利用者の別タブの参加者行を消さない", async () => {
    const api = createApi();
    const revoked = await setup({ joinToken: "old", api, nowMs: Date.now });
    const other = await setup({ joinToken: "other", api, nowMs: Date.now });
    mockSyncStatus.mockReturnValue("ready");
    revoked.open();
    other.open();
    jest.mocked(api.reissueTicket).mockResolvedValueOnce({ ok: false, reason: "not-found" });
    revoked.close();
    await flush();
    expect(revoked.result.current.collabSession.status).toBe("error");
    revoked.advance(121_000);
    await flush();
    expect(api.leaveSession).not.toHaveBeenCalled();
    expect(api.reissueTicket).toHaveBeenCalledTimes(1);
    expect(other.result.current.collabSession.status).toBe("active");
    other.close();
    await flush();
    expect(api.reissueTicket).toHaveBeenLastCalledWith("s1", "other");
  });

  it("リンク参加の再接続に参加時のトークンを渡す", async () => {
    const t = await setup({ joinToken: "invite" });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    t.close();
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledWith("s1", "invite");
  });

  const atLimit = { code: 4429, reason: "too-many-connections" };

  it("初回のチケットが 4429 で拒否されたら再接続も退出もしない", async () => {
    const t = await setup({ joinToken: "invite", nowMs: Date.now });
    act(() => {
      t.transport.handlers.onOpen?.();
      t.transport.handlers.onClose?.(atLimit);
    });
    t.advance(COLLAB_RECONNECT_GRACE_MS);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "connection-error" });
    expect(t.api.reissueTicket).not.toHaveBeenCalled();
    expect(t.api.leaveSession).not.toHaveBeenCalled();
  });

  async function rejectReconnectAtLimit() {
    const t = await setup({ joinToken: "invite", nowMs: Date.now });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    t.close();
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledWith("s1", "invite");
    jest.spyOn(Math, "random").mockReturnValue(0);
    act(() => {
      t.transport.handlers.onOpen?.();
      t.transport.handlers.onClose?.(atLimit);
    });
    expect(t.result.current.collabSession.status).toBe("reconnecting");
    return t;
  }

  it("4429 で再接続できないまま猶予が切れたら、このタブだけを終了する", async () => {
    const t = await rejectReconnectAtLimit();
    t.advance(COLLAB_RECONNECT_GRACE_MS);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "dropped-grace" });
    expect(t.api.leaveSession).not.toHaveBeenCalled();
  });

  it("4429 の後も再試行し、同期前にまた切れて猶予が切れても別タブの参加者行を消さない", async () => {
    const t = await rejectReconnectAtLimit();
    t.advance(999);
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);
    t.advance(1);
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(2);
    mockSyncStatus.mockReturnValue("pending");
    t.open();
    act(() => t.transport.handlers.onError?.("failed"));
    t.close();
    t.advance(COLLAB_RECONNECT_GRACE_MS - 1_000);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "dropped-grace" });
    expect(t.result.current.notice?.kind).toBe("error");
    expect(t.api.leaveSession).not.toHaveBeenCalled();
  });

  it("4429 の後に同期が回復したら、次の通常の猶予切れでは退出する", async () => {
    const t = await rejectReconnectAtLimit();
    t.advance(1_000);
    await flush();
    t.open();
    expect(t.result.current.collabSession.status).toBe("active");
    t.close();
    await flush();
    t.advance(COLLAB_RECONNECT_GRACE_MS);
    expect(t.api.leaveSession).toHaveBeenCalledWith("s1");
  });

  it("4429 の後でも利用者が退出を選んだら参加者行を消す", async () => {
    const t = await rejectReconnectAtLimit();
    await act(async () => t.result.current.onLeaveCollab());
    expect(t.api.leaveSession).toHaveBeenCalledWith("s1");
    expect(t.result.current.collabSession.status).toBe("idle");
  });

  it("古い接続から遅れて届く 4429 は現在の猶予切れによる退出を妨げない", async () => {
    const t = await setup({ joinToken: "invite", nowMs: Date.now });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    const { onError, onClose } = t.transport.handlers;
    act(() => onError?.("failed"));
    await flush();
    act(() => onClose?.(atLimit));
    t.advance(COLLAB_RECONNECT_GRACE_MS);
    expect(t.api.leaveSession).toHaveBeenCalledWith("s1");
  });

  it("error の後に close が来ても失敗は 1 回と数え、接続の失敗では再試行する", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    const { onError, onClose } = t.transport.handlers;
    act(() => {
      onError?.("failed");
    });
    act(() => {
      onClose?.();
    });
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);

    jest.spyOn(Math, "random").mockReturnValue(0);
    t.close();
    await flush();
    t.advance(999);
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);
    t.advance(1);
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(2);
  });

  it.each([0, 0.5])("再発行と同期前の失敗を通算し、同期後は即時に戻す（乱数 %f）", async (random) => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    jest.spyOn(Math, "random").mockReturnValue(random);
    const reissue = jest.mocked(t.api.reissueTicket);
    reissue.mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ ok: false, reason: "connection-error" });
    t.close();
    await flush();
    const retry = async (delay: number, count: number) => {
      t.advance(delay - 1);
      expect(reissue).toHaveBeenCalledTimes(count);
      t.advance(1);
      await flush();
      expect(reissue).toHaveBeenCalledTimes(count + 1);
    };
    await retry(1000 + random * 200, 1);
    await retry(1600 + random * 800, 2);
    mockSyncStatus.mockReturnValue("pending");
    t.open();
    t.close();
    await retry(3200 + random * 1600, 3);
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    t.close();
    await flush();
    expect(reissue).toHaveBeenCalledTimes(5);
  });

  it("猶予切れ直後の not-found でも別タブと共有する参加者行を削除しない", async () => {
    let now = 0;
    const t = await setup({ nowMs: () => now });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    jest.mocked(t.api.reissueTicket).mockResolvedValueOnce({ ok: false, reason: "not-found" });
    t.close();
    now = COLLAB_RECONNECT_GRACE_MS;
    await flush();
    t.advance(1_000);
    expect(t.api.leaveSession).not.toHaveBeenCalled();
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "connection-error" });
  });

  it("再発行の応答時に猶予が切れていたら接続しない", async () => {
    let now = 0;
    const t = await setup({ nowMs: () => now });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    const connect = jest.spyOn(t.transport, "connect");
    t.close();
    now = COLLAB_RECONNECT_GRACE_MS;
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);
    expect(connect).not.toHaveBeenCalled();
  });

  it("再発行待ちに猶予が切れたら再試行しない", async () => {
    let now = 0;
    const t = await setup({ nowMs: () => now });
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    jest.mocked(t.api.reissueTicket).mockRejectedValueOnce(new Error());
    t.close();
    await flush();
    now = COLLAB_RECONNECT_GRACE_MS;
    t.advance(1500);
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);
  });

  it("退出の API が例外なら、失敗を返して退出せず通知する", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    jest.mocked(t.api.leaveSession).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let outcome: unknown;
    await act(async () => {
      outcome = await t.result.current.onLeaveCollab();
    });
    expect(outcome).toEqual({ ok: false, reason: "connection-error" });
    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.result.current.notice?.kind).toBe("error");
  });

  it("準備完了前にアンマウントしてもタイマーが残らない", async () => {
    const t = await setup();
    t.open();
    t.unmount();
    // fake timers は待ちの microtask も数えるので、先に流してタイマーだけを数える
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });
});
