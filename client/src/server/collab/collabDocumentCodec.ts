import * as Y from "yjs";
import { recoverArtifactDocument, yDocToMapDocument } from "@/domain/collab/mapDocumentYjsRead";
import { mapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import {
  parseMapDocumentJson,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import type { ShareResult } from "@/domain/share/shareResult";

/**
 * MapDocument JSON ↔ Yjs update の純変換（collabService の I/O オーケストレーションから分離）。
 */
export function encodeDocumentJson(documentJson: string): ShareResult<Uint8Array> {
  const parsed = parseMapDocumentJson(documentJson);
  if (!parsed.ok) return { ok: false, reason: "invalid-document" };
  const ydocResult = mapDocumentToYDoc(parsed.value);
  if (!ydocResult.ok) return { ok: false, reason: ydocResult.reason };
  try {
    return { ok: true, value: Y.encodeStateAsUpdate(ydocResult.value) };
  } catch {
    return { ok: false, reason: "encode-error" };
  }
}

export function decodeYjsUpdate(update: Uint8Array): ShareResult<string> {
  const result = readUpdate(update, yDocToMapDocument);
  return result.ok ? { ok: true, value: result.value.documentJson } : result;
}

type ArtifactResult =
  | { ok: true; value: { documentJson: string; omittedNodeCount: number } }
  | { ok: false; reason: string; omittedNodeCount?: number };

export function recoverArtifactUpdate(update: Uint8Array): ArtifactResult {
  return readUpdate(update, recoverArtifactDocument);
}

function readUpdate(update: Uint8Array, project: typeof yDocToMapDocument): ArtifactResult {
  if (update.byteLength === 0) {
    return { ok: false, reason: "export-empty" };
  }
  try {
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, update);
    const docResult = project(ydoc);
    if (!docResult.ok) {
      // invalid-document / decode-error / id-collision を export-empty に潰さない
      return { ok: false, reason: docResult.reason };
    }
    const omittedNodeCount = ydoc.getMap("nodes").size - docResult.value.nodes.length;
    // 空ノード文書を成功として localStorage 上書きさせない（L-002）
    if (docResult.value.nodes.length === 0) {
      return omittedNodeCount > 0
        ? { ok: false, reason: "invalid-document", omittedNodeCount }
        : { ok: false, reason: "export-empty" };
    }
    return { ok: true, value: { documentJson: serializeMapDocument(docResult.value), omittedNodeCount } };
  } catch {
    return { ok: false, reason: "decode-error" };
  }
}

/**
 * Yjs update を MapDocument の JSON に戻してから新しい Y.Doc の update にする（tombstone を落とす）。
 * JSON に戻せなければ decodeYjsUpdate の理由（export-empty / invalid-document / decode-error など）を返す。
 */
export function recompactYjsUpdate(update: Uint8Array): ShareResult<Uint8Array> {
  const documentJson = decodeYjsUpdate(update);
  if (!documentJson.ok) return documentJson;
  return encodeDocumentJson(documentJson.value);
}

/** 送信された差分が、既に保存済みの Yjs 状態にすべて含まれているか確認する。 */
export function includesYjsUpdate(snapshot: Uint8Array, update: Uint8Array): boolean {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    const before = Y.encodeStateAsUpdate(doc);
    Y.applyUpdate(doc, update);
    const after = Y.encodeStateAsUpdate(doc);
    return before.length === after.length && before.every((byte, i) => byte === after[i]);
  } catch {
    return false;
  } finally {
    doc.destroy();
  }
}
