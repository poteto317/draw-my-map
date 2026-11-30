import type {
  ShareNotificationView,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** parseShareResult は value の無い { ok: true } も通すため、使う前に形を確かめる */
export function isShareNotificationsListValue(
  value: unknown,
): value is ShareNotificationsListValue {
  return (
    isRecord(value)
    && Array.isArray(value.notifications)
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
