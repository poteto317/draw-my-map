import fs from "node:fs";
import path from "node:path";
import { TextDecoder, TextEncoder } from "util";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useMapEditorCollab, type UseMapEditorCollabOptions } from "@/hooks/useMapEditorCollab";
import { hasRuntimeImport } from "@/testing/hasRuntimeImport";
import type { CollabApiClient } from "@/services/collab/collabApiClient";
import type { CollabWsTransport } from "@/services/collab/collabWsSession";
import { COLLAB_RECONNECT_GRACE_MS } from "@/domain/collab/collabConnectionTypes";

import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import type { MapDocumentV3 } from "@/types/mapDocument";
import { createViewportFrameStore } from "@/components/map/viewportFrameStore";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS,
  COLLAB_SYNC_TIMEOUT_MS,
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
const mockRequestSync = jest.fn<void, [(data: Uint8Array) => void]>();
const mockSyncStatus = jest.fn<"pending" | "empty" | "ready", []>(() => "ready");
const mockCreateCollabDocumentSession = jest.fn(() => ({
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
  requestSync: mockRequestSync,
  syncStatus: mockSyncStatus,
  destroy: mockDocumentSessionDestroy,
}));

jest.mock("@/services/collab/collabDocumentSession", () => {
  // ファクトリはテスト本体より先に走る。外側の const はここでは触らない。
  const key = "__drawMyMapMockCollabDocumentSessionEvaluations";
  const g = globalThis as typeof globalThis & Record<string, number | undefined>;
  g[key] = (g[key] ?? 0) + 1;
  return {
    createCollabDocumentSession: () => mockCreateCollabDocumentSession(),
  };
});

function collabDocumentSessionEvaluations(): number {
  const value = (globalThis as Record<string, unknown>).__drawMyMapMockCollabDocumentSessionEvaluations;
  return typeof value === "number" ? value : 0;
}

function createApi(overrides: Partial<CollabApiClient> = {}): CollabApiClient {
  return {
    startSession: jest.fn(async () => ({
      ok: true as const,
      value: { sessionId: "s1", ticket: "t1", wsUrl: "wss://example.test/collab/s1" },
    })),
    joinSession: jest.fn(async () => ({
      ok: true as const,
      value: {
        sessionId: "s1",
        ticket: "t1",
        wsUrl: "wss://example.test/collab/s1",
        participantAdded: true,
      },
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

type CollabDocumentSessionImporter = {
  load: () => Promise<{ createCollabDocumentSession: (...args: unknown[]) => unknown }>;
};

/** 実装前は export が無い。そのときは dynamic import 境界のテストを落とす。 */
function readCollabDocumentSessionImporter(
  mod: typeof import("@/hooks/useMapEditorCollab"),
): CollabDocumentSessionImporter {
  const importer = (mod as { collabDocumentSessionImporter?: CollabDocumentSessionImporter })
    .collabDocumentSessionImporter;
  if (!importer) {
    throw new Error("collabDocumentSessionImporter が export されていない");
  }
  return importer;
}

function renderIdleCollab(
  mapId = "m1",
  api: CollabApiClient = createApi(),
  extra: Partial<UseMapEditorCollabOptions> = {},
) {
  const transport = createTransport();
  const rendered = renderHook(
    (props: { mapId: string }) =>
      useMapEditorCollab({
        viewportFrameStore: emptyViewportFrameStore,
        mapId: props.mapId,
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        getDocumentJson: () => "{}",
        getSharedMapId: () => null,
        getStartGuard: () => baseGuard,
        createTransport: () => transport,
        ...extra,
        api,
      }),
    { initialProps: { mapId } },
  );
  return { ...rendered, transport, api };
}

/** 同じ localMapId の active 行が残っていると次の start は already-exists。 */
function createOpenSessionApi() {
  const openByMap = new Map<string, string>();
  const startSession = jest.fn<
    ReturnType<CollabApiClient["startSession"]>,
    Parameters<CollabApiClient["startSession"]>
  >(async ({ localMapId }) => {
    if (openByMap.has(localMapId)) {
      return { ok: false as const, reason: "already-exists" };
    }
    const sessionId = `sess-${localMapId}`;
    openByMap.set(localMapId, sessionId);
    return {
      ok: true as const,
      value: { sessionId, ticket: "t", wsUrl: "wss://example.test/collab" },
    };
  });
  const endSession = jest.fn<
    ReturnType<CollabApiClient["endSession"]>,
    Parameters<CollabApiClient["endSession"]>
  >(async (sessionId) => {
    for (const [localMapId, id] of openByMap) {
      if (id === sessionId) openByMap.delete(localMapId);
    }
    return { ok: true as const, value: { documentJson: "{\"version\":3,\"nodes\":[]}" } };
  });
  const leaveSession = jest.fn<
    ReturnType<CollabApiClient["leaveSession"]>,
    Parameters<CollabApiClient["leaveSession"]>
  >(async () => ({ ok: true as const, value: undefined }));
  return {
    api: createApi({ startSession, endSession, leaveSession }),
    openByMap,
    startSession,
    endSession,
    leaveSession,
  };
}

describe("createCollabDocumentSession の動的 import", () => {
  const hookSource = fs.readFileSync(path.join(__dirname, "../useMapEditorCollab.ts"), "utf8");

  beforeEach(() => {
    mockCreateCollabDocumentSession.mockClear();
    mockDocumentSessionDestroy.mockClear();
  });

  it("値の静的 import は無く、collabDocumentSession は import() だけ", () => {
    expect(hasRuntimeImport(hookSource, "@/services/collab/collabDocumentSession")).toBe(false);
    expect(hookSource).toMatch(
      /import\s*\(\s*["']@\/services\/collab\/collabDocumentSession["']\s*\)/,
    );
  });

  it("collabWsSession の import は遅延 importer の export より前の先頭 import 群にある", () => {
    expect(hasRuntimeImport(hookSource, "@/services/collab/collabWsSession")).toBe(true);
    const wsImport = hookSource.indexOf('from "@/services/collab/collabWsSession"');
    const exporterComment = hookSource.indexOf("共同編集の重いセッション生成だけを遅延読み込みする");
    expect(wsImport).toBeGreaterThanOrEqual(0);
    expect(exporterComment).toBeGreaterThan(wsImport);
  });

  it("未開始では dynamic import が 0、開始後は 1 回以上", async () => {
    expect(collabDocumentSessionEvaluations()).toBe(0);
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load");
    try {
      const { result } = renderIdleCollab();
      expect(spy).not.toHaveBeenCalled();
      expect(collabDocumentSessionEvaluations()).toBe(0);
      await act(async () => {
        await result.current.onStartCollab();
      });
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(1);
      expect(collabDocumentSessionEvaluations()).toBeGreaterThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("開始を await した直後に onOpen で active になる", async () => {
    const { result, transport } = renderIdleCollab();
    await act(async () => {
      await result.current.onStartCollab();
    });
    expect(transport.handlers.onOpen).toEqual(expect.any(Function));
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    expect(result.current.collabSession.status).toBe("active");
  });

  async function holdImport() {
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = importer.load.bind(importer);
    const spy = jest.spyOn(importer, "load").mockImplementation(() => gate.then(() => original()));
    return {
      spy,
      release,
      restore() {
        release();
        spy.mockRestore();
      },
    };
  }

  it("import 待ち中の unmount では session を載せない", async () => {
    const held = await holdImport();
    try {
      const { result, unmount, transport } = renderIdleCollab();
      let pending!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        pending = result.current.onStartCollab();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(held.spy).toHaveBeenCalled();
      expect(mockCreateCollabDocumentSession).not.toHaveBeenCalled();
      unmount();
      await act(async () => {
        held.release();
        await pending;
      });
      expect(transport.handlers.onOpen).toBeUndefined();
      expect(mockCreateCollabDocumentSession).toHaveBeenCalledTimes(
        mockDocumentSessionDestroy.mock.calls.length,
      );
    } finally {
      held.restore();
    }
  });

  it("import 待ち中の tearDown（mapId 変更）では session を載せない", async () => {
    const held = await holdImport();
    try {
      const { result, rerender, transport } = renderIdleCollab("m1");
      let pending!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        pending = result.current.onStartCollab();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(held.spy).toHaveBeenCalled();
      expect(mockCreateCollabDocumentSession).not.toHaveBeenCalled();
      rerender({ mapId: "m2" });
      let outcome!: Awaited<typeof pending>;
      await act(async () => {
        held.release();
        outcome = await pending;
      });
      expect(result.current.collabSession.status).toBe("idle");
      expect(result.current.notice?.message).not.toBe(COLLAB_MESSAGES.startSuccess);
      expect(outcome.ok).toBe(false);
      expect(transport.handlers.onOpen).toBeUndefined();
      expect(mockCreateCollabDocumentSession).toHaveBeenCalledTimes(
        mockDocumentSessionDestroy.mock.calls.length,
      );
    } finally {
      held.restore();
    }
  });

  it("dynamic import の load が reject したら connection-error と失敗通知にし、成功にしない", async () => {
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab();
      let outcome: Awaited<ReturnType<typeof result.current.onStartCollab>> | undefined;
      await act(async () => {
        outcome = await result.current.onStartCollab().catch(() => ({
          ok: false as const,
          reason: "unhandled-reject",
        }));
      });
      expect(outcome).toEqual({ ok: false, reason: "connection-error" });
      expect(result.current.collabSession).toEqual({
        status: "error",
        error: "connection-error",
      });
      expect(result.current.notice?.kind).toBe("error");
      expect(result.current.notice?.message).toBe("共同編集の接続に失敗しました。");
      expect(result.current.notice?.message).not.toBe(COLLAB_MESSAGES.startSuccess);
    } finally {
      spy.mockRestore();
    }
  });

  it("import が reject したら開始した session を end し、再開始は already-exists にならない", async () => {
    const ledger = createOpenSessionApi();
    const onApplyEndedDocument = jest.fn();
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab("m1", ledger.api, { onApplyEndedDocument });
      let outcome: Awaited<ReturnType<typeof result.current.onStartCollab>> | undefined;
      await act(async () => {
        outcome = await result.current.onStartCollab();
      });
      expect(outcome).toEqual({ ok: false, reason: "connection-error" });
      expect(ledger.endSession).toHaveBeenCalledWith("sess-m1");
      expect(ledger.leaveSession).not.toHaveBeenCalled();
      expect(onApplyEndedDocument).not.toHaveBeenCalled();
      expect(result.current.notice?.message).toBe("共同編集の接続に失敗しました。");
      expect(result.current.notice?.message).not.toBe(COLLAB_MESSAGES.endSuccess);
      expect(result.current.collabSession).toEqual({
        status: "error",
        error: "connection-error",
      });

      spy.mockRestore();
      let retry: Awaited<ReturnType<typeof result.current.onRetryCollab>> | undefined;
      await act(async () => {
        retry = await result.current.onRetryCollab();
      });
      expect(retry?.ok).toBe(true);
      expect(ledger.startSession).toHaveBeenCalledTimes(2);
      if (retry?.ok) {
        expect(retry.value.sessionId).toBe("sess-m1");
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("end に失敗したらセッションが残っていることを出し、閉じるまで再開始しない", async () => {
    const openByMap = new Map<string, string>();
    let failEnd = true;
    const startSession = jest.fn<
      ReturnType<CollabApiClient["startSession"]>,
      Parameters<CollabApiClient["startSession"]>
    >(async ({ localMapId }) => {
      if (openByMap.has(localMapId)) {
        return { ok: false as const, reason: "already-exists" };
      }
      const sessionId = `sess-${localMapId}`;
      openByMap.set(localMapId, sessionId);
      return {
        ok: true as const,
        value: { sessionId, ticket: "t", wsUrl: "wss://example.test/collab" },
      };
    });
    const endSession = jest.fn<
      ReturnType<CollabApiClient["endSession"]>,
      Parameters<CollabApiClient["endSession"]>
    >(async (sessionId) => {
      if (failEnd) return { ok: false as const, reason: "storage-error" };
      for (const [localMapId, id] of openByMap) {
        if (id === sessionId) openByMap.delete(localMapId);
      }
      return { ok: true as const, value: { documentJson: "{}" } };
    });
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const originalLoad = importer.load.bind(importer);
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab("m1", createApi({ startSession, endSession }));
      await act(async () => {
        await result.current.onStartCollab();
      });
      expect(result.current.notice?.message).toBe(
        "共同編集の接続に失敗しました。セッションは残っています。",
      );
      expect(result.current.collabSession).toEqual({
        status: "error",
        error: "connection-error",
      });
      expect(startSession).toHaveBeenCalledTimes(1);
      expect(endSession).toHaveBeenCalledTimes(1);

      let blocked: Awaited<ReturnType<typeof result.current.onRetryCollab>> | undefined;
      await act(async () => {
        blocked = await result.current.onRetryCollab();
      });
      expect(blocked).toEqual({ ok: false, reason: "connection-error" });
      expect(startSession).toHaveBeenCalledTimes(1);
      expect(endSession).toHaveBeenCalledTimes(2);
      expect(blocked).not.toEqual({ ok: false, reason: "already-exists" });

      failEnd = false;
      spy.mockImplementation(originalLoad);
      let retry: Awaited<ReturnType<typeof result.current.onRetryCollab>> | undefined;
      await act(async () => {
        retry = await result.current.onRetryCollab();
      });
      expect(startSession).toHaveBeenCalledTimes(2);
      expect(retry?.ok).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("import 待ちに mapId が変わったら旧 session を end し、戻した開始は already-exists にならない", async () => {
    const ledger = createOpenSessionApi();
    const onApplyEndedDocument = jest.fn();
    const held = await holdImport();
    try {
      const { result, rerender } = renderIdleCollab("m1", ledger.api, { onApplyEndedDocument });
      let pending!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        pending = result.current.onStartCollab();
        await Promise.resolve();
        await Promise.resolve();
      });
      rerender({ mapId: "m2" });
      await act(async () => {
        held.release();
        await pending;
      });
      expect(ledger.endSession).toHaveBeenCalledWith("sess-m1");
      expect(onApplyEndedDocument).not.toHaveBeenCalled();
      expect(result.current.notice?.message).not.toBe(COLLAB_MESSAGES.endSuccess);
      expect(result.current.collabSession.status).toBe("idle");
      held.restore();

      rerender({ mapId: "m1" });
      let outcome: Awaited<ReturnType<typeof result.current.onStartCollab>> | undefined;
      await act(async () => {
        outcome = await result.current.onStartCollab();
      });
      expect(outcome?.ok).toBe(true);
      expect(ledger.startSession).toHaveBeenCalledTimes(2);
    } finally {
      held.restore();
    }
  });

  it("import 待ちの unmount ではその session を end する", async () => {
    const ledger = createOpenSessionApi();
    const held = await holdImport();
    try {
      const { result, unmount } = renderIdleCollab("m1", ledger.api);
      let pending!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        pending = result.current.onStartCollab();
        await Promise.resolve();
        await Promise.resolve();
      });
      unmount();
      await act(async () => {
        held.release();
        await pending;
      });
      expect(ledger.endSession).toHaveBeenCalledWith("sess-m1");
      expect(ledger.openByMap.has("m1")).toBe(false);
    } finally {
      held.restore();
    }
  });

  it("参加側の import 失敗は leaveSession だけ呼び、endSession は呼ばない", async () => {
    const leaveSession = jest.fn<
      ReturnType<CollabApiClient["leaveSession"]>,
      Parameters<CollabApiClient["leaveSession"]>
    >(async () => ({ ok: true as const, value: undefined }));
    const endSession = jest.fn<
      ReturnType<CollabApiClient["endSession"]>,
      Parameters<CollabApiClient["endSession"]>
    >(async () => ({ ok: true as const, value: { documentJson: "{}" } }));
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab("m1", createApi({ leaveSession, endSession }), {
        joinToken: "invite",
      });
      await waitFor(() => {
        expect(leaveSession).toHaveBeenCalledWith("s1");
      });
      expect(endSession).not.toHaveBeenCalled();
      expect(result.current.notice?.message).toBe("共同編集の接続に失敗しました。");
      expect(result.current.collabSession).toEqual({
        status: "error",
        error: "connection-error",
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("参加の leave が失敗したら残っていることを出し、閉じるまで再参加しない", async () => {
    let failLeave = true;
    const leaveSession = jest.fn<
      ReturnType<CollabApiClient["leaveSession"]>,
      Parameters<CollabApiClient["leaveSession"]>
    >(async () => (
      failLeave
        ? { ok: false as const, reason: "storage-error" }
        : { ok: true as const, value: undefined }
    ));
    const endSession = jest.fn();
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const originalLoad = importer.load.bind(importer);
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result, api } = renderIdleCollab("m1", createApi({ leaveSession, endSession }), {
        joinToken: "invite",
      });
      await waitFor(() => {
        expect(leaveSession).toHaveBeenCalledTimes(1);
      });
      expect(endSession).not.toHaveBeenCalled();
      expect(result.current.notice?.message).toBe(
        "共同編集の接続に失敗しました。セッションは残っています。",
      );
      expect(api.joinSession).toHaveBeenCalledTimes(1);

      let blocked: Awaited<ReturnType<typeof result.current.onRetryCollab>> | undefined;
      await act(async () => {
        blocked = await result.current.onRetryCollab();
      });
      expect(blocked).toEqual({ ok: false, reason: "connection-error" });
      expect(api.joinSession).toHaveBeenCalledTimes(1);
      expect(leaveSession).toHaveBeenCalledTimes(2);

      failLeave = false;
      spy.mockImplementation(originalLoad);
      let retry: Awaited<ReturnType<typeof result.current.onRetryCollab>> | undefined;
      await act(async () => {
        retry = await result.current.onRetryCollab();
      });
      expect(api.joinSession).toHaveBeenCalledTimes(2);
      expect(retry?.ok).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("同じターンの二重開始は startSession を 1 回にし、already-exists で先の接続を潰さない", async () => {
    const ledger = createOpenSessionApi();
    const { result, transport } = renderIdleCollab("m1", ledger.api);
    let first!: ReturnType<typeof result.current.onStartCollab>;
    let second!: ReturnType<typeof result.current.onStartCollab>;
    await act(async () => {
      first = result.current.onStartCollab();
      second = result.current.onStartCollab();
      await Promise.all([first, second]);
    });
    expect(ledger.startSession).toHaveBeenCalledTimes(1);
    await expect(second).resolves.toEqual({ ok: false, reason: "busy" });
    await expect(first).resolves.toMatchObject({ ok: true, value: { sessionId: "sess-m1" } });
    expect(result.current.collabSession.status).toBe("connecting");
    expect(result.current.notice?.kind).not.toBe("error");
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    expect(result.current.collabSession.status).toBe("active");
    expect(result.current.notice?.kind).not.toBe("error");
  });

  it("orphan の end 完了前の二度押しは、終わったあとも startSession を重ねない", async () => {
    const ledger = createOpenSessionApi();
    let releaseEnd!: () => void;
    const endGate = new Promise<void>((resolve) => {
      releaseEnd = resolve;
    });
    ledger.endSession.mockImplementation(async (sessionId) => {
      await endGate;
      for (const [localMapId, id] of ledger.openByMap) {
        if (id === sessionId) ledger.openByMap.delete(localMapId);
      }
      return { ok: true as const, value: { documentJson: "{\"version\":3,\"nodes\":[]}" } };
    });
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab("m1", ledger.api);
      let first!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        first = result.current.onStartCollab();
      });
      await waitFor(() => {
        expect(ledger.endSession).toHaveBeenCalledTimes(1);
      });
      expect(ledger.startSession).toHaveBeenCalledTimes(1);

      let second!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        second = result.current.onStartCollab();
      });
      expect(ledger.startSession).toHaveBeenCalledTimes(1);

      await act(async () => {
        releaseEnd();
        await first;
        await second;
      });
      expect(ledger.startSession).toHaveBeenCalledTimes(1);
      await expect(second).resolves.toEqual({ ok: false, reason: "busy" });
      expect(result.current.collabSession).toEqual({
        status: "error",
        error: "connection-error",
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("同じターンの参加再試行は joinSession を 1 回にし、後発の失敗で接続表示を潰さない", async () => {
    let joins = 0;
    const joinSession = jest.fn<
      ReturnType<CollabApiClient["joinSession"]>,
      Parameters<CollabApiClient["joinSession"]>
    >(async () => {
      joins += 1;
      if (joins === 1) return { ok: false, reason: "not-found" };
      if (joins === 2) {
        return {
          ok: true,
          value: {
            sessionId: "s1",
            ticket: "t1",
            wsUrl: "wss://example.test/collab/s1",
            participantAdded: true,
          },
        };
      }
      return { ok: false, reason: "storage-error" };
    });
    const { result, transport } = renderIdleCollab("m1", createApi({ joinSession }), {
      joinToken: "invite",
    });
    await waitFor(() => {
      expect(result.current.collabSession).toEqual({ status: "error", error: "not-found" });
    });

    let first!: ReturnType<typeof result.current.onRetryCollab>;
    let second!: ReturnType<typeof result.current.onRetryCollab>;
    await act(async () => {
      first = result.current.onRetryCollab();
      second = result.current.onRetryCollab();
      await Promise.all([first, second]);
    });
    expect(joinSession).toHaveBeenCalledTimes(2);
    await expect(second).resolves.toEqual({ ok: false, reason: "busy" });
    await expect(first).resolves.toEqual({ ok: true, value: { sessionId: "s1" } });
    expect(result.current.collabSession.status).toBe("connecting");
    expect(result.current.notice?.message).toBe(COLLAB_MESSAGES.joinSuccess);
    act(() => {
      transport.handlers.onOpen?.();
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    expect(result.current.collabSession.status).toBe("active");
    expect(result.current.notice?.message).toBe(COLLAB_MESSAGES.joinSuccess);
  });

  it("参加の leave 完了前の再試行は joinSession を重ねない", async () => {
    let releaseLeave!: () => void;
    const leaveGate = new Promise<void>((resolve) => {
      releaseLeave = resolve;
    });
    let joins = 0;
    const joinSession = jest.fn<
      ReturnType<CollabApiClient["joinSession"]>,
      Parameters<CollabApiClient["joinSession"]>
    >(async () => {
      joins += 1;
      if (joins === 1) return { ok: false, reason: "not-found" };
      return {
        ok: true,
        value: {
          sessionId: "s1",
          ticket: "t1",
          wsUrl: "wss://example.test/collab/s1",
          participantAdded: true,
        },
      };
    });
    const leaveSession = jest.fn<
      ReturnType<CollabApiClient["leaveSession"]>,
      Parameters<CollabApiClient["leaveSession"]>
    >(async () => {
      await leaveGate;
      return { ok: true, value: undefined };
    });
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab("m1", createApi({ joinSession, leaveSession }), {
        joinToken: "invite",
      });
      await waitFor(() => {
        expect(result.current.collabSession).toEqual({ status: "error", error: "not-found" });
      });
      expect(joinSession).toHaveBeenCalledTimes(1);

      let first!: ReturnType<typeof result.current.onRetryCollab>;
      await act(async () => {
        first = result.current.onRetryCollab();
      });
      await waitFor(() => {
        expect(leaveSession).toHaveBeenCalledTimes(1);
      });
      expect(joinSession).toHaveBeenCalledTimes(2);

      let second!: ReturnType<typeof result.current.onRetryCollab>;
      await act(async () => {
        second = result.current.onRetryCollab();
      });
      expect(joinSession).toHaveBeenCalledTimes(2);

      await act(async () => {
        releaseLeave();
        await first;
        await second;
      });
      expect(joinSession).toHaveBeenCalledTimes(2);
      await expect(second).resolves.toEqual({ ok: false, reason: "busy" });
    } finally {
      spy.mockRestore();
    }
  });

  function editorJoinApi(participantAdded: boolean) {
    const leaveSession = jest.fn<
      ReturnType<CollabApiClient["leaveSession"]>,
      Parameters<CollabApiClient["leaveSession"]>
    >(async () => ({ ok: true as const, value: undefined }));
    const endSession = jest.fn<
      ReturnType<CollabApiClient["endSession"]>,
      Parameters<CollabApiClient["endSession"]>
    >(async () => ({ ok: true as const, value: { documentJson: "{}" } }));
    const joinSession = jest.fn<
      ReturnType<CollabApiClient["joinSession"]>,
      Parameters<CollabApiClient["joinSession"]>
    >(async () => ({
      ok: true as const,
      value: {
        sessionId: "s1",
        ticket: "t1",
        wsUrl: "wss://example.test/collab/s1",
        participantAdded,
      },
    }));
    return {
      api: createApi({ joinSession, leaveSession, endSession }),
      leaveSession,
      endSession,
      joinSession,
    };
  }

  async function settleHeldImport(
    held: Awaited<ReturnType<typeof holdImport>>,
  ): Promise<void> {
    await act(async () => {
      held.release();
      const pending = held.spy.mock.results[0]?.value;
      if (pending && typeof (pending as Promise<unknown>).then === "function") {
        await pending;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  }

  it("既に参加中の import 失敗は leave せず、別タブの参加者行を消さない", async () => {
    const editor = editorJoinApi(false);
    const importer = readCollabDocumentSessionImporter(await import("@/hooks/useMapEditorCollab"));
    const spy = jest.spyOn(importer, "load").mockRejectedValue(new Error("chunk failed"));
    try {
      const { result } = renderIdleCollab("m1", editor.api, { joinToken: "invite" });
      await waitFor(() => {
        expect(result.current.collabSession).toEqual({
          status: "error",
          error: "connection-error",
        });
      });
      expect(editor.leaveSession).not.toHaveBeenCalled();
      expect(editor.endSession).not.toHaveBeenCalled();
      expect(result.current.notice?.message).toBe("共同編集の接続に失敗しました。");
    } finally {
      spy.mockRestore();
    }
  });

  it("既に参加中の import 待ち unmount は leave しない", async () => {
    const held = await holdImport();
    const editor = editorJoinApi(false);
    try {
      const { unmount } = renderIdleCollab("m1", editor.api, { joinToken: "invite" });
      await waitFor(() => {
        expect(held.spy).toHaveBeenCalled();
      });
      unmount();
      await settleHeldImport(held);
      expect(editor.leaveSession).not.toHaveBeenCalled();
      expect(editor.endSession).not.toHaveBeenCalled();
    } finally {
      held.restore();
    }
  });

  it("既に参加中の import 待ちに map が変わっても leave しない", async () => {
    const held = await holdImport();
    const editor = editorJoinApi(false);
    try {
      const { result, rerender } = renderIdleCollab("m1", editor.api, { joinToken: "invite" });
      await waitFor(() => {
        expect(held.spy).toHaveBeenCalled();
      });
      rerender({ mapId: "m2" });
      await settleHeldImport(held);
      expect(editor.leaveSession).not.toHaveBeenCalled();
      expect(editor.endSession).not.toHaveBeenCalled();
      expect(result.current.collabSession.status).toBe("idle");
    } finally {
      held.restore();
    }
  });

  it("この参加で足した席は import 待ちの unmount と map 切替で leave する", async () => {
    const held = await holdImport();
    const editor = editorJoinApi(true);
    try {
      const { unmount } = renderIdleCollab("m1", editor.api, { joinToken: "invite" });
      await waitFor(() => {
        expect(held.spy).toHaveBeenCalled();
      });
      unmount();
      await settleHeldImport(held);
      expect(editor.leaveSession).toHaveBeenCalledWith("s1");
      expect(editor.endSession).not.toHaveBeenCalled();
    } finally {
      held.restore();
    }

    const heldMap = await holdImport();
    const editorMap = editorJoinApi(true);
    try {
      const { rerender } = renderIdleCollab("m1", editorMap.api, { joinToken: "invite" });
      await waitFor(() => {
        expect(heldMap.spy).toHaveBeenCalled();
      });
      rerender({ mapId: "m2" });
      await settleHeldImport(heldMap);
      expect(editorMap.leaveSession).toHaveBeenCalledWith("s1");
      expect(editorMap.endSession).not.toHaveBeenCalled();
    } finally {
      heldMap.restore();
    }
  });

  it("import 待ち中の再入は startSession を足さず、先の開始だけ接続する", async () => {
    const ledger = createOpenSessionApi();
    const held = await holdImport();
    try {
      const { result, transport } = renderIdleCollab("m1", ledger.api);
      let first!: ReturnType<typeof result.current.onStartCollab>;
      let second!: ReturnType<typeof result.current.onStartCollab>;
      await act(async () => {
        first = result.current.onStartCollab();
        second = result.current.onStartCollab();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(ledger.startSession).toHaveBeenCalledTimes(1);
      expect(held.spy).toHaveBeenCalledTimes(1);
      await act(async () => {
        held.release();
        await first;
        await second;
      });
      await expect(second).resolves.toEqual({ ok: false, reason: "busy" });
      expect(ledger.startSession).toHaveBeenCalledTimes(1);
      expect(result.current.collabSession.status).toBe("connecting");
      expect(result.current.notice?.message).toBe(COLLAB_MESSAGES.startSuccess);
      expect(transport.handlers.onOpen).toEqual(expect.any(Function));
      act(() => {
        transport.handlers.onOpen?.();
        transport.handlers.onMessage?.(new Uint8Array([1]));
      });
      expect(result.current.collabSession.status).toBe("active");
      expect(result.current.notice?.kind).not.toBe("error");
    } finally {
      held.restore();
    }
  });
});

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

  it("ticket 再取得失敗は 1〜1.2 秒後に再試行し、切替で再試行を取り消す", async () => {
    jest.useFakeTimers();
    const reissueTicket = jest.fn(async () => ({ ok: false as const, reason: "storage-error" }));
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
