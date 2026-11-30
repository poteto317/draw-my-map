"use client";

import { useId } from "react";
import { useReannouncedNotice } from "@/components/layout/useReannouncedNotice";
import { ShareNotificationPrefsSection } from "@/components/share/ShareNotificationPrefsSection";
import type {
  ShareNotificationView,
  ShareNotificationsListState,
} from "@/domain/share/shareNotification";
import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";
import type { OperationNotice } from "@/types/operationNotice";

export type ShareNotificationsPanelProps = {
  listState: ShareNotificationsListState;
  notifications: readonly ShareNotificationView[];
  unreadCount: number;
  notice: OperationNotice | null;
  noticeSequence: number;
  onMarkRead: (ids: readonly string[]) => void | Promise<void>;
  onMarkAllRead: () => void | Promise<void>;
  /**
   * false を返すと選択拒否（既読にしない）。
   * void / true は成功扱い。
   */
  onSelectThread: (threadId: string) => boolean | void;
  prefs: ShareNotificationPrefs | null;
  prefsLoading: boolean;
  onChangePrefs: (patch: Partial<ShareNotificationPrefs>) => void | Promise<void>;
};

const markButtonClassName =
  "shrink-0 rounded-md bg-zinc-100 px-2 py-1 text-xs text-zinc-700 transition-colors hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200";
const itemButtonClassName =
  "min-w-0 flex-1 rounded-md px-2 py-1 text-left text-sm text-zinc-900 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-zinc-100 dark:hover:bg-zinc-700";

/**
 * 通知インボックス一覧（所有者ヘッダー／閲覧コメントパネル共用）。
 * 操作の成否はここに出し、コメント操作の ShareNoticeState とは相互クリアしない（L-166）。
 * 配信設定 UI は ShareNotificationPrefsSection に委譲する。
 */
export function ShareNotificationsPanel({
  listState,
  notifications,
  unreadCount,
  notice,
  noticeSequence,
  onMarkRead,
  onMarkAllRead,
  onSelectThread,
  prefs,
  prefsLoading,
  onChangePrefs,
}: ShareNotificationsPanelProps) {
  const headingId = useId();
  const shownNotice = useReannouncedNotice(noticeSequence, notice);

  const selectItem = (row: ShareNotificationView) => {
    const opened = onSelectThread(row.threadId);
    if (opened === false) return;
    if (row.readAt === null) {
      void onMarkRead([row.id]);
    }
  };

  const renderBody = () => {
    if (listState === "loading" || listState === "idle") {
      return (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          {SHARE_NOTIFICATION_MESSAGES.loading}
        </p>
      );
    }
    if (listState === "error" && notifications.length === 0) {
      return (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {SHARE_NOTIFICATION_MESSAGES.loadFailed}
        </p>
      );
    }
    if (notifications.length === 0) {
      return (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {SHARE_NOTIFICATION_MESSAGES.empty}
        </p>
      );
    }
    return (
      <ul className="flex flex-col gap-1">
        {notifications.map((row) => {
          const unread = row.readAt === null;
          return (
            <li
              key={row.id}
              className="flex items-start gap-2 rounded border border-zinc-200 p-1 dark:border-zinc-600"
              data-notification-id={row.id}
              data-unread={unread ? "true" : "false"}
            >
              <button
                type="button"
                className={itemButtonClassName}
                onClick={() => selectItem(row)}
              >
                <span className="block break-words [overflow-wrap:anywhere]">{row.summary}</span>
              </button>
              {unread && (
                <button
                  type="button"
                  className={markButtonClassName}
                  onClick={() => {
                    void onMarkRead([row.id]);
                  }}
                >
                  {SHARE_NOTIFICATION_MESSAGES.markRead}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section
      data-testid="share-notifications-panel"
      aria-labelledby={headingId}
      className="flex w-full max-w-sm flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {SHARE_NOTIFICATION_MESSAGES.title}
        </h2>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <span
              data-testid="share-notifications-unread-count"
              className="rounded-full bg-blue-600 px-2 py-0.5 text-xs text-white"
            >
              {`${SHARE_NOTIFICATION_MESSAGES.unreadBadge} ${unreadCount}`}
            </span>
          )}
          <button
            type="button"
            className={markButtonClassName}
            disabled={unreadCount === 0}
            onClick={() => {
              void onMarkAllRead();
            }}
          >
            {SHARE_NOTIFICATION_MESSAGES.markAllRead}
          </button>
        </div>
      </div>

      {shownNotice !== null && (
        <p
          role={shownNotice.kind === "status" ? "status" : "alert"}
          aria-live={shownNotice.kind === "status" ? "polite" : "assertive"}
          className={
            shownNotice.kind === "error"
              ? "text-sm text-red-700 dark:text-red-300"
              : "text-sm text-zinc-600 dark:text-zinc-400"
          }
          data-testid="share-notifications-notice"
        >
          {shownNotice.message}
        </p>
      )}

      {renderBody()}

      <ShareNotificationPrefsSection
        prefs={prefs}
        prefsLoading={prefsLoading}
        onChangePrefs={onChangePrefs}
      />
    </section>
  );
}
