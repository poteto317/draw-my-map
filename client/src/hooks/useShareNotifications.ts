"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type {
  ShareNotificationView,
  ShareNotificationsListState,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import {
  applyReadToNotifications,
  isShareNotificationsListValue,
  isShareNotificationsReadValue,
} from "@/domain/share/shareNotificationListState";
import {
  shareNotificationListFailureMessage,
  SHARE_NOTIFICATION_MESSAGES,
} from "@/domain/share/shareNotificationMessages";
import {
  clearShareNotice,
  createEmptyShareNotice,
  publishShareError,
  type ShareNoticeState,
} from "@/domain/share/shareNotice";
import type { ShareResult } from "@/domain/share/shareResult";
import {
  createShareNotificationsApiClient,
  type ShareNotificationsApiClient,
} from "@/services/share/shareNotificationsApiClient";
import type { OperationNotice } from "@/types/operationNotice";

export type UseShareNotificationsOptions = {
  /** 世代のキー（閲覧: token と投稿者、所有者: mapId・sharedMapId・userId）。変わると一覧・通知を捨てる */
  generationKey: string;
  /** null の間は取得もしない（一覧は idle） */
  scope: ShareCommentsScope | null;
  /** false の間は取得しない。パネル／ダイアログを開いたとき true にする想定 */
  enabled: boolean;
  api?: ShareNotificationsApiClient;
};

export type ShareNotificationsController = {
  listState: ShareNotificationsListState;
  notifications: readonly ShareNotificationView[];
  unreadCount: number;
  reload: () => Promise<void>;
  markRead: (ids: readonly string[]) => Promise<ShareResult<ShareNotificationsReadValue>>;
  markAllRead: () => Promise<ShareResult<ShareNotificationsReadValue>>;
  notice: OperationNotice | null;
  noticeSequence: number;
};

type ListSnapshot = {
  readonly key: string;
  readonly listState: ShareNotificationsListState;
  readonly notifications: readonly ShareNotificationView[];
  readonly unreadCount: number;
};

/**
 * 通知一覧の取得と既読（I/O・状態）。形チェックと既読マージは domain の純関数へ委譲。
 * 世代（generationKey）と一覧の要求番号の両方で古い応答を捨てる（L-037 / L-040）。
 * ok のときだけ一覧・未読を差し替える（L-001）。成否は ShareNoticeState、インボックス行は載せない（L-166）。
 */
export function useShareNotifications({
  generationKey,
  scope,
  enabled,
  api,
}: UseShareNotificationsOptions): ShareNotificationsController {
  const defaultClientRef = useRef<ShareNotificationsApiClient | null>(null);
  const resolveClient = useCallback((): ShareNotificationsApiClient => {
    if (api !== undefined) return api;
    if (defaultClientRef.current === null) {
      defaultClientRef.current = createShareNotificationsApiClient();
    }
    return defaultClientRef.current;
  }, [api]);

  const [snapshot, setSnapshot] = useState<ListSnapshot>(() => ({
    key: generationKey,
    listState: "idle",
    notifications: [],
    unreadCount: 0,
  }));
  const [noticeState, setNoticeState] = useState<ShareNoticeState>(createEmptyShareNotice);

  if (snapshot.key !== generationKey) {
    setSnapshot({
      key: generationKey,
      listState: "idle",
      notifications: [],
      unreadCount: 0,
    });
    setNoticeState(clearShareNotice);
  }

  const generationRef = useRef(0);
  const listRequestSeqRef = useRef(0);
  /** 書込み中の世代番号（null = 無し）。前の主体の書込みで新しい主体を拒否しない */
  const writeInFlightGenerationRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    generationRef.current += 1;
    listRequestSeqRef.current += 1;
  }, [generationKey]);

  const canFetch = scope !== null && enabled;

  /**
   * 一覧を取りに行き、適用する内容を返す。開始時の世代と要求番号が今と違えば null（捨てる）。
   * 失敗時は list を差し替えないため、呼び出し側が notice だけ更新する。
   */
  const fetchList = useCallback(
    async (
      target: ShareCommentsScope,
    ): Promise<
      | { kind: "apply"; listState: "ready"; value: ShareNotificationsListValue }
      | { kind: "fail"; reason: string }
      | null
    > => {
      const generation = generationRef.current;
      listRequestSeqRef.current += 1;
      const requestSeq = listRequestSeqRef.current;
      setNoticeState(clearShareNotice);
      const result = await resolveClient().list(target);
      if (generation !== generationRef.current || requestSeq !== listRequestSeqRef.current) {
        return null;
      }
      if (result.ok && isShareNotificationsListValue(result.value)) {
        return { kind: "apply", listState: "ready", value: result.value };
      }
      const reason = result.ok ? "invalid-response" : result.reason;
      return { kind: "fail", reason };
    },
    [resolveClient],
  );

  useEffect(() => {
    if (!canFetch || scope === null) return;
    void (async () => {
      const next = await fetchList(scope);
      if (next === null) return;
      if (next.kind === "apply") {
        setSnapshot((prev) => ({
          ...prev,
          listState: "ready",
          notifications: next.value.notifications,
          unreadCount: next.value.unreadCount,
        }));
        return;
      }
      setSnapshot((prev) =>
        prev.listState === "ready"
          ? prev
          : { ...prev, listState: "error", notifications: [], unreadCount: 0 },
      );
      setNoticeState((prev) =>
        publishShareError(prev, shareNotificationListFailureMessage(next.reason)),
      );
    })();
  }, [scope, generationKey, enabled, canFetch, fetchList]);

  // 手動再読み込み・書込み成功直後は enabled に依らず取り直す（バッジ用。パネル閉じ中でも可）
  const reload = useCallback(async (): Promise<void> => {
    if (scope === null) return;
    setSnapshot((prev) =>
      prev.listState === "ready" ? prev : { ...prev, listState: "loading", notifications: [], unreadCount: 0 },
    );
    const next = await fetchList(scope);
    if (next === null) return;
    if (next.kind === "apply") {
      setSnapshot((prev) => ({
        ...prev,
        listState: "ready",
        notifications: next.value.notifications,
        unreadCount: next.value.unreadCount,
      }));
      return;
    }
    setSnapshot((prev) =>
      prev.listState === "ready"
        ? prev
        : { ...prev, listState: "error", notifications: [], unreadCount: 0 },
    );
    setNoticeState((prev) =>
      publishShareError(prev, shareNotificationListFailureMessage(next.reason)),
    );
  }, [scope, fetchList]);

  const runMarkRead = useCallback(
    async (
      input: { ids?: readonly string[] },
    ): Promise<ShareResult<ShareNotificationsReadValue>> => {
      // 送信前の拒否では前の通知を消さない
      if (scope === null) return { ok: false, reason: "not-found" };
      const generation = generationRef.current;
      if (writeInFlightGenerationRef.current === generation) return { ok: false, reason: "busy" };
      writeInFlightGenerationRef.current = generation;
      setNoticeState(clearShareNotice);
      let result: ShareResult<ShareNotificationsReadValue>;
      try {
        result = await resolveClient().markRead(scope, input);
      } finally {
        if (writeInFlightGenerationRef.current === generation) {
          writeInFlightGenerationRef.current = null;
        }
      }
      if (generation !== generationRef.current) return { ok: false, reason: "stale" };
      if (!result.ok) {
        setNoticeState((prev) =>
          publishShareError(prev, SHARE_NOTIFICATION_MESSAGES.markReadFailed),
        );
        return result;
      }
      if (!isShareNotificationsReadValue(result.value)) {
        setNoticeState((prev) =>
          publishShareError(prev, SHARE_NOTIFICATION_MESSAGES.markReadFailed),
        );
        return { ok: false, reason: "invalid-response" };
      }
      // 書込み前に始まった一覧取得の応答で、この結果を上書きさせない（L-040）
      listRequestSeqRef.current += 1;
      const readAt = new Date().toISOString();
      const value = result.value;
      setSnapshot((prev) => ({
        ...prev,
        notifications: applyReadToNotifications(prev.notifications, value.readIds, readAt),
        unreadCount: value.unreadCount,
      }));
      return result;
    },
    [resolveClient, scope],
  );

  const markRead = useCallback(
    (ids: readonly string[]) => runMarkRead({ ids }),
    [runMarkRead],
  );

  const markAllRead = useCallback(
    () => runMarkRead({}),
    [runMarkRead],
  );

  const current = snapshot.key === generationKey ? snapshot : null;
  const storedListState = current?.listState ?? "idle";
  const listState: ShareNotificationsListState =
    storedListState === "idle" && canFetch ? "loading" : storedListState;
  // ready（再取得失敗後も含む）と初回 error だけ一覧を出す。idle/loading は空。
  const showList =
    current !== null
    && (current.listState === "ready" || current.listState === "error");

  return {
    listState,
    notifications: showList ? current.notifications : [],
    unreadCount: showList ? current.unreadCount : 0,
    reload,
    markRead,
    markAllRead,
    notice: noticeState.notice,
    noticeSequence: noticeState.sequence,
  };
}
