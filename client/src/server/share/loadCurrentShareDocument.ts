import type { ShareResult } from "@/domain/share/shareResult";
import { loadShareDocumentFromRevision } from "@/server/share/loadShareDocumentFromRevision";
import type { SharedMapRecord, ShareStore } from "@/server/share/shareStore";

/**
 * マップの現在のリビジョンを引き、文書の照合と復号は loadShareDocumentFromRevision に渡す。
 * 未公開・リビジョン無しは not-found。getRevision の例外は storage-error。
 */
export async function loadCurrentShareDocument(
  store: ShareStore,
  map: SharedMapRecord,
): Promise<ShareResult<{ documentJson: string }>> {
  if (map.currentRevisionId === null) {
    return { ok: false, reason: "not-found" };
  }
  try {
    const revision = await store.getRevision(map.currentRevisionId);
    if (!revision) return { ok: false, reason: "not-found" };
    return await loadShareDocumentFromRevision(store, {
      r2Key: revision.r2Key,
      contentSha256: revision.contentSha256,
    });
  } catch {
    return { ok: false, reason: "storage-error" };
  }
}
