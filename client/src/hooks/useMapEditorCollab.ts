"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collabOperationFailureMessage } from "@/domain/collab/collabOperationMessages";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import { collabReconnectDelayMs } from "@/domain/collab/collabRoomPolicy";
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
} from "@/domain/collab/collabConnectionTypes";
import {
  planCollabNoticeClear,
  shouldClearNonStatusNotice,
} from "@/domain/collab/planCollabNoticeClear";
import {
  planCollabUiResetDroppedGrace,
  planCollabUiResetToIdle,
} from "@/domain/collab/planCollabUiReset";
import {
  clearShareNotice,
  createEmptyShareNotice,
  publishShareError,
  type ShareNoticeState,
} from "@/domain/share/shareNotice";
import { type ShareResult } from "@/domain/share/shareResult";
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
  type CollabWsTransport,
} from "@/services/collab/collabWsSession";
import { createCollabSessionRuntime } from "@/services/collab/collabSessionRuntime";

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
    getStartGuard,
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
  const mapIdRef = useRef(mapId);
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

  /** 参加者一覧 + remote presence Maps を awareness から同期 */
  const refreshAwarenessUi = useCallback((document: CollabDocumentSession) => {
    setParticipants(document.readParticipants());
    setParticipantsState("ready");
    const localUserId = getAwarenessProfileRef.current?.()?.userId;
    const maps = document.readPresenceMaps(localUserId);
    setRemoteSelections(maps.remoteSelections);
    setRemoteViewports(maps.remoteViewports);
  }, [getAwarenessProfileRef]);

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
  }, [refreshAwarenessUi, getAwarenessProfileRef, getAwarenessSelectionRef]);

  const latest = useLatestRef({ options, resolveApi, createTransport, nowMs });
  // eslint-disable-next-line react-hooks/refs -- 初期化では関数を保持するだけ。ref は操作・通信時にのみ読む。
  const [controller] = useState(() => createCollabSessionRuntime({
    resolveApi: () => latest.current.resolveApi(),
    createTransport: () => latest.current.createTransport(),
    nowMs: () => latest.current.nowMs(),
    createCollabWsSession,
    load: () => collabDocumentSessionImporter.load(),
    getDocumentJson: () => latest.current.options.getDocumentJson(),
    getSharedMapId: () => latest.current.options.getSharedMapId(),
    onYjsDocument: (document) => latest.current.options.onYjsDocument?.(document),
    onApplyEndedDocument: (json) => latest.current.options.onApplyEndedDocument?.(json),
    onAskPublishAfterEnd: () => latest.current.options.onAskPublishAfterEnd?.(),
    setSeedFromArtifact,
    setCollabSession,
    setNoticeState,
    setReconnectFailures,
    setParticipants,
    setParticipantsState,
    clearPresenceMaps,
    refreshAwarenessUi,
    syncYjsHistoryFlags,
  }));
  const { applyUiReset, getCurrent } = controller;

  useEffect(() => {
    if (mapIdRef.current === mapId) return;
    mapIdRef.current = mapId;
    controller.resetMap();
    setNoticeState(createEmptyShareNotice());
  }, [mapId, controller]);

  useEffect(() => {
    controller.resume();
    return controller.dispose;
  }, [controller]);

  const startDisabledReason = (() => {
    const blocked = resolveCollabStartBlocked({
      ...getStartGuard(),
      shareSession,
      collabSession,
    });
    return blocked === null ? null : collabStartBlockedMessage(blocked);
  })();

  useEffect(() => {
    if (collabSession.status !== "reconnecting") return;
    const since = collabSession.since;
    const sessionId = collabSession.sessionId;
    const tick = () => {
      if (nowMs() - since < COLLAB_RECONNECT_GRACE_MS) return;
      // 脱落: D1 参加者行を消し枠を解放（再参加は edit join）
      void controller.leaveSession(sessionId);
      applyUiReset(planCollabUiResetDroppedGrace());
      setNoticeState((prev) =>
        publishShareError(prev, collabOperationFailureMessage("dropped-grace")),
      );
    };
    const id = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(id);
  }, [applyUiReset, collabSession, nowMs, controller]);

  // reconnecting 中は ticket 再発行 API で短命 ticket を取り直してから WS 再接続。
  // 依存はセッション id と失敗回数。connecting への遷移では再発行しない
  const reconnectingSessionId =
    collabSession.status === "reconnecting" ? collabSession.sessionId : null;
  useEffect(() => {
    if (reconnectingSessionId === null) return;
    const sessionId = reconnectingSessionId;
    const runtime = getCurrent();
    if (!runtime || runtime.sessionId !== sessionId) return;
    let cancelled = false;
    const isCurrent = () =>
      !cancelled && getCurrent() === runtime &&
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
  }, [getCurrent, applyUiReset, reconnectingSessionId, reconnectFailures, resolveApi]);

  const prevStatusRef = useRef(collabSession.status);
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

  // awareness の送信の間引き（寿命・ストア購読・選択の変化）は専用の hook が持つ
  const resolveAwarenessPublish = useCallback(() => {
    const document = getCurrent()?.document;
    if (!document) return null;
    return () => publishLocalAwareness(document);
  }, [getCurrent, publishLocalAwareness]);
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
      getCurrent()?.document.flushPendingUpdates();
      // 退出・終了では送らない（dispose のみ）。タブを閉じる直前だけ間引き待ちの awareness を送り切る
      flushAwareness();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [getCurrent, collabSession.status, flushAwareness]);

  const startOwner = useCallback(async (recover: boolean, retry: boolean) => {
    const blocked = resolveCollabStartBlocked({ ...getStartGuard(), shareSession, collabSession });
    if (blocked !== null) return { ok: false, reason: blocked } as const;
    return controller.start({ mapId, recover, retry });
  }, [getStartGuard, shareSession, collabSession, controller, mapId]);

  const onStartCollab = useCallback((recover = false) => startOwner(recover, false), [startOwner]);

  const onLeaveCollab = useCallback(
    () => controller.finishSession("leave", collabSession), [controller, collabSession],
  );
  const onEndCollab = useCallback(
    () => controller.finishSession("end", collabSession), [controller, collabSession],
  );

  const onRetryCollab = useCallback(async (): Promise<ShareResult<{ sessionId: string }>> => {
    if (!joinToken) {
      if (seedFromArtifact && !window.confirm(COLLAB_MESSAGES.confirmRecovery)) {
        return { ok: false, reason: "cancelled" };
      }
      return startOwner(seedFromArtifact, true);
    }
    return controller.start({ mapId, token: joinToken });
  }, [controller, mapId, joinToken, seedFromArtifact, startOwner]);

  const joinedTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!joinToken || shareSession === null) return;
    if (joinedTokenRef.current === joinToken) return;
    if (collabSession.status !== "idle" && collabSession.status !== "error") return;
    if (controller.isStarting()) return;
    joinedTokenRef.current = joinToken;
    void controller.start({ mapId, token: joinToken, automatic: true });
  }, [controller, collabSession.status, joinToken, mapId, shareSession]);

  const pushLocalDocumentJson = useCallback((documentJson: string): boolean => {
    const document = getCurrent()?.document;
    if (!document || collabSession.status !== "active") return false;
    const parsed = parseMapDocumentJson(documentJson);
    if (!parsed.ok) return false;
    const ok = document.pushLocalDocument(parsed.value);
    if (ok) syncYjsHistoryFlags(document);
    return ok;
  }, [getCurrent, collabSession.status, syncYjsHistoryFlags]);

  const yjsUndo = useCallback(() => {
    const document = getCurrent()?.document;
    if (!document || collabSession.status !== "active") return false;
    const ok = document.undo.undo();
    if (ok) syncYjsHistoryFlags(document);
    return ok;
  }, [getCurrent, collabSession.status, syncYjsHistoryFlags]);

  const yjsRedo = useCallback(() => {
    const document = getCurrent()?.document;
    if (!document || collabSession.status !== "active") return false;
    const ok = document.undo.redo();
    if (ok) syncYjsHistoryFlags(document);
    return ok;
  }, [getCurrent, collabSession.status, syncYjsHistoryFlags]);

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
