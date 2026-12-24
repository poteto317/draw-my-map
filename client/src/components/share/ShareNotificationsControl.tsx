"use client";

import { useEffect, useId, useRef, type Ref } from "react";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import { ShareNotificationsPanel } from "@/components/share/ShareNotificationsPanel";
import type {
  ShareNotificationView,
  ShareNotificationsListState,
} from "@/domain/share/shareNotification";
import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";
import type { OperationNotice } from "@/types/operationNotice";

export type ShareNotificationsControlProps = {
  expanded: boolean;
  unreadCount: number;
  disabled?: boolean;
  onOpen: () => void;
  onClose: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  listState: ShareNotificationsListState;
  notifications: readonly ShareNotificationView[];
  notice: OperationNotice | null;
  noticeSequence: number;
  onMarkRead: (ids: readonly string[]) => void | Promise<void>;
  onMarkAllRead: () => void | Promise<void>;
  /**
   * false = 選択拒否（既読にしない）。void / true は成功。
   * インボックス閉鎖は呼び出し側（useShareNotificationsInboxUi）の責務。
   */
  onSelectThread: (threadId: string) => boolean | void;
  prefs: ShareNotificationPrefs | null;
  prefsLoading: boolean;
  onChangePrefs: (patch: Partial<ShareNotificationPrefs>) => void | Promise<void>;
};

const buttonClassName =
  "relative rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200";

/**
 * 通知入口（ベル相当）と開いたときのインボックス。
 * パネルを開いたときの再取得は呼び出し側が onOpen で行う。
 */
export function ShareNotificationsControl({
  expanded,
  unreadCount,
  disabled = false,
  onOpen,
  onClose,
  buttonRef,
  listState,
  notifications,
  notice,
  noticeSequence,
  onMarkRead,
  onMarkAllRead,
  onSelectThread,
  prefs,
  prefsLoading,
  onChangePrefs,
}: ShareNotificationsControlProps) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const label =
    unreadCount > 0
      ? `${SHARE_NOTIFICATION_MESSAGES.title}（${SHARE_NOTIFICATION_MESSAGES.unreadBadge} ${unreadCount}）`
      : SHARE_NOTIFICATION_MESSAGES.title;

  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: MouseEvent) => {
      const root = rootRef.current;
      if (root === null) return;
      if (event.target instanceof Node && root.contains(event.target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded, onClose]);

  // 開閉の状態は呼び出し側にあるので、開いたまま外れると、次に描いたときに勝手に開く。
  // 参照が変わっても呼ばれるので、onClose は同じ参照を渡す
  useEffect(() => () => onClose(), [onClose]);

  return (
    <div ref={rootRef} className="relative" data-testid="share-notifications-control">
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          if (expanded) onClose();
          else onOpen();
        }}
        onKeyDown={preventRepeatedActivationClick}
      >
        {SHARE_NOTIFICATION_MESSAGES.title}
        {unreadCount > 0 && (
          <span
            data-testid="share-notifications-unread-badge"
            className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-xs text-white"
            aria-hidden="true"
          >
            {unreadCount}
          </span>
        )}
      </button>
      {expanded && (
        <div
          id={panelId}
          role="dialog"
          aria-label={SHARE_NOTIFICATION_MESSAGES.title}
          className="absolute right-0 z-40 mt-1 rounded-lg border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-600 dark:bg-zinc-800"
        >
          <ShareNotificationsPanel
            listState={listState}
            notifications={notifications}
            unreadCount={unreadCount}
            notice={notice}
            noticeSequence={noticeSequence}
            onMarkRead={onMarkRead}
            onMarkAllRead={onMarkAllRead}
            onSelectThread={onSelectThread}
            prefs={prefs}
            prefsLoading={prefsLoading}
            onChangePrefs={onChangePrefs}
          />
        </div>
      )}
    </div>
  );
}
