import type { ShareNotificationKind } from "@/domain/share/shareNotification";

/** 通知 summary の上限（UTF-16 コード単位。設計 §決めたこと 13） */
export const SHARE_NOTIFICATION_SUMMARY_MAX_LENGTH = 120;

/**
 * 通知 UI 用の固定日本語要約。全体を UTF-16 で 120 まで切り詰める。
 */
export function buildNotificationSummary(
  kind: ShareNotificationKind,
  actorName: string,
  bodyExcerpt?: string,
): string {
  const excerpt =
    bodyExcerpt !== undefined && bodyExcerpt.length > 0 ? bodyExcerpt : null;
  const raw = formatSummary(kind, actorName, excerpt);
  return truncateUtf16(raw, SHARE_NOTIFICATION_SUMMARY_MAX_LENGTH);
}

function formatSummary(
  kind: ShareNotificationKind,
  actorName: string,
  excerpt: string | null,
): string {
  switch (kind) {
    case "reply":
      return excerpt === null
        ? `${actorName}さんが返信しました`
        : `${actorName}さんが返信しました: ${excerpt}`;
    case "resolve":
      return `${actorName}さんが解決しました`;
    case "reopen":
      return `${actorName}さんが再開しました`;
    case "mention":
      return excerpt === null
        ? `${actorName}さんがあなたをメンションしました`
        : `${actorName}さんがあなたをメンションしました: ${excerpt}`;
  }
}

function truncateUtf16(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : value.slice(0, maxLength);
}
