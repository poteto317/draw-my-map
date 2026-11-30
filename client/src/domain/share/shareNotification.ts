/** 通知の種別（API View・永続化で共用） */
export type ShareNotificationKind = "reply" | "resolve" | "reopen" | "mention";

/**
 * 通知一覧 API の 1 行（server / client 共用の正本）。
 * Google sub・メールは含めない（L-1032）。
 */
export type ShareNotificationView = {
  readonly id: string;
  readonly kind: ShareNotificationKind;
  readonly actorName: string;
  readonly summary: string;
  readonly threadId: string;
  readonly commentId: string | null;
  readonly createdAt: string;
  readonly readAt: string | null;
};

/** GET notifications の成功 value */
export type ShareNotificationsListValue = {
  readonly notifications: readonly ShareNotificationView[];
  readonly unreadCount: number;
};

/** POST notifications/read の成功 value */
export type ShareNotificationsReadValue = {
  readonly readIds: readonly string[];
  readonly unreadCount: number;
};

/** GET comment-participants の成功 value（displayName のみ。userId / sub なし） */
export type ShareCommentParticipantsValue = {
  readonly participants: readonly { readonly displayName: string }[];
};

/** 通知一覧の取得状態（コメント hook と同型） */
export type ShareNotificationsListState = "idle" | "loading" | "ready" | "error";

/** メンション解決に使う参加者（サーバー内。API 応答には載せない） */
export type ShareMentionParticipant = {
  readonly userId: string;
  readonly displayName: string;
};
