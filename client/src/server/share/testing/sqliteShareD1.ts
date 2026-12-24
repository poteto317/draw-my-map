import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { D1QueryError, type D1Client } from "@/server/common/d1Client";

/** D1 の 1 文あたりのバインド変数の上限 */
const D1_MAX_BOUND_PARAMS = 100;

export type SqliteShareD1 = {
  d1: D1Client;
  /** テストから直接見る・仕込む */
  db: DatabaseSync;
  calls: Array<{ sql: string; params: unknown[] }>;
};

/** 本番の手順書の DDL をそのまま使い、表定義のずれを防ぐ */
function readShareTableDdl(tables: readonly string[]): string {
  const guide = readFileSync("../docs/setup/share-setup.md", "utf8");
  const blocks = [...guide.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
  return tables
    .map((table) => {
      const ddl = blocks.find((b) => b.includes(`CREATE TABLE ${table} (`));
      if (!ddl) throw new Error(`DDL not found: ${table}`);
      return ddl;
    })
    .join("\n");
}

/** SQL を node:sqlite で実際に動かす D1Client（失敗は D1QueryError にする） */
export function createSqliteShareD1(tables: readonly string[]): SqliteShareD1 {
  const db = new DatabaseSync(":memory:");
  db.exec(readShareTableDdl(tables));
  const calls: SqliteShareD1["calls"] = [];
  const d1: D1Client = {
    async exec(sql, params = []) {
      calls.push({ sql, params });
      if (params.length > D1_MAX_BOUND_PARAMS) throw new D1QueryError("failed");
      try {
        const results = db.prepare(sql).all(...(params as SQLInputValue[]));
        return { results, meta: { changes: 0 } };
      } catch {
        throw new D1QueryError("failed");
      }
    },
  };
  return { d1, db, calls };
}
