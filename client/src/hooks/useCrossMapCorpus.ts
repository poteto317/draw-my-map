"use client";

import { useMemo, useState } from "react";
import {
  composeCrossMapCorpus,
  createCurrentMapSnapshot,
  createEmptyCrossMapCorpus,
  otherMapsCorpusKey,
  type CrossMapCorpus,
} from "@/domain/mapLibrary/crossMapCorpus";
import type { MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
import {
  getMapUserMeta,
  isMapArchived,
  type MapLibraryMetaV1,
} from "@/domain/mapLibrary/mapLibraryMetaModel";
import {
  readOtherMapsCorpus,
  type ReadOtherMapsCorpusInput,
} from "@/services/persistence/mapLibraryCorpusReader";
import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";
import type { Node } from "@/types/node";

export type UseCrossMapCorpusOptions = {
  readonly enabled: boolean;
  readonly corpusRefreshKey: number;
  readonly maps: readonly MapIndexEntry[];
  readonly currentMapId: string;
  readonly currentMapName: string;
  readonly currentNodes: readonly Node[];
  readonly storage: MapLibraryStorage;
  readonly storageMode: "persistent" | "protected";
  readonly libraryMeta: MapLibraryMetaV1;
};

export type UseCrossMapCorpusResult = {
  readonly corpus: CrossMapCorpus;
};

// 検索に影響する項目のキーが変わったときだけ、合成に使う値を差し替える。
function useCorpusSnapshot<T>(key: string | null, value: T): T {
  const [snapshot, setSnapshot] = useState({ key, value });
  if (snapshot.key === key) return snapshot.value;
  setSnapshot({ key, value });
  return value;
}

// React Compiler のメモ化後も、閉じた状態と再取得の世代を読み取り処理の入力に含める。
type OtherMapsReadRequest = ReadOtherMapsCorpusInput & { readonly corpusRefreshKey: number };

function readRequestedMaps(request: OtherMapsReadRequest | null) {
  return request === null ? null : readOtherMapsCorpus(request);
}

// 他マップのスナップショットをキャッシュし、現在マップの編集・自動保存では再読込せず合成だけを軽量に行う。
// 他マップの増減・名前や更新日時の変化・現在マップの切り替え・再取得要求 では読み直す。
// 無効時は空、保護モードで有効なときは現在マップのみを返す（L-002）。
export function useCrossMapCorpus({
  enabled,
  corpusRefreshKey,
  maps,
  currentMapId,
  currentMapName,
  currentNodes,
  storage,
  storageMode,
  libraryMeta,
}: UseCrossMapCorpusOptions): UseCrossMapCorpusResult {
  const [emptyResult] = useState<UseCrossMapCorpusResult>(() => ({
    corpus: createEmptyCrossMapCorpus(),
  }));
  // 自動保存で現在マップの更新日時が一覧に反映されても、他マップのキーが同じなら再利用する。
  const includeOthers = enabled && storageMode === "persistent";
  const mapsKey = includeOthers ? otherMapsCorpusKey(maps, currentMapId) : null;
  const corpusMaps = useCorpusSnapshot(mapsKey, includeOthers ? maps : null);

  const mapArchiveKey = useMemo(() => {
    if (!enabled) return null;
    if (corpusMaps === null) {
      // 保護モードでは現在の一件だけを比較し、通常時の JSON 配列とは区別する。
      const archived = isMapArchived(getMapUserMeta(libraryMeta, currentMapId));
      return `protected:${currentMapId}:${archived}`;
    }
    return JSON.stringify(
      corpusMaps.map((entry) => [
        entry.id,
        isMapArchived(getMapUserMeta(libraryMeta, entry.id)),
      ]),
    );
  }, [enabled, corpusMaps, currentMapId, libraryMeta]);
  // お気に入りやメタデータの参照だけが変わっても被リンクの集計結果を再利用する。
  const archiveMeta = useCorpusSnapshot(mapArchiveKey, enabled ? libraryMeta : null);

  const otherMapsCorpus = useMemo(
    () => readRequestedMaps(corpusMaps === null ? null : {
      maps: corpusMaps,
      currentMapId,
      storage,
      corpusRefreshKey,
    }),
    [corpusMaps, currentMapId, storage, corpusRefreshKey],
  );

  return useMemo(() => {
    if (archiveMeta === null) return emptyResult;
    const current = { currentMapId, currentMapName, currentNodes, libraryMeta: archiveMeta };
    const corpus = otherMapsCorpus === null
      ? { readableMaps: [createCurrentMapSnapshot(current)], unreadableMaps: [] }
      : composeCrossMapCorpus({ ...current, otherMapsCorpus });
    return { corpus };
  }, [emptyResult, otherMapsCorpus, currentMapId, currentMapName, currentNodes, archiveMeta]);
}
