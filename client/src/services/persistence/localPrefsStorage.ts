import {
  getBrowserMapLibraryStorage,
  type MapLibraryStorage,
} from "./mapLibraryStorage";

function createInMemoryStorage(): MapLibraryStorage {
  const memory = new Map<string, string>();
  return {
    get length() {
      return memory.size;
    },
    key(index: number) {
      return [...memory.keys()][index] ?? null;
    },
    getItem(key: string) {
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      memory.set(key, value);
    },
    removeItem(key: string) {
      memory.delete(key);
    },
  };
}

// 描画のたびに作り直すと書いた値が失われるので、ページで1つだけ持つ
let fallbackStorage: MapLibraryStorage | null = null;

/** localStorage。使えないときは、ページを開いている間だけ値を保つメモリの代替（常に同じもの） */
export function resolveLocalPrefsStorage(): MapLibraryStorage {
  const browserStorage = getBrowserMapLibraryStorage();
  if (browserStorage !== null) return browserStorage;
  fallbackStorage ??= createInMemoryStorage();
  return fallbackStorage;
}
