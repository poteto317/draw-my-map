"use client";

import { useCallback, useState } from "react";

export type UseShareNotificationsInboxUiOptions = {
  /** false のとき openInbox は no-op */
  canOpen: boolean;
  reload: () => void;
  /**
   * selectThread 前のガード。false を返すとフォーカスも閉じもしない。
   * 省略時は常に許可。
   */
  canSelectThread?: () => boolean;
  /** selectThread で inbox を閉じたあとに呼ぶ（例: コメントダイアログを開く） */
  afterSelectThread?: (threadId: string) => void;
};

export type ShareNotificationsInboxUi = {
  inboxOpen: boolean;
  focusThreadId: string | null;
  clearFocusThread: () => void;
  openInbox: () => void;
  closeInbox: () => void;
  /** true = 選択成功。false = canSelectThread 拒否（フォーカスも閉じもしない） */
  selectThread: (threadId: string) => boolean;
};

/**
 * 通知インボックスの開閉・スレッドフォーカス状態。
 * 所有者シェルと閲覧パネルで共通（差分は canOpen / canSelectThread / afterSelectThread）。
 * 選択成功時の閉鎖はここだけが正本（Control は閉じない）。
 */
export function useShareNotificationsInboxUi({
  canOpen,
  reload,
  canSelectThread,
  afterSelectThread,
}: UseShareNotificationsInboxUiOptions): ShareNotificationsInboxUi {
  const [inboxOpen, setInboxOpen] = useState(false);
  const [focusThreadId, setFocusThreadId] = useState<string | null>(null);

  const openInbox = useCallback(() => {
    if (!canOpen) return;
    setInboxOpen(true);
    void reload();
  }, [canOpen, reload]);

  const closeInbox = useCallback(() => {
    setInboxOpen(false);
  }, []);

  const selectThread = useCallback(
    (threadId: string): boolean => {
      if (canSelectThread !== undefined && !canSelectThread()) return false;
      setFocusThreadId(threadId);
      setInboxOpen(false);
      afterSelectThread?.(threadId);
      return true;
    },
    [canSelectThread, afterSelectThread],
  );

  const clearFocusThread = useCallback(() => {
    setFocusThreadId(null);
  }, []);

  return {
    inboxOpen,
    focusThreadId,
    clearFocusThread,
    openInbox,
    closeInbox,
    selectThread,
  };
}
