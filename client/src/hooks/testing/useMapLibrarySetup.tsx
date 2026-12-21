import { StrictMode } from "react";
import { renderHook } from "@testing-library/react";
import {
  decodeMapIndex,
  encodeMapIndex,
  type MapIndexEntry,
  type MapIndexV1,
} from "@/domain/mapLibrary/mapIndex";
import { decodeMapLibraryMeta, type MapLibraryMetaV1 } from "@/domain/mapLibrary/mapLibraryMeta";
import {
  decodeMapTrashIndex,
  type MapTrashEntry,
  type MapTrashIndexV1,
} from "@/domain/mapLibrary/mapTrash";
import { useMapLibrary, type MapLibraryDeps } from "@/hooks/useMapLibrary";
import { MAP_INDEX_STORAGE_KEY, mapBodyKey } from "@/services/persistence/mapLibraryStorage";
import { MAP_LIBRARY_META_STORAGE_KEY } from "@/services/persistence/mapLibraryMetaStorage";
import { MAP_TRASH_INDEX_KEY } from "@/services/persistence/mapTrashStorage";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";

export const EMPTY_V3 = '{"version":3,"layoutMode":"manual","nodes":[]}';
export const BACKUP_FILE_JSON = JSON.stringify({
  format: "draw-my-map-library-backup", version: 1, exportedAt: "2026-10-21T03:04:05.000Z",
  currentMapId: "source", maps: [{
    id: "source", name: "移行元", createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z", document: JSON.parse(EMPTY_V3),
  }],
});

export function backupFile(text: () => Promise<string> = async () => BACKUP_FILE_JSON): File {
  const file = new File([BACKUP_FILE_JSON], "backup.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: text });
  return file;
}

export const NOW = "2026-10-21T03:04:05.000Z";
export const SEED_TIMESTAMP = "2026-01-01T00:00:00.000Z";
export const LEGACY_JSON = `{
  "version": 2,
  "layoutMode": "manual",
  "nodes": []
}\n`;

export function entry(id: string, name: string): MapIndexEntry {
  return { id, name, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP };
}

// map-1（本体あり・開いている）と map-2（本体あり）の2件
export function twoMapsInitial(extra: Record<string, string> = {}): Record<string, string> {
  const index: MapIndexV1 = {
    version: 1,
    currentMapId: "map-1",
    maps: [entry("map-1", "マップ 1"), entry("map-2", "マップ 2")],
    legacyCleanupPending: false,
  };
  return {
    [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
    [mapBodyKey("map-1")]: "body-1",
    [mapBodyKey("map-2")]: "body-2",
    ...extra,
  };
}

// A（開いている）、B（12:00 更新）、C（11:00 更新）の3件。次に開くマップの取り違えを
// 検出できるよう、配列では C を B より前に置く（L-170）
export function threeMapsInitial(extra: Record<string, string> = {}): Record<string, string> {
  const index: MapIndexV1 = {
    version: 1,
    currentMapId: "map-a",
    maps: [
      entry("map-a", "A"),
      { ...entry("map-c", "C"), updatedAt: "2026-10-20T11:00:00.000Z" },
      { ...entry("map-b", "B"), updatedAt: "2026-10-20T12:00:00.000Z" },
    ],
    legacyCleanupPending: false,
  };
  return {
    [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
    [mapBodyKey("map-a")]: "body-a",
    [mapBodyKey("map-b")]: "body-b",
    [mapBodyKey("map-c")]: "body-c",
    ...extra,
  };
}

// 1件だけ（本体あり・開いている）
export function singleMapInitial(extra: Record<string, string> = {}): Record<string, string> {
  const index: MapIndexV1 = {
    version: 1,
    currentMapId: "only",
    maps: [entry("only", "唯一")],
    legacyCleanupPending: false,
  };
  return {
    [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
    [mapBodyKey("only")]: "body-only",
    ...extra,
  };
}

export function idSequence(ids: readonly string[]): () => string {
  let next = 0;
  return () => {
    const id = ids[next] ?? `generated-${next}`;
    next += 1;
    return id;
  };
}

export function setup(
  options: {
    initial?: Record<string, string>;
    ids?: readonly string[];
    strict?: boolean;
    failRemoveItem?: (key: string) => boolean;
    beforeRemoveItem?: (key: string) => void;
    onGenerateId?: () => void;
    failSetItem?: (key: string, value: string) => boolean;
    failSetItemError?: string;
    now?: () => Date;
    // 真を返すキーの getItem は SecurityError を投げる（読めないストレージの再現）
    throwOnGetItem?: (key: string) => boolean;
  } = {},
) {
  let failIndexWrite = false;
  const recording = createRecordingStorage({
    initial: options.initial,
    failSetItem: (key, value) =>
      (failIndexWrite && key === MAP_INDEX_STORAGE_KEY) ||
      Boolean(options.failSetItem?.(key, value)),
    failSetItemError: options.failSetItemError,
    failRemoveItem: options.failRemoveItem,
    beforeRemoveItem: options.beforeRemoveItem,
  });
  if (options.throwOnGetItem !== undefined) {
    const throwOnGetItem = options.throwOnGetItem;
    const originalGetItem = recording.storage.getItem.bind(recording.storage);
    recording.storage.getItem = (key: string) => {
      if (throwOnGetItem(key)) throw new DOMException("blocked", "SecurityError");
      return originalGetItem(key);
    };
  }
  const generateId = idSequence(options.ids ?? []);
  const deps: MapLibraryDeps = {
    getStorage: () => recording.storage,
    now: () => options.now?.() ?? new Date(NOW),
    generateId: () => {
      options.onGenerateId?.();
      return generateId();
    },
  };
  const rendered = renderHook(() => useMapLibrary(deps), {
    wrapper: options.strict ? StrictMode : undefined,
  });
  return {
    ...recording,
    ...rendered,
    setFailIndexWrite: (fail: boolean) => {
      failIndexWrite = fail;
    },
  };
}

export function readyView(view: ReturnType<typeof useMapLibrary>["view"]) {
  if (view.status !== "ready") {
    throw new Error("view が ready ではありません。");
  }
  return view;
}

export function storedIndex(entries: Record<string, string>): MapIndexV1 {
  const decoded = decodeMapIndex(entries[MAP_INDEX_STORAGE_KEY]);
  if (decoded.kind !== "ok") {
    throw new Error("インデックスを読めません。");
  }
  return decoded.index;
}

export function storedTrashIndex(entries: Record<string, string>): MapTrashIndexV1 {
  const decoded = decodeMapTrashIndex(entries[MAP_TRASH_INDEX_KEY]);
  if (decoded.kind !== "ok") {
    throw new Error("ゴミ箱インデックスを読めません。");
  }
  return decoded.index;
}

export function storedLibraryMeta(entries: Record<string, string>): MapLibraryMetaV1 {
  const decoded = decodeMapLibraryMeta(entries[MAP_LIBRARY_META_STORAGE_KEY] ?? null);
  if (!decoded.ok) {
    throw new Error("ライブラリメタデータを読めません。");
  }
  return decoded.meta;
}

export function trashEntry(overrides: Partial<MapTrashEntry> = {}): MapTrashEntry {
  return {
    id: "trash-1",
    originalMapId: "trash-1",
    name: "削除済みマップ",
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    deletedAt: "2026-10-10T00:00:00.000Z",
    expiresAt: "2026-11-09T00:00:00.000Z",
    hasBody: true,
    ...overrides,
  };
}
