import {
  addMapEntry,
  createMapIndexEntry,
  type MapIndexV1,
} from "@/domain/mapLibrary/mapIndex";
import {
  pickNewMapId,
  removeMapBody,
  writeMapBody,
  writeMapIndex,
  type MapLibraryStorage,
} from "./mapLibraryStorage";
import { hasStoredMapViewBookmarks } from "./mapViewBookmarkStorage";

export type NewMapInput = {
  index: MapIndexV1;
  // 検証済みの名前
  name: string;
  nowIso: string;
  generateId: () => string;
  // null なら本体を書かない
  bodyJson: string | null;
};

export type NewMapWriteResult =
  | { ok: true; id: string; index: MapIndexV1 }
  | { ok: false; reason: "id-unavailable" | "write-failed" };

// 新しいマップを本体 → インデックスの順に書く。インデックスを書けなければ、書いた本体を消す
export function writeNewMap(
  storage: MapLibraryStorage,
  { index, name, nowIso, generateId, bodyJson }: NewMapInput,
): NewMapWriteResult {
  // 表示ブックマークのキーは ID と作成日時の組なので、残っている組も使用済みとして避ける
  const id = pickNewMapId(storage, index, generateId, (candidate) =>
    hasStoredMapViewBookmarks(storage, { id: candidate, createdAt: nowIso }));
  if (id === null) {
    return { ok: false, reason: "id-unavailable" };
  }
  if (bodyJson !== null && !writeMapBody(storage, id, bodyJson).ok) {
    return { ok: false, reason: "write-failed" };
  }
  const next = addMapEntry(index, createMapIndexEntry(id, name, nowIso));
  if (!writeMapIndex(storage, next).ok) {
    if (bodyJson !== null) removeMapBody(storage, id);
    return { ok: false, reason: "write-failed" };
  }
  return { ok: true, id, index: next };
}
