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

/** 手順書に定義が無い表の DDL。索引は手順書 §4.5.3 と同じもの */
const TABLE_DDL_NOT_IN_GUIDE: Readonly<Record<string, string>> = {
  shared_maps: `
    CREATE TABLE shared_maps(id TEXT PRIMARY KEY, owner_user_id TEXT, local_map_id TEXT, title TEXT,
      current_revision_id TEXT, created_at TEXT, updated_at TEXT, UNIQUE(owner_user_id,local_map_id));`,
  share_links: `
    CREATE TABLE share_links(id TEXT PRIMARY KEY, shared_map_id TEXT, token_hash TEXT,
      permission TEXT, created_at TEXT, revoked_at TEXT, expires_at TEXT);
    CREATE UNIQUE INDEX idx_share_links_token_hash ON share_links (token_hash);
    CREATE INDEX idx_share_links_shared_map_id ON share_links (shared_map_id);`,
  share_revisions: `
    CREATE TABLE share_revisions(id TEXT PRIMARY KEY, shared_map_id TEXT, r2_key TEXT,
      byte_size INTEGER, content_sha256 TEXT, published_at TEXT);
    CREATE INDEX idx_share_revisions_shared_map_id ON share_revisions (shared_map_id);`,
};

/** 手順書に定義がある表はその DDL をそのまま使い、表定義のずれを防ぐ */
function readShareTableDdl(tables: readonly string[]): string {
  const guide = readFileSync("../docs/setup/share-setup.md", "utf8");
  const blocks = [...guide.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  return tables
    .map((table) => {
      const ddl =
        TABLE_DDL_NOT_IN_GUIDE[table] ??
        blocks.find((b) => b.includes(`CREATE TABLE ${table} (`));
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
