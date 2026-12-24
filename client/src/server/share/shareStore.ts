import { writeShare, type ShareWrite, type WriteOutcome } from "./shareWrite";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

export type SharedMapRecord = {
  id: string;
  ownerUserId: string;
  localMapId: string;
  title: string;
  currentRevisionId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ShareRevisionRecord = {
  id: string;
  sharedMapId: string;
  r2Key: string;
  byteSize: number;
  contentSha256: string;
  publishedAt: string;
};

export type ShareLinkRecord = {
  id: string;
  sharedMapId: string;
  tokenHash: string;
  permission: string;
  createdAt: string;
  revokedAt: string | null;
  expiresAt: null;
};

/** 閲覧の 1 クエリ結果。revision はマップの current_revision_id に一致する行 */
export type ShareViewRecord = {
  link: ShareLinkRecord;
  map: SharedMapRecord;
  revisionId: string;
  r2Key: string;
  contentSha256: string;
};

export type ShareStore = {
  checkShare(change: ShareWrite): Promise<WriteOutcome>;
  commitShare(change: ShareWrite): Promise<WriteOutcome>;
  listRetiredRevisions(mapId: string): Promise<ShareRevisionRecord[]>;
  deleteRetiredRevision(id: string): Promise<void>;
  listMapsByOwner(ownerUserId: string): Promise<SharedMapRecord[]>;
  getMap(id: string): Promise<SharedMapRecord | null>;
  /** 所有者×ローカルマップ ID で既存共有を探す（二重作成防止） */
  findMapByOwnerAndLocalMapId(
    ownerUserId: string,
    localMapId: string,
  ): Promise<SharedMapRecord | null>;
  insertMap(row: SharedMapRecord): Promise<void>;
  setCurrentRevision(mapId: string, revisionId: string | null, updatedAt: string): Promise<void>;
  deleteMap(id: string): Promise<void>;

  insertRevision(row: ShareRevisionRecord): Promise<void>;
  listRevisionsByMap(sharedMapId: string): Promise<ShareRevisionRecord[]>;
  getRevision(id: string): Promise<ShareRevisionRecord | null>;
  deleteRevisionsByMap(sharedMapId: string): Promise<void>;

  insertLink(row: ShareLinkRecord): Promise<void>;
  getLink(id: string): Promise<ShareLinkRecord | null>;
  /** 所有者の全マップのリンク（失効済みを含む）。作成の古い順、同じ時刻は挿入順 */
  listLinksByOwner(ownerUserId: string): Promise<ShareLinkRecord[]>;
  findLinkByTokenHash(tokenHash: string): Promise<ShareLinkRecord | null>;
  /** 未失効リンクとマップを 1 クエリで返す。失効・リンク無し・マップ無しは null。未公開マップは返す。 */
  findLinkAndMapByTokenHash(tokenHash: string): Promise<{
    link: ShareLinkRecord;
    map: SharedMapRecord;
  } | null>;
  /**
   * 未失効リンク・マップ・現在リビジョンを 1 クエリで返す。
   * 失効・リンク無し・マップ無し・未公開・current revision 行無しは null。
   */
  findShareViewByTokenHash(tokenHash: string): Promise<ShareViewRecord | null>;
  revokeLink(id: string, revokedAt: string): Promise<void>;
  revokeAllLinksByMap(sharedMapId: string, revokedAt: string): Promise<void>;
  deleteLink(id: string): Promise<void>;
  deleteLinksByMap(sharedMapId: string): Promise<void>;

  putDocument(r2Key: string, body: Uint8Array): Promise<void>;
  getDocument(r2Key: string): Promise<Uint8Array | null>;
  deleteDocument(r2Key: string): Promise<void>;
};

type MapRow = {
  id: string;
  owner_user_id: string;
  local_map_id: string;
  title: string;
  current_revision_id: string | null;
  created_at: string;
  updated_at: string;
};

type RevisionRow = {
  id: string;
  shared_map_id: string;
  r2_key: string;
  byte_size: number;
  content_sha256: string;
  published_at: string;
};

type LinkRow = {
  id: string;
  shared_map_id: string;
  token_hash: string;
  permission: string;
  created_at: string;
  revoked_at: string | null;
  expires_at: string | null;
};

type LinkAndMapRow = {
  link_id: string;
  link_shared_map_id: string;
  link_token_hash: string;
  map_permission: string;
  link_created_at: string;
  link_revoked_at: string | null;
  link_expires_at: string | null;
  map_id: string;
  map_owner_user_id: string;
  map_local_map_id: string;
  map_title: string;
  map_current_revision_id: string | null;
  map_created_at: string;
  map_updated_at: string;
};

type ShareViewRow = LinkAndMapRow & {
  revision_id: string;
  r2_key: string;
  content_sha256: string;
};

const FIND_LINK_AND_MAP_BY_TOKEN_HASH_SQL = `
SELECT
  l.id AS link_id,
  l.shared_map_id AS link_shared_map_id,
  l.token_hash AS link_token_hash,
  l.permission AS map_permission,
  l.created_at AS link_created_at,
  l.revoked_at AS link_revoked_at,
  l.expires_at AS link_expires_at,
  m.id AS map_id,
  m.owner_user_id AS map_owner_user_id,
  m.local_map_id AS map_local_map_id,
  m.title AS map_title,
  m.current_revision_id AS map_current_revision_id,
  m.created_at AS map_created_at,
  m.updated_at AS map_updated_at
FROM share_links AS l
INNER JOIN shared_maps AS m ON m.id = l.shared_map_id
WHERE l.token_hash = ? AND l.revoked_at IS NULL
LIMIT 1`.trim();

const FIND_SHARE_VIEW_BY_TOKEN_HASH_SQL = `
SELECT
  l.id AS link_id,
  l.shared_map_id AS link_shared_map_id,
  l.token_hash AS link_token_hash,
  l.permission AS map_permission,
  l.created_at AS link_created_at,
  l.revoked_at AS link_revoked_at,
  l.expires_at AS link_expires_at,
  m.id AS map_id,
  m.owner_user_id AS map_owner_user_id,
  m.local_map_id AS map_local_map_id,
  m.title AS map_title,
  m.current_revision_id AS map_current_revision_id,
  m.created_at AS map_created_at,
  m.updated_at AS map_updated_at,
  r.id AS revision_id,
  r.r2_key AS r2_key,
  r.content_sha256 AS content_sha256
FROM share_links AS l
INNER JOIN shared_maps AS m ON m.id = l.shared_map_id
INNER JOIN share_revisions AS r ON r.id = m.current_revision_id
WHERE l.token_hash = ? AND l.revoked_at IS NULL AND m.current_revision_id IS NOT NULL
LIMIT 1`.trim();

function mapFromRow(row: MapRow): SharedMapRecord {
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    localMapId: row.local_map_id,
    title: row.title,
    currentRevisionId: row.current_revision_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function revisionFromRow(row: RevisionRow): ShareRevisionRecord {
  return {
    id: row.id,
    sharedMapId: row.shared_map_id,
    r2Key: row.r2_key,
    byteSize: row.byte_size,
    contentSha256: row.content_sha256,
    publishedAt: row.published_at,
  };
}

function linkFromRow(row: LinkRow): ShareLinkRecord {
  return {
    id: row.id,
    sharedMapId: row.shared_map_id,
    tokenHash: row.token_hash,
    permission: row.permission,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
    expiresAt: null,
  };
}

function linkAndMapFromRow(row: LinkAndMapRow): {
  link: ShareLinkRecord;
  map: SharedMapRecord;
} {
  return {
    link: {
      id: row.link_id,
      sharedMapId: row.link_shared_map_id,
      tokenHash: row.link_token_hash,
      // permission は share_links の列を map_permission 別名で読む
      permission: row.map_permission,
      createdAt: row.link_created_at,
      revokedAt: row.link_revoked_at,
      expiresAt: null,
    },
    map: {
      id: row.map_id,
      ownerUserId: row.map_owner_user_id,
      localMapId: row.map_local_map_id,
      title: row.map_title,
      currentRevisionId: row.map_current_revision_id,
      createdAt: row.map_created_at,
      updatedAt: row.map_updated_at,
    },
  };
}

function shareViewFromRow(row: ShareViewRow): ShareViewRecord {
  const { link, map } = linkAndMapFromRow(row);
  return {
    link,
    map,
    revisionId: row.revision_id,
    r2Key: row.r2_key,
    contentSha256: row.content_sha256,
  };
}

/** D1 REST + R2 を束ねた永続化（秘密はクライアント生成時に閉じる） */
export function createCloudflareShareStore(d1: D1Client, r2: R2Client): ShareStore {
  return {
    checkShare: change => writeShare(d1, change, false),
    commitShare: change => writeShare(d1, change, true),
    async listRetiredRevisions(mapId) {
      const result = await d1.exec(
        "SELECT * FROM share_revisions WHERE shared_map_id=? AND retired=1",
        [mapId],
      );
      return (result.results as RevisionRow[]).map(revisionFromRow);
    },
    async deleteRetiredRevision(id) {
      await d1.exec("DELETE FROM share_revisions WHERE id=? AND retired=1", [id]);
    },

    async listMapsByOwner(ownerUserId) {
      const result = await d1.exec(
        "SELECT id, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at FROM shared_maps WHERE owner_user_id = ? ORDER BY updated_at DESC",
        [ownerUserId],
      );
      return (result.results as MapRow[]).map(mapFromRow);
    },

    async getMap(id) {
      const result = await d1.exec(
        "SELECT id, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at FROM shared_maps WHERE id = ? LIMIT 1",
        [id],
      );
      const row = result.results[0] as MapRow | undefined;
      return row ? mapFromRow(row) : null;
    },

    async findMapByOwnerAndLocalMapId(ownerUserId, localMapId) {
      const result = await d1.exec(
        "SELECT id, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at FROM shared_maps WHERE owner_user_id = ? AND local_map_id = ? LIMIT 1",
        [ownerUserId, localMapId],
      );
      const row = result.results[0] as MapRow | undefined;
      return row ? mapFromRow(row) : null;
    },

    async insertMap(row) {
      await d1.exec(
        "INSERT INTO shared_maps (id, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          row.id,
          row.ownerUserId,
          row.localMapId,
          row.title,
          row.currentRevisionId,
          row.createdAt,
          row.updatedAt,
        ],
      );
    },

    async setCurrentRevision(mapId, revisionId, updatedAt) {
      await d1.exec(
        "UPDATE shared_maps SET current_revision_id = ?, updated_at = ? WHERE id = ?",
        [revisionId, updatedAt, mapId],
      );
    },

    async deleteMap(id) {
      await d1.exec("DELETE FROM shared_maps WHERE id = ?", [id]);
    },

    async insertRevision(row) {
      await d1.exec(
        "INSERT INTO share_revisions (id, shared_map_id, r2_key, byte_size, content_sha256, published_at) VALUES (?, ?, ?, ?, ?, ?)",
        [row.id, row.sharedMapId, row.r2Key, row.byteSize, row.contentSha256, row.publishedAt],
      );
    },

    async listRevisionsByMap(sharedMapId) {
      const result = await d1.exec(
        "SELECT id, shared_map_id, r2_key, byte_size, content_sha256, published_at FROM share_revisions WHERE shared_map_id = ?",
        [sharedMapId],
      );
      return (result.results as RevisionRow[]).map(revisionFromRow);
    },

    async getRevision(id) {
      const result = await d1.exec(
        "SELECT id, shared_map_id, r2_key, byte_size, content_sha256, published_at FROM share_revisions WHERE id = ? LIMIT 1",
        [id],
      );
      const row = result.results[0] as RevisionRow | undefined;
      return row ? revisionFromRow(row) : null;
    },

    async deleteRevisionsByMap(sharedMapId) {
      await d1.exec("DELETE FROM share_revisions WHERE shared_map_id = ?", [sharedMapId]);
    },

    async insertLink(row) {
      await d1.exec(
        "INSERT INTO share_links (id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          row.id,
          row.sharedMapId,
          row.tokenHash,
          row.permission,
          row.createdAt,
          row.revokedAt,
          row.expiresAt,
        ],
      );
    },

    async getLink(id) {
      const result = await d1.exec(
        "SELECT id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at FROM share_links WHERE id = ? LIMIT 1",
        [id],
      );
      const row = result.results[0] as LinkRow | undefined;
      return row ? linkFromRow(row) : null;
    },

    async listLinksByOwner(ownerUserId) {
      const result = await d1.exec(
        "SELECT id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at FROM share_links WHERE shared_map_id IN (SELECT id FROM shared_maps WHERE owner_user_id = ?) ORDER BY created_at ASC, rowid ASC",
        [ownerUserId],
      );
      return (result.results as LinkRow[]).map(linkFromRow);
    },

    async findLinkByTokenHash(tokenHash) {
      const result = await d1.exec(
        "SELECT id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at FROM share_links WHERE token_hash = ? LIMIT 1",
        [tokenHash],
      );
      const row = result.results[0] as LinkRow | undefined;
      return row ? linkFromRow(row) : null;
    },

    async findLinkAndMapByTokenHash(tokenHash) {
      const result = await d1.exec(FIND_LINK_AND_MAP_BY_TOKEN_HASH_SQL, [tokenHash]);
      const row = result.results[0] as LinkAndMapRow | undefined;
      return row ? linkAndMapFromRow(row) : null;
    },

    async findShareViewByTokenHash(tokenHash) {
      const result = await d1.exec(FIND_SHARE_VIEW_BY_TOKEN_HASH_SQL, [tokenHash]);
      const row = result.results[0] as ShareViewRow | undefined;
      return row ? shareViewFromRow(row) : null;
    },

    async revokeLink(id, revokedAt) {
      await d1.exec("UPDATE share_links SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", [
        revokedAt,
        id,
      ]);
    },

    async revokeAllLinksByMap(sharedMapId, revokedAt) {
      await d1.exec(
        "UPDATE share_links SET revoked_at = ? WHERE shared_map_id = ? AND revoked_at IS NULL",
        [revokedAt, sharedMapId],
      );
    },

    async deleteLink(id) {
      await d1.exec("DELETE FROM share_links WHERE id = ?", [id]);
    },

    async deleteLinksByMap(sharedMapId) {
      await d1.exec("DELETE FROM share_links WHERE shared_map_id = ?", [sharedMapId]);
    },

    async putDocument(r2Key, body) {
      await r2.putObject(r2Key, body, "application/json");
    },

    async getDocument(r2Key) {
      return r2.getObject(r2Key);
    },

    async deleteDocument(r2Key) {
      await r2.deleteObject(r2Key);
    },
  };
}
