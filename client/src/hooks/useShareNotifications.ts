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
  isShareNotificationPrefs,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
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
  /**
   * false の間は自動取得しない。
   * 未読バッジ用は scope が揃えば true（常時取得）。インボックスを開いたときの再取得は reload。
   */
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
  prefs: ShareNotificationPrefs | null;
  prefsLoading: boolean;
  savePrefs: (patch: Partial<ShareNotificationPrefs>) => Promise<void>;
  notice: OperationNotice | null;
  noticeSequence: number;
};

type ListSnapshot = {
  readonly key: string;
  readonly listState: ShareNotificationsListState;
  readonly notifications: readonly ShareNotificationView[];
  readonly unreadCount: number;
};

type PrefsSnapshot = {
  readonly key: string;
  readonly prefs: ShareNotificationPrefs | null;
  readonly prefsLoading: boolean;
};

/**
 * 通知一覧の取得と既読（I/O・状態）。形チェックと既読マージは domain の純関数へ委譲。
 * 世代（generationKey）と一覧の要求番号の両方で古い応答を捨てる（L-037 / L-040）。
 * ok のときだけ一覧・未読を差し替える（L-001）。prefs も同様に、読込済み後の失敗は残して notice のみ。
 * 成否は ShareNoticeState、インボックス行は載せない（L-166）。
 * prefs の notice も同じ通知枠（コメント ShareNotice とは相互クリアしない。L-166）。
 * savePrefs 成功時は prefs 要求番号を進め、並行の 2 回目は busy notice（沈黙拒否しない）。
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
  const [prefsSnapshot, setPrefsSnapshot] = useState<PrefsSnapshot>(() => ({
    key: generationKey,
    prefs: null,
    prefsLoading: false,
  }));
  const [noticeState, setNoticeState] = useState<ShareNoticeState>(createEmptyShareNotice);

  if (snapshot.key !== generationKey) {
    setSnapshot({
      key: generationKey,
      listState: "idle",
      notifications: [],
      unreadCount: 0,
    });
    setPrefsSnapshot({
      key: generationKey,
      prefs: null,
      prefsLoading: false,
    });
    setNoticeState(clearShareNotice);
  }

  const generationRef = useRef(0);
  const listRequestSeqRef = useRef(0);
  const prefsRequestSeqRef = useRef(0);
  /** 書込み中の世代番号（null = 無し）。前の主体の書込みで新しい主体を拒否しない */
  const writeInFlightGenerationRef = useRef<number | null>(null);
  const prefsWriteInFlightGenerationRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    generationRef.current += 1;
    listRequestSeqRef.current += 1;
    prefsRequestSeqRef.current += 1;
  }, [generationKey]);

  const canFetch = scope !== null && enabled;

  type FetchOutcome =
    | { kind: "apply"; listState: "ready"; value: ShareNotificationsListValue }
    | { kind: "fail"; reason: string };

  /** L-001: ok のときだけ差し替え。ready 保持中の失敗は list を壊さず notice のみ */
  const applyFetchResult = useCallback((next: FetchOutcome): void => {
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
  }, []);

  /**
   * 一覧を取りに行き、適用する内容を返す。開始時の世代と要求番号が今と違えば null（捨てる）。
   * 失敗時は list を差し替えないため、呼び出し側が notice だけ更新する。
   */
  const fetchList = useCallback(
    async (target: ShareCommentsScope): Promise<FetchOutcome | null> => {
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

  const fetchPrefs = useCallback(
    async (target: ShareCommentsScope): Promise<void> => {
      const generation = generationRef.current;
      prefsRequestSeqRef.current += 1;
      const requestSeq = prefsRequestSeqRef.current;
      setPrefsSnapshot((prev) => ({ ...prev, prefsLoading: true }));
      const result = await resolveClient().getNotificationPrefs(target);
      if (generation !== generationRef.current || requestSeq !== prefsRequestSeqRef.current) {
        return;
      }
      if (result.ok && isShareNotificationPrefs(result.value)) {
        setPrefsSnapshot((prev) => ({
          ...prev,
          prefs: result.value,
          prefsLoading: false,
        }));
        return;
      }
      // L-001: 読み込み済みなら prefs を残し notice のみ。未読込／世代リセット後は null のまま
      setPrefsSnapshot((prev) => ({
        ...prev,
        prefsLoading: false,
      }));
      setNoticeState((prev) =>
        publishShareError(prev, SHARE_NOTIFICATION_MESSAGES.prefsLoadFailed),
      );
    },
    [resolveClient],
  );

  useEffect(() => {
    if (!canFetch || scope === null) return;
    void (async () => {
      const next = await fetchList(scope);
      if (next === null) return;
      applyFetchResult(next);
    })();
    void (async () => {
      await fetchPrefs(scope);
    })();
  }, [scope, generationKey, enabled, canFetch, fetchList, fetchPrefs, applyFetchResult]);

  // 手動再読み込み・書込み成功直後は enabled に依らず取り直す（バッジ用。パネル閉じ中でも可）
  // list / prefs の両方を待ち、await reload() で prefsLoading・notice まで落ち着かせる
  const reload = useCallback(async (): Promise<void> => {
    if (scope === null) return;
    setSnapshot((prev) =>
      prev.listState === "ready" ? prev : { ...prev, listState: "loading", notifications: [], unreadCount: 0 },
    );
    const [next] = await Promise.all([fetchList(scope), fetchPrefs(scope)]);
    if (next === null) return;
    applyFetchResult(next);
  }, [scope, fetchList, fetchPrefs, applyFetchResult]);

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

  const savePrefs = useCallback(
    async (patch: Partial<ShareNotificationPrefs>): Promise<void> => {
      if (scope === null) return;
      const generation = generationRef.current;
      if (prefsWriteInFlightGenerationRef.current === generation) {
        setNoticeState((prev) =>
          publishShareError(prev, SHARE_NOTIFICATION_MESSAGES.prefsSaveBusy),
        );
        return;
      }
      prefsWriteInFlightGenerationRef.current = generation;
      setNoticeState(clearShareNotice);
      let result: ShareResult<ShareNotificationPrefs>;
      try {
        result = await resolveClient().patchNotificationPrefs(scope, patch);
      } finally {
        if (prefsWriteInFlightGenerationRef.current === generation) {
          prefsWriteInFlightGenerationRef.current = null;
        }
      }
      if (generation !== generationRef.current) return;
      if (!result.ok || !isShareNotificationPrefs(result.value)) {
        setNoticeState((prev) =>
          publishShareError(prev, SHARE_NOTIFICATION_MESSAGES.prefsSaveFailed),
        );
        return;
      }
      // 書込み前に始まった prefs GET の応答で、この結果を上書きさせない（L-040）
      prefsRequestSeqRef.current += 1;
      setPrefsSnapshot((prev) => ({
        ...prev,
        prefs: result.value,
        prefsLoading: false,
      }));
    },
    [resolveClient, scope],
  );

  const current = snapshot.key === generationKey ? snapshot : null;
  const storedListState = current?.listState ?? "idle";
  const listState: ShareNotificationsListState =
    storedListState === "idle" && canFetch ? "loading" : storedListState;
  // ready（再取得失敗後も含む）と初回 error だけ一覧を出す。idle/loading は空。
  const showList =
    current !== null
    && (current.listState === "ready" || current.listState === "error");

  const currentPrefs = prefsSnapshot.key === generationKey ? prefsSnapshot : null;

  return {
    listState,
    notifications: showList ? current.notifications : [],
    unreadCount: showList ? current.unreadCount : 0,
    reload,
    markRead,
    markAllRead,
    prefs: currentPrefs?.prefs ?? null,
    prefsLoading: currentPrefs?.prefsLoading ?? false,
    savePrefs,
    notice: noticeState.notice,
    noticeSequence: noticeState.sequence,
  };
}
