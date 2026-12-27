import {
  emptyViewportFrameStore,
  mockSetLocalAwareness,
  mockUndo,
  mockReadDocument,
  mockPushLocalDocument,
  mockOnProjection,
  mockHandleMessage,
  mockFlushPendingUpdates,
  endUpdate,
  createApi,
  createTransport,
  baseGuard,
  restoreTimersAfterEach,
} from "../testing/useMapEditorCollabSetup";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useMapEditorCollab, type UseMapEditorCollabOptions } from "@/hooks/useMapEditorCollab";
import type { CollabApiClient } from "@/services/collab/collabApiClient";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import { deferred } from "@/testing/deferred";
import type { MapDocumentV3 } from "@/types/mapDocument";

describe("useMapEditorCollab のセッション操作", () => {
  const document: MapDocumentV3 = { version: 3, layoutMode: "manual", nodes: [] };
  const documentJson = JSON.stringify(document);
  const session = { userId: "u1", email: "a@example.com", displayName: null };

  function setup(overrides: Partial<UseMapEditorCollabOptions> = {}) {
    const transport = createTransport();
    const close = jest.spyOn(transport, "close");
    const send = jest.spyOn(transport, "send");
    const api = overrides.api ?? createApi();
    const { result, rerender, unmount } = renderHook(
      (options: Partial<UseMapEditorCollabOptions>) => useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: session,
        getDocumentJson: () => documentJson,
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        createTransport: () => transport,
        api,
        ...options,
      }),
      { initialProps: overrides },
    );
    const acceptTicket = () => act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    const start = async () => {
      const outcome = await act(async () => result.current.onStartCollab());
      expect(outcome).toEqual({ ok: true, value: { sessionId: "s1" } });
      acceptTicket();
    };
    return { result, rerender, unmount, transport, api, start, acceptTicket, close, send };
  }

  beforeEach(() => {
    mockReadDocument.mockReset().mockReturnValue(null);
    mockPushLocalDocument.mockReset().mockReturnValue(true);
    mockOnProjection.mockClear();
    mockHandleMessage.mockReset();
    mockFlushPendingUpdates.mockReset();
    mockSetLocalAwareness.mockClear();
    for (const callback of [mockUndo.undo, mockUndo.redo, mockUndo.canUndo, mockUndo.canRedo]) {
      callback.mockReset().mockReturnValue(false);
    }
  });

  restoreTimersAfterEach();

  it("未ログインでは招待を保留し、開始・終了・退出・文書操作を拒否する", async () => {
    const { result, rerender, api, acceptTicket } = setup({ shareSession: null, joinToken: "invite" });
    expect(result.current.startDisabledReason).toBe(COLLAB_MESSAGES.startUnauthenticated);
    await expect(result.current.onStartCollab()).resolves.toEqual({ ok: false, reason: "unauthenticated" });
    await expect(result.current.onLeaveCollab()).resolves.toEqual({ ok: false, reason: "busy" });
    await expect(result.current.onEndCollab()).resolves.toEqual({ ok: false, reason: "busy" });
    expect(result.current.pushLocalDocumentJson(documentJson)).toBe(false);
    expect(result.current.yjsUndo()).toBe(false);
    expect(result.current.yjsRedo()).toBe(false);
    expect(api.startSession).not.toHaveBeenCalled();
    expect(api.joinSession).not.toHaveBeenCalled();
    expect(mockPushLocalDocument).not.toHaveBeenCalled();

    await act(async () => rerender({ shareSession: session, joinToken: "invite" }));
    expect(api.joinSession).toHaveBeenCalledTimes(1);
    expect(api.joinSession).toHaveBeenCalledWith({ token: "invite" });
    acceptTicket();
    expect(result.current.collabSession).toEqual({ status: "active", sessionId: "s1", role: "editor" });
    await expect(result.current.onEndCollab()).resolves.toEqual({ ok: false, reason: "busy" });
    expect(api.endSession).not.toHaveBeenCalled();
  });

  it("招待の初回失敗を表示し、自動で繰り返さず手動再試行する", async () => {
    const value = {
      sessionId: "s-new",
      ticket: "t-new",
      wsUrl: "wss://example.test/collab/s-new",
      participantAdded: true,
    };
    const joinSession = jest.fn<ReturnType<CollabApiClient["joinSession"]>, Parameters<CollabApiClient["joinSession"]>>()
      .mockResolvedValueOnce({ ok: false, reason: "not-found" })
      .mockResolvedValueOnce({ ok: false, reason: "storage-error" })
      .mockResolvedValueOnce({ ok: true, value });
    const api = createApi({ joinSession });
    const { result, acceptTicket } = setup({ joinToken: "invite", api });
    await waitFor(() => expect(result.current.collabSession).toEqual({ status: "error", error: "not-found" }));
    expect(result.current.notice?.kind).toBe("error");
    expect(joinSession).toHaveBeenCalledTimes(1);

    const retryFailure = await act(async () => result.current.onRetryCollab());
    expect(retryFailure).toEqual({
      ok: false, reason: "storage-error",
    });
    expect(result.current.collabSession).toEqual({ status: "error", error: "storage-error" });
    const retrySuccess = await act(async () => result.current.onRetryCollab());
    expect(retrySuccess).toEqual({
      ok: true, value: { sessionId: "s-new" },
    });
    expect(joinSession.mock.calls).toEqual([
      [{ token: "invite" }], [{ token: "invite" }], [{ token: "invite" }],
    ]);
    acceptTicket();
    expect(result.current.collabSession).toEqual({ status: "active", sessionId: "s-new", role: "editor" });
    expect(result.current.notice?.message).toBe(COLLAB_MESSAGES.joinSuccess);
  });

  it("退出 API の失敗では接続を維持し、既に参加行が無ければ退出を完了する", async () => {
    const leaveSession = jest.fn<ReturnType<CollabApiClient["leaveSession"]>, [string]>()
      .mockResolvedValueOnce({ ok: false, reason: "storage-error" })
      .mockResolvedValueOnce({ ok: false, reason: "not-found" });
    const { result, start, close } = setup({ api: createApi({ leaveSession }) });
    await start();

    const leaveFailure = await act(async () => result.current.onLeaveCollab());
    expect(leaveFailure).toEqual({
      ok: false, reason: "storage-error",
    });
    expect(result.current.collabSession.status).toBe("active");
    expect(result.current.notice?.kind).toBe("error");
    expect(close).not.toHaveBeenCalled();

    const leaveSuccess = await act(async () => result.current.onLeaveCollab());
    expect(leaveSuccess).toEqual({ ok: true, value: undefined });
    expect(leaveSession.mock.calls).toEqual([["s1"], ["s1"]]);
    expect(result.current.collabSession).toEqual({ status: "idle" });
    expect(result.current.notice?.message).toBe(COLLAB_MESSAGES.leaveSuccess);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("開始失敗後に接続先の ID が無ければ、退出は UI だけ初期化する", async () => {
    const api = createApi({
      startSession: jest.fn(async () => ({ ok: false as const, reason: "seed-failed" })),
    });
    const { result } = setup({ api });
    await act(async () => result.current.onStartCollab());
    expect(result.current.collabSession).toEqual({ status: "error", error: "seed-failed" });
    const leaveOutcome = await act(async () => result.current.onLeaveCollab());
    expect(leaveOutcome).toEqual({ ok: true, value: undefined });
    expect(api.leaveSession).not.toHaveBeenCalled();
    expect(result.current.collabSession).toEqual({ status: "idle" });
  });

  it("終了では WebSocket の flush と独立して終了 update を API に渡す", async () => {
    const { result, api, start } = setup();
    await start();

    await act(async () => result.current.onEndCollab());

    expect(mockFlushPendingUpdates).not.toHaveBeenCalled();
    expect(api.endSession).toHaveBeenCalledTimes(1);
    expect(api.endSession).toHaveBeenCalledWith("s1", endUpdate);
  });

  it("終了コールバックのセッションと runtime が一致しなければ API を呼ばない", async () => {
    const { result, api, start, rerender, acceptTicket } = setup();
    await start();
    const staleEnd = result.current.onEndCollab;

    rerender({ mapId: "m2" });
    jest.mocked(api.startSession).mockResolvedValueOnce({
      ok: true, value: { sessionId: "s2", ticket: "t2", wsUrl: "wss://example.test/collab/s2" },
    });
    await act(async () => result.current.onStartCollab());
    acceptTicket();
    expect(result.current.collabSession).toMatchObject({ status: "active", sessionId: "s2" });

    await expect(act(async () => staleEnd())).resolves.toEqual({ ok: false, reason: "export-failed" });
    expect(api.endSession).not.toHaveBeenCalled();
    expect(result.current.collabSession).toMatchObject({ status: "active", sessionId: "s2" });
  });

  it("共同編集中に pagehide が起きると送信待ちの update を送り切る", async () => {
    const { start } = setup();
    await start();

    window.dispatchEvent(new Event("pagehide"));

    expect(mockFlushPendingUpdates).toHaveBeenCalledTimes(1);
  });

  it("unmount 後の pagehide では送信待ちを送らない", async () => {
    const { start, unmount } = setup();
    await start();
    unmount();
    mockFlushPendingUpdates.mockClear();

    window.dispatchEvent(new Event("pagehide"));

    expect(mockFlushPendingUpdates).not.toHaveBeenCalled();
  });

  it("退出では leaveSession より先に送信待ちの update を送り切る", async () => {
    const { result, api, start } = setup();
    await start();

    await act(async () => result.current.onLeaveCollab());

    expect(mockFlushPendingUpdates).toHaveBeenCalledTimes(1);
    expect(api.leaveSession).toHaveBeenCalledTimes(1);
    expect(mockFlushPendingUpdates.mock.invocationCallOrder[0]).toBeLessThan(
      (api.leaveSession as jest.Mock).mock.invocationCallOrder[0],
    );
  });

  it("runtime が無い退出では送信待ちを送らず、例外にもならない", async () => {
    const api = createApi({
      startSession: jest.fn(async () => ({ ok: false as const, reason: "seed-failed" })),
    });
    const { result } = setup({ api });
    await act(async () => result.current.onStartCollab());

    await expect(act(async () => result.current.onLeaveCollab())).resolves.toEqual({
      ok: true, value: undefined,
    });
    expect(mockFlushPendingUpdates).not.toHaveBeenCalled();
  });

  it("成果物から再開するとローカル文書を送らず、再開と終了の除外件数を表示する", async () => {
    const api = createApi();
    jest.mocked(api.startSession).mockResolvedValueOnce({
      ok: true, value: { sessionId: "s1", ticket: "t1", wsUrl: "wss://example.test", omittedNodeCount: 2 },
    });
    jest.mocked(api.endSession)
      .mockResolvedValueOnce({ ok: false, reason: "invalid-document", omittedNodeCount: 4 })
      .mockResolvedValueOnce({ ok: true, value: { documentJson, omittedNodeCount: 3 } });
    const onApplyEndedDocument = jest.fn();
    const onYjsDocument = jest.fn();
    const seeded = { ...document, layoutMode: "auto" as const };
    mockReadDocument.mockReturnValue(seeded);
    const { result, acceptTicket } = setup({ api, onApplyEndedDocument, onYjsDocument });
    await act(async () => result.current.onStartCollab(true));
    expect(api.startSession).toHaveBeenCalledWith({ localMapId: "m1", seedFromArtifact: true });
    acceptTicket();
    expect(onYjsDocument).toHaveBeenCalledWith(seeded);
    expect(mockPushLocalDocument).not.toHaveBeenCalled();
    expect(result.current.notice?.message).toContain("2件");
    await act(async () => result.current.onEndCollab());
    expect(result.current.notice?.message).toContain("4件");
    expect(onApplyEndedDocument).not.toHaveBeenCalled();
    await act(async () => result.current.onEndCollab());
    expect(result.current.notice?.message).toContain("3件");
    expect(onApplyEndedDocument).toHaveBeenCalledWith(documentJson);
  });

  it("再開失敗後も再確認し、同意した再試行だけ成果物を指定する。退出後は通常開始できる", async () => {
    const api = createApi();
    const failure = { ok: false, reason: "invalid-document", omittedNodeCount: 5 } as const;
    const startSession = jest.mocked(api.startSession);
    startSession.mockResolvedValueOnce(failure).mockResolvedValueOnce(failure);
    const options = {
      api,
      getStartGuard: () => baseGuard,
      getDocumentJson: () => documentJson,
      getSharedMapId: () => null,
      createTransport,
    };
    const { result, rerender } = setup(options);
    await act(async () => result.current.onStartCollab(true));
    const retry = result.current.onRetryCollab;
    rerender(options);
    expect(result.current.onRetryCollab).toBe(retry);
    expect(result.current.notice?.message).toContain("5件");
    const confirm = jest.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      await act(async () => result.current.onRetryCollab());
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining("置き換"));
      expect(startSession).toHaveBeenCalledTimes(1);
      await act(async () => result.current.onRetryCollab());
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(startSession).toHaveBeenNthCalledWith(2, { localMapId: "m1", seedFromArtifact: true });
      await act(async () => result.current.onLeaveCollab());
      expect(result.current.collabSession.status).toBe("idle");
      await act(async () => result.current.onStartCollab());
      expect(startSession).toHaveBeenNthCalledWith(3, { localMapId: "m1", documentJson });
    } finally {
      confirm.mockRestore();
    }
  });

  it("通常開始はローカル文書だけを指定する", async () => {
    const { start, api } = setup();
    await start();
    expect(api.startSession).toHaveBeenCalledWith({ localMapId: "m1", documentJson });
  });

  it("api を渡さないとき、開始で既定のクライアントを使う", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>(async () => ({
      json: async () => ({
        ok: true,
        value: { sessionId: "s1", ticket: "t1", wsUrl: "wss://example.test/collab/s1" },
      }),
    }) as Response);
    globalThis.fetch = fetchMock;
    try {
      const { result, start, api } = setup({ api: undefined });
      expect(fetchMock).not.toHaveBeenCalled();

      await start();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith("/api/collab/sessions", expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ localMapId: "m1", documentJson }),
      }));
      expect(api.startSession).not.toHaveBeenCalled();
      expect(result.current.collabSession.status).toBe("active");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("終了 API 失敗時は active を保ち、空の終了文書は適用せず共有も尋ねない", async () => {
    const endSession = jest.fn<ReturnType<CollabApiClient["endSession"]>, [string]>()
      .mockResolvedValueOnce({ ok: false, reason: "storage-error" })
      .mockResolvedValueOnce({ ok: true, value: { documentJson: "" } });
    const onApplyEndedDocument = jest.fn();
    const onAskPublishAfterEnd = jest.fn();
    const { result, start } = setup({
      api: createApi({ endSession }), onApplyEndedDocument, onAskPublishAfterEnd,
    });
    await start();
    const endFailure = await act(async () => result.current.onEndCollab());
    expect(endFailure).toEqual({
      ok: false, reason: "storage-error",
    });
    expect(result.current.collabSession.status).toBe("active");
    expect(result.current.notice?.kind).toBe("error");
    const endSuccess = await act(async () => result.current.onEndCollab());
    expect(endSuccess).toEqual({ ok: true, value: undefined });
    expect(endSession.mock.calls).toEqual([["s1", endUpdate], ["s1", endUpdate]]);
    expect(result.current.collabSession.status).toBe("idle");
    expect(onApplyEndedDocument).not.toHaveBeenCalled();
    expect(onAskPublishAfterEnd).not.toHaveBeenCalled();
  });

  it("文書の同期と Undo/Redo の成否を反映し、マップ切替で履歴と接続を破棄する", async () => {
    const onYjsDocument = jest.fn();
    const seeded: MapDocumentV3 = { ...document, layoutMode: "auto" };
    mockReadDocument.mockReturnValue(seeded);
    const { result, start, rerender, transport, send, api } = setup({
      onYjsDocument,
      getSharedMapId: () => "shared",
    });
    await start();
    expect(api.startSession).toHaveBeenCalledWith({ localMapId: "m1", sharedMapId: "shared", documentJson });
    expect(onYjsDocument).toHaveBeenCalledWith(seeded);
    expect(result.current.pushLocalDocumentJson("{")).toBe(false);
    expect(mockPushLocalDocument).not.toHaveBeenCalled();

    mockPushLocalDocument.mockReturnValueOnce(false);
    expect(result.current.pushLocalDocumentJson(documentJson)).toBe(false);
    mockUndo.canUndo.mockReturnValueOnce(true);
    act(() => { expect(result.current.pushLocalDocumentJson(documentJson)).toBe(true); });
    expect(mockPushLocalDocument).toHaveBeenLastCalledWith(expect.objectContaining(document));
    expect(result.current.canYjsUndo).toBe(true);

    expect(result.current.yjsUndo()).toBe(false);
    expect(result.current.yjsRedo()).toBe(false);
    mockUndo.undo.mockReturnValueOnce(true);
    mockUndo.canRedo.mockReturnValueOnce(true);
    act(() => { expect(result.current.yjsUndo()).toBe(true); });
    expect(result.current.canYjsRedo).toBe(true);
    mockUndo.redo.mockReturnValueOnce(true);
    mockUndo.canUndo.mockReturnValueOnce(true);
    act(() => { expect(result.current.yjsRedo()).toBe(true); });
    expect(result.current.canYjsUndo).toBe(true);
    expect(result.current.canYjsRedo).toBe(false);

    const fromRemote: MapDocumentV3 = { ...document, layoutMode: "auto" };
    const inbound = new Uint8Array([5]);
    const reply = new Uint8Array([8]);
    mockHandleMessage.mockImplementationOnce((_data, respond) => respond(reply));
    act(() => transport.handlers.onMessage?.(inbound));
    expect(mockHandleMessage).toHaveBeenLastCalledWith(inbound, expect.any(Function));
    expect(send).toHaveBeenLastCalledWith(reply);
    act(() => mockOnProjection.mock.lastCall?.[0](fromRemote));
    expect(onYjsDocument).toHaveBeenLastCalledWith(fromRemote);

    rerender({ mapId: "m2" });
    expect(result.current).toMatchObject({
      collabSession: { status: "idle" }, canYjsUndo: false, canYjsRedo: false, notice: null,
      participants: [], participantsState: "ready",
    });
    expect(result.current.pushLocalDocumentJson(documentJson)).toBe(false);
  });

  it.each([
    ["endSession", "onEndCollab", "終了"],
    ["leaveSession", "onLeaveCollab", "退出"],
  ] as const)("%s の通信失敗では結果不明を通知し、手動でのみ再試行する", async (method, action, label) => {
    jest.useFakeTimers();
    const api = createApi();
    const failure = { ok: false, reason: "network-error" } as const;
    jest.mocked(api[method]).mockResolvedValueOnce(failure);
    const onApplyEndedDocument = jest.fn();
    const onAskPublishAfterEnd = jest.fn();
    const { start, result, close } = setup({
      api, onApplyEndedDocument, onAskPublishAfterEnd, getSharedMapId: () => "shared",
    });
    await start();
    expect(await act(async () => result.current[action]())).toEqual(failure);
    await act(async () => jest.advanceTimersByTimeAsync(4000));
    expect(result.current.notice).toMatchObject({
      kind: "error", message: `通信エラーのため、共同編集の${label}結果を確認できません。`,
    });
    expect(result.current.collabSession.status).toBe("active");
    expect(close).not.toHaveBeenCalled();
    expect(onApplyEndedDocument).not.toHaveBeenCalled();
    expect(onAskPublishAfterEnd).not.toHaveBeenCalled();
    expect(api[method]).toHaveBeenCalledTimes(1);
    await act(async () => result.current[action]());
    expect(api[method]).toHaveBeenCalledTimes(2);
    expect(result.current.collabSession.status).toBe("idle");
  });

  it("以前の終了結果が新しいマップの退出通知を上書きしない", async () => {
    const end = deferred<Awaited<ReturnType<CollabApiClient["endSession"]>>>();
    const api = createApi({ endSession: () => end.promise });
    const { result, start, rerender } = setup({ api });
    await start();
    let pending!: ReturnType<typeof result.current.onEndCollab>;
    act(() => { pending = result.current.onEndCollab(); });
    rerender({ mapId: "next", api });
    await start();
    await act(async () => result.current.onLeaveCollab());
    await act(async () => {
      end.resolve({ ok: false, reason: "network-error" });
      await pending;
    });
    expect(result.current.notice?.message).toBe(COLLAB_MESSAGES.leaveSuccess);
  });

  it("ticket 再取得時の not-found は再試行せず接続を終了する", async () => {
    jest.useFakeTimers();
    const reissueTicket = jest.fn(async () => ({ ok: false as const, reason: "not-found" }));
    const { result, start, transport } = setup({ api: createApi({ reissueTicket }) });
    await start();
    await act(async () => transport.handlers.onClose?.());
    await act(async () => jest.advanceTimersByTimeAsync(4000));
    expect(reissueTicket).toHaveBeenCalledTimes(1);
    expect(result.current.collabSession.status).toBe("error");
    expect(result.current.notice?.message).toBe("共同編集セッションが見つかりません。");
  });

  it("チケットを待つ間に再描画しても、取り直さない", async () => {
    const ticket = deferred<Awaited<ReturnType<CollabApiClient["reissueTicket"]>>>();
    const reissueTicket = jest.fn(() => ticket.promise);
    const { result, start, transport, rerender } = setup({ api: createApi({ reissueTicket }) });
    await start();
    await act(async () => transport.handlers.onClose?.());
    expect(result.current.collabSession.status).toBe("reconnecting");
    expect(reissueTicket).toHaveBeenCalledTimes(1);

    await act(async () => rerender({}));
    expect(result.current.collabSession.status).toBe("reconnecting");
    expect(reissueTicket).toHaveBeenCalledTimes(1);
  });

  it.each(["storage-error", "network-error"])("ticket 再取得の %s は 1〜1.2 秒後に再試行し、切替で再試行を取り消す", async (reason) => {
    jest.useFakeTimers();
    const reissueTicket = jest.fn(async () => ({ ok: false as const, reason }));
    const { result, start, transport, rerender } = setup({ api: createApi({ reissueTicket }) });
    await start();
    await act(async () => transport.handlers.onClose?.());
    expect(result.current.collabSession.status).toBe("reconnecting");
    expect(reissueTicket.mock.calls).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(999));
    expect(reissueTicket.mock.calls).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(201));
    expect(reissueTicket.mock.calls).toHaveLength(2);

    rerender({ mapId: "next" });
    await act(async () => jest.advanceTimersByTimeAsync(4000));
    expect(reissueTicket.mock.calls).toHaveLength(2);
    expect(result.current.collabSession.status).toBe("idle");
  });
});
