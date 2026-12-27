import type { ShareResult } from "@/domain/share/shareResult";
import {
  encodeDocumentJson,
  recoverArtifactUpdate,
} from "@/server/collab/collabDocumentCodec";
import type { CollabStore } from "@/server/collab/collabStore";

/** 開始に使う文書を、前回の成果物か渡された JSON から選び、Yjs の update にする */
export async function resolveSeedUpdate(
  store: Pick<CollabStore, "findLatestEndedWithArtifact" | "getArtifact">,
  input: {
    ownerUserId: string;
    localMapId: string;
    documentJson?: string;
    seedFromArtifact?: boolean;
  },
): Promise<ShareResult<{ update: Uint8Array; omittedNodeCount: number }>> {
  if (input.seedFromArtifact) {
    const previous = await store.findLatestEndedWithArtifact(
      input.ownerUserId,
      input.localMapId,
    );
    if (!previous?.artifactR2Key) {
      return { ok: false, reason: "export-empty" };
    }
    const artifact = await store.getArtifact(previous.artifactR2Key);
    if (!artifact || artifact.byteLength === 0) {
      // 空で上書きしない
      return { ok: false, reason: "export-empty" };
    }
    // 過去の全書き直しで膨らんだ成果物を、JSON を通して作り直してから seed にする（#120）
    const recovered = recoverArtifactUpdate(artifact);
    if (!recovered.ok) return recovered;
    const recompacted = encodeDocumentJson(recovered.value.documentJson);
    if (!recompacted.ok) return recompacted;
    return {
      ok: true,
      value: { update: recompacted.value, omittedNodeCount: recovered.value.omittedNodeCount },
    };
  }

  if (typeof input.documentJson !== "string") {
    return { ok: false, reason: "invalid-request" };
  }
  const encoded = encodeDocumentJson(input.documentJson);
  if (!encoded.ok) return encoded;
  return { ok: true, value: { update: encoded.value, omittedNodeCount: 0 } };
}
