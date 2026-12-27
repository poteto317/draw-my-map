import type { MapLibraryStorage } from "./mapLibraryStorage";

export type OriginalEntry = {
  key: string;
  /** null は、書く前にキーが無かったこと */
  value: string | null;
};

/**
 * 渡した順に原本へ戻し、すべて戻せたときだけ最後にジャーナルを消す。
 * 1 つ失敗しても残りを戻す。次の起動でやり直せるよう、失敗があればジャーナルを残す
 */
export function restoreOriginals(
  storage: MapLibraryStorage,
  entries: readonly OriginalEntry[],
  journalKey: string,
): boolean {
  let restored = true;
  for (const { key, value } of entries) {
    try {
      if (value === null) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, value);
      }
    } catch {
      restored = false;
    }
  }
  if (!restored) return false;
  try {
    storage.removeItem(journalKey);
    return true;
  } catch {
    return false;
  }
}
