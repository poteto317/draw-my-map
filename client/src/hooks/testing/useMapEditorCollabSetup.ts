import { TextDecoder, TextEncoder } from "util";
import { renderHook } from "@testing-library/react";
import { useMapEditorCollab, type UseMapEditorCollabOptions } from "@/hooks/useMapEditorCollab";
import type { CollabApiClient } from "@/services/collab/collabApiClient";
import type { CollabWsTransport } from "@/services/collab/collabWsSession";
import type { MapDocumentV3 } from "@/types/mapDocument";
import { createViewportFrameStore } from "@/hooks/viewportFrameStore";

Object.assign(globalThis, { TextEncoder, TextDecoder });

export const emptyViewportFrameStore = createViewportFrameStore();

export const mockDocumentSessionDestroy = jest.fn();
export const mockSetLocalAwareness = jest.fn();
export const mockReadParticipants = jest.fn(
  (): readonly { userId: string; displayName: string; color: string }[] => [],
);
export const mockReadPresenceMaps = jest.fn(() => ({
  remoteSelections: new Map<string, readonly number[]>(),
  remoteViewports: new Map<string, { x: number; y: number }>(),
}));

export const mockUndo = {
  undo: jest.fn(() => false),
  redo: jest.fn(() => false),
  canUndo: jest.fn(() => false),
  canRedo: jest.fn(() => false),
  destroy: jest.fn(),
};
export const mockReadDocument = jest.fn<MapDocumentV3 | null, []>(() => null);
export const mockPushLocalDocument = jest.fn<boolean, [MapDocumentV3]>(() => true);
export const mockOnProjection = jest.fn<() => void, [(document: MapDocumentV3) => void]>(() => () => {});
export const mockHandleMessage = jest.fn<void, [Uint8Array, (data: Uint8Array) => void]>();
export const mockFlushPendingUpdates = jest.fn<void, []>();
export const endUpdate = Uint8Array.of(0, 255, 128);
const mockEncodeEndUpdate = jest.fn(() => endUpdate);
export const mockRequestSync = jest.fn<void, [(data: Uint8Array) => void]>();
export const mockSyncStatus = jest.fn<"pending" | "empty" | "ready", []>(() => "ready");
export const mockCreateCollabDocumentSession = jest.fn(() => ({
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

export function createApi(overrides: Partial<CollabApiClient> = {}): CollabApiClient {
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

export function createTransport(): CollabWsTransport & {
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

export const baseGuard = {
  isProtectedMode: false,
  learningActive: false,
  playingPresentation: false,
  voiceListening: false,
  hasMapConflict: false,
  isMapExternallyDeleted: false,
};

export function renderIdleCollab(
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
export function createOpenSessionApi() {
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

export function restoreTimersAfterEach() {
  afterEach(() => {
    jest.useRealTimers();
  });
}

export type RemoteUser = {
  userId: string;
  displayName: string;
  selected: readonly number[];
  center: { x: number; y: number };
};

/** 本物と同じく、読むたびに新しい配列・Map を返す（固定の参照だと内容の比較が無くても通ってしまう） */
export function setRemoteUsers(users: readonly RemoteUser[]) {
  mockReadParticipants.mockReset().mockImplementation(() =>
    users.map(({ userId, displayName }) => ({ userId, displayName, color: "#c2410c" })),
  );
  mockReadPresenceMaps.mockReset().mockImplementation(() => ({
    remoteSelections: new Map(users.map((u) => [u.userId, [...u.selected]])),
    remoteViewports: new Map(users.map((u) => [u.userId, { ...u.center }])),
  }));
}

export function resetRemotePresence() {
  setRemoteUsers([]);
}
