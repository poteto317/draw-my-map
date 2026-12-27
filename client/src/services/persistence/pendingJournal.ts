import type { MapLibraryStorage } from "@/types/mapStorageSession";
import { BRANCH_MOVE_JOURNAL_KEY } from "./branchMoveJournal";
import { LIBRARY_RESTORE_JOURNAL_KEY } from "./libraryRestoreJournal";

// 読み取りの失敗をどう扱うかは呼び出し側ごとに違うので、例外はそのまま投げる。
export function hasPendingJournal(storage: MapLibraryStorage): boolean {
  return storage.getItem(BRANCH_MOVE_JOURNAL_KEY) !== null ||
    storage.getItem(LIBRARY_RESTORE_JOURNAL_KEY) !== null;
}

/** 進行中の枝移動・ライブラリ復元ジャーナルがあるか（読取失敗時は安全側で true） */
export function hasActiveJournal(storage: MapLibraryStorage): boolean {
  try {
    return hasPendingJournal(storage);
  } catch {
    return true;
  }
}
