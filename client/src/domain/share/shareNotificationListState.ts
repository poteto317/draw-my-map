import type {
  ShareNotificationKind,
  ShareNotificationView,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const SHARE_NOTIFICATION_KINDS: ReadonlySet<string> = new Set([
  "reply",
  "resolve",
  "reopen",
  "mention",
]);

function isShareNotificationKind(value: unknown): value is ShareNotificationKind {
  return typeof value === "string" && SHARE_NOTIFICATION_KINDS.has(value);
}

/** 一覧要素 1 行の形（欠け・型違いは invalid-response 扱い） */
export function isShareNotificationView(
  value: unknown,
): value is ShareNotificationView {
  return (
    isRecord(value)
    && typeof value.id === "string"
    && isShareNotificationKind(value.kind)
    && typeof value.actorName === "string"
    && typeof value.summary === "string"
    && typeof value.threadId === "string"
    && (value.commentId === null || typeof value.commentId === "string")
    && typeof value.createdAt === "string"
    && (value.readAt === null || typeof value.readAt === "string")
  );
}

/** parseShareResult は value の無い { ok: true } も通すため、使う前に形を確かめる */
export function isShareNotificationsListValue(
  value: unknown,
): value is ShareNotificationsListValue {
  return (
    isRecord(value)
    && Array.isArray(value.notifications)
    && value.notifications.every(isShareNotificationView)
    && typeof value.unreadCount === "number"
  );
}

export function isShareNotificationsReadValue(
  value: unknown,
): value is ShareNotificationsReadValue {
  return (
    isRecord(value)
    && Array.isArray(value.readIds)
    && value.readIds.every((id) => typeof id === "string")
    && typeof value.unreadCount === "number"
  );
}

/** 既読 id を一覧へ反映する（I/O なし）。readAt が既にある行は触らない */
export function applyReadToNotifications(
  notifications: readonly ShareNotificationView[],
  readIds: readonly string[],
  readAt: string,
): readonly ShareNotificationView[] {
  if (readIds.length === 0) return notifications;
  const idSet = new Set(readIds);
  return notifications.map((row) =>
    idSet.has(row.id) && row.readAt === null ? { ...row, readAt } : row,
  );
}
