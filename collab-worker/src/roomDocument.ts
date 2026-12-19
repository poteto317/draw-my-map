import { COLLAB_MAX_MESSAGE_BYTES } from "./constants.js";

// KV ベースの DO でも各値を 128 KiB 未満に収め、全断片とメタデータを一括で確定する。
const CHUNK_BYTES = 64 * 1024;
type Metadata = { sessionId: string; length: number };

export function storeDocument(storage: DurableObjectStorage, sessionId: string, update: Uint8Array) {
  const entries: Record<string, Metadata | Uint8Array> = {
    document: { sessionId, length: update.length },
  };
  for (let offset = 0; offset < update.length; offset += CHUNK_BYTES) {
    entries[`doc:${offset}`] = update.slice(offset, offset + CHUNK_BYTES);
  }
  return storage.put(entries);
}

export async function loadDocument(storage: DurableObjectStorage) {
  const meta = await storage.get<Metadata>("document");
  if (!meta) return null;
  const { length, sessionId } = meta;
  if (!Number.isSafeInteger(length) || length <= 0 || length > COLLAB_MAX_MESSAGE_BYTES || !sessionId) {
    throw new Error("invalid-room-document");
  }
  const update = new Uint8Array(length);
  const reads: Promise<void>[] = [];
  for (let offset = 0; offset < length; offset += CHUNK_BYTES) {
    reads.push(storage.get<Uint8Array>(`doc:${offset}`).then((chunk) => {
      if (chunk?.length !== Math.min(CHUNK_BYTES, length - offset)) throw new Error("missing-room-chunk");
      update.set(chunk, offset);
    }));
  }
  await Promise.all(reads);
  return { sessionId, update };
}
