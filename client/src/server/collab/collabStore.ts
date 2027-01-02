import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";
import { createD1Admission, type CollabAdmission } from "./collabAdmission";
import type { ShareStore } from "../share/shareStore";
import type {
  CollabParticipantRow,
  CollabSessionRow,
  CollabSessionStatus,
} from "@/server/collab/collabTypes";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

export type CollabShareReader = Pick<ShareStore, "getMap" | "findLinkByTokenHash">;

export type CollabInsertSessionResult =
  | "inserted"
  | "already-exists"
  | "quota-exceeded"
  | "blocked";

export type CollabStore = {
  admission(share: CollabShareReader): CollabAdmission;
  listUnclosed(mapId: string): Promise<CollabSessionRow[]>;
  blockStarts(mapId: string, ownerId: string): Promise<boolean>;
  /** 初めて確認したときは ended_at を確認時刻にする。再確認では変えない */
  confirmDisconnect(id: string, key: string, confirmedAt: string): Promise<boolean>;
  checkStartQuota(ownerUserId: string, windowStartIso: string): Promise<boolean>;
  insertSession(
    row: CollabSessionRow,
    windowStartIso?: string,
  ): Promise<CollabInsertSessionResult>;
  getSession(id: string): Promise<CollabSessionRow | null>;
  /** creating / active / disconnect_pending = 1 を二重 start 排他の対象にする */
  findOpenByOwnerAndLocalMapId(
    ownerUserId: string,
    localMapId: string,
  ): Promise<CollabSessionRow | null>;
  /** 同一 owner+localMapId の最新 ended（artifact 取込用） */
  findLatestEndedWithArtifact(
    ownerUserId: string,
    localMapId: string,
  ): Promise<CollabSessionRow | null>;
  updateStatus(id: string, status: CollabSessionStatus): Promise<void>;
  completeSession(
    id: string,
    endedAt: string,
    artifactR2Key: string,
    allowMissingArtifact?: boolean,
  ): Promise<boolean>;
  reopenEndedSession(id: string, artifactR2Key: string): Promise<boolean>;
  /** ルーム文書の削除を記録する。終了確認済みの行だけを変える */
  markRoomPurged(id: string): Promise<void>;
  /** 終了確認済みで、ルーム文書が残っている行の ID。無作為な順 */
  listUnpurgedRooms(ownerUserId: string, limit: number): Promise<string[]>;
  /** 終了確認済みと初めて観測した時刻を記録し、猶予を過ぎた置き換え済みの成果物を無作為に選ぶ */
  listSupersededArtifacts(
    ownerUserId: string,
    supersededBefore: string,
    limit: number,
  ): Promise<{ id: string; key: string }[]>;
  /** 成果物の参照と観測時刻を消す。キーが一致する行だけを変える */
  clearArtifact(id: string, key: string): Promise<void>;
  addParticipant(row: CollabParticipantRow): Promise<void>;
  removeParticipant(sessionId: string, userId: string): Promise<void>;
  hasParticipant(sessionId: string, userId: string): Promise<boolean>;
  putArtifact(r2Key: string, body: Uint8Array): Promise<void>;
  deleteArtifact(r2Key: string): Promise<void>;
  getArtifact(r2Key: string): Promise<Uint8Array | null>;
};

type SessionRow = {
  id: string;
  owner_user_id: string;
  local_map_id: string;
  shared_map_id: string | null;
  disconnect_pending: number;
  status: string;
  artifact_r2_key: string | null;
  created_at: string;
  ended_at: string | null;
  room_purged?: number;
};

const SESSION_COLUMNS =
  "disconnect_pending, id, owner_user_id, local_map_id, shared_map_id, status, artifact_r2_key, created_at, ended_at";

const OPEN_SESSION_SQL =
  "(status IN ('creating', 'active') OR disconnect_pending = 1)";

/** 終了確認済み（成果物を R2 に保存し、ルームの停止も確かめた） */
const CONFIRMED_ENDED_SQL = `status = 'ended'
           AND disconnect_pending = 0 AND artifact_r2_key IS NOT NULL`;

const VALID_SHARED_MAP_SQL = `EXISTS (SELECT 1 FROM shared_maps
             WHERE id = ? AND owner_user_id = ? AND local_map_id = ? AND collab_closing = 0)`;

const DUPLICATE_OPEN_SQL = `EXISTS (SELECT 1 FROM collab_sessions
             WHERE owner_user_id = ? AND local_map_id = ?
               AND ${OPEN_SESSION_SQL})`;

const OPEN_COUNT_SQL = `(SELECT COUNT(*) FROM collab_sessions
             WHERE owner_user_id = ?
               AND ${OPEN_SESSION_SQL})`;

const DAILY_COUNT_SQL = `(SELECT COUNT(*) FROM collab_sessions
             WHERE owner_user_id = ? AND created_at >= ?)`;

const ARTIFACT_COUNT_SQL = `(SELECT COUNT(*) FROM collab_sessions
             WHERE owner_user_id = ? AND artifact_r2_key IS NOT NULL)`;

function quotaParams(ownerUserId: string, windowStartIso: string): (string | number)[] {
  return [
    ownerUserId,
    COLLAB_LIMITS.openSessionsPerOwner,
    ownerUserId,
    windowStartIso,
    COLLAB_LIMITS.sessionsPerDayPerOwner,
    ownerUserId,
    COLLAB_LIMITS.retainedArtifactsPerOwner,
  ];
}

async function diagnoseInsertFailure(
  d1: D1Client,
  row: CollabSessionRow,
  windowStartIso: string,
): Promise<Exclude<CollabInsertSessionResult, "inserted">> {
  // INSERT と本クエリの間に他要求で状態が変わった場合は 'blocked'（502）へ倒れる（上限すり抜けは起きない fail-closed）
  const diagnosis = await d1.exec(
    `SELECT CASE
       WHEN ? IS NOT NULL AND NOT ${VALID_SHARED_MAP_SQL}
         THEN 'blocked'
       WHEN ${DUPLICATE_OPEN_SQL}
         THEN 'already-exists'
       WHEN ${OPEN_COUNT_SQL} >= ?
         OR ${DAILY_COUNT_SQL} >= ?
         OR ${ARTIFACT_COUNT_SQL} >= ?
         THEN 'quota-exceeded'
       ELSE 'blocked'
     END AS reason`,
    [
      row.sharedMapId,
      row.sharedMapId,
      row.ownerUserId,
      row.localMapId,
      row.ownerUserId,
      row.localMapId,
      ...quotaParams(row.ownerUserId, windowStartIso),
    ],
  );
  const reason = (diagnosis.results[0] as { reason?: string } | undefined)?.reason;
  if (reason === "already-exists" || reason === "quota-exceeded" || reason === "blocked") {
    return reason;
  }
  return "blocked";
}

function isStatus(value: string): value is CollabSessionRow["status"] {
  return (
    value === "creating" ||
    value === "active" ||
    value === "ended" ||
    value === "failed"
  );
}

function sessionFromRow(row: SessionRow): CollabSessionRow {
  if (!isStatus(row.status)) {
    throw new Error("invalid-collab-session-status");
  }
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    localMapId: row.local_map_id,
    sharedMapId: row.shared_map_id,
    disconnectPending: row.disconnect_pending === 1,
    status: row.status,
    artifactR2Key: row.artifact_r2_key,
    createdAt: row.created_at,
    endedAt: row.ended_at,
    roomPurged: row.room_purged === undefined ? undefined : row.room_purged === 1,
  };
}

/** D1 + R2 の実装。テーブルの DDL は docs/setup/share-setup.md の 4.3 節にある */
export function createCloudflareCollabStore(d1: D1Client, r2: R2Client): CollabStore {
  return {
    admission: () => createD1Admission(d1),
    async listUnclosed(mapId) {
      const result = await d1.exec(
        `SELECT * FROM collab_sessions WHERE shared_map_id = ?
         AND ${OPEN_SESSION_SQL}`,
        [mapId],
      );
      return (result.results as SessionRow[]).map(sessionFromRow);
    },

    async blockStarts(mapId, ownerId) {
      const result = await d1.exec(
        `UPDATE shared_maps SET collab_closing = 1
         WHERE id = ? AND owner_user_id = ?
           AND NOT EXISTS (SELECT 1 FROM collab_sessions WHERE shared_map_id = ? AND status = 'creating')
         RETURNING id`,
        [mapId, ownerId, mapId],
      );
      return result.results.length > 0;
    },

    async confirmDisconnect(id, key, confirmedAt) {
      const result = await d1.exec(
        `UPDATE collab_sessions
         SET ended_at = CASE WHEN disconnect_pending = 1 THEN ? ELSE ended_at END, disconnect_pending = 0
         WHERE id = ? AND status = 'ended' AND artifact_r2_key = ? RETURNING id`,
        [confirmedAt, id, key],
      );
      return result.results.length > 0;
    },

    async checkStartQuota(ownerUserId, windowStartIso) {
      const result = await d1.exec(
        `SELECT 1 AS ok
         WHERE ${OPEN_COUNT_SQL} < ?
           AND ${DAILY_COUNT_SQL} < ?
           AND ${ARTIFACT_COUNT_SQL} < ?`,
        quotaParams(ownerUserId, windowStartIso),
      );
      return result.results.length > 0;
    },

    async insertSession(row, windowStartIso = computeWindowStartIso(row.createdAt, Date.now())) {
      const result = await d1.exec(
        `INSERT INTO collab_sessions
          (id, owner_user_id, local_map_id, shared_map_id, status, artifact_r2_key, created_at, ended_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (? IS NULL OR ${VALID_SHARED_MAP_SQL})
           AND NOT ${DUPLICATE_OPEN_SQL}
           AND ${OPEN_COUNT_SQL} < ?
           AND ${DAILY_COUNT_SQL} < ?
           AND ${ARTIFACT_COUNT_SQL} < ?
         RETURNING id`,
        [
          row.id,
          row.ownerUserId,
          row.localMapId,
          row.sharedMapId,
          row.status,
          row.artifactR2Key,
          row.createdAt,
          row.endedAt,
          row.sharedMapId,
          row.sharedMapId,
          row.ownerUserId,
          row.localMapId,
          row.ownerUserId,
          row.localMapId,
          ...quotaParams(row.ownerUserId, windowStartIso),
        ],
      );
      if (result.results.length > 0) return "inserted";

      return diagnoseInsertFailure(d1, row, windowStartIso);
    },

    async getSession(id) {
      // room_purged 列を足していない環境でも読めるよう、列を名指ししない
      const result = await d1.exec(
        `SELECT *
         FROM collab_sessions WHERE id = ? LIMIT 1`,
        [id],
      );
      const row = result.results[0] as SessionRow | undefined;
      return row ? sessionFromRow(row) : null;
    },

    async findOpenByOwnerAndLocalMapId(ownerUserId, localMapId) {
      const result = await d1.exec(
        `SELECT ${SESSION_COLUMNS}
         FROM collab_sessions
         WHERE owner_user_id = ? AND local_map_id = ?
           AND ${OPEN_SESSION_SQL}
         ORDER BY created_at DESC LIMIT 1`,
        [ownerUserId, localMapId],
      );
      const row = result.results[0] as SessionRow | undefined;
      return row ? sessionFromRow(row) : null;
    },

    async findLatestEndedWithArtifact(ownerUserId, localMapId) {
      const result = await d1.exec(
        `SELECT ${SESSION_COLUMNS}
         FROM collab_sessions
         WHERE owner_user_id = ? AND local_map_id = ? AND ${CONFIRMED_ENDED_SQL}
         ORDER BY ended_at DESC LIMIT 1`,
        [ownerUserId, localMapId],
      );
      const row = result.results[0] as SessionRow | undefined;
      return row ? sessionFromRow(row) : null;
    },

    async updateStatus(id, status) {
      await d1.exec(`UPDATE collab_sessions SET status = ? WHERE id = ?`, [status, id]);
    },

    async completeSession(id, endedAt, artifactR2Key, allowMissingArtifact = false) {
      const condition = allowMissingArtifact
        ? "(status = 'active' OR (status = 'ended' AND artifact_r2_key IS NULL))"
        : "status = 'active'";
      const result = await d1.exec(
        `UPDATE collab_sessions SET status = 'ended', disconnect_pending = 1, ended_at = ?, artifact_r2_key = ?
         WHERE id = ? AND ${condition} RETURNING id`,
        [endedAt, artifactR2Key, id],
      );
      return result.results.length > 0;
    },

    async reopenEndedSession(id, artifactR2Key) {
      const result = await d1.exec(
        `UPDATE collab_sessions SET status = 'active', disconnect_pending = 0, ended_at = NULL, artifact_r2_key = NULL
         WHERE disconnect_pending = 1 AND id = ? AND status = 'ended' AND artifact_r2_key = ? RETURNING id`,
        [id, artifactR2Key],
      );
      return result.results.length > 0;
    },

    async markRoomPurged(id) {
      await d1.exec(
        `UPDATE collab_sessions SET room_purged = 1 WHERE id = ? AND ${CONFIRMED_ENDED_SQL}`,
        [id],
      );
    },

    async listUnpurgedRooms(ownerUserId, limit) {
      const result = await d1.exec(
        `SELECT id FROM collab_sessions
         WHERE owner_user_id = ? AND room_purged = 0 AND ${CONFIRMED_ENDED_SQL}
         ORDER BY RANDOM() LIMIT ?`,
        [ownerUserId, limit],
      );
      return (result.results as { id: string }[]).map((row) => row.id);
    },

    async listSupersededArtifacts(ownerUserId, supersededBefore, limit) {
      // 旧版の ended_at は切断確認時刻を表さないため、DB が確認済みと観測した時刻も使う。
      await d1.exec(
        `UPDATE collab_sessions SET artifact_confirmed_observed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE owner_user_id = ? AND artifact_confirmed_observed_at IS NULL AND ${CONFIRMED_ENDED_SQL}`,
        [ownerUserId],
      );
      // EXISTS の中の CONFIRMED_ENDED_SQL は、内側の newer の列を指す
      const result = await d1.exec(
        `SELECT id, artifact_r2_key AS key FROM collab_sessions AS older
         WHERE owner_user_id = ? AND room_purged = 1 AND ${CONFIRMED_ENDED_SQL}
           AND EXISTS (SELECT 1 FROM collab_sessions AS newer
             WHERE newer.owner_user_id = older.owner_user_id AND newer.local_map_id = older.local_map_id
               AND newer.ended_at > older.ended_at AND newer.ended_at < ?
               AND newer.artifact_confirmed_observed_at < ?
               AND ${CONFIRMED_ENDED_SQL})
         ORDER BY RANDOM() LIMIT ?`,
        [ownerUserId, supersededBefore, supersededBefore, limit],
      );
      return result.results as { id: string; key: string }[];
    },

    async clearArtifact(id, key) {
      await d1.exec(
        `UPDATE collab_sessions SET artifact_r2_key = NULL, artifact_confirmed_observed_at = NULL
         WHERE id = ? AND artifact_r2_key = ?`,
        [id, key],
      );
    },

    async addParticipant(row) {
      await d1.exec(
        `INSERT OR IGNORE INTO collab_participants (session_id, user_id, joined_at) VALUES (?, ?, ?)`,
        [row.sessionId, row.userId, row.joinedAt],
      );
    },

    async removeParticipant(sessionId, userId) {
      await d1.exec(
        `DELETE FROM collab_participants WHERE session_id = ? AND user_id = ?`,
        [sessionId, userId],
      );
    },

    async hasParticipant(sessionId, userId) {
      const result = await d1.exec(
        `SELECT 1 AS ok FROM collab_participants WHERE session_id = ? AND user_id = ? LIMIT 1`,
        [sessionId, userId],
      );
      return result.results.length > 0;
    },

    async putArtifact(r2Key, body) {
      await r2.putObject(r2Key, body, "application/octet-stream");
    },

    async deleteArtifact(r2Key) {
      await r2.deleteObject(r2Key);
    },

    async getArtifact(r2Key) {
      return r2.getObject(r2Key);
    },
  };
}
