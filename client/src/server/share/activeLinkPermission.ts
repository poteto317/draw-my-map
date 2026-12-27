import {
  parseShareLinkPermission,
  type ShareLinkPermission,
} from "@/domain/share/shareLinkPermission";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";

/** 使えるリンクなら権限を返す。失効・未公開・未知の permission は null */
export function activeLinkPermission(found: {
  link: ShareLinkRecord;
  map: SharedMapRecord;
}): ShareLinkPermission | null {
  if (found.link.revokedAt !== null || found.map.currentRevisionId === null) return null;
  return parseShareLinkPermission(found.link.permission);
}
