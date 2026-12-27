import type { ShareResult } from "@/domain/share/shareResult";
import { guardStorage } from "@/server/common/guardStorage";
import { loadShareDocumentFromRevision } from "@/server/share/loadShareDocumentFromRevision";
import type { SharedMapRecord } from "@/server/share/shareRecords";
import type { ShareStore } from "@/server/share/shareStore";

/**
 * マップの現在のリビジョンを引き、文書の照合と復号は loadShareDocumentFromRevision に渡す。
 * 未公開・リビジョン無しは not-found。getRevision の例外は storage-error。
 */
export async function loadCurrentShareDocument(
  store: ShareStore,
  map: SharedMapRecord,
): Promise<ShareResult<{ documentJson: string }>> {
  const { currentRevisionId } = map;
  if (currentRevisionId === null) {
    return { ok: false, reason: "not-found" };
  }
  return guardStorage(async () => {
    const revision = await store.getRevision(currentRevisionId);
    if (!revision) return { ok: false, reason: "not-found" };
    return loadShareDocumentFromRevision(store, {
      r2Key: revision.r2Key,
      contentSha256: revision.contentSha256,
    });
  });
}
