import type {
  ShareNotificationKind,
  ShareNotificationView,
} from "@/domain/share/shareNotification";
import { D1QueryError, type D1Client } from "@/server/common/d1Client";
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
  /** 全件が入るか 1 件も入らないかのどちらか。空なら何もしない */
  insertMany(rows: readonly ShareNotificationInsert[]): Promise<void>;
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
  /** 渡した受信者ごとに、新しい順で limit 件を超える通知を消す。空なら何もしない */
  trimRecipientsToLimit(
    sharedMapId: string,
    recipientUserIds: readonly string[],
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

// D1 は 1 文のバインド変数が 100 個までなので、可変長の値は JSON 1 個で渡して展開する
const INSERT_MANY_SQL = `
  INSERT INTO share_notifications
    (id, shared_map_id, recipient_user_id, actor_user_id, actor_name, kind, thread_id, comment_id, summary, created_at, read_at)
  SELECT
    json_extract(value, '$.id'),
    json_extract(value, '$.sharedMapId'),
    json_extract(value, '$.recipientUserId'),
    json_extract(value, '$.actorUserId'),
    json_extract(value, '$.actorName'),
    json_extract(value, '$.kind'),
    json_extract(value, '$.threadId'),
    json_extract(value, '$.commentId'),
    json_extract(value, '$.summary'),
    json_extract(value, '$.createdAt'),
    NULL
  FROM json_each(?)
`;

const TRIM_RECIPIENTS_SQL = `
  DELETE FROM share_notifications WHERE id IN (
    SELECT id FROM (
      SELECT id, ROW_NUMBER() OVER (
        PARTITION BY recipient_user_id ORDER BY created_at DESC, id DESC
      ) AS position
      FROM share_notifications
      WHERE shared_map_id = ?
        AND recipient_user_id IN (SELECT value FROM json_each(?))
    )
    WHERE position > ?
  )
`;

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
    async insertMany(rows) {
      if (rows.length === 0) return;
      // 対にならないサロゲートは json_each を通すと不正な UTF-8 で保存されるため、先に置き換える
      const wellFormed = rows.map((row) => ({
        ...row,
        actorName: row.actorName.toWellFormed(),
        summary: row.summary.toWellFormed(),
      }));
      await d1.exec(INSERT_MANY_SQL, [JSON.stringify(wellFormed)]);
    },

    async deleteByIds(ids) {
      if (ids.length === 0) return;
      await d1.exec(
        "DELETE FROM share_notifications WHERE id IN (SELECT value FROM json_each(?))",
        [JSON.stringify(ids)],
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

    async trimRecipientsToLimit(
      sharedMapId,
      recipientUserIds,
      limit = SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP,
    ) {
      if (recipientUserIds.length === 0) return;
      await d1.exec(TRIM_RECIPIENTS_SQL, [
        sharedMapId,
        JSON.stringify(recipientUserIds),
        limit,
      ]);
    },

    async deleteBySharedMapId(sharedMapId) {
      await d1.exec("DELETE FROM share_notifications WHERE shared_map_id = ?", [
        sharedMapId,
      ]);
    },
  };
}
