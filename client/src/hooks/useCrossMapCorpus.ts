"use client";

import { useMemo, useState } from "react";
import {
  composeCrossMapCorpus,
  createEmptyOtherMapsCorpus,
  otherMapsCorpusKey,
  type CrossMapCorpus,
} from "@/domain/mapLibrary/crossMapCorpus";
import type { MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
import {
  getMapUserMeta,
  isMapArchived,
  type MapLibraryMetaV1,
} from "@/domain/mapLibrary/mapLibraryMetaModel";
import { readOtherMapsCorpus } from "@/services/persistence/mapLibraryCorpusReader";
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
function useCorpusSnapshot<T>(key: string, value: T): T {
  const [snapshot, setSnapshot] = useState({ key, value });
  if (snapshot.key === key) return snapshot.value;
  setSnapshot({ key, value });
  return value;
}

// 他マップのスナップショットをキャッシュし、現在マップの編集・自動保存では再読込せず合成だけを軽量に行う。
// 他マップの増減・名前や更新日時の変化・現在マップの切り替え・再取得要求 では読み直す。
// 保護モード時はストレージを読まず空の他マップコーパスを返す（L-002）。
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
  // 自動保存のたびにインデックス（現在マップの updatedAt）が変わり maps が新しい配列になるので、maps そのものではなく
  // 他マップの内容に影響する項目のキーが変わったときだけ、読み込みに使う maps を差し替える（描画中の state 更新で揃える）
  const mapsKey = otherMapsCorpusKey(maps, currentMapId);
  const corpusMaps = useCorpusSnapshot(mapsKey, maps);

  const mapArchiveKey = useMemo(
    () => JSON.stringify(
      corpusMaps.map((entry) => [
        entry.id,
        isMapArchived(getMapUserMeta(libraryMeta, entry.id)),
      ]),
    ),
    [corpusMaps, libraryMeta],
  );
  // 合成で参照するのはアーカイブ状態のみ。お気に入り等の変更では再合成しない。
  const archiveMeta = useCorpusSnapshot(mapArchiveKey, libraryMeta);

  const otherMapsCorpus = useMemo(() => {
    if (!enabled || storageMode === "protected") {
      return createEmptyOtherMapsCorpus();
    }
    // 検索・リンク切れ検出を開くたび、同じインデックスでも再取得する。
    void corpusRefreshKey;
    return readOtherMapsCorpus({
      maps: corpusMaps,
      currentMapId,
      storage,
    });
  }, [enabled, corpusMaps, currentMapId, storage, storageMode, corpusRefreshKey]);

  const corpus = useMemo(
    () =>
      composeCrossMapCorpus({
        otherMapsCorpus,
        currentMapId,
        currentMapName,
        currentNodes,
        libraryMeta: archiveMeta,
      }),
    [otherMapsCorpus, currentMapId, currentMapName, currentNodes, archiveMeta],
  );

  return { corpus };
}
