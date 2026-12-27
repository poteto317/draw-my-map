import type { ShareResult } from "@/domain/share/shareResult";
import { guardStorage } from "@/server/common/guardStorage";
import { shareDocumentJsonFromBytes } from "@/server/share/shareDocumentJsonFromBytes";
import type { ShareStore } from "@/server/share/shareStore";

/**
 * r2Key と contentSha256 が分かっているリビジョンの文書を R2 で読む。
 * 閲覧は JOIN 結果、投稿は getRevision の結果を渡す。
 * バイト列の照合と復号は shareDocumentJsonFromBytes。
 * R2 に無いときは not-found、読み取りの例外は storage-error。
 */
export async function loadShareDocumentFromRevision(
  store: Pick<ShareStore, "getDocument">,
  revision: { r2Key: string; contentSha256: string },
): Promise<ShareResult<{ documentJson: string }>> {
  return guardStorage(async () => {
    const bytes = await store.getDocument(revision.r2Key);
    if (!bytes) return { ok: false, reason: "not-found" };
    return shareDocumentJsonFromBytes(bytes, revision.contentSha256);
  });
}
