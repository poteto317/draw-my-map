import { TextDecoder, TextEncoder } from "util";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useMapEditorCollab, type UseMapEditorCollabOptions } from "@/hooks/useMapEditorCollab";
import type { CollabApiClient } from "@/services/collab/collabApiClient";
import type { CollabWsTransport } from "@/services/collab/collabWsSession";
import { COLLAB_RECONNECT_GRACE_MS } from "@/domain/collab/collabConnectionTypes";

import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import type { MapDocumentV3 } from "@/types/mapDocument";
import { createViewportFrameStore } from "@/components/map/viewportFrameStore";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";
import { StrictMode } from "react";

Object.assign(globalThis, { TextEncoder, TextDecoder });

const emptyViewportFrameStore = createViewportFrameStore();

const mockDocumentSessionDestroy = jest.fn();
const mockSetLocalAwareness = jest.fn();
const mockReadParticipants = jest.fn(
  (): readonly { userId: string; displayName: string; color: string }[] => [],
);
const mockReadPresenceMaps = jest.fn(() => ({
  remoteSelections: new Map<string, readonly number[]>(),
  remoteViewports: new Map<string, { x: number; y: number }>(),
}));

const mockUndo = {
  undo: jest.fn(() => false),
  redo: jest.fn(() => false),
  canUndo: jest.fn(() => false),
  canRedo: jest.fn(() => false),
  destroy: jest.fn(),
};
const mockReadDocument = jest.fn<MapDocumentV3 | null, []>(() => null);
const mockPushLocalDocument = jest.fn<boolean, [MapDocumentV3]>(() => true);
const mockOnProjection = jest.fn<() => void, [(document: MapDocumentV3) => void]>(() => () => {});
const mockHandleMessage = jest.fn<void, [Uint8Array, (data: Uint8Array) => void]>();
const mockFlushPendingUpdates = jest.fn<void, []>();
const endUpdate = Uint8Array.of(0, 255, 128);
const mockEncodeEndUpdate = jest.fn(() => endUpdate);

jest.mock("@/services/collab/collabDocumentSession", () => ({
  createCollabDocumentSession: () => ({
    doc: {},
    undo: mockUndo,
    handleMessage: mockHandleMessage,
    pushLocalDocument: mockPushLocalDocument,
    readDocument: mockReadDocument,
    setLocalAwareness: mockSetLocalAwareness,
    readParticipants: mockReadParticipants,
    readPresenceMaps: mockReadPresenceMaps,
    onRemoteOrUndoDocument: mockOnProjection,
    flushPendingUpdates: mockFlushPendingUpdates,
    encodeEndUpdate: mockEncodeEndUpdate,
    destroy: mockDocumentSessionDestroy,
  }),
}));

function createApi(overrides: Partial<CollabApiClient> = {}): CollabApiClient {
  return {
    startSession: jest.fn(async () => ({
      ok: true as const,
      value: { sessionId: "s1", ticket: "t1", wsUrl: "wss://example.test/collab/s1" },
    })),
    joinSession: jest.fn(async () => ({
      ok: true as const,
      value: { sessionId: "s1", ticket: "t1", wsUrl: "wss://example.test/collab/s1" },
    })),
    endSession: jest.fn(async () => ({
      ok: true as const,
      value: { documentJson: "{\"version\":3,\"layoutMode\":\"manual\",\"nodes\":[]}" },
    })),
    getSession: jest.fn(async () => ({
      ok: true as const,
      value: {
        id: "s1",
        localMapId: "m1",
        sharedMapId: null,
        status: "active" as const,
        hasArtifact: false,
        createdAt: "2026-01-01T00:00:00.000Z",
        endedAt: null,
      },
    })),
    reissueTicket: jest.fn(async () => ({
      ok: true as const,
      value: { sessionId: "s1", ticket: "t-reissued", wsUrl: "wss://example.test/collab/s1" },
    })),
    leaveSession: jest.fn(async () => ({ ok: true as const, value: undefined })),
    ...overrides,
  };
}

function createTransport(): CollabWsTransport & {
  handlers: {
    onOpen?: () => void;
    onMessage?: (data: Uint8Array) => void;
    onClose?: (event?: { code: number; reason: string }) => void;
    onError?: (message: string) => void;
  };
} {
  const handlers: {
    onOpen?: () => void;
    onMessage?: (data: Uint8Array) => void;
    onClose?: (event?: { code: number; reason: string }) => void;
    onError?: (message: string) => void;
  } = {};
  return {
    handlers,
    connect(_url, h) {
      handlers.onOpen = h.onOpen;
      handlers.onMessage = h.onMessage;
      handlers.onClose = h.onClose;
      handlers.onError = h.onError;
    },
    send() {},
    close() {
      handlers.onClose?.();
    },
  };
}

const baseGuard = {
  isProtectedMode: false,
  learningActive: false,
  playingPresentation: false,
  voiceListening: false,
  hasMapConflict: false,
  isMapExternallyDeleted: false,
};

describe("useMapEditorCollab（L-166）", () => {
  beforeEach(() => {
    mockDocumentSessionDestroy.mockClear();
    mockSetLocalAwareness.mockClear();
    mockReadParticipants.mockReset();
    mockReadParticipants.mockReturnValue([]);
    mockReadPresenceMaps.mockReset();
    mockReadPresenceMaps.mockReturnValue({
      remoteSelections: new Map(),
      remoteViewports: new Map(),
    });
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

  it("awareness の remote Maps が hook 結果へ伝播する", async () => {
    mockReadPresenceMaps.mockReturnValue({
      remoteSelections: new Map([["u2", [1, 2]]]),
      remoteViewports: new Map([["u2", { x: 40, y: 50 }]]),
    });
    mockReadParticipants.mockReturnValue([
      { userId: "u2", displayName: "相手", color: "#c2410c" },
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
    expect(result.current.remoteSelections.get("u2")).toEqual([1, 2]);
    expect(result.current.remoteViewports.get("u2")).toEqual({ x: 40, y: 50 });
    expect(result.current.remoteSelections.has("missing")).toBe(false);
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

  afterEach(() => {
    jest.useRealTimers();
  });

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
    const value = { sessionId: "s-new", ticket: "t-new", wsUrl: "wss://example.test/collab/s-new" };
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
    mockReadDocument.mockReturnValue(document);
    const { result, start, rerender, transport, send, api } = setup({
      onYjsDocument,
      getSharedMapId: () => "shared",
    });
    await start();
    expect(api.startSession).toHaveBeenCalledWith({ localMapId: "m1", sharedMapId: "shared", documentJson });
    expect(onYjsDocument).toHaveBeenCalledWith(document);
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

  it("ticket 再取得失敗は 2 秒後に再試行し、切替で再試行を取り消す", async () => {
    jest.useFakeTimers();
    const reissueTicket = jest.fn(async () => ({ ok: false as const, reason: "storage-error" }));
    const { result, start, transport, rerender } = setup({ api: createApi({ reissueTicket }) });
    await start();
    await act(async () => transport.handlers.onClose?.());
    expect(result.current.collabSession.status).toBe("reconnecting");
    expect(reissueTicket.mock.calls).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(1999));
    expect(reissueTicket.mock.calls).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(1));
    expect(reissueTicket.mock.calls).toHaveLength(2);

    rerender({ mapId: "next" });
    await act(async () => jest.advanceTimersByTimeAsync(4000));
    expect(reissueTicket.mock.calls).toHaveLength(2);
    expect(result.current.collabSession.status).toBe("idle");
  });
});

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
    mockReadParticipants.mockReset().mockReturnValue([]);
    mockReadPresenceMaps.mockReset().mockReturnValue({
      remoteSelections: new Map(),
      remoteViewports: new Map(),
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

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
