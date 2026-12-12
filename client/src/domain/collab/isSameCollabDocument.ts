import { equalityDeep } from "lib0/function";
import { parseMapDocumentJson, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import type { MapDocumentV3 } from "@/types/mapDocument";

/**
 * 受け取った文書が手元の文書と同じ内容か。両方を同じ読み込みに通して比べる（オブジェクトのキーの順は見ない。
 * ノードなどの配列の順は見る）。読めなければ違うとする。
 */
export function isSameCollabDocument(currentJson: string, received: MapDocumentV3): boolean {
  const current = parseMapDocumentJson(currentJson);
  const next = parseMapDocumentJson(serializeMapDocument(received));
  return current.ok && next.ok && equalityDeep(current.value, next.value);
}
