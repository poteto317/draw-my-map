/** 通知 UI の固定文言（キーと文言の正本） */
export const SHARE_NOTIFICATION_MESSAGES = {
  title: "通知",
  loading: "通知を読み込んでいます…",
  empty: "通知はありません。",
  markRead: "既読にする",
  markAllRead: "すべて既読",
  unreadBadge: "未読",
  mentionHint: "@表示名 で参加者に知らせます。同名が複数いると通知されません。",
  mentionListLabel: "メンション候補",
  loadFailed: "通知を読み込めませんでした。",
  markReadFailed: "既読にできませんでした。",
  prefsSectionTitle: "通知設定",
  prefsMuteAll: "すべてミュート",
  prefsReply: "返信",
  prefsResolve: "解決",
  prefsReopen: "再開",
  prefsMention: "メンション",
  prefsEmail: "メールで受け取る",
  prefsLoading: "通知設定を読み込んでいます…",
  prefsLoadFailed: "通知設定を読み込めませんでした。",
  prefsSaveFailed: "通知設定を保存できませんでした。",
  prefsSaveBusy: "通知設定を保存中です。完了してからやり直してください。",
  failureUnauthenticated: "ログインが必要です。",
  failureNotFound: "通知が見つかりません。削除されたか、リンクが無効になった可能性があります。",
  failureRateLimited: "操作が多すぎます。しばらく待ってからやり直してください。",
  operationFailed: "通知の操作に失敗しました。",
} as const;

export type ShareNotificationMessageKey = keyof typeof SHARE_NOTIFICATION_MESSAGES;

/** API reason → 通知操作の失敗文言（プロバイダ・D1 の生エラーは出さない） */
const FAILURE_MESSAGE_BY_REASON: Readonly<
  Record<string, ShareNotificationMessageKey>
> = {
  unauthenticated: "failureUnauthenticated",
  "not-found": "failureNotFound",
  "rate-limited": "failureRateLimited",
};

export function shareNotificationOperationFailureMessage(reason: string): string {
  return Object.hasOwn(FAILURE_MESSAGE_BY_REASON, reason)
    ? SHARE_NOTIFICATION_MESSAGES[FAILURE_MESSAGE_BY_REASON[reason]]
    : SHARE_NOTIFICATION_MESSAGES.operationFailed;
}

export function shareNotificationListFailureMessage(reason: string): string {
  if (reason === "unauthenticated") {
    return SHARE_NOTIFICATION_MESSAGES.failureUnauthenticated;
  }
  if (reason === "rate-limited") {
    return SHARE_NOTIFICATION_MESSAGES.failureRateLimited;
  }
  if (reason === "not-found") {
    return SHARE_NOTIFICATION_MESSAGES.failureNotFound;
  }
  return SHARE_NOTIFICATION_MESSAGES.loadFailed;
}
