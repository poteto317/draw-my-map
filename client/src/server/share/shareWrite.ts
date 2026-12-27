import { SHARE_LIMITS, SHARE_QUOTA_EXCEEDED } from "@/domain/share/shareLimits";
import type { D1Client } from "@/server/common/d1Client";
import type { SharedMapRecord, ShareRevisionRecord, ShareLinkRecord } from "./shareRecords";

export type ShareWrite = { owner: string; mapId: string } & (
  | { initial: SharedMapRecord; revision: ShareRevisionRecord; link: ShareLinkRecord; replaces?: never }
  | { initial?: never; revision: ShareRevisionRecord; link?: never; replaces?: never }
  | { initial?: never; revision?: never; link: ShareLinkRecord; replaces?: string }
);

export type WriteOutcome = "ok" | "already-exists" | "storage-error" | typeof SHARE_QUOTA_EXCEEDED;

// R2 保存前の予備判定と確定時の原子的判定は同じ条件を使う。
const check = `
WITH args(map_id,owner,initial_map,revision,link,replaces,keep_count) AS
  (VALUES(?,?,?,?,?,?,?)),
owned AS (SELECT id FROM shared_maps,args WHERE owner_user_id=args.owner)
SELECT args.*, CASE
  WHEN initial_map IS NOT NULL AND EXISTS (
    SELECT 1 FROM shared_maps WHERE owner_user_id=args.owner
    AND local_map_id=json_extract(args.initial_map,'$.localMapId')
  ) THEN 'already-exists'
  WHEN initial_map IS NULL AND NOT EXISTS (
    SELECT 1 FROM shared_maps WHERE id=args.map_id AND owner_user_id=args.owner
    AND current_revision_id IS NOT NULL
  ) THEN 'storage-error'
  WHEN replaces IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM share_links WHERE id=args.replaces AND shared_map_id=args.map_id AND revoked_at IS NULL
  ) THEN 'storage-error'
  WHEN revision IS NOT NULL AND EXISTS (
    SELECT 1 FROM share_revisions WHERE shared_map_id=args.map_id AND retired=1
  ) THEN 'storage-error'
  WHEN initial_map IS NOT NULL AND (SELECT COUNT(*) FROM owned) >= ${SHARE_LIMITS.maps}
    THEN '${SHARE_QUOTA_EXCEEDED}'
  WHEN link IS NOT NULL AND replaces IS NULL AND (
    SELECT COUNT(*) FROM share_links WHERE shared_map_id IN owned AND revoked_at IS NULL
  ) >= ${SHARE_LIMITS.activeLinks} THEN '${SHARE_QUOTA_EXCEEDED}'
  WHEN revision IS NOT NULL AND (
    SELECT COUNT(*) FROM share_revisions WHERE shared_map_id IN owned AND shared_map_id<>args.map_id
  ) + MIN(keep_count,1+(SELECT COUNT(*) FROM share_revisions WHERE shared_map_id=args.map_id))
    > ${SHARE_LIMITS.revisions} THEN '${SHARE_QUOTA_EXCEEDED}'
  ELSE 'ok' END AS outcome FROM args
WHERE (SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name IN
  ('apply_share_write','discard_share_write','revoke_when_unpublished'))=3`;

export async function writeShare(
  d1: D1Client,
  change: ShareWrite,
  commit: boolean,
): Promise<WriteOutcome> {
  const sql = commit ? `INSERT INTO share_writes ${check} RETURNING outcome` : check;
  const result = await d1.exec(sql, [
    change.mapId,
    change.owner,
    change.initial ? JSON.stringify(change.initial) : null,
    change.revision ? JSON.stringify(change.revision) : null,
    change.link ? JSON.stringify(change.link) : null,
    change.replaces ?? null,
    SHARE_LIMITS.revisionsPerMap,
  ]);
  const outcome = (result.results[0] as { outcome?: unknown } | undefined)?.outcome;
  if (
    outcome === "already-exists" ||
    outcome === "ok" ||
    outcome === SHARE_QUOTA_EXCEEDED ||
    outcome === "storage-error"
  )
    return outcome;
  throw Error("missing-share-write-result");
}
