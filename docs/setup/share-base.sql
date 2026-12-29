-- 空の共有用 D1 専用。作成直後に share-setup.md §4.5 の索引を追加する。
CREATE TABLE shared_maps (
  id TEXT NOT NULL PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  local_map_id TEXT NOT NULL,
  title TEXT NOT NULL,
  current_revision_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_user_id, local_map_id)
);

CREATE TABLE share_revisions (
  id TEXT NOT NULL PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  content_sha256 TEXT NOT NULL,
  published_at TEXT NOT NULL
);

CREATE TABLE share_links (
  id TEXT NOT NULL PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  permission TEXT NOT NULL CHECK (permission IN ('view', 'comment', 'edit')),
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  expires_at TEXT
);
