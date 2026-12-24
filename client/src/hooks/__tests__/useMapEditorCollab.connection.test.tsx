import {
  emptyViewportFrameStore,
  mockDocumentSessionDestroy,
  mockSetLocalAwareness,
  endUpdate,
  createApi,
  createTransport,
  baseGuard,
  resetRemotePresence,
  setRemoteUsers,
} from "../testing/useMapEditorCollabSetup";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  collabDocumentSessionImporter,
  useMapEditorCollab,
  type UseMapEditorCollabOptions,
} from "@/hooks/useMapEditorCollab";
import type { CollabWsTransport } from "@/services/collab/collabWsSession";
import { COLLAB_RECONNECT_GRACE_MS } from "@/domain/collab/collabConnectionTypes";

describe("useMapEditorCollab（L-166）", () => {
  beforeEach(() => {
    mockDocumentSessionDestroy.mockClear();
    mockSetLocalAwareness.mockClear();
    resetRemotePresence();
  });

  it("再試行開始で通知をクリアし、成功が error を置換する", async () => {
    const api = createApi({
      startSession: jest
        .fn<Promise<{ ok: false; reason: string } | { ok: true; value: { sessionId: string; ticket: string; wsUrl: string } }>, []>()
        .mockResolvedValueOnce({ ok: false, reason: "seed-failed" })
        .mockResolvedValueOnce({
          ok: true,
          value: { sessionId: "s1", ticket: "t1", wsUrl: "wss://example.test/collab/s1" },
        }),
    });
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    expect(result.current.notice?.kind).toBe("error");
    const seqAfterError = result.current.noticeSequence;

    await act(async () => {
      await result.current.onRetryCollab();
    });
    expect(result.current.noticeSequence).toBeGreaterThan(seqAfterError);
    await waitFor(() => {
      expect(result.current.notice?.kind).toBe("status");
    });
  });

  it("mapId 変更で通知をクリアする", async () => {
    const api = createApi({
      startSession: jest.fn(async () => ({ ok: false as const, reason: "seed-failed" })),
    });
    const { result, rerender } = renderHook(
      ({ mapId }) =>
        useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
          mapId,
          shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
          getDocumentJson: () => "{}",
          getSharedMapId: () => null,
          getStartGuard: () => baseGuard,
          api,
          createTransport: () => createTransport(),
        }),
      { initialProps: { mapId: "m1" } },
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    expect(result.current.notice).not.toBeNull();

    rerender({ mapId: "m2" });
    expect(result.current.notice).toBeNull();
    expect(result.current.collabSession.status).toBe("idle");
  });

  it("同一文言でも sequence が進むと再読み上げ用に再表示できる", async () => {
    const api = createApi({
      startSession: jest.fn(async () => ({ ok: false as const, reason: "seed-failed" })),
    });
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => createTransport(),
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    const first = result.current.noticeSequence;
    const message = result.current.notice?.message;

    await act(async () => {
      await result.current.onRetryCollab();
    });
    expect(result.current.notice?.message).toBe(message);
    expect(result.current.noticeSequence).toBeGreaterThan(first);
  });

  it("L-166: 閉鎖（clearNotice）で通知をクリアする", async () => {
    const api = createApi({
      startSession: jest.fn(async () => ({ ok: false as const, reason: "seed-failed" })),
    });
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => createTransport(),
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    expect(result.current.notice?.kind).toBe("error");

    act(() => {
      result.current.clearNotice();
    });
    expect(result.current.notice).toBeNull();
  });

  it("L-166: セッション状態変化（idle→connecting）で前の通知をクリアする", async () => {
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });

    await act(async () => {
      await result.current.onLeaveCollab();
    });
    expect(result.current.collabSession.status).toBe("idle");
    expect(result.current.notice?.kind).toBe("status");
    const leaveMessage = result.current.notice?.message;
    const leaveSeq = result.current.noticeSequence;

    await act(async () => {
      await result.current.onStartCollab();
    });
    // idle→connecting で前通知は消え、成功後は新しい status に置換される
    expect(result.current.noticeSequence).toBeGreaterThan(leaveSeq);
    expect(result.current.notice?.message).not.toBe(leaveMessage);
  });

  it("2 分超の reconnecting 失敗は UI error（idle にしない・再参加対象）", async () => {
    jest.useFakeTimers();
    let now = 1_000_000;
    const api = createApi({
      // 再発行を止め、grace 脱落だけを検証する
      reissueTicket: jest.fn(async () => ({ ok: false as const, reason: "storage-error" })),
    });
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
        nowMs: () => now,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    expect(result.current.collabSession.status).toBe("active");

    act(() => {
      transport.handlers.onClose?.();
    });
    expect(result.current.collabSession.status).toBe("reconnecting");

    now += COLLAB_RECONNECT_GRACE_MS + 1;
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.collabSession).toEqual({
      status: "error",
      error: "dropped-grace",
    });
    expect(result.current.collabSession.status).not.toBe("idle");
    expect(result.current.notice?.kind).toBe("error");
    jest.useRealTimers();
  });

  it("leave 成功 → UI idle", async () => {
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });

    const leaveResult = await act(async () => result.current.onLeaveCollab());
    expect(leaveResult).toEqual({ ok: true, value: undefined });
    expect(api.leaveSession).toHaveBeenCalledWith("s1");
    expect(result.current.collabSession).toEqual({ status: "idle" });
  });

  it("end 成功 → UI idle", async () => {
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });

    const endResult = await act(async () => result.current.onEndCollab());
    expect(endResult).toEqual({ ok: true, value: undefined });
    expect(result.current.collabSession).toEqual({ status: "idle" });
  });

  it("reconnecting 中は ticket 再発行してから WS 再接続する", async () => {
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    expect(result.current.collabSession.status).toBe("active");

    act(() => {
      transport.handlers.onClose?.();
    });
    expect(result.current.collabSession.status).toBe("reconnecting");

    await waitFor(() => {
      expect(api.reissueTicket).toHaveBeenCalledWith("s1");
    });

    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("reconnecting");
    });

    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });
  });

  describe("サーバーが再接続しても解消しない理由で閉じたとき（4413）", () => {
    const DOCUMENT_TOO_LARGE_MESSAGE = "共同編集の文書が大きくなりすぎたため、接続を終了しました。";
    const MESSAGE_TOO_LARGE_MESSAGE = "送信するデータが大きすぎるため、共同編集の接続を終了しました。";
    const CONNECTION_ERROR_MESSAGE = "共同編集の接続に失敗しました。";

    async function renderActiveCollab() {
      const api = createApi();
      const transport = createTransport();
      const { result } = renderHook(() =>
        useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
          mapId: "m1",
          shareSession: { userId: "u1", email: "a@example.com", displayName: null },
          getDocumentJson: () => "{}",
          getSharedMapId: () => null,
          getStartGuard: () => baseGuard,
          api,
          createTransport: () => transport,
        }),
      );
      await act(async () => {
        await result.current.onStartCollab();
      });
      act(() => {
        transport.handlers.onOpen?.();
        transport.handlers.onMessage?.(new Uint8Array([1]));
      });
      expect(result.current.collabSession.status).toBe("active");
      return { api, transport, result };
    }

    it("document-too-large で閉じられたら error にして文書の上限の文言を出し、再接続しない", async () => {
      const { api, transport, result } = await renderActiveCollab();

      act(() => {
        transport.handlers.onClose?.({ code: 4413, reason: "document-too-large" });
      });
      expect(result.current.collabSession.status).toBe("error");
      expect(result.current.notice?.kind).toBe("error");
      expect(result.current.notice?.message).toBe(DOCUMENT_TOO_LARGE_MESSAGE);

      await act(async () => {});
      expect(api.reissueTicket).not.toHaveBeenCalled();
    });

    it("message-too-large で閉じられたら error にして送信が大きすぎる旨の文言を出し、再接続しない", async () => {
      const { api, transport, result } = await renderActiveCollab();

      act(() => {
        transport.handlers.onClose?.({ code: 4413, reason: "message-too-large" });
      });
      expect(result.current.collabSession.status).toBe("error");
      expect(result.current.notice?.kind).toBe("error");
      expect(result.current.notice?.message).toBe(MESSAGE_TOO_LARGE_MESSAGE);

      await act(async () => {});
      expect(api.reissueTicket).not.toHaveBeenCalled();
    });

    it.each([
      [4403, "link-revoked", "編集リンクが失効"],
      [4410, "room-ended", "共同編集が終了"],
    ] as const)("%i は理由を表示して再接続しない", async (code, reason, message) => {
      const { api, transport, result } = await renderActiveCollab();
      await act(async () => transport.handlers.onClose?.({ code, reason }));
      expect(result.current.collabSession.status).toBe("error");
      expect(result.current.notice?.message).toContain(message);
      expect(api.reissueTicket).not.toHaveBeenCalled();
    });

    it("4413 でも理由が知らないものなら接続失敗の文言を出し、再接続しない", async () => {
      const { api, transport, result } = await renderActiveCollab();

      act(() => {
        transport.handlers.onClose?.({ code: 4413, reason: "unknown-reason" });
      });
      expect(result.current.collabSession.status).toBe("error");
      expect(result.current.notice?.message).toBe(CONNECTION_ERROR_MESSAGE);

      await act(async () => {});
      expect(api.reissueTicket).not.toHaveBeenCalled();
    });

    it("document-too-large の後に開始し直した接続の失敗は接続失敗の文言に戻る", async () => {
      const { transport, result } = await renderActiveCollab();

      act(() => {
        transport.handlers.onClose?.({ code: 4413, reason: "document-too-large" });
      });
      expect(result.current.notice?.message).toBe(DOCUMENT_TOO_LARGE_MESSAGE);

      await act(async () => {
        await result.current.onStartCollab();
      });
      expect(result.current.collabSession.status).toBe("connecting");

      act(() => {
        transport.handlers.onOpen?.();
        transport.handlers.onClose?.();
      });
      expect(result.current.collabSession.status).toBe("error");
      expect(result.current.notice?.message).toBe(CONNECTION_ERROR_MESSAGE);
    });
  });

  it("アンマウントで document.destroy を呼び WS/Y.Doc を解放する", async () => {
    mockDocumentSessionDestroy.mockClear();
    const api = createApi();
    const transport = createTransport();
    const { result, unmount } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
    });
    expect(mockDocumentSessionDestroy).not.toHaveBeenCalled();

    unmount();
    expect(mockDocumentSessionDestroy).toHaveBeenCalledTimes(1);
  });

  it("active 中の transport error は reconnecting（runtime は保持）", async () => {
    mockDocumentSessionDestroy.mockClear();
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });
    mockDocumentSessionDestroy.mockClear();

    act(() => {
      transport.handlers.onError?.("boom");
    });
    expect(result.current.collabSession.status).toBe("reconnecting");
    expect(mockDocumentSessionDestroy).not.toHaveBeenCalled();
  });

  it("初回 ticket 未受理の切断は connection-error（idle に潰さない）", async () => {
    const api = createApi();
    const handlers: {
      onOpen?: () => void;
      onMessage?: (data: Uint8Array) => void;
      onClose?: () => void;
      onError?: (message: string) => void;
    } = {};
    const transport: CollabWsTransport & { handlers: typeof handlers } = {
      handlers,
      connect(_url, h) {
        handlers.onOpen = h.onOpen;
        handlers.onMessage = h.onMessage;
        handlers.onClose = h.onClose;
        handlers.onError = h.onError;
      },
      send() {},
      close() {
        // 意図的に同期 onClose しない
      },
    };
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    // ticket 受理前に切断 = auth 失敗 → error
    act(() => {
      handlers.onOpen?.();
      handlers.onClose?.();
    });
    expect(result.current.collabSession).toEqual({
      status: "error",
      error: "connection-error",
    });

    // tearDown→disconnect 後に遅れて届く closed（実 WS の非同期 close）
    act(() => {
      handlers.onClose?.();
    });
    expect(result.current.collabSession).toEqual({
      status: "error",
      error: "connection-error",
    });
  });

  it("dropped-grace 後の非同期 WS close で idle に潰さない", async () => {
    jest.useFakeTimers();
    let now = 1_000_000;
    const api = createApi({
      reissueTicket: jest.fn(async () => ({ ok: false as const, reason: "storage-error" })),
    });
    const handlers: {
      onOpen?: () => void;
      onMessage?: (data: Uint8Array) => void;
      onClose?: () => void;
      onError?: (message: string) => void;
    } = {};
    const transport: CollabWsTransport & { handlers: typeof handlers } = {
      handlers,
      connect(_url, h) {
        handlers.onOpen = h.onOpen;
        handlers.onMessage = h.onMessage;
        handlers.onClose = h.onClose;
        handlers.onError = h.onError;
      },
      send() {},
      close() {},
    };
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
        nowMs: () => now,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      handlers.onOpen?.();
      handlers.onMessage?.(new Uint8Array([1]));
    });
    expect(result.current.collabSession.status).toBe("active");

    act(() => {
      handlers.onClose?.();
    });
    expect(result.current.collabSession.status).toBe("reconnecting");

    now += COLLAB_RECONNECT_GRACE_MS + 1;
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.collabSession).toEqual({
      status: "error",
      error: "dropped-grace",
    });

    act(() => {
      handlers.onClose?.();
    });
    expect(result.current.collabSession).toEqual({
      status: "error",
      error: "dropped-grace",
    });
    jest.useRealTimers();
  });

  it("end 成功かつ共有中なら onAskPublishAfterEnd を呼ぶ（自動 publish しない）", async () => {
    const onAskPublishAfterEnd = jest.fn();
    const onApplyEndedDocument = jest.fn();
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => "sm-1",
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
        onAskPublishAfterEnd,
        onApplyEndedDocument,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });

    await act(async () => {
      await result.current.onEndCollab();
    });
    expect(onApplyEndedDocument).toHaveBeenCalled();
    expect(onAskPublishAfterEnd).toHaveBeenCalledTimes(1);
    expect(api.endSession).toHaveBeenCalledWith("s1", endUpdate);
  });

  it("awareness の remote Maps が presenceStore へ伝播する", async () => {
    setRemoteUsers([
      { userId: "u2", displayName: "相手", selected: [1, 2], center: { x: 40, y: 50 } },
    ]);
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
        getAwarenessProfile: () => ({ userId: "u1", displayName: "自分" }),
        getAwarenessSelection: () => ({
          selectedNodeIds: [],
          viewportCenter: { x: 1, y: 2 },
        }),
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });
    const presence = result.current.presenceStore.getSnapshot();
    expect(presence.remoteSelections.get("u2")).toEqual([1, 2]);
    expect(presence.remoteViewports.get("u2")).toEqual({ x: 40, y: 50 });
    expect(presence.remoteSelections.has("missing")).toBe(false);
  });

  it("再接続して active に戻ったとき local awareness を送る", async () => {
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
        getAwarenessProfile: () => ({ userId: "u1", displayName: "自分" }),
        getAwarenessSelection: () => ({
          selectedNodeIds: [],
          viewportCenter: { x: 1, y: 2 },
        }),
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });

    mockSetLocalAwareness.mockClear();
    act(() => {
      transport.handlers.onClose?.();
    });
    expect(result.current.collabSession.status).toBe("reconnecting");
    await waitFor(() => {
      expect(api.reissueTicket).toHaveBeenCalledWith("s1");
    });

    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });
    // 部品の初回 request() 経由で、active 直後に 1 回だけ送る
    await waitFor(() => {
      expect(mockSetLocalAwareness).toHaveBeenCalledTimes(1);
    });
  });

  it("getAwarenessSelection が null のとき {0,0} を捏造して publish しない（L-002）", async () => {
    const api = createApi();
    const transport = createTransport();
    const { result } = renderHook(() =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: "m1",
        shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        api,
        createTransport: () => transport,
        getAwarenessProfile: () => ({ userId: "u1", displayName: "自分" }),
        getAwarenessSelection: () => null,
      }),
    );

    await act(async () => {
      await result.current.onStartCollab();
    });
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    await waitFor(() => {
      expect(result.current.collabSession.status).toBe("active");
    });
    expect(mockSetLocalAwareness).not.toHaveBeenCalled();
  });
});

describe("useMapEditorCollab の presence の消去", () => {
  beforeEach(() => {
    setRemoteUsers([
      { userId: "u2", displayName: "相手", selected: [1], center: { x: 40, y: 50 } },
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    resetRemotePresence();
  });

  async function setupActive(extra: Partial<UseMapEditorCollabOptions> = {}) {
    const transport = createTransport();
    const api = extra.api ?? createApi();
    const { result, rerender } = renderHook(
      ({ mapId }) =>
        useMapEditorCollab({
          viewportFrameStore: emptyViewportFrameStore,
          mapId,
          shareSession: { userId: "u1", email: "a@example.com", displayName: null },
          getDocumentJson: () => "{}",
          getSharedMapId: () => null,
          getStartGuard: () => baseGuard,
          createTransport: () => transport,
          ...extra,
          api,
        }),
      { initialProps: { mapId: "m1" } },
    );
    const accept = () => act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    const expectPresence = (present: boolean) => {
      const { remoteSelections, remoteViewports } = result.current.presenceStore.getSnapshot();
      const ids = present ? ["u2"] : [];
      expect(result.current.participants.map((p) => p.userId)).toEqual(ids);
      expect([...remoteSelections.keys()]).toEqual(ids);
      expect([...remoteViewports.keys()]).toEqual(ids);
    };
    // joinToken があれば、参加はマウント時に自動で始まる
    await act(async () => {
      if (!extra.joinToken) await result.current.onStartCollab();
    });
    accept();
    expect(result.current.collabSession.status).toBe("active");
    expectPresence(true);
    return { result, rerender, transport, accept, expectPresence };
  }

  it("退出で空になり、同じ参加者で始め直すと一覧と presence が戻る", async () => {
    const { result, accept, expectPresence } = await setupActive();
    await act(async () => {
      await result.current.onLeaveCollab();
    });
    expectPresence(false);
    await act(async () => {
      await result.current.onStartCollab();
    });
    accept();
    expectPresence(true);
  });

  it("終了で空になる", async () => {
    const { result, expectPresence } = await setupActive();
    await act(async () => {
      await result.current.onEndCollab();
    });
    expectPresence(false);
  });

  it("マップの切り替えで空になる", async () => {
    const { rerender, expectPresence } = await setupActive();
    rerender({ mapId: "m2" });
    expectPresence(false);
  });

  it("active の後の接続エラーで空になる", async () => {
    const { result, transport, expectPresence } = await setupActive();
    act(() => {
      transport.handlers.onClose?.({ code: 4413, reason: "document-too-large" });
    });
    expect(result.current.collabSession.status).toBe("error");
    expectPresence(false);
  });

  it("自動の再接続中は残り、猶予切れで空になる", async () => {
    jest.useFakeTimers();
    let now = 1_000_000;
    const { result, transport, expectPresence } = await setupActive({
      nowMs: () => now,
      api: createApi({
        reissueTicket: jest.fn(async () => ({ ok: false as const, reason: "storage-error" })),
      }),
    });
    act(() => {
      transport.handlers.onClose?.();
    });
    expect(result.current.collabSession.status).toBe("reconnecting");
    expectPresence(true);
    now += COLLAB_RECONNECT_GRACE_MS + 1;
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.collabSession.status).toBe("error");
    expectPresence(false);
  });

  it("参加のやり直しで空になり、受理されると戻る", async () => {
    const { result, accept, expectPresence } = await setupActive({ joinToken: "token" });
    await act(async () => {
      await result.current.onRetryCollab();
    });
    expect(result.current.collabSession.status).toBe("connecting");
    expectPresence(false);
    accept();
    expectPresence(true);
  });

  it("切断（closed）だけでも空になる", async () => {
    const { result, expectPresence } = await setupActive({ joinToken: "token" });
    // 前の接続を切った後の読み込みを失敗させ、新しい接続の開始による消去を通らないようにする
    jest.spyOn(collabDocumentSessionImporter, "load").mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await result.current.onRetryCollab();
    });
    expect(result.current.collabSession.status).toBe("error");
    expectPresence(false);
  });
});
