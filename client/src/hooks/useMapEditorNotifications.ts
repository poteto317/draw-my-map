"use client";

import { useCallback, useMemo } from "react";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import {
  useShareNotifications,
  type ShareNotificationsController,
} from "@/hooks/useShareNotifications";
import { useShareNotificationsInboxUi } from "@/hooks/useShareNotificationsInboxUi";

/** レイアウト詳細（MapCommentsDialog）へ依存せず、開くフィルタだけを表す */
export type MapEditorCommentsOpenFilter = "selected" | "all";

export type UseMapEditorNotificationsOptions = {
  mapId: string;
  sharedMapId: string | null;
  /** ready かつログイン済みのときだけ userId。それ以外は null */
  userId: string | null;
  /**
   * コメント入口が塞がっている（学習・再生など）。
   * true のとき通知クリックでダイアログを開かない（フォーカスだけ残して後で飛ばないようにする）。
   */
  commentsEntryBlocked: boolean;
  openCommentsDialog: (filter: MapEditorCommentsOpenFilter) => void;
};

export type MapEditorNotifications = {
  /** null なら通知 UI を出さない */
  scope: ShareCommentsScope | null;
  inboxOpen: boolean;
  focusThreadId: string | null;
  clearFocusThread: () => void;
  controller: ShareNotificationsController;
  openInbox: () => void;
  closeInbox: () => void;
  selectThread: (threadId: string) => boolean;
  reload: () => void;
};

/**
 * 編集シェルの通知インボックス開閉・スレッドフォーカス・一覧取得の配線。
 * MapEditor 本体はコメント入口のガード結果だけ渡す（通知の変更理由をここに閉じる）。
 */
export function useMapEditorNotifications({
  mapId,
  sharedMapId,
  userId,
  commentsEntryBlocked,
  openCommentsDialog,
}: UseMapEditorNotificationsOptions): MapEditorNotifications {
  const scope = useMemo(
    () => (sharedMapId !== null && userId !== null
      ? { kind: "owner" as const, sharedMapId }
      : null),
    [sharedMapId, userId],
  );
  const generationKey = useMemo(
    () => JSON.stringify([mapId, sharedMapId, userId]),
    [mapId, sharedMapId, userId],
  );

  // ヘッダー未読バッジ用に scope が揃えば取得。インボックスを開いたときも reload する。
  const controller = useShareNotifications({
    generationKey,
    scope,
    enabled: scope !== null,
  });

  const reload = controller.reload;

  const canSelectThread = useCallback(
    () => !commentsEntryBlocked,
    [commentsEntryBlocked],
  );
  const afterSelectThread = useCallback(
    (_threadId: string) => {
      openCommentsDialog("all");
    },
    [openCommentsDialog],
  );

  const inbox = useShareNotificationsInboxUi({
    canOpen: scope !== null,
    reload,
    canSelectThread,
    afterSelectThread,
  });

  return {
    scope,
    inboxOpen: inbox.inboxOpen,
    focusThreadId: inbox.focusThreadId,
    clearFocusThread: inbox.clearFocusThread,
    controller,
    openInbox: inbox.openInbox,
    closeInbox: inbox.closeInbox,
    selectThread: inbox.selectThread,
    reload,
  };
}
