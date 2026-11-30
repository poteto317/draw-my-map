import type {
  ShareNotificationKind,
  ShareNotificationView,
} from "@/domain/share/shareNotification";
import { D1QueryError, type D1Client } from "@/services/share/d1Client";
import { readD1Changes } from "@/server/share/shareD1Meta";

/** (recipient_user_id, shared_map_id) ごとの通知上限（設計 §13） */
export const SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP = 500;

export type ShareNotificationInsert = {
  id: string;
  sharedMapId: string;
  recipientUserId: string;
  actorUserId: string;
  actorName: string;
  kind: ShareNotificationKind;
  threadId: string;
  commentId: string | null;
  summary: string;
  createdAt: string;
};

/** 永続行（テストのメモリ実装が公開する形） */
export type ShareNotificationRecord = ShareNotificationInsert & {
  readAt: string | null;
};

export type ShareNotificationStore = {
  /** 成功パスの永続化は単件 insert のみ（insertMany は作らない） */
  insert(row: ShareNotificationInsert): Promise<void>;
  deleteByIds(ids: readonly string[]): Promise<void>;
  listForRecipient(
    sharedMapId: string,
    recipientUserId: string,
  ): Promise<ShareNotificationView[]>;
  countUnread(sharedMapId: string, recipientUserId: string): Promise<number>;
  markRead(args: {
    sharedMapId: string;
    recipientUserId: string;
    /** 既読時刻（サービスが nowIso で供給） */
    readAt: string;
    /** 省略または空 = 当該 map の自分宛すべて */
    ids?: readonly string[];
  }): Promise<{ readIds: string[]; unreadCount: number }>;
  trimToLimit(
    sharedMapId: string,
    recipientUserId: string,
    limit?: number,
  ): Promise<void>;
  /** no such table は呼び出し側で成功扱い（store 自体は例外を伝播） */
  deleteBySharedMapId(sharedMapId: string): Promise<void>;
};

type NotificationRow = {
  id: string;
  kind: ShareNotificationKind;
  actor_name: string;
  summary: string;
  thread_id: string;
  comment_id: string | null;
  created_at: string;
  read_at: string | null;
};

const INSERT_COLUMNS =
  "id, shared_map_id, recipient_user_id, actor_user_id, actor_name, kind, thread_id, comment_id, summary, created_at, read_at";

function viewFromRow(row: NotificationRow): ShareNotificationView {
  return {
    id: row.id,
    kind: row.kind,
    actorName: row.actor_name,
    summary: row.summary,
    threadId: row.thread_id,
    commentId: row.comment_id,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

function readCount(results: unknown[]): number {
  const first = results[0] as { c?: unknown } | undefined;
  const c = first?.c;
  if (typeof c !== "number" || !Number.isSafeInteger(c) || c < 0) {
    throw new D1QueryError("failed");
  }
  return c;
}

/** D1 REST の通知永続化（1 リクエスト 1 文。L-862） */
export function createCloudflareShareNotificationStore(
  d1: D1Client,
): ShareNotificationStore {
  return {
    async insert(row) {
      await d1.exec(
        `INSERT INTO share_notifications (${INSERT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          row.id,
          row.sharedMapId,
          row.recipientUserId,
          row.actorUserId,
          row.actorName,
          row.kind,
          row.threadId,
          row.commentId,
          row.summary,
          row.createdAt,
        ],
      );
    },

    async deleteByIds(ids) {
      if (ids.length === 0) return;
      const placeholders = ids.map(() => "?").join(", ");
      await d1.exec(
        `DELETE FROM share_notifications WHERE id IN (${placeholders})`,
        [...ids],
      );
    },

    async listForRecipient(sharedMapId, recipientUserId) {
      const result = await d1.exec(
        "SELECT id, kind, actor_name, summary, thread_id, comment_id, created_at, read_at FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
        [sharedMapId, recipientUserId, SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP],
      );
      return (result.results as NotificationRow[]).map(viewFromRow);
    },

    async countUnread(sharedMapId, recipientUserId) {
      const result = await d1.exec(
        "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? AND read_at IS NULL",
        [sharedMapId, recipientUserId],
      );
      return readCount(result.results);
    },

    async markRead({ sharedMapId, recipientUserId, readAt, ids }) {
      const markAll = ids === undefined || ids.length === 0;
      let result;
      if (markAll) {
        // RETURNING で今回既読にした id を取る（既読済みは WHERE で除外）
        result = await d1.exec(
          "UPDATE share_notifications SET read_at = ? WHERE recipient_user_id = ? AND shared_map_id = ? AND read_at IS NULL RETURNING id",
          [readAt, recipientUserId, sharedMapId],
        );
      } else {
        const placeholders = ids.map(() => "?").join(", ");
        result = await d1.exec(
          `UPDATE share_notifications SET read_at = ? WHERE recipient_user_id = ? AND shared_map_id = ? AND read_at IS NULL AND id IN (${placeholders}) RETURNING id`,
          [readAt, recipientUserId, sharedMapId, ...ids],
        );
      }
      // changes の形は既存 d1Client に合わせる（L-059）。RETURNING 行が正本。
      readD1Changes(result.meta);
      const readIds = (result.results as Array<{ id: string }>).map(
        (row) => row.id,
      );
      const unread = await d1.exec(
        "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? AND read_at IS NULL",
        [sharedMapId, recipientUserId],
      );
      return { readIds, unreadCount: readCount(unread.results) };
    },

    async trimToLimit(
      sharedMapId,
      recipientUserId,
      limit = SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP,
    ) {
      const counted = await d1.exec(
        "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ?",
        [sharedMapId, recipientUserId],
      );
      const total = readCount(counted.results);
      const excess = total - limit;
      if (excess <= 0) return;
      await d1.exec(
        "DELETE FROM share_notifications WHERE id IN (SELECT id FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? ORDER BY created_at ASC, id ASC LIMIT ?)",
        [sharedMapId, recipientUserId, excess],
      );
    },

    async deleteBySharedMapId(sharedMapId) {
      await d1.exec("DELETE FROM share_notifications WHERE shared_map_id = ?", [
        sharedMapId,
      ]);
    },
  };
}
