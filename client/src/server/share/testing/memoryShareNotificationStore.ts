import { D1QueryError } from "@/server/common/d1Client";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import {
  SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP,
  type ShareNotificationInsert,
  type ShareNotificationRecord,
  type ShareNotificationStore,
} from "@/server/share/shareNotificationStore";

export type MemoryShareNotificationStore = ShareNotificationStore & {
  /** テストから直接見る・仕込む */
  readonly rows: ShareNotificationRecord[];
};

function byCreatedAtDescThenIdDesc(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? 1 : -1;
  return 0;
}

function toView(row: ShareNotificationRecord): ShareNotificationView {
  return {
    id: row.id,
    kind: row.kind,
    actorName: row.actorName,
    summary: row.summary,
    threadId: row.threadId,
    commentId: row.commentId,
    createdAt: row.createdAt,
    readAt: row.readAt,
  };
}

function removeWhere(
  rows: ShareNotificationRecord[],
  predicate: (row: ShareNotificationRecord) => boolean,
): number {
  let removed = 0;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (predicate(rows[i])) {
      rows.splice(i, 1);
      removed += 1;
    }
  }
  return removed;
}

/** API 契約テスト用のインメモリ ShareNotificationStore（D1 版と同じ意味を持つ） */
export function createMemoryShareNotificationStore(
  options: {
    /** true なら全メソッドが D1QueryError("no-such-table") を投げる（DDL 未実行の再現） */
    missingTables?: boolean;
    /** 指定したメソッド名の次の 1 回だけ D1QueryError("failed") を投げる */
    failOnce?: ReadonlyArray<keyof ShareNotificationStore>;
  } = {},
): MemoryShareNotificationStore {
  const rows: ShareNotificationRecord[] = [];
  const pendingFailures = new Set<keyof ShareNotificationStore>(
    options.failOnce ?? [],
  );

  function guard(method: keyof ShareNotificationStore): void {
    if (options.missingTables) throw new D1QueryError("no-such-table");
    if (pendingFailures.delete(method)) throw new D1QueryError("failed");
  }

  return {
    rows,

    async insertMany(newRows: readonly ShareNotificationInsert[]) {
      guard("insertMany");
      const ids = new Set([...rows, ...newRows].map((r) => r.id));
      if (ids.size !== rows.length + newRows.length) {
        throw new D1QueryError("failed");
      }
      rows.push(
        ...newRows.map((row) => ({
          ...row,
          actorName: row.actorName.toWellFormed(),
          summary: row.summary.toWellFormed(),
          readAt: null,
        })),
      );
    },

    async deleteByIds(ids) {
      guard("deleteByIds");
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      removeWhere(rows, (r) => idSet.has(r.id));
    },

    async listForRecipient(sharedMapId, recipientUserId) {
      guard("listForRecipient");
      return rows
        .filter(
          (r) =>
            r.sharedMapId === sharedMapId &&
            r.recipientUserId === recipientUserId,
        )
        .sort(byCreatedAtDescThenIdDesc)
        .slice(0, SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP)
        .map(toView);
    },

    async countUnread(sharedMapId, recipientUserId) {
      guard("countUnread");
      return rows.filter(
        (r) =>
          r.sharedMapId === sharedMapId &&
          r.recipientUserId === recipientUserId &&
          r.readAt === null,
      ).length;
    },

    async markRead({ sharedMapId, recipientUserId, readAt, ids }) {
      guard("markRead");
      const markAll = ids === undefined || ids.length === 0;
      const idSet = markAll ? null : new Set(ids);
      const readIds: string[] = [];
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        if (
          row.sharedMapId !== sharedMapId ||
          row.recipientUserId !== recipientUserId ||
          row.readAt !== null
        ) {
          continue;
        }
        if (idSet && !idSet.has(row.id)) continue;
        rows[i] = { ...row, readAt };
        readIds.push(row.id);
      }
      const unreadCount = rows.filter(
        (r) =>
          r.sharedMapId === sharedMapId &&
          r.recipientUserId === recipientUserId &&
          r.readAt === null,
      ).length;
      return { readIds, unreadCount };
    },

    async trimRecipientsToLimit(
      sharedMapId,
      recipientUserIds,
      limit = SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP,
    ) {
      guard("trimRecipientsToLimit");
      const dropIds = new Set(
        recipientUserIds.flatMap((recipientUserId) =>
          rows
            .filter(
              (r) =>
                r.sharedMapId === sharedMapId &&
                r.recipientUserId === recipientUserId,
            )
            .sort(byCreatedAtDescThenIdDesc)
            .slice(limit)
            .map((r) => r.id),
        ),
      );
      removeWhere(rows, (r) => dropIds.has(r.id));
    },

    async deleteBySharedMapId(sharedMapId) {
      guard("deleteBySharedMapId");
      removeWhere(rows, (r) => r.sharedMapId === sharedMapId);
    },
  };
}
