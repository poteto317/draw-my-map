ALTER TABLE share_revisions ADD COLUMN retired INTEGER NOT NULL DEFAULT 0;

-- REST の単一 INSERT 内で初回共有・公開・リンクの差し替えを完結させる。
CREATE TABLE share_writes (
  map_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  initial_map TEXT,
  revision TEXT,
  link TEXT,
  replaces TEXT,
  keep_count INTEGER NOT NULL,
  outcome TEXT NOT NULL
);

CREATE TRIGGER apply_share_write AFTER INSERT ON share_writes
WHEN NEW.outcome = 'ok'
BEGIN
  INSERT INTO shared_maps(id, owner_user_id, local_map_id, title, created_at, updated_at)
    SELECT NEW.map_id, NEW.owner, json_extract(NEW.initial_map,'$.localMapId'),
      json_extract(NEW.initial_map,'$.title'), json_extract(NEW.initial_map,'$.createdAt'),
      json_extract(NEW.initial_map,'$.createdAt') WHERE NEW.initial_map IS NOT NULL;

  INSERT INTO share_revisions(id, shared_map_id, r2_key, byte_size, content_sha256, published_at)
    SELECT json_extract(NEW.revision,'$.id'), NEW.map_id, json_extract(NEW.revision,'$.r2Key'),
      json_extract(NEW.revision,'$.byteSize'), json_extract(NEW.revision,'$.contentSha256'),
      json_extract(NEW.revision,'$.publishedAt') WHERE NEW.revision IS NOT NULL;

  UPDATE shared_maps SET current_revision_id=json_extract(NEW.revision,'$.id'),
    updated_at=json_extract(NEW.revision,'$.publishedAt')
    WHERE id=NEW.map_id AND NEW.revision IS NOT NULL;

  UPDATE share_revisions SET retired=1 WHERE NEW.revision IS NOT NULL AND id IN (
    SELECT id FROM share_revisions WHERE shared_map_id=NEW.map_id
    ORDER BY (id=json_extract(NEW.revision,'$.id')) DESC, rowid DESC
    LIMIT -1 OFFSET NEW.keep_count
  );

  UPDATE share_links SET revoked_at=json_extract(NEW.link,'$.createdAt') WHERE id=NEW.replaces;
  INSERT INTO share_links(id, shared_map_id, token_hash, permission, created_at)
    SELECT json_extract(NEW.link,'$.id'), NEW.map_id, json_extract(NEW.link,'$.tokenHash'),
      json_extract(NEW.link,'$.permission'), json_extract(NEW.link,'$.createdAt')
    WHERE NEW.link IS NOT NULL;

  DELETE FROM share_writes WHERE map_id=NEW.map_id;
END;

CREATE TRIGGER discard_share_write AFTER INSERT ON share_writes
WHEN NEW.outcome <> 'ok'
BEGIN
  DELETE FROM share_writes WHERE map_id=NEW.map_id;
END;

-- 一括失効後、公開停止までに割り込んだリンクも同じ更新で失効させる。
CREATE TRIGGER revoke_when_unpublished AFTER UPDATE OF current_revision_id ON shared_maps
WHEN NEW.current_revision_id IS NULL
BEGIN
  UPDATE share_links SET revoked_at=NEW.updated_at
    WHERE shared_map_id=NEW.id AND revoked_at IS NULL;
END;
