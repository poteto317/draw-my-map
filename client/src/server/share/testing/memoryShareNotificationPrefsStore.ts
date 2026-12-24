import {
  mergeShareNotificationPrefs,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import { D1QueryError } from "@/server/common/d1Client";
import type {
  ShareNotificationPrefsRecord,
  ShareNotificationPrefsStore,
} from "@/server/share/shareNotificationPrefsStore";

export type MemoryShareNotificationPrefsStore = ShareNotificationPrefsStore & {
  /** テストから直接見る・仕込む */
  readonly rows: ShareNotificationPrefsRecord[];
};

/** API 契約テスト用のインメモリ ShareNotificationPrefsStore（D1 版と同じ意味を持つ） */
export function createMemoryShareNotificationPrefsStore(
  options: {
    /** true なら全メソッドが D1QueryError("no-such-table") を投げる（DDL 未実行の再現） */
    missingTables?: boolean;
    /** 指定したメソッド名の次の 1 回だけ D1QueryError("failed") を投げる */
    failOnce?: ReadonlyArray<keyof ShareNotificationPrefsStore>;
  } = {},
): MemoryShareNotificationPrefsStore {
  const rows: ShareNotificationPrefsRecord[] = [];
  const pendingFailures = new Set<keyof ShareNotificationPrefsStore>(
    options.failOnce ?? [],
  );

  function guard(method: keyof ShareNotificationPrefsStore): void {
    if (options.missingTables) throw new D1QueryError("no-such-table");
    if (pendingFailures.delete(method)) throw new D1QueryError("failed");
  }

  return {
    rows,

    async getPrefs(userId) {
      guard("getPrefs");
      const found = rows.find((r) => r.userId === userId);
      return found ? { ...found.prefs } : null;
    },

    async getPrefsForUsers(userIds) {
      guard("getPrefsForUsers");
      return new Map(
        rows
          .filter((r) => userIds.includes(r.userId))
          .map((r) => [r.userId, { ...r.prefs }]),
      );
    },

    async upsertPrefs(userId, patch, updatedAt) {
      guard("upsertPrefs");
      const index = rows.findIndex((r) => r.userId === userId);
      const existing: ShareNotificationPrefs | null =
        index >= 0 ? rows[index]!.prefs : null;
      const prefs = mergeShareNotificationPrefs(existing, patch);
      const record: ShareNotificationPrefsRecord = {
        userId,
        prefs,
        updatedAt,
      };
      if (index >= 0) {
        rows[index] = record;
      } else {
        rows.push(record);
      }
      return { ...prefs };
    },
  };
}
