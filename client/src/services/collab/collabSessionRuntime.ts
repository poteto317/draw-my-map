import { isSameCollabDocument } from "@/domain/collab/isSameCollabDocument";
import { collabOperationFailureMessage } from "@/domain/collab/collabOperationMessages";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import {
  COLLAB_CLOSE_TOO_MANY_CONNECTIONS,
  knownTerminalCloseReason,
} from "@/domain/collab/collabRoomPolicy";
import type {
  CollabParticipant,
  CollabParticipantsState,
  CollabSessionUi,
} from "@/domain/collab/collabSessionUi";
import type { CollabConnectionState } from "@/domain/collab/collabConnectionTypes";
import {
  nextCollabSessionAfterClosed,
  planCollabConnectionTransition,
} from "@/domain/collab/planCollabConnectionTransition";
import {
  planCollabUiResetToIdle,
  type PlanCollabUiResetResult,
} from "@/domain/collab/planCollabUiReset";
import {
  clearShareNotice,
  publishShareError,
  publishShareSuccess,
  type ShareNoticeState,
} from "@/domain/share/shareNotice";
import { omissionMessage, type ShareResult } from "@/domain/share/shareResult";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type {
  CollabDocumentSession,
} from "@/services/collab/collabDocumentSession";
import {
  type createCollabWsSession,
  type CollabWsSession,
  type CollabWsTransport,
} from "@/services/collab/collabWsSession";
import { createCollabSyncGate } from "@/services/collab/collabSyncGate";

import type { CollabApiClient } from "./collabApiClient";
import type { CollabSessionEndValue } from "@/domain/collab/collabApiDto";

type Setter<T> = (next: T | ((prev: T) => T)) => void;
type RuntimeOptions = {
  resolveApi: () => CollabApiClient;
  load: () => Promise<typeof import("./collabDocumentSession")>;
  createTransport: () => CollabWsTransport;
  createCollabWsSession: typeof createCollabWsSession;
  nowMs: () => number;
  getDocumentJson: () => string;
  getSharedMapId: () => string | null;
  onYjsDocument: (document: MapDocumentV3) => void;
  onApplyEndedDocument?: (json: string) => void;
  onAskPublishAfterEnd?: () => void;
  setSeedFromArtifact: (seed: boolean) => void;
  setCollabSession: Setter<CollabSessionUi>;
  setNoticeState: Setter<ShareNoticeState>;
  setReconnectFailures: Setter<number>;
  setParticipants: (participants: readonly CollabParticipant[]) => void;
  setParticipantsState: (state: CollabParticipantsState) => void;
  clearPresenceMaps: () => void;
  refreshAwarenessUi: (document: CollabDocumentSession) => void;
  syncYjsHistoryFlags: (document: CollabDocumentSession | null) => void;
};

type StartRequest = { mapId: string } & (
  | { token: string; automatic?: boolean }
  | { recover: boolean; retry: boolean }
);

type SessionRuntime = {
  token?: string;
  sessionId: string;
  role: "owner" | "editor";
  ws: CollabWsSession;
  document: CollabDocumentSession;
  nowMs: () => number;
  reconnectingSince: number | null;
  /** 現在の猶予中に接続上限で拒否されたら、同期完了まで保持する。 */
  reconnectRejectedAtLimit: boolean;
};

/**
 * start/join が成功したが、runtime がまだその id を載せていないセッション。
 * releaseParticipation: 参加者は、この join が行を新設したときだけ leave する。
 */
type UnattachedSession = {
  sessionId: string;
  role: "owner" | "editor";
  localMapId: string;
  generation: number;
  releaseParticipation: boolean;
};

function tearDownRuntime(runtime: SessionRuntime | null): void {
  if (!runtime) return;
  runtime.document.destroy();
  runtime.ws.disconnect();
}


export function createCollabSessionRuntime(options: RuntimeOptions) {
  const {
    resolveApi, load, createTransport, createCollabWsSession, nowMs,
    getDocumentJson, getSharedMapId, onYjsDocument, onApplyEndedDocument,
    onAskPublishAfterEnd, setSeedFromArtifact, setCollabSession, setNoticeState,
    setReconnectFailures, setParticipants, setParticipantsState, clearPresenceMaps,
    refreshAwarenessUi, syncYjsHistoryFlags,
  } = options;
  let current: SessionRuntime | null = null;
  const orphans = new Map<string, UnattachedSession>();
  const leaves = new Map<string, Promise<ShareResult<void>>>();
  const releases = new Map<string, Promise<boolean>>();
  // 未接続セッションを終了しても、復旧時の除外件数は初回同期まで保持する。
  let pendingOmissions: number | undefined;
  let startingGeneration: number | null = null;
  let alive = true;
  let mapGeneration = 0;
  let attachGeneration = 0;
  // 同一 ID の接続待ちが残っている間は end / leave しない。
  const inflight = new Map<string, number>();
  // 別世代の開始処理が同じ ID を採用する可能性がある。最後の処理まで解放責任を引き継ぐ。
  const deferred = new Map<string, UnattachedSession>();

  function disconnect() {
    attachGeneration++;
    tearDownRuntime(current);
    current = null;
  }

  function applyUiReset(plan: PlanCollabUiResetResult) {
    if (plan.tearDownRuntime) disconnect();
    setCollabSession(plan.nextSession);
    if (plan.clearParticipantsAndPresence) {
      setParticipants([]);
      setParticipantsState(plan.participantsState);
      clearPresenceMaps();
    }
    if (plan.clearUndoFlags) {
      syncYjsHistoryFlags(null);
    }
  }

  async function releaseSession(target: UnattachedSession): Promise<boolean> {
    try {
      const result = target.role === "owner"
        ? await resolveApi().endSession(target.sessionId)
        : await resolveApi().leaveSession(target.sessionId);
      return result.ok || result.reason === "not-found";
    } catch {
      return false;
    }
  }

  /**
   * runtime がこの id を載せていないときだけサーバ行を閉じる。
   * 所有者はこの開始で作ったセッションを end する（leave では status が active のまま）。
   * 参加者は、この join が参加者行を新設したときだけ leave する。
   * 既に参加中の行は消さない（別タブの接続を残す）。
   * 成功終了の通知と onApplyEndedDocument は出さない。
   */
  async function closeUnattachedSession(target: UnattachedSession, notify: boolean): Promise<boolean> {
    const id = target.sessionId;
    if (current?.sessionId === id) {
      orphans.delete(id);
      return true;
    }
    if (inflight.has(id)) return true;
    if (target.role === "editor" && !target.releaseParticipation) return true;

    const releaseGeneration = mapGeneration;
    const pending = orphans.get(id) ?? target;
    orphans.set(id, pending);
    // マップを往復した場合も同一 ID の解放要求を共有する。
    const request = releases.get(id) ?? releaseSession(pending);
    releases.set(id, request);
    const released = await request;
    if (releases.get(id) === request) releases.delete(id);
    if (orphans.get(id) !== pending) return true;
    if (released) {
      orphans.delete(id);
      return true;
    }
    if (notify && alive && mapGeneration === releaseGeneration) {
      setCollabSession({ status: "error", error: "connection-error" });
      setNoticeState((prev) =>
        publishShareError(prev, collabOperationFailureMessage("session-left-open")),
      );
    }
    return false;
  }

  /** 同じマップの行が残っているあいだは、already-exists になる start / join をしない。 */
  async function releaseRememberedOrphan(currentMapId: string): Promise<boolean> {
    const generation = mapGeneration;
    for (const pending of [...orphans.values()]) {
      if (orphans.get(pending.sessionId) !== pending) continue;
      const sameMap = pending.localMapId === currentMapId;
      const released = await closeUnattachedSession(pending, sameMap);
      if (mapGeneration !== generation || !alive || (!released && sameMap)) return false;
    }
    return true;
  }

  async function attachWs(
    target: UnattachedSession,
    ticket: string,
    wsUrl: string,
    token?: string,
    omittedNodeCount?: number,
  ): Promise<boolean> {
    const { sessionId, role } = target;
    inflight.set(sessionId, (inflight.get(sessionId) ?? 0) + 1);
    const finish = async (attached: boolean, notify: boolean): Promise<boolean> => {
      const left = (inflight.get(sessionId) ?? 1) - 1;
      if (left <= 0) inflight.delete(sessionId);
      else inflight.set(sessionId, left);
      if (attached || current?.sessionId === sessionId) {
        deferred.delete(sessionId);
        orphans.delete(sessionId);
        return attached;
      }
      if (left > 0 || (startingGeneration !== null && startingGeneration > target.generation)) {
        if (role === "owner" || target.releaseParticipation) deferred.set(sessionId, target);
        return false;
      }
      const pending = deferred.get(sessionId);
      deferred.delete(sessionId);
      await closeUnattachedSession(pending ?? target, notify);
      return false;
    };
    if (!alive || mapGeneration !== target.generation) return finish(false, false);
    disconnect();
    const generation = attachGeneration;
    let reconnectingSince: number | null = null;
    // サーバーが再接続しても解消しない理由で閉じたときの理由（attachWs のたびに作り直すので接続ごとに消える）
    let terminalCloseReason: string | null = null;
    let previousWsState: CollabConnectionState = "closed";
    let createCollabDocumentSession: Awaited<
      ReturnType<typeof load>
    >["createCollabDocumentSession"];
    try {
      ({ createCollabDocumentSession } = await load());
    } catch {
      // 待ち中に世代が無効なら、idle へ戻した tearDown を error で上書きしない
      const notify = alive && generation === attachGeneration;
      if (notify) {
        setCollabSession({ status: "error", error: "connection-error" });
        setNoticeState((prev) =>
          publishShareError(prev, collabOperationFailureMessage("connection-error")),
        );
      }
      return finish(false, notify);
    }
    // 待ち中の unmount・再入・tearDown では session を作らない
    if (!alive || generation !== attachGeneration) return finish(false, false);

    const document = createCollabDocumentSession({
      send: (data) => {
        current?.ws.send(data);
      },
    });
    document.onRemoteOrUndoDocument((projected) => {
      onYjsDocument(projected);
      syncYjsHistoryFlags(document);
      refreshAwarenessUi(document);
    });

    const applyTransition = (state: Exclude<CollabConnectionState, "closed">) => {
      const plan = planCollabConnectionTransition({
        connection: state,
        sessionId,
        role,
        reconnectingSince,
        nowMs: nowMs(),
      });
      if (plan.enterActive) setReconnectFailures(0);
      reconnectingSince = plan.nextReconnectingSince;
      if (current) {
        current.reconnectingSince = plan.nextReconnectingSince;
        if (plan.enterActive) current.reconnectRejectedAtLimit = false;
      }
      if (plan.tearDownRuntime) {
        tearDownRuntime(current);
        current = null;
      }
      setCollabSession(plan.nextSession);
      if (plan.participantsLoading) {
        setParticipantsState("loading");
      } else if (plan.clearParticipantsAndPresence) {
        setParticipantsState("ready");
      }
      if (plan.clearParticipantsAndPresence) {
        setParticipants([]);
        clearPresenceMaps();
      }
      if (plan.clearUndoFlags) {
        syncYjsHistoryFlags(null);
      }
      if (plan.publishConnectionError) {
        const message = collabOperationFailureMessage(terminalCloseReason ?? "connection-error");
        setNoticeState((prev) => publishShareError(prev, message));
      }
      if (plan.enterActive) {
        const suffix = omissionMessage(omittedNodeCount);
        if (suffix) {
          setNoticeState((prev) => publishShareSuccess(prev, COLLAB_MESSAGES.startSuccess + suffix));
          pendingOmissions = undefined;
          omittedNodeCount = undefined;
        }
        // 初回の awareness は、active 中の部品の初回 request() に一本化している
        // 同期直後の投影（サーバー seed 反映）。手元と同じなら省く（投影は Undo 履歴と画面の状態を消す）
        const initial = document.readDocument({ initialProjection: true });
        if (initial && !isSameCollabDocument(getDocumentJson(), initial)) {
          onYjsDocument(initial);
        }
        refreshAwarenessUi(document);
        syncYjsHistoryFlags(document);
      }
    };
    // 準備完了の判定と初回のタイムアウトは runtime ごとに持つ

    const syncGate = createCollabSyncGate({
      role,
      onTimeout: () => {
        // 所有者のセッションはサーバーに残るので、次の開始の前に終了する
        if (role === "owner") orphans.set(sessionId, target);
        applyTransition("error");
      },
    });
    // 破棄した socket は後から error / close / message を通知しうる。今の runtime の接続以外は無視する
    const isStale = () => current?.ws !== ws;

    const applyConnection = (state: CollabConnectionState, closeCode?: number) => {
      if (isStale()) return;
      const previous = previousWsState;
      previousWsState = state;
      if (state === "closed") {
        syncGate.cancelTimeout();
        // intentional disconnect / tearDown 後の実 WS 非同期 close。
        // error（connection-error / dropped-grace）を idle で潰さない（functional setState）。
        setCollabSession((prev) => nextCollabSessionAfterClosed(prev));
        setParticipants([]);
        setParticipantsState("ready");
        clearPresenceMaps();
        syncYjsHistoryFlags(null);
        return;
      }
      if (state === "active") {
        // UI は connecting / reconnecting のまま。step2 の受け取りで active にする
        syncGate.begin();
        document.requestSync((data) => {
          ws.send(data);
        });
        return;
      }
      if (state === "error") syncGate.cancelTimeout();
      if (state === "reconnecting" && closeCode === COLLAB_CLOSE_TOO_MANY_CONNECTIONS && current) {
        current.reconnectRejectedAtLimit = true;
      }
      // error → close の順の通知でも、1 回の試行の失敗は 1 回と数える
      if (state === "reconnecting" && previous !== "reconnecting" && reconnectingSince !== null) {
        setReconnectFailures((count) => count + 1);
      }
      applyTransition(state);
    };

    const applySyncIfReady = () => {
      if (ws.getState() !== "active") return;
      if (syncGate.tryOpen(() => document.syncStatus())) applyTransition("active");
    };

    const ws = createCollabWsSession({
      wsUrl,
      ticket,
      transport: createTransport(),
      onStateChange: applyConnection,
      // setState("error") の直前に同期で呼ばれるので、applyConnection("error") の時点で理由が入っている
      onTerminalClose: (event) => {
        terminalCloseReason = knownTerminalCloseReason(event.reason);
      },
      onMessage: (data) => {
        if (isStale()) return;
        document.handleMessage(data, (out) => {
          ws.send(out);
        });
        // awareness 更新のたびに一覧・presence を更新
        refreshAwarenessUi(document);
        applySyncIfReady();
      },
    });
    // 組み立て中に無効化されたら、runtime に載せず破棄する
    if (!alive || generation !== attachGeneration) {
      document.destroy();
      return finish(false, false);
    }
    // current は status を active にするより先に代入する。詳細は useCollabAwarenessThrottle のコメント。
    setReconnectFailures(0);
    current = {
      sessionId, role, token, ws, document, nowMs,
      reconnectingSince: null, reconnectRejectedAtLimit: false,
    };
    setCollabSession({ status: "connecting" });
    setParticipants([]);
    setParticipantsState("loading");
    clearPresenceMaps();
    ws.connect();
    return finish(true, false);
  }

  async function start(request: StartRequest): Promise<ShareResult<{ sessionId: string }>> {
    if (startingGeneration === mapGeneration || !alive) return { ok: false, reason: "busy" };
    startingGeneration = mapGeneration;
    const { mapId } = request;
    const generation = mapGeneration;
    const token = "token" in request ? request.token : undefined;
    const recover = "recover" in request && request.recover;
    const failed = { ok: false, reason: "connection-error" } as const;
    try {
      if ("recover" in request) {
        if (!recover || !request.retry) pendingOmissions = undefined;
        setSeedFromArtifact(recover);
      }
      setCollabSession({ status: "connecting" });
      if (!("automatic" in request && request.automatic)) {
        if (!(await releaseRememberedOrphan(mapId))) return failed;
        if (generation !== mapGeneration || !alive) return failed;
        setNoticeState(clearShareNotice);
      }
      // join の応答までは ID が不明。旧世代の leave が新しい参加者行を消さないように待つ。
      while (releases.size || leaves.size) {
        await Promise.all([...releases.values(), ...leaves.values()]);
        if (generation !== mapGeneration || !alive) return failed;
      }
      const result = token !== undefined
        ? await resolveApi().joinSession({ token })
        : await resolveApi().startSession({
            localMapId: mapId,
            ...(recover ? { seedFromArtifact: true } : { documentJson: getDocumentJson() }),
            sharedMapId: getSharedMapId() ?? undefined,
          });
      if (!result.ok) {
        if (current) return { ok: false, reason: "busy" };
        if (alive && generation === mapGeneration) {
          setCollabSession({ status: "error", error: result.reason });
          publishFailure(result.reason, result.omittedNodeCount);
        }
        return result;
      }
      const { sessionId, ticket, wsUrl } = result.value;
      if (recover && generation === mapGeneration && result.value.omittedNodeCount) {
        pendingOmissions = result.value.omittedNodeCount;
      }
      const omitted = recover ? pendingOmissions : undefined;
      const attached = await attachWs({
        sessionId,
        generation,
        localMapId: mapId,
        role: token === undefined ? "owner" : "editor",
        releaseParticipation: "participantAdded" in result.value && result.value.participantAdded === true,
      }, ticket, wsUrl, token, omitted);
      if (!attached || !alive || generation !== mapGeneration) return failed;
      if (!omitted) {
        const message = token === undefined ? COLLAB_MESSAGES.startSuccess : COLLAB_MESSAGES.joinSuccess;
        setNoticeState((prev) => publishShareSuccess(prev, message));
      }
      return { ok: true, value: { sessionId } };
    } finally {
      if (startingGeneration === generation) {
        for (const [id, pending] of deferred) {
          if (inflight.has(id)) continue;
          deferred.delete(id);
          await closeUnattachedSession(pending, false);
          if (startingGeneration !== generation) break;
        }
        if (startingGeneration === generation) startingGeneration = null;
      }
    }
  }

  function publishFailure(reason: string, count?: number) {
    const message = omissionMessage(count, true) || collabOperationFailureMessage(reason);
    setNoticeState((prev) => publishShareError(prev, message));
  }

  function leaveSession(sessionId: string): Promise<ShareResult<void>> {
    const pending = leaves.get(sessionId);
    if (pending) return pending;
    const request = resolveApi().leaveSession(sessionId)
      .catch(() => ({ ok: false, reason: "connection-error" } as const))
      .finally(() => leaves.delete(sessionId));
    leaves.set(sessionId, request);
    return request;
  }

  async function finishSession(action: "leave" | "end", session: CollabSessionUi): Promise<ShareResult<void>> {
    const ending = action === "end";
    if (ending && (session.status !== "active" || session.role !== "owner")) {
      return { ok: false, reason: "busy" };
    }
    if (session.status !== "active" && session.status !== "reconnecting" && session.status !== "error") {
      return { ok: false, reason: "busy" };
    }
    const sessionId = session.status === "error" ? current?.sessionId : session.sessionId;
    const generation = attachGeneration;
    setNoticeState(clearShareNotice);
    let result: ShareResult<CollabSessionEndValue | void>;
    if (ending) {
      result = sessionId && current?.sessionId === sessionId
        ? await resolveApi().endSession(sessionId, current.document.encodeEndUpdate())
            .catch(() => ({ ok: false, reason: "export-failed" } as const))
        : { ok: false, reason: "export-failed" };
    } else {
      current?.document.flushPendingUpdates();
      result = sessionId
        ? await leaveSession(sessionId)
        : { ok: true, value: undefined };
      if (!result.ok && result.reason === "not-found") result = { ok: true, value: undefined };
    }
    if (!alive || generation !== attachGeneration) return { ok: false, reason: "busy" };
    if (!result.ok) {
      if (result.reason === "network-error") {
        const message = ending ? COLLAB_MESSAGES.endResultUnknown : COLLAB_MESSAGES.leaveResultUnknown;
        setNoticeState((prev) => publishShareError(prev, message));
      } else {
        publishFailure(result.reason, ending ? result.omittedNodeCount : undefined);
      }
      return result;
    }
    if (!ending) {
      pendingOmissions = undefined;
      setSeedFromArtifact(false);
    }
    if (result.value?.documentJson) onApplyEndedDocument?.(result.value.documentJson);
    applyUiReset(planCollabUiResetToIdle());
    const message = ending
      ? COLLAB_MESSAGES.endSuccess + omissionMessage(result.value?.omittedNodeCount)
      : COLLAB_MESSAGES.leaveSuccess;
    setNoticeState((prev) => publishShareSuccess(prev, message));
    if (ending && getSharedMapId() !== null) onAskPublishAfterEnd?.();
    return { ok: true, value: undefined };
  }

  return {
    start,
    finishSession,
    leaveSession,
    applyUiReset,
    getCurrent: () => current,
    isStarting: () => startingGeneration === mapGeneration,
    resetMap() {
      mapGeneration++;
      pendingOmissions = undefined;
      setSeedFromArtifact(false);
      applyUiReset(planCollabUiResetToIdle());
    },
    resume() {
      alive = true;
    },
    dispose() {
      alive = false;
      disconnect();
    },
  };
}
