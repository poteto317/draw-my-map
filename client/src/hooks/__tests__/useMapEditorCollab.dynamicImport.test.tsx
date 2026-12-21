import {
  mockDocumentSessionDestroy,
  mockCreateCollabDocumentSession,
  createApi,
  renderIdleCollab,
  createOpenSessionApi,
} from "../testing/useMapEditorCollabSetup";
import fs from "node:fs";
import path from "node:path";
import { act, waitFor } from "@testing-library/react";
import { hasRuntimeImport } from "@/testing/hasRuntimeImport";
import type { CollabApiClient } from "@/services/collab/collabApiClient";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";

function collabDocumentSessionEvaluations(): number {
  const value = (globalThis as Record<string, unknown>).__drawMyMapMockCollabDocumentSessionEvaluations;
  return typeof value === "number" ? value : 0;
}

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
