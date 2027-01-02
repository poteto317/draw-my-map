/** @jest-environment node */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const guide = readFileSync("../docs/setup/share-setup.md", "utf8");
const blocks = [...guide.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((match) => match[1]);

function guideSql(prefix: string) {
  const sql = blocks.find((block) => block.startsWith(prefix));
  if (!sql) throw new Error(`手順書に SQL がありません: ${prefix}`);
  return sql;
}

let db: DatabaseSync;

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec(readFileSync("../docs/setup/share-base.sql", "utf8"));
});

afterEach(() => db.close());

it("基本3表は空で、ID は必須の文字列主キー、未公開・未失効・無期限の列だけ NULL を許す", () => {
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all()).toEqual([
    { name: "share_links" }, { name: "share_revisions" }, { name: "shared_maps" },
  ]);
  const nullableColumns = {
    shared_maps: ["current_revision_id"],
    share_revisions: [],
    share_links: ["revoked_at", "expires_at"],
  };
  for (const [table, nullable] of Object.entries(nullableColumns)) {
    expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    expect(columns.filter((column) => column.pk)).toEqual([
      expect.objectContaining({ name: "id", type: "TEXT", notnull: 1 }),
    ]);
    expect(columns.filter((column) => !column.notnull).map((column) => column.name)).toEqual(nullable);
    expect(db.prepare(`PRAGMA foreign_key_list(${table})`).all()).toEqual([]);
  }
  db.exec(`INSERT INTO share_revisions (id, shared_map_id, r2_key, byte_size, content_sha256, published_at)
           VALUES ('r', 'm', 'key', 10, 'digest', 'now')`);
  expect(db.prepare("SELECT type FROM pragma_table_info('share_revisions') WHERE name = 'byte_size'").get())
    .toEqual({ type: "INTEGER" });
});

it("同じ所有者の同じローカルマップだけ重複を拒否する", () => {
  const insert = db.prepare(`INSERT INTO shared_maps (id, owner_user_id, local_map_id, title, created_at, updated_at)
                             VALUES (?, ?, ?, 'title', 'now', 'now')`);
  insert.run("a", "owner", "local");
  insert.run("b", "owner", "other");
  insert.run("c", "other", "local");
  expect(() => insert.run("d", "owner", "local")).toThrow(/UNIQUE/);
});

it("無期限のリンクに view、comment、edit を許し、不正な権限を拒否する", () => {
  const insert = db.prepare(`INSERT INTO share_links (id, shared_map_id, token_hash, permission, created_at)
                             VALUES (?, 'm', ?, ?, 'now')`);
  for (const permission of ["view", "comment", "edit"]) {
    insert.run(permission, permission, permission);
  }
  expect(() => insert.run("bad", "bad", "admin")).toThrow(/CHECK/);
});

function existingIndexes() {
  return db.prepare(guideSql("SELECT name, sql")).all();
}

function duplicates() {
  return db.prepare(guideSql("SELECT token_hash, COUNT(*)")).all();
}

it("失効済みのリンクとハッシュが重複したら索引作成前に止める", () => {
  db.exec(`INSERT INTO share_links (id, shared_map_id, token_hash, permission, created_at, revoked_at)
           VALUES ('a', 'm', 'same', 'view', 'now', 'later'), ('b', 'n', 'same', 'view', 'now', NULL)`);
  expect(duplicates()).toEqual([{ token_hash: "same", c: 2 }]);
  expect(existingIndexes()).toEqual([]);
});

it("新規 D1 の手順で索引、追加表、追加列、トリガーを作成できる", () => {
  expect(existingIndexes()).toEqual([]);
  expect(duplicates()).toEqual([]);
  db.exec(guideSql("CREATE UNIQUE INDEX idx_share_links_token_hash"));
  expect(existingIndexes()).toHaveLength(3);

  db.exec(guideSql("CREATE TABLE share_comment_threads"));
  db.exec(guideSql("CREATE TABLE share_notifications"));
  db.exec(guideSql("CREATE TABLE share_user_emails"));
  db.exec(guideSql("CREATE TABLE share_notification_prefs"));
  db.exec(readFileSync("../docs/setup/share-email-limit.sql", "utf8"));
  db.exec(guideSql("ALTER TABLE shared_maps ADD COLUMN collab_closing"));
  db.exec(readFileSync("../docs/setup/share-quota.sql", "utf8"));

  expect(db.prepare(`
    SELECT i.name, t.name AS table_name, c.name AS column_name, i."unique"
    FROM sqlite_schema AS t, pragma_index_list(t.name) AS i, pragma_index_info(i.name) AS c
    WHERE t.type = 'table' AND i.partial = 0 AND i.name IN (
      'idx_share_links_token_hash', 'idx_share_links_shared_map_id', 'idx_share_revisions_shared_map_id'
    )
    ORDER BY i.name
  `).all()).toEqual([
    { name: "idx_share_links_shared_map_id", table_name: "share_links", column_name: "shared_map_id", unique: 0 },
    { name: "idx_share_links_token_hash", table_name: "share_links", column_name: "token_hash", unique: 1 },
    { name: "idx_share_revisions_shared_map_id", table_name: "share_revisions", column_name: "shared_map_id", unique: 0 },
  ]);
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all()
    .map((row) => row.name)).toEqual([
    "collab_participants", "collab_sessions", "share_comment_threads", "share_comments",
    "share_email_limits", "share_links", "share_notification_prefs", "share_notifications",
    "share_revisions", "share_user_emails", "share_writes", "shared_maps",
  ]);
  expect(db.prepare("SELECT collab_closing FROM shared_maps").all()).toEqual([]);
  expect(db.prepare("SELECT disconnect_pending, room_purged, artifact_confirmed_observed_at FROM collab_sessions").all())
    .toEqual([]);
  expect(db.prepare("SELECT retired FROM share_revisions").all()).toEqual([]);
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' ORDER BY name").all()
    .map((row) => row.name)).toEqual([
    "apply_share_write", "discard_share_write", "revoke_when_unpublished",
  ]);
  expect(db.prepare("SELECT COUNT(*) AS count FROM share_writes").get()).toEqual({ count: 0 });
});

it("既存の表に削除用の列を追加でき、既存の行は未削除・未観測になる", () => {
  db.exec(guideSql("ALTER TABLE shared_maps ADD COLUMN collab_closing"));
  db.exec("ALTER TABLE collab_sessions DROP COLUMN room_purged");
  db.exec("ALTER TABLE collab_sessions DROP COLUMN artifact_confirmed_observed_at");
  db.exec(`INSERT INTO collab_sessions (id, owner_user_id, local_map_id, status, created_at)
           VALUES ('s', 'owner', 'local', 'ended', 'now')`);
  db.exec(guideSql("ALTER TABLE collab_sessions ADD COLUMN room_purged"));
  db.exec(guideSql("ALTER TABLE collab_sessions ADD COLUMN artifact_confirmed_observed_at"));
  expect(db.prepare("SELECT id, room_purged, artifact_confirmed_observed_at FROM collab_sessions").all())
    .toEqual([{ id: "s", room_purged: 0, artifact_confirmed_observed_at: null }]);
});
