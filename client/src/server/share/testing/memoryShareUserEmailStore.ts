import { D1QueryError } from "@/server/common/d1Client";
import type {
  ShareUserEmailRecord,
  ShareUserEmailStore,
  ShareUserEmailUpsert,
} from "@/server/share/shareUserEmailStore";

export type MemoryShareUserEmailStore = ShareUserEmailStore & {
  /** テストから直接見る・仕込む */
  readonly rows: ShareUserEmailRecord[];
};

/** API 契約テスト用のインメモリ ShareUserEmailStore（D1 版と同じ意味を持つ） */
export function createMemoryShareUserEmailStore(
  options: {
    /** true なら全メソッドが D1QueryError("no-such-table") を投げる（DDL 未実行の再現） */
    missingTables?: boolean;
    /** 指定したメソッド名の次の 1 回だけ D1QueryError("failed") を投げる */
    failOnce?: ReadonlyArray<keyof ShareUserEmailStore>;
  } = {},
): MemoryShareUserEmailStore {
  const rows: ShareUserEmailRecord[] = [];
  const pendingFailures = new Set<keyof ShareUserEmailStore>(
    options.failOnce ?? [],
  );

  function guard(method: keyof ShareUserEmailStore): void {
    if (options.missingTables) throw new D1QueryError("no-such-table");
    if (pendingFailures.delete(method)) throw new D1QueryError("failed");
  }

  return {
    rows,

    async upsert(row: ShareUserEmailUpsert) {
      guard("upsert");
      const index = rows.findIndex((r) => r.userId === row.userId);
      if (index === -1) {
        rows.push({ ...row });
      } else if (rows[index].email !== row.email) {
        rows[index] = { ...row };
      }
    },

    async getEmails(userIds) {
      guard("getEmails");
      return new Map(
        rows
          .filter((r) => userIds.includes(r.userId))
          .map((r) => [r.userId, r.email]),
      );
    },
  };
}
