import type { ShareLocalMetaRead, ShareLocalMetaValue } from "@/domain/share/shareLocalMeta";
import type { ShareLocalMetaPersistResult } from "@/domain/share/shareLocalMetaPersist";
import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";
import {
  clearShareLocalMetaForMap,
  readShareLocalMeta,
  writeShareLocalMetaForMap,
} from "@/services/persistence/shareLocalMetaStorage";

export function presentMetaValue(localMeta: ShareLocalMetaRead): ShareLocalMetaValue | null {
  return localMeta.status === "present" ? localMeta.value : null;
}

const STORAGE_UNAVAILABLE_PERSIST: ShareLocalMetaPersistResult = {
  ok: false,
  kind: "read-error",
  error: "storage-unavailable",
};

/** storage === null のときの読取／書込失敗写像を 1 箇所に閉じる */
function withShareStorage<T>(
  getStorage: () => MapLibraryStorage | null,
  onUnavailable: T,
  op: (storage: MapLibraryStorage) => T,
): T {
  const storage = getStorage();
  if (storage === null) return onUnavailable;
  return op(storage);
}

function mapLocalMetaWriteResult(
  result: ReturnType<typeof writeShareLocalMetaForMap>,
): ShareLocalMetaPersistResult {
  if (result.status === "ok") return { ok: true };
  if (result.status === "skipped-read-error") {
    return { ok: false, kind: "read-error", error: result.error };
  }
  return {
    ok: false,
    kind: "write-error",
    error: result.status === "quota-exceeded" ? "quota-exceeded" : result.error,
  };
}

export function readMeta(getStorage: () => MapLibraryStorage | null, mapId: string): ShareLocalMetaRead {
  return withShareStorage(
    getStorage,
    { status: "read-error", error: "storage-unavailable" },
    (storage) => readShareLocalMeta(storage, mapId),
  );
}

export function writeMeta(
  getStorage: () => MapLibraryStorage | null,
  mapId: string,
  value: ShareLocalMetaValue,
): ShareLocalMetaPersistResult {
  return withShareStorage(getStorage, STORAGE_UNAVAILABLE_PERSIST, (storage) =>
    mapLocalMetaWriteResult(writeShareLocalMetaForMap(storage, mapId, value)),
  );
}

export function clearMeta(
  getStorage: () => MapLibraryStorage | null,
  mapId: string,
): ShareLocalMetaPersistResult {
  return withShareStorage(getStorage, STORAGE_UNAVAILABLE_PERSIST, (storage) =>
    mapLocalMetaWriteResult(clearShareLocalMetaForMap(storage, mapId)),
  );
}
