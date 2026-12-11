import { createHash } from "node:crypto";
import type { ShareResult } from "@/domain/share/shareResult";

/**
 * 取得済みのバイト列を contentSha256 と照合し、UTF-8 の文書 JSON にする。
 * 空でない文字列のときだけ照合する。不一致は storage-error で、中身は返さない。
 * R2 の読み取りと欠落（not-found）は呼び出し側。
 */
export function shareDocumentJsonFromBytes(
  bytes: Uint8Array,
  contentSha256: unknown,
): ShareResult<{ documentJson: string }> {
  if (typeof contentSha256 === "string" && contentSha256.length > 0) {
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    if (actualSha256 !== contentSha256) {
      return { ok: false, reason: "storage-error" };
    }
  }
  return {
    ok: true,
    value: { documentJson: new TextDecoder().decode(bytes) },
  };
}
