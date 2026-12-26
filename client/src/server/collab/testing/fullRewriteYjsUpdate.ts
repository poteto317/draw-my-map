import * as Y from "yjs";
import { mapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import type { MapDocumentV3 } from "@/types/mapDocument";

/**
 * テスト専用: 全ノードの Y.Map を rewrites 回作り直した（#120 以前の全書き直しで膨らんだ）Yjs update。
 * 投影すると document と同じ文書になる。
 */
export function createFullRewriteYjsUpdate(document: MapDocumentV3, rewrites: number): Uint8Array {
  const encoded = mapDocumentToYDoc(document);
  if (!encoded.ok) throw new Error(`文書を Y.Doc にできない: ${encoded.reason}`);
  const ydoc = encoded.value;
  const nodes = ydoc.getMap("nodes");
  for (let round = 0; round < rewrites; round++) {
    ydoc.transact(() => {
      for (const current of document.nodes) {
        const yNode = new Y.Map<unknown>();
        for (const [key, value] of Object.entries(current)) {
          if (value !== undefined) yNode.set(key, JSON.parse(JSON.stringify(value)));
        }
        nodes.set(String(current.id), yNode);
      }
    });
  }
  const update = Y.encodeStateAsUpdate(ydoc);
  ydoc.destroy();
  return update;
}
