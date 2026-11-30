"use client";

import { ShareNotificationsControl } from "@/components/share/ShareNotificationsControl";
import type {
  ShareNotificationView,
  ShareNotificationsListState,
} from "@/domain/share/shareNotification";
import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import type { OperationNotice } from "@/types/operationNotice";

/**
 * インボックスが必要とするコントローラ面だけを宣言する（hooks モジュールへ依存しない）。
 * useShareNotifications の戻り値は構造的に満たす。
 */
export type ShareNotificationsInboxSource = {
  readonly unreadCount: number;
  readonly listState: ShareNotificationsListState;
  readonly notifications: readonly ShareNotificationView[];
  readonly notice: OperationNotice | null;
  readonly noticeSequence: number;
  readonly prefs: ShareNotificationPrefs | null;
  readonly prefsLoading: boolean;
  markRead: (ids: readonly string[]) => void | Promise<unknown>;
  markAllRead: () => void | Promise<unknown>;
  savePrefs: (patch: Partial<ShareNotificationPrefs>) => void | Promise<unknown>;
};

export type ShareNotificationsInboxProps = {
  notifications: ShareNotificationsInboxSource;
  expanded: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** false = 選択拒否（インボックスを閉じない・既読にしない） */
  onSelectThread: (threadId: string) => boolean | void;
};

/**
 * コントローラの戻り値を ShareNotificationsControl の props に写す薄いアダプタ。
 * 所有者ヘッダーと閲覧パネルで同じ配線を繰り返さない。
 */
export function ShareNotificationsInbox({
  notifications,
  expanded,
  onOpen,
  onClose,
  onSelectThread,
}: ShareNotificationsInboxProps) {
  return (
    <ShareNotificationsControl
      expanded={expanded}
      unreadCount={notifications.unreadCount}
      onOpen={onOpen}
      onClose={onClose}
      listState={notifications.listState}
      notifications={notifications.notifications}
      notice={notifications.notice}
      noticeSequence={notifications.noticeSequence}
      onMarkRead={(ids) => {
        void notifications.markRead(ids);
      }}
      onMarkAllRead={() => {
        void notifications.markAllRead();
      }}
      onSelectThread={onSelectThread}
      prefs={notifications.prefs}
      prefsLoading={notifications.prefsLoading}
      onChangePrefs={(patch) => {
        void notifications.savePrefs(patch);
      }}
    />
  );
}
