"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isSameCollabDocument } from "@/domain/collab/isSameCollabDocument";
import { collabOperationFailureMessage } from "@/domain/collab/collabOperationMessages";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import { collabReconnectDelayMs, knownTerminalCloseReason } from "@/domain/collab/collabRoomPolicy";
import type { ViewportFrameStore } from "@/components/map/viewportFrameStore";
import {
  collabStartBlockedMessage,
  resolveCollabStartBlocked,
  type CollabStartGuardInput,
} from "@/domain/collab/collabGuards";
import type {
  CollabParticipant,
  CollabParticipantsState,
  CollabSessionUi,
} from "@/domain/collab/collabSessionUi";
import {
  COLLAB_RECONNECT_GRACE_MS,
  type CollabConnectionState,
} from "@/domain/collab/collabConnectionTypes";
import {
  nextCollabSessionAfterClosed,
  planCollabConnectionTransition,
} from "@/domain/collab/planCollabConnectionTransition";
import {
  planCollabNoticeClear,
  shouldClearNonStatusNotice,
} from "@/domain/collab/planCollabNoticeClear";
import {
  planCollabUiResetDroppedGrace,
  planCollabUiResetToIdle,
  type PlanCollabUiResetResult,
} from "@/domain/collab/planCollabUiReset";
import {
  clearShareNotice,
  createEmptyShareNotice,
  publishShareError,
  publishShareSuccess,
  type ShareNoticeState,
} from "@/domain/share/shareNotice";
import { omissionMessage, type ShareResult } from "@/domain/share/shareResult";
import type { ShareSession } from "@/domain/share/shareSession";
import { parseMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
import type { MapDocumentV3 } from "@/types/mapDocument";
import { useCollabAwarenessThrottle } from "@/hooks/useCollabAwarenessThrottle";
import { useLatestRef } from "@/hooks/useLatestRef";
import {
  createCollabApiClient,
  type CollabApiClient,
} from "@/services/collab/collabApiClient";
import { createBrowserCollabWsTransport } from "@/services/collab/browserCollabWsTransport";
import {
  EMPTY_REMOTE_SELECTIONS,
  EMPTY_REMOTE_VIEWPORTS,
} from "@/domain/collab/collabRemotePresence";
import type {
  CollabDocumentSession,
  CollabLocalAwarenessInput,
} from "@/services/collab/collabDocumentSession";
import {
  createCollabWsSession,
  type CollabWsSession,
  type CollabWsTransport,
} from "@/services/collab/collabWsSession";
import { createCollabSyncGate } from "@/services/collab/collabSyncGate";

/**
 * 共同編集の重いセッション生成だけを遅延読み込みする。
 * モジュール自体は静的のまま。呼び出しはプロパティ経由（import 待ちをテストが止められる）。
 */
export const collabDocumentSessionImporter = {
  load: () => import("@/services/collab/collabDocumentSession"),
};

export type UseMapEditorCollabOptions = {
  mapId: string;
  shareSession: ShareSession;
  getDocumentJson: () => string;
  getSharedMapId: () => string | null;
  getStartGuard: () => Omit<CollabStartGuardInput, "shareSession" | "collabSession">;
  onApplyEndedDocument?: (documentJson: string) => void;
  onAskPublishAfterEnd?: () => void;
  /** Yjs 投影（リモート／Undo）。active 中の正本反映 */
  onYjsDocument?: (document: MapDocumentV3) => void;
  /** awareness 用の表示名（Google name）。欠落は null（email フォールバックなし） */
  getAwarenessProfile?: () => { userId: string; displayName: string } | null;
  /**
   * 選択・ビューポート中心。viewport 未準備なら null（{0,0} 捏造禁止・L-002）。
   * null の間は local awareness を publish しない。
   */
  getAwarenessSelection?: () => {
    selectedNodeIds: readonly number[];
    viewportCenter: { x: number; y: number };
  } | null;
  /** 選択 ID の変化で変えると awareness を再送する（間引きを通る）。ビューポートは含めない */
  awarenessRevision?: string | number;
  /** ビューポートのフレームの変化通知。通知のたびに awareness の送信を要求する（間引きを通る） */
  viewportFrameStore: Pick<ViewportFrameStore, "subscribe">;
  api?: CollabApiClient;
  createTransport?: () => CollabWsTransport;
  nowMs?: () => number;
  joinToken?: string | null;
};

export type UseMapEditorCollabResult = {
  seedFromArtifact: boolean;
  collabSession: CollabSessionUi;
  participants: readonly CollabParticipant[];
  participantsState: CollabParticipantsState;
  /** 他者選択。キーあり + [] = 明示未選択。空 Map = 誰もいない／未共有 */
  remoteSelections: ReadonlyMap<string, readonly number[]>;
  /** 他者ビューポート中心。キー無し = 未取得／非共有 */
  remoteViewports: ReadonlyMap<string, { x: number; y: number }>;
  notice: ShareNoticeState["notice"];
  noticeSequence: number;
  startDisabledReason: string | null;
  /** active 中は Yjs UndoManager。それ以外は false */
  canYjsUndo: boolean;
  canYjsRedo: boolean;
  yjsUndo: () => boolean;
  yjsRedo: () => boolean;
  /** active 中にローカル文書を Yjs へ押し込む */
  pushLocalDocumentJson: (documentJson: string) => boolean;
  onStartCollab: (seedFromArtifact?: boolean) => Promise<ShareResult<{ sessionId: string }>>;
  onLeaveCollab: () => Promise<ShareResult<void>>;
  onEndCollab: () => Promise<ShareResult<void>>;
  onRetryCollab: () => Promise<ShareResult<{ sessionId: string }>>;
  clearNotice: () => void;
};

type SessionRuntime = {
  token?: string;
  sessionId: string;
  role: "owner" | "editor";
  ws: CollabWsSession;
  document: CollabDocumentSession;
  nowMs: () => number;
  reconnectingSince: number | null;
};

/**
 * start/join が成功したが、runtime がまだその id を載せていないセッション。
 * releaseParticipation: 参加者は、この join が行を新設したときだけ leave する。
 */
type UnattachedSession = {
  sessionId: string;
  role: "owner" | "editor";
  localMapId: string;
  releaseParticipation: boolean;
};

function tearDownRuntime(runtime: SessionRuntime | null): void {
  if (!runtime) return;
  runtime.document.destroy();
  runtime.ws.disconnect();
}

/**
 * 所有者／参加者の共同編集セッション配線。
 * Y.Doc 正本・awareness 参加者・Yjs Undo・L-166 notice・2 分脱落。
 */
export function useMapEditorCollab(
  options: UseMapEditorCollabOptions,
): UseMapEditorCollabResult {
  const {
    mapId,
    shareSession,
    getDocumentJson,
    getSharedMapId,
    getStartGuard,
    onApplyEndedDocument,
    onAskPublishAfterEnd,
    onYjsDocument,
    getAwarenessProfile,
    getAwarenessSelection,
    awarenessRevision = 0,
    viewportFrameStore,
    joinToken = null,
  } = options;
  const nowMs = options.nowMs ?? Date.now;
  const injectedApi = options.api;
  const lazyApiRef = useRef<CollabApiClient | null>(null);
  const resolveApi = useCallback((): CollabApiClient => {
    if (injectedApi) return injectedApi;
    if (lazyApiRef.current) return lazyApiRef.current;
    const created = createCollabApiClient();
    lazyApiRef.current = created;
    return created;
  }, [injectedApi]);
  const createTransport = options.createTransport ?? createBrowserCollabWsTransport;

  // 未接続セッションを閉じると次回の成果物は復旧済みになる。初回同期まで件数を保持する。
  const pendingOmissions = useRef<number | undefined>(undefined);
  const [seedFromArtifact, setSeedFromArtifact] = useState(false);
  const [collabSession, setCollabSession] = useState<CollabSessionUi>({ status: "idle" });
  const [participants, setParticipants] = useState<readonly CollabParticipant[]>([]);
  const [participantsState, setParticipantsState] = useState<CollabParticipantsState>("ready");
  const [remoteSelections, setRemoteSelections] =
    useState<ReadonlyMap<string, readonly number[]>>(EMPTY_REMOTE_SELECTIONS);
  const [remoteViewports, setRemoteViewports] =
    useState<ReadonlyMap<string, { x: number; y: number }>>(EMPTY_REMOTE_VIEWPORTS);
  const [noticeState, setNoticeState] = useState<ShareNoticeState>(createEmptyShareNotice);
  const [canYjsUndo, setCanYjsUndo] = useState(false);
  const [canYjsRedo, setCanYjsRedo] = useState(false);
  /** 再接続の失敗回数。接続の試行ごとに 1 回だけ増やし、チケットを再発行する */
  const [reconnectFailures, setReconnectFailures] = useState(0);
  const runtimeRef = useRef<SessionRuntime | null>(null);
  /** runtime が採用していないサーバセッション。再開始の前に閉じる。 */
  const orphanRef = useRef<UnattachedSession | null>(null);
  /** start/join/retry の実行中。orphan の end/leave 完了前の二度押しを拒む。 */
  const startInFlightRef = useRef(false);
  /** 同じ id の attach が残っている数。後続の接続を先に end / leave しない。 */
  const inflightBySessionRef = useRef(new Map<string, number>());
  /** attach の世代。unmount・再入・tearDown で進めて、待ち中の session を載せない。 */
  const attachGenerationRef = useRef(0);
  /** Strict Mode の再マウントで effect が true に戻す。 */
  const aliveRef = useRef(true);
  const mapIdRef = useRef(mapId);
  const onYjsDocumentRef = useLatestRef(onYjsDocument);
  const getDocumentJsonRef = useLatestRef(getDocumentJson);
  const getAwarenessProfileRef = useLatestRef(getAwarenessProfile);
  const getAwarenessSelectionRef = useLatestRef(getAwarenessSelection);

  const clearNotice = useCallback(() => {
    setNoticeState((prev) => clearShareNotice(prev));
  }, []);

  const syncYjsHistoryFlags = useCallback((document: CollabDocumentSession | null) => {
    if (!document) {
      setCanYjsUndo(false);
      setCanYjsRedo(false);
      return;
    }
    setCanYjsUndo(document.undo.canUndo());
    setCanYjsRedo(document.undo.canRedo());
  }, []);

  const clearPresenceMaps = useCallback(() => {
    setRemoteSelections(EMPTY_REMOTE_SELECTIONS);
    setRemoteViewports(EMPTY_REMOTE_VIEWPORTS);
  }, []);

  /** UI リセット計画を適用（tearDown と setState のみ） */
  const applyUiReset = useCallback(
    (plan: PlanCollabUiResetResult) => {
      if (plan.tearDownRuntime) {
        // import 待ちの attach を無効化してから実行時を捨てる
        attachGenerationRef.current += 1;
        tearDownRuntime(runtimeRef.current);
        runtimeRef.current = null;
      }
      setCollabSession(plan.nextSession);
      if (plan.clearParticipantsAndPresence) {
        setParticipants([]);
        setParticipantsState(plan.participantsState);
        clearPresenceMaps();
      }
      if (plan.clearUndoFlags) {
        syncYjsHistoryFlags(null);
      }
    },
    [clearPresenceMaps, syncYjsHistoryFlags],
  );

  /** 参加者一覧 + remote presence Maps を awareness から同期 */
  const refreshAwarenessUi = useCallback((document: CollabDocumentSession) => {
    setParticipants(document.readParticipants());
    setParticipantsState("ready");
    const localUserId = getAwarenessProfileRef.current?.()?.userId;
    const maps = document.readPresenceMaps(localUserId);
    setRemoteSelections(maps.remoteSelections);
    setRemoteViewports(maps.remoteViewports);
  }, []);

  const publishLocalAwareness = useCallback((document: CollabDocumentSession) => {
    const profile = getAwarenessProfileRef.current?.() ?? null;
    if (!profile) return;
    // viewport 未準備・欠落は {0,0} に倒さず publish しない（L-002）
    const selection = getAwarenessSelectionRef.current?.() ?? null;
    if (selection === null) return;
    const input: CollabLocalAwarenessInput = {
      userId: profile.userId,
      displayName: profile.displayName,
      selectedNodeIds: selection.selectedNodeIds,
      viewportCenter: selection.viewportCenter,
    };
    document.setLocalAwareness(input);
    refreshAwarenessUi(document);
  }, [refreshAwarenessUi]);

  useEffect(() => {
    if (mapIdRef.current === mapId) return;
    mapIdRef.current = mapId;
    pendingOmissions.current = undefined;
    setSeedFromArtifact(false);
    applyUiReset(planCollabUiResetToIdle());
    setNoticeState(createEmptyShareNotice());
  }, [mapId, applyUiReset]);

  // アンマウントで WS / Y.Doc を解放（リーク防止）。import 待ちもここで打ち切る。
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      attachGenerationRef.current += 1;
      tearDownRuntime(runtimeRef.current);
      runtimeRef.current = null;
    };
  }, []);

  const startDisabledReason = (() => {
    const blocked = resolveCollabStartBlocked({
      ...getStartGuard(),
      shareSession,
      collabSession,
    });
    return blocked === null ? null : collabStartBlockedMessage(blocked);
  })();

  /**
   * runtime がこの id を載せていないときだけサーバ行を閉じる。
   * 所有者はこの開始で作ったセッションを end する（leave では status が active のまま）。
   * 参加者は、この join が参加者行を新設したときだけ leave する。
   * 既に参加中の行は消さない（別タブの接続を残す）。
   * 成功終了の通知と onApplyEndedDocument は出さない。
   */
  const closeUnattachedSession = useCallback(
    async (target: UnattachedSession, notify: boolean): Promise<boolean> => {
      if (runtimeRef.current?.sessionId === target.sessionId) {
        if (orphanRef.current?.sessionId === target.sessionId) orphanRef.current = null;
        return true;
      }
      if ((inflightBySessionRef.current.get(target.sessionId) ?? 0) > 0) return true;
      if (target.role === "editor" && !target.releaseParticipation) {
        if (orphanRef.current?.sessionId === target.sessionId) orphanRef.current = null;
        return true;
      }
      orphanRef.current = target;
      let released = false;
      try {
        const result = target.role === "owner"
          ? await resolveApi().endSession(target.sessionId)
          : await resolveApi().leaveSession(target.sessionId);
        released = result.ok || (!result.ok && result.reason === "not-found");
      } catch {
        released = false;
      }
      if (released) {
        if (orphanRef.current?.sessionId === target.sessionId) orphanRef.current = null;
        return true;
      }
      if (notify && aliveRef.current && mapIdRef.current === target.localMapId) {
        setCollabSession({ status: "error", error: "connection-error" });
        setNoticeState((prev) =>
          publishShareError(prev, collabOperationFailureMessage("session-left-open")),
        );
      }
      return false;
    },
    [resolveApi],
  );

  /** 同じマップの行が残っているあいだは、already-exists になる start / join をしない。 */
  const releaseRememberedOrphan = useCallback(
    async (currentMapId: string): Promise<boolean> => {
      const pending = orphanRef.current;
      if (!pending) return true;
      const released = await closeUnattachedSession(pending, pending.localMapId === currentMapId);
      if (released) return true;
      return pending.localMapId !== currentMapId;
    },
    [closeUnattachedSession],
  );

  const attachWs = useCallback(
    async (
      sessionId: string,
      ticket: string,
      wsUrl: string,
      role: "owner" | "editor",
      localMapId: string,
      releaseParticipation: boolean,
      token?: string,
      omittedNodeCount?: number,
    ): Promise<boolean> => {
      const inflight = inflightBySessionRef.current;
      inflight.set(sessionId, (inflight.get(sessionId) ?? 0) + 1);
      const target: UnattachedSession = { sessionId, role, localMapId, releaseParticipation };
      const finish = async (attached: boolean, notify: boolean): Promise<boolean> => {
        const left = (inflight.get(sessionId) ?? 1) - 1;
        if (left <= 0) inflight.delete(sessionId);
        else inflight.set(sessionId, left);
        if (attached) {
          if (orphanRef.current?.sessionId === sessionId) orphanRef.current = null;
          return true;
        }
        await closeUnattachedSession(target, notify);
        return false;
      };

      if (!aliveRef.current) return finish(false, false);
      const generation = ++attachGenerationRef.current;
      tearDownRuntime(runtimeRef.current);
      runtimeRef.current = null;
      let reconnectingSince: number | null = null;
      // サーバーが再接続しても解消しない理由で閉じたときの理由（attachWs のたびに作り直すので接続ごとに消える）
      let terminalCloseReason: string | null = null;
      let previousWsState: CollabConnectionState = "closed";

      let createCollabDocumentSession: Awaited<
        ReturnType<typeof collabDocumentSessionImporter.load>
      >["createCollabDocumentSession"];
      try {
        ({ createCollabDocumentSession } = await collabDocumentSessionImporter.load());
      } catch {
        // 待ち中に世代が無効なら、idle へ戻した tearDown を error で上書きしない
        const notify = aliveRef.current && generation === attachGenerationRef.current;
        if (notify) {
          setCollabSession({ status: "error", error: "connection-error" });
          setNoticeState((prev) =>
            publishShareError(prev, collabOperationFailureMessage("connection-error")),
          );
        }
        return finish(false, notify);
      }
      // 待ち中の unmount・再入・tearDown では session を作らない
      if (!aliveRef.current || generation !== attachGenerationRef.current) return finish(false, false);

      const document = createCollabDocumentSession({
        send: (data) => {
          runtimeRef.current?.ws.send(data);
        },
      });
      document.onRemoteOrUndoDocument((projected) => {
        onYjsDocumentRef.current?.(projected);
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
        if (runtimeRef.current) {
          runtimeRef.current.reconnectingSince = plan.nextReconnectingSince;
        }
        if (plan.tearDownRuntime) {
          tearDownRuntime(runtimeRef.current);
          runtimeRef.current = null;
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
            pendingOmissions.current = undefined;
            omittedNodeCount = undefined;
          }
          // 初回の awareness は、active 中の部品の初回 request() に一本化している
          // 同期直後の投影（サーバー seed 反映）。手元と同じなら省く（投影は Undo 履歴と画面の状態を消す）
          const initial = document.readDocument({ initialProjection: true });
          if (initial && !isSameCollabDocument(getDocumentJsonRef.current(), initial)) {
            onYjsDocumentRef.current?.(initial);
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
          if (role === "owner") orphanRef.current = target;
          applyTransition("error");
        },
      });

      // 破棄した socket は後から error / close / message を通知しうる。今の runtime の接続以外は無視する
      const isStale = () => runtimeRef.current?.ws !== ws;

      const applyConnection = (state: CollabConnectionState) => {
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
      if (!aliveRef.current || generation !== attachGenerationRef.current) {
        document.destroy();
        return finish(false, false);
      }
      // runtimeRef.current は status を active にするより先に代入する。詳細は useCollabAwarenessThrottle のコメント。
      setReconnectFailures(0);
      runtimeRef.current = { sessionId, role, token, ws, document, nowMs, reconnectingSince: null };
      setCollabSession({ status: "connecting" });
      setParticipants([]);
      setParticipantsState("loading");
      clearPresenceMaps();
      ws.connect();
      return finish(true, false);
    },
    [
      clearPresenceMaps,
      closeUnattachedSession,
      createTransport,
      nowMs,
      publishLocalAwareness,
      refreshAwarenessUi,
      syncYjsHistoryFlags,
    ],
  );

  useEffect(() => {
    if (collabSession.status !== "reconnecting") return;
    const since = collabSession.since;
    const sessionId = collabSession.sessionId;
    const tick = () => {
      if (nowMs() - since < COLLAB_RECONNECT_GRACE_MS) return;
      // 脱落: D1 参加者行を消し枠を解放（再参加は edit join）
      void resolveApi().leaveSession(sessionId);
      applyUiReset(planCollabUiResetDroppedGrace());
      setNoticeState((prev) =>
        publishShareError(prev, collabOperationFailureMessage("dropped-grace")),
      );
    };
    const id = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(id);
  }, [applyUiReset, collabSession, nowMs, resolveApi]);

  // reconnecting 中は ticket 再発行 API で短命 ticket を取り直してから WS 再接続。
  // 依存はセッション id と失敗回数。connecting への遷移では再発行しない
  const reconnectingSessionId =
    collabSession.status === "reconnecting" ? collabSession.sessionId : null;
  useEffect(() => {
    if (reconnectingSessionId === null) return;
    const sessionId = reconnectingSessionId;
    const runtime = runtimeRef.current;
    if (!runtime || runtime.sessionId !== sessionId) return;
    let cancelled = false;
    const isCurrent = () =>
      !cancelled && runtimeRef.current === runtime &&
      runtime.ws.getState() === "reconnecting";
    const withinGrace = () =>
      runtime.reconnectingSince !== null &&
      runtime.nowMs() - runtime.reconnectingSince < COLLAB_RECONNECT_GRACE_MS;

    const attempt = async () => {
      // オフラインでは fetch が例外になる。失敗と同じく再試行する
      if (!isCurrent() || !withinGrace()) return;
      const api = resolveApi();
      const result = await (runtime.token === undefined
        ? api.reissueTicket(sessionId)
        : api.reissueTicket(sessionId, runtime.token))
        .catch(() => ({ ok: false, reason: "connection-error" } as const));
      if (!isCurrent()) return;
      if (!result.ok && result.reason === "not-found") {
        // 失効した接続だけを終了する。参加者行は同一利用者の別タブと共有している。
        applyUiReset({
          ...planCollabUiResetToIdle(),
          nextSession: { status: "error", error: "connection-error" },
        });
        setNoticeState((prev) =>
          publishShareError(prev, collabOperationFailureMessage("not-found")),
        );
        return;
      }
      if (!withinGrace()) return;
      if (!result.ok) {
        setReconnectFailures((count) => count + 1);
        return;
      }
      runtime.ws.connect(result.value.ticket);
    };

    const delay = collabReconnectDelayMs(reconnectFailures, Math.random());
    const retryTimer = delay ? window.setTimeout(attempt, delay) : undefined;
    if (!delay) void attempt();
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [applyUiReset, reconnectingSessionId, reconnectFailures, resolveApi]);

  const prevStatusRef = useRef(collabSession.status);
  /* eslint-disable react-hooks/set-state-in-effect -- セッション状態変化での通知クリア（L-166） */
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = collabSession.status;
    const plan = planCollabNoticeClear({
      previousStatus: prev,
      nextStatus: collabSession.status,
    });
    if (plan.action === "noop") return;
    if (plan.action === "clear") {
      setNoticeState((n) => clearShareNotice(n));
      return;
    }
    setNoticeState((n) => {
      if (!shouldClearNonStatusNotice(n.notice)) return n;
      return clearShareNotice(n);
    });
  }, [collabSession.status]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // awareness の送信の間引き（寿命・ストア購読・選択の変化）は専用の hook が持つ
  const resolveAwarenessPublish = useCallback(() => {
    const document = runtimeRef.current?.document;
    if (!document) return null;
    return () => publishLocalAwareness(document);
  }, [publishLocalAwareness]);
  const { flush: flushAwareness } = useCollabAwarenessThrottle({
    active: collabSession.status === "active",
    resolvePublish: resolveAwarenessPublish,
    awarenessRevision,
    viewportFrameStore,
  });

  // タブを閉じる直前に、束ねて待たせている update を送り切る
  useEffect(() => {
    if (collabSession.status === "idle") return;
    const onPageHide = () => {
      runtimeRef.current?.document.flushPendingUpdates();
      // 退出・終了では送らない（dispose のみ）。タブを閉じる直前だけ間引き待ちの awareness を送り切る
      flushAwareness();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [collabSession.status, flushAwareness]);

  const publishStartFailure = useCallback((reason: string, count?: number) => {
    // 先の接続が runtime に載っているとき、後発の already-exists で表示を潰さない
    if (runtimeRef.current) return;
    setCollabSession({ status: "error", error: reason });
    setNoticeState((prev) =>
      publishShareError(prev, omissionMessage(count, true) || collabOperationFailureMessage(reason)),
    );
  }, []);

  const startOwner = useCallback(async (recover: boolean, retry: boolean): Promise<ShareResult<{ sessionId: string }>> => {
    const blocked = resolveCollabStartBlocked({
      ...getStartGuard(),
      shareSession,
      collabSession,
    });
    if (blocked !== null) {
      return { ok: false, reason: blocked };
    }
    if (startInFlightRef.current) {
      return { ok: false, reason: "busy" };
    }
    if (!recover || !retry) pendingOmissions.current = undefined;
    setSeedFromArtifact(recover);
    startInFlightRef.current = true;
    setCollabSession({ status: "connecting" });
    try {
      const canStart = await releaseRememberedOrphan(mapId);
      if (!canStart) {
        return { ok: false, reason: "connection-error" };
      }
      setNoticeState((prev) => clearShareNotice(prev));
      const result = await resolveApi().startSession({
        localMapId: mapId,
        ...(recover ? { seedFromArtifact: true } : { documentJson: getDocumentJson() }),
        sharedMapId: getSharedMapId() ?? undefined,
      });
      if (!result.ok) {
        if (runtimeRef.current) return { ok: false, reason: "busy" };
        publishStartFailure(result.reason, result.omittedNodeCount);
        return result;
      }
      if (recover && mapIdRef.current === mapId && result.value.omittedNodeCount) {
        pendingOmissions.current = result.value.omittedNodeCount;
      }
      const omittedNodeCount = recover && mapIdRef.current === mapId ? pendingOmissions.current : undefined;
      const attached = await attachWs(
        result.value.sessionId,
        result.value.ticket,
        result.value.wsUrl,
        "owner",
        mapId,
        true,
        undefined,
        omittedNodeCount,
      );
      if (!attached) {
        return { ok: false, reason: "connection-error" };
      }
      if (!omittedNodeCount) {
        setNoticeState((prev) => publishShareSuccess(prev, COLLAB_MESSAGES.startSuccess));
      }
      return { ok: true, value: { sessionId: result.value.sessionId } };
    } finally {
      startInFlightRef.current = false;
    }
  }, [
    attachWs,
    collabSession,
    getDocumentJson,
    getSharedMapId,
    getStartGuard,
    mapId,
    publishStartFailure,
    releaseRememberedOrphan,
    resolveApi,
    shareSession,
  ]);

  const onStartCollab = useCallback((recover = false) => startOwner(recover, false), [startOwner]);

  const onLeaveCollab = useCallback(async (): Promise<ShareResult<void>> => {
    if (
      collabSession.status !== "active" &&
      collabSession.status !== "reconnecting" &&
      collabSession.status !== "error"
    ) {
      return { ok: false, reason: "busy" };
    }
    const sessionId =
      collabSession.status === "active" || collabSession.status === "reconnecting"
        ? collabSession.sessionId
        : runtimeRef.current?.sessionId;
    setNoticeState((prev) => clearShareNotice(prev));
    // 送信待ちの編集を Worker の最終文書に入れるため、API より先に送る。
    runtimeRef.current?.document.flushPendingUpdates();
    if (sessionId) {
      const leaveResult = await resolveApi()
        .leaveSession(sessionId)
        .catch(() => ({ ok: false, reason: "connection-error" } as const));
      if (!leaveResult.ok && leaveResult.reason !== "not-found") {
        setNoticeState((prev) =>
          publishShareError(prev, collabOperationFailureMessage(leaveResult.reason)),
        );
        return leaveResult;
      }
    }
    pendingOmissions.current = undefined;
    setSeedFromArtifact(false);
    applyUiReset(planCollabUiResetToIdle());
    setNoticeState((prev) => publishShareSuccess(prev, COLLAB_MESSAGES.leaveSuccess));
    return { ok: true, value: undefined };
  }, [applyUiReset, collabSession, resolveApi]);

  const onEndCollab = useCallback(async (): Promise<ShareResult<void>> => {
    if (collabSession.status !== "active" || collabSession.role !== "owner") {
      return { ok: false, reason: "busy" };
    }
    const sessionId = collabSession.sessionId;
    const runtime = runtimeRef.current;
    setNoticeState((prev) => clearShareNotice(prev));
    // WebSocket の到着順に依存せず、終了操作時点の編集を成果物へ含める。
    const result = runtime?.sessionId === sessionId
      ? await resolveApi()
          .endSession(sessionId, runtime.document.encodeEndUpdate())
          .catch(() => ({ ok: false, reason: "export-failed" } as const))
      : { ok: false, reason: "export-failed" } as const;
    if (!result.ok) {
      setNoticeState((prev) =>
        publishShareError(prev, omissionMessage("omittedNodeCount" in result ? result.omittedNodeCount : undefined, true) || collabOperationFailureMessage(result.reason)),
      );
      return result;
    }
    if (result.value.documentJson.length > 0) {
      onApplyEndedDocument?.(result.value.documentJson);
    }
    applyUiReset(planCollabUiResetToIdle());
    setNoticeState((prev) => publishShareSuccess(prev, COLLAB_MESSAGES.endSuccess + omissionMessage(result.value.omittedNodeCount)));
    if (getSharedMapId() !== null) {
      onAskPublishAfterEnd?.();
    }
    return { ok: true, value: undefined };
  }, [
    applyUiReset,
    collabSession,
    getSharedMapId,
    onApplyEndedDocument,
    onAskPublishAfterEnd,
    resolveApi,
  ]);

  const onRetryCollab = useCallback(async (): Promise<ShareResult<{ sessionId: string }>> => {
    if (!joinToken) {
      if (seedFromArtifact && !window.confirm(COLLAB_MESSAGES.confirmRecovery)) {
        return { ok: false, reason: "cancelled" };
      }
      return startOwner(seedFromArtifact, true);
    }
    if (startInFlightRef.current) {
      return { ok: false, reason: "busy" };
    }
    startInFlightRef.current = true;
    setCollabSession({ status: "connecting" });
    try {
      const canJoin = await releaseRememberedOrphan(mapId);
      if (!canJoin) {
        return { ok: false, reason: "connection-error" };
      }
      setNoticeState((prev) => clearShareNotice(prev));
      const result = await resolveApi().joinSession({ token: joinToken });
      if (!result.ok) {
        if (runtimeRef.current) return { ok: false, reason: "busy" };
        publishStartFailure(result.reason);
        return result;
      }
      const attached = await attachWs(
        result.value.sessionId,
        result.value.ticket,
        result.value.wsUrl,
        "editor",
        mapId,
        result.value.participantAdded === true,
        joinToken,
      );
      if (!attached) {
        return { ok: false, reason: "connection-error" };
      }
      setNoticeState((prev) => publishShareSuccess(prev, COLLAB_MESSAGES.joinSuccess));
      return { ok: true, value: { sessionId: result.value.sessionId } };
    } finally {
      startInFlightRef.current = false;
    }
  }, [attachWs, joinToken, mapId, startOwner, publishStartFailure, releaseRememberedOrphan, resolveApi, seedFromArtifact]);

  const joinedTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!joinToken || shareSession === null) return;
    if (joinedTokenRef.current === joinToken) return;
    if (collabSession.status !== "idle" && collabSession.status !== "error") return;
    if (startInFlightRef.current) return;
    joinedTokenRef.current = joinToken;
    startInFlightRef.current = true;
    void (async () => {
      try {
        setCollabSession({ status: "connecting" });
        const result = await resolveApi().joinSession({ token: joinToken });
        if (!result.ok) {
          if (!runtimeRef.current) publishStartFailure(result.reason);
          return;
        }
        const attached = await attachWs(
          result.value.sessionId,
          result.value.ticket,
          result.value.wsUrl,
          "editor",
          mapId,
          result.value.participantAdded === true,
          joinToken,
        );
        if (!attached) return;
        setNoticeState((prev) => publishShareSuccess(prev, COLLAB_MESSAGES.joinSuccess));
      } finally {
        startInFlightRef.current = false;
      }
    })();
  }, [attachWs, collabSession.status, joinToken, mapId, publishStartFailure, resolveApi, shareSession]);

  const pushLocalDocumentJson = useCallback((documentJson: string): boolean => {
    const document = runtimeRef.current?.document;
    if (!document || collabSession.status !== "active") return false;
    const parsed = parseMapDocumentJson(documentJson);
    if (!parsed.ok) return false;
    const ok = document.pushLocalDocument(parsed.value);
    if (ok) syncYjsHistoryFlags(document);
    return ok;
  }, [collabSession.status, syncYjsHistoryFlags]);

  const yjsUndo = useCallback(() => {
    const document = runtimeRef.current?.document;
    if (!document || collabSession.status !== "active") return false;
    const ok = document.undo.undo();
    if (ok) syncYjsHistoryFlags(document);
    return ok;
  }, [collabSession.status, syncYjsHistoryFlags]);

  const yjsRedo = useCallback(() => {
    const document = runtimeRef.current?.document;
    if (!document || collabSession.status !== "active") return false;
    const ok = document.undo.redo();
    if (ok) syncYjsHistoryFlags(document);
    return ok;
  }, [collabSession.status, syncYjsHistoryFlags]);

  return {
    seedFromArtifact: seedFromArtifact && !joinToken,
    collabSession,
    participants,
    participantsState,
    remoteSelections,
    remoteViewports,
    notice: noticeState.notice,
    noticeSequence: noticeState.sequence,
    startDisabledReason,
    canYjsUndo,
    canYjsRedo,
    yjsUndo,
    yjsRedo,
    pushLocalDocumentJson,
    onStartCollab,
    onLeaveCollab,
    onEndCollab,
    onRetryCollab,
    clearNotice,
  };
}
