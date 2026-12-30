import { sortMapEntriesForDisplay, type MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
import {
  getMapUserMeta,
  isMapArchived,
  type MapLibraryMetaV1,
} from "./mapLibraryMetaModel";
import type { Node } from "@/types/node";

export type ReadableMapBodySnapshot = {
  readonly mapId: string;
  readonly mapName: string;
  readonly isCurrent: boolean;
  readonly nodes: readonly Node[];
};

export type ReadableMapSnapshot = ReadableMapBodySnapshot & {
  readonly isArchived: boolean;
};

export type UnreadableMapInfo = {
  readonly mapId: string;
  readonly mapName: string;
  readonly reason: "read-error" | "corrupt";
};

export type OtherMapsCorpus = {
  readonly readableMaps: readonly ReadableMapBodySnapshot[];
  readonly unreadableMaps: readonly UnreadableMapInfo[];
};

export type CrossMapCorpus = {
  readonly readableMaps: readonly ReadableMapSnapshot[];
  readonly unreadableMaps: readonly UnreadableMapInfo[];
};

export type ComposeCrossMapCorpusInput = {
  readonly otherMapsCorpus: OtherMapsCorpus;
  readonly currentMapId: string;
  readonly currentMapName: string;
  readonly currentNodes: readonly Node[];
  readonly libraryMeta: MapLibraryMetaV1;
};

// 呼び出しごとに新しいオブジェクトと配列参照を返す（L-461）
export function createEmptyCrossMapCorpus(): CrossMapCorpus {
  return {
    readableMaps: [],
    unreadableMaps: [],
  };
}

// 他マップのコーパス（readOtherMapsCorpus の結果）を読み直すべきかを決めるキー。現在マップ以外の項目を表示順に並べ、
// 内容に影響する id・name・updatedAt（本体が置き換わると変わる）だけで作る。現在マップの項目は含めないので、
// 自動保存で現在マップの updatedAt が変わっても（表示順の先頭へ移っても）キーは変わらない
export function otherMapsCorpusKey(maps: readonly MapIndexEntry[], currentMapId: string): string {
  const others = sortMapEntriesForDisplay(maps).filter((entry) => entry.id !== currentMapId);
  return JSON.stringify([currentMapId, others.map((entry) => [entry.id, entry.name, entry.updatedAt])]);
}

export function createCurrentMapSnapshot(
  input: Omit<ComposeCrossMapCorpusInput, "otherMapsCorpus">,
): ReadableMapSnapshot {
  const { currentMapId, currentMapName, currentNodes, libraryMeta } = input;
  return {
    mapId: currentMapId,
    mapName: currentMapName,
    isCurrent: true,
    isArchived: isMapArchived(getMapUserMeta(libraryMeta, currentMapId)),
    nodes: currentNodes,
  };
}

// 現在マップを先頭に置き、後ろに他マップを連結した横断コーパスを組み立てる
export function composeCrossMapCorpus(
  input: ComposeCrossMapCorpusInput,
): CrossMapCorpus {
  const { otherMapsCorpus, currentMapId, libraryMeta } = input;
  const otherReadable = otherMapsCorpus.readableMaps
    .filter((snapshot) => snapshot.mapId !== currentMapId)
    .map((snapshot) => ({
      ...snapshot,
      isArchived: isMapArchived(getMapUserMeta(libraryMeta, snapshot.mapId)),
    }));

  return {
    readableMaps: [
      createCurrentMapSnapshot(input),
      ...otherReadable,
    ],
    unreadableMaps: otherMapsCorpus.unreadableMaps.filter(
      (info) => info.mapId !== currentMapId,
    ),
  };
}
