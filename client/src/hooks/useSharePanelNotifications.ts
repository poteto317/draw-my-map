"use client";

import type { ShareCommentsScope } from "@/domain/share/shareComment";
import {
  useShareNotifications,
  type ShareNotificationsController,
  type UseShareNotificationsOptions,
} from "@/hooks/useShareNotifications";
import { useShareNotificationsInboxUi } from "@/hooks/useShareNotificationsInboxUi";
import type { ShareNotificationsApiClient } from "@/services/share/shareNotificationsApiClient";

export type UseSharePanelNotificationsOptions = {
  generationKey: string;
  scope: ShareCommentsScope | null;
  enabled: boolean;
  api?: ShareNotificationsApiClient;
};

export type SharePanelNotifications = {
  controller: ShareNotificationsController;
  inboxOpen: boolean;
  focusThreadId: string | null;
  clearFocusThread: () => void;
  openInbox: () => void;
  closeInbox: () => void;
  selectThread: (threadId: string) => boolean;
  reload: () => void;
};

/**
 * 閲覧コメントパネル用の通知インボックス開閉・スレッドフォーカス・一覧取得。
 * パネル描画（コメント UI）から I/O・通知 UI 状態を分離する。
 */
export function useSharePanelNotifications({
  generationKey,
  scope,
  enabled,
  api,
}: UseSharePanelNotificationsOptions): SharePanelNotifications {
  const options: UseShareNotificationsOptions = {
    generationKey,
    scope: enabled ? scope : null,
    enabled,
    api,
  };
  const controller = useShareNotifications(options);
  const reload = controller.reload;

  const inbox = useShareNotificationsInboxUi({
    canOpen: enabled && scope !== null,
    reload,
  });

  return {
    controller,
    inboxOpen: inbox.inboxOpen,
    focusThreadId: inbox.focusThreadId,
    clearFocusThread: inbox.clearFocusThread,
    openInbox: inbox.openInbox,
    closeInbox: inbox.closeInbox,
    selectThread: inbox.selectThread,
    reload,
  };
}
