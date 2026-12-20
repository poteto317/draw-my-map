import type { D1Client } from "@/services/share/d1Client";
import type { CollabParticipantRow } from "./collabTypes";

type JoinTarget = {
  linkId: string;
  sessionId: string | null;
  participantCount: number;
  participating: boolean;
};

export type CollabAdmission = {
  lookup(hash: string, userId: string): Promise<JoinTarget | null>;
  register(hash: string, linkId: string, row: CollabParticipantRow, limit: number): Promise<boolean>;
  reissue(sessionId: string, userId: string, hash: string | null): Promise<{ linkId: string | null } | null>;
};

const editLink = `FROM share_links l JOIN shared_maps m ON m.id = l.shared_map_id
  WHERE l.token_hash = ? AND l.permission = 'edit' AND l.revoked_at IS NULL`;

const target = `SELECT l.id AS linkId,
  (SELECT id FROM collab_sessions WHERE shared_map_id = m.id AND status = 'active'
   ORDER BY created_at DESC LIMIT 1) AS sessionId
  ${editLink}`;

export function createD1Admission(d1: D1Client): CollabAdmission {
  return {
    async lookup(hash, userId) {
      const result = await d1.exec(
        `WITH target AS (${target})
         SELECT linkId, sessionId, COUNT(p.user_id) AS participantCount,
                COUNT(CASE WHEN p.user_id = ? THEN 1 END) AS participating
         FROM target LEFT JOIN collab_participants p ON p.session_id = target.sessionId
         GROUP BY linkId, sessionId`,
        [hash, userId],
      );
      const row = result.results[0] as (Omit<JoinTarget, "participating"> & { participating: number }) | undefined;
      return row ? { ...row, participating: row.participating === 1 } : null;
    },

    async register(hash, linkId, row, limit) {
      // Worker の応答待ちに失効・ルーム交代・満員になった場合は登録しない。
      const result = await d1.exec(
        `WITH target AS (${target})
         INSERT INTO collab_participants(session_id, user_id, joined_at)
         SELECT sessionId, ?, ? FROM target
         WHERE linkId = ? AND sessionId = ?
           AND (SELECT COUNT(*) FROM collab_participants WHERE session_id = target.sessionId) < ?
         ON CONFLICT(session_id, user_id) DO NOTHING RETURNING session_id`,
        [hash, row.userId, row.joinedAt, linkId, row.sessionId, limit],
      );
      return result.results.length > 0;
    },

    async reissue(sessionId, userId, hash) {
      const result = hash === null
        ? await d1.exec(
          `SELECT NULL AS linkId FROM collab_sessions
           WHERE id = ? AND owner_user_id = ? AND status = 'active'`,
          [sessionId, userId],
        )
        : await d1.exec(
          `WITH link AS (SELECT l.id, m.id AS map_id ${editLink})
           SELECT link.id AS linkId FROM collab_sessions s JOIN link ON link.map_id = s.shared_map_id
           WHERE s.id = ? AND s.status = 'active'
             AND CASE WHEN s.owner_user_id = ? THEN 1 ELSE EXISTS (
               SELECT 1 FROM collab_participants WHERE session_id = s.id AND user_id = ?
             ) END`,
          [hash, sessionId, userId, userId],
        );
      return (result.results[0] as { linkId: string | null } | undefined) ?? null;
    },
  };
}
