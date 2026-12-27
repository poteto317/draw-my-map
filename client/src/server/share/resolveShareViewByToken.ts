import {
  parseShareLinkPermission,
  type ShareLinkPermission,
} from "@/domain/share/shareLinkPermission";
import type { ShareResult } from "@/domain/share/shareResult";
import { tokenHash } from "@/domain/share/tokenHash";
import { guardStorage } from "@/server/common/guardStorage";
import type { ShareStore, ShareViewRecord } from "@/server/share/shareStore";

export type ShareViewBundle = ShareViewRecord & {
  permission: ShareLinkPermission;
};

/**
 * 平文トークンから有効なリンク・公開中マップ・現在リビジョンを 1 クエリで引く。
 * 空トークン・不明・失効・未知の permission・未公開・revision 行無しは not-found。
 */
export async function resolveShareViewByToken(
  store: ShareStore,
  token: string,
  tokenSecret: string,
): Promise<ShareResult<ShareViewBundle>> {
  if (typeof token !== "string" || token.length === 0) {
    return { ok: false, reason: "not-found" };
  }
  return guardStorage(async () => {
    const found = await store.findShareViewByTokenHash(tokenHash(token, tokenSecret));
    if (!found || found.link.revokedAt !== null || found.map.currentRevisionId === null) {
      return { ok: false, reason: "not-found" };
    }
    const permission = parseShareLinkPermission(found.link.permission);
    if (permission === null) {
      return { ok: false, reason: "not-found" };
    }
    return { ok: true, value: { ...found, permission } };
  });
}
