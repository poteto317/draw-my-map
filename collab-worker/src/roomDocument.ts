import { COLLAB_MAX_MESSAGE_BYTES } from "./constants.js";

// KV ベースの DO でも各値を 128 KiB 未満に収め、全断片とメタデータを一括で確定する。
const CHUNK_BYTES = 64 * 1024;
const UPDATE_PREFIX = "upd:";
/** generation が無いのは、差分を持たない旧形式 */
type Metadata = { sessionId: string; length: number; generation?: number };

export type StoredUpdate = { index: number; update: Uint8Array };

// 前後の世代が互いの差分を上書きしないよう、世代の偶奇で枠を分けて交互に使い回す。
function updateSlot(generation: number): string {
  return `${UPDATE_PREFIX}${generation % 2}:`;
}

export async function storeDocument(
  storage: DurableObjectStorage,
  sessionId: string,
  update: Uint8Array,
  generation: number,
): Promise<void> {
  const entries: Record<string, Metadata | Uint8Array> = {
    document: { sessionId, length: update.length, generation },
  };
  for (let offset = 0; offset < update.length; offset += CHUNK_BYTES) {
    entries[`doc:${offset}`] = update.slice(offset, offset + CHUNK_BYTES);
  }
  await storage.put(entries);
}

export async function storeDocumentUpdate(
  storage: DurableObjectStorage,
  generation: number,
  index: number,
  update: Uint8Array,
): Promise<void> {
  await storage.put(`${updateSlot(generation)}${String(index).padStart(6, "0")}`, { generation, update });
}

/** generation は旧形式なら null（差分は読まない）。updates は同じ世代、nextUpdates は 1 つ新しい世代の差分で、どちらも番号順 */
export async function loadDocument(storage: DurableObjectStorage) {
  const meta = await storage.get<Metadata>("document");
  if (!meta) return null;
  const { length, sessionId, generation = null } = meta;
  if (!Number.isSafeInteger(length) || length <= 0 || length > COLLAB_MAX_MESSAGE_BYTES || !sessionId ||
      (meta.generation !== undefined && !isGeneration(meta.generation))) {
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
  const [logs] = await Promise.all([
    generation === null ? { updates: [], nextUpdates: [] } : loadUpdates(storage, generation),
    ...reads,
  ]);
  return { sessionId, update, generation, ...logs };
}

function isGeneration(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

async function loadUpdates(storage: DurableObjectStorage, generation: number) {
  const updates: StoredUpdate[] = [];
  const nextUpdates: StoredUpdate[] = [];
  const stored = await storage.list<{ generation?: unknown; update?: unknown } | null>({ prefix: UPDATE_PREFIX });
  for (const [key, value] of stored) {
    const index = /^upd:[01]:(\d{6})$/.exec(key)?.[1];
    if (index === undefined || !isGeneration(value?.generation) || !(value.update instanceof Uint8Array)) {
      throw new Error("invalid-room-document");
    }
    // どちらでもないのは、枠に残っている 2 つ前の世代の差分
    const target = value.generation === generation ? updates
      : value.generation === generation + 1 ? nextUpdates
        : null;
    target?.push({ index: Number(index), update: value.update });
  }
  const byIndex = (a: StoredUpdate, b: StoredUpdate) => a.index - b.index;
  return { updates: updates.sort(byIndex), nextUpdates: nextUpdates.sort(byIndex) };
}
