import { findMapEntry, type MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
import {
  archiveMapMeta,
  assignMapFolder,
  createEmptyMapLibraryMeta,
  createMapFolder,
  deleteMapFolder,
  formatMapFolderFailure,
  getMapUserMeta,
  unarchiveMapMeta,
  pickUnusedMapFolderId,
  renameMapFolder,
  toggleMapFavorite,
  validateCreateMapFolderName,
  type MapLibraryMetaStatus,
  type MapLibraryMetaV1,
} from "@/domain/mapLibrary/mapLibraryMeta";
import { readLatestLibraryMeta } from "@/hooks/mapLibraryMetaPersistence";
import {
  failedOperation,
  succeededOperation,
  UNCHANGED_OPERATION_RESULT,
  type MapLibraryOperationResult,
  type PersistentLibraryState,
} from "@/hooks/mapLibraryState";
import {
  resetMapLibraryMeta,
  writeMapLibraryMeta,
} from "@/services/persistence/mapLibraryMetaStorage";
import {
  metaStatusBlockedNotice,
  metaWriteFailedNotice,
} from "@/domain/mapLibrary/mapLibraryMessages";

export type LibraryMetaActionOutcome = {
  readonly result: MapLibraryOperationResult;
  readonly nextState?: {
    readonly libraryMeta: MapLibraryMetaV1;
    readonly libraryMetaStatus: MapLibraryMetaStatus;
  };
};

// メタデータを変更する操作の入口。ready でなければ拒否し、ready ならストレージ上の最新を返す。
// 最新が読めない・壊れているときは書き込まず、その状態を画面へ反映して拒否する（起動時の読み込み失敗と同じ扱い）
function resolveReadyMeta(
  current: PersistentLibraryState,
): { readonly ok: true; readonly meta: MapLibraryMetaV1 } | { readonly ok: false; readonly outcome: LibraryMetaActionOutcome } {
  if (current.libraryMetaStatus !== "ready") {
    return {
      ok: false,
      outcome: { result: failedOperation(metaStatusBlockedNotice(current.libraryMetaStatus)) },
    };
  }
  const latest = readLatestLibraryMeta(current);
  if (!latest.ok) {
    return {
      ok: false,
      outcome: {
        nextState: { libraryMeta: current.libraryMeta, libraryMetaStatus: latest.status },
        result: failedOperation(metaStatusBlockedNotice(latest.status)),
      },
    };
  }
  return { ok: true, meta: latest.meta };
}

// 操作の対象のマップを探す。無ければ操作の失敗を返す
function resolveTargetMap(
  current: PersistentLibraryState,
  mapId: string,
): { readonly ok: true; readonly map: MapIndexEntry } | { readonly ok: false; readonly outcome: LibraryMetaActionOutcome } {
  const map = findMapEntry(current.index, mapId);
  if (map === null) {
    return {
      ok: false,
      outcome: {
        result: failedOperation({ kind: "error", message: "対象のマップが見つかりませんでした。" }),
      },
    };
  }
  return { ok: true, map };
}

// メタデータを 1 回だけ書き込む。書き込めなければ次の状態を返さず、画面の状態を変えない（L-001）
function saveMetaChange(
  current: PersistentLibraryState,
  nextMeta: MapLibraryMetaV1,
  successMessage: string,
  extra?: { folderId: string },
): LibraryMetaActionOutcome {
  const written = writeMapLibraryMeta(current.storage, nextMeta);
  if (!written.ok) {
    return { result: failedOperation(metaWriteFailedNotice(written.reason)) };
  }
  return {
    nextState: { libraryMeta: nextMeta, libraryMetaStatus: "ready" },
    result: succeededOperation({ kind: "status", message: successMessage }, false, extra),
  };
}

export function runArchiveMap(
  current: PersistentLibraryState,
  mapId: string,
  nowIso: string,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const found = resolveTargetMap(current, mapId);
  if (!found.ok) return found.outcome;
  const target = found.map;
  if (getMapUserMeta(latestMeta, mapId)?.archivedAt !== undefined) {
    return { result: UNCHANGED_OPERATION_RESULT };
  }
  return saveMetaChange(
    current,
    archiveMapMeta(latestMeta, mapId, nowIso),
    `「${target.name}」をアーカイブしました。`,
  );
}

export function runUnarchiveMap(
  current: PersistentLibraryState,
  mapId: string,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const found = resolveTargetMap(current, mapId);
  if (!found.ok) return found.outcome;
  const target = found.map;
  if (getMapUserMeta(latestMeta, mapId)?.archivedAt === undefined) {
    return { result: UNCHANGED_OPERATION_RESULT };
  }
  return saveMetaChange(
    current,
    unarchiveMapMeta(latestMeta, mapId),
    `「${target.name}」のアーカイブを解除しました。`,
  );
}

export function runToggleFavorite(
  current: PersistentLibraryState,
  mapId: string,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const found = resolveTargetMap(current, mapId);
  if (!found.ok) return found.outcome;
  const target = found.map;
  const nextMeta = toggleMapFavorite(latestMeta, mapId);
  const isFavorite = getMapUserMeta(nextMeta, mapId)?.favorite === true;
  return saveMetaChange(
    current,
    nextMeta,
    isFavorite
      ? `「${target.name}」をお気に入りに追加しました。`
      : `「${target.name}」をお気に入りから外しました。`,
  );
}

export function runAssignFolder(
  current: PersistentLibraryState,
  mapId: string,
  folderId: string | null,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const found = resolveTargetMap(current, mapId);
  if (!found.ok) return found.outcome;
  const target = found.map;
  const assigned = assignMapFolder(latestMeta, mapId, folderId);
  if (!assigned.ok) {
    return {
      result: failedOperation({ kind: "error", message: formatMapFolderFailure(assigned.reason) }),
    };
  }
  const currentFolderId = getMapUserMeta(latestMeta, mapId)?.folderId ?? null;
  if (currentFolderId === folderId) {
    return { result: UNCHANGED_OPERATION_RESULT };
  }
  const folder =
    folderId === null
      ? undefined
      : latestMeta.folders.find((item) => item.id === folderId);
  return saveMetaChange(
    current,
    assigned.meta,
    folder === undefined
      ? `「${target.name}」を未分類に変更しました。`
      : `「${target.name}」をフォルダー「${folder.name}」に移動しました。`,
  );
}

export function runCreateFolder(
  current: PersistentLibraryState,
  rawName: string,
  nowIso: string,
  generateId: () => string,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const validated = validateCreateMapFolderName(latestMeta.folders, rawName);
  if (!validated.ok) {
    return {
      result: failedOperation({ kind: "error", message: formatMapFolderFailure(validated.reason) }),
    };
  }
  const usedIds = new Set(latestMeta.folders.map((folder) => folder.id));
  const id = pickUnusedMapFolderId(usedIds, generateId);
  if (id === null) {
    return {
      result: failedOperation({
        kind: "error",
        message: "新しいフォルダー ID を確保できませんでした。再試行してください。",
      }),
    };
  }
  const created = createMapFolder(latestMeta, id, validated.name, nowIso);
  if (!created.ok) {
    return {
      result: failedOperation({ kind: "error", message: formatMapFolderFailure(created.reason) }),
    };
  }
  return saveMetaChange(
    current,
    created.meta,
    `フォルダー「${created.folder.name}」を作成しました。`,
    { folderId: created.folder.id },
  );
}

export function runRenameFolder(
  current: PersistentLibraryState,
  folderId: string,
  rawName: string,
  nowIso: string,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const existing = latestMeta.folders.find((folder) => folder.id === folderId);
  const renamed = renameMapFolder(latestMeta, folderId, rawName, nowIso);
  if (!renamed.ok) {
    return {
      result: failedOperation({ kind: "error", message: formatMapFolderFailure(renamed.reason) }),
    };
  }
  if (existing !== undefined && existing.name === renamed.folder.name) {
    return { result: UNCHANGED_OPERATION_RESULT };
  }
  return saveMetaChange(
    current,
    renamed.meta,
    `フォルダー名を「${renamed.folder.name}」に変更しました。`,
  );
}

export function runDeleteFolder(
  current: PersistentLibraryState,
  folderId: string,
): LibraryMetaActionOutcome {
  const resolved = resolveReadyMeta(current);
  if (!resolved.ok) return resolved.outcome;
  const latestMeta = resolved.meta;
  const target = latestMeta.folders.find((folder) => folder.id === folderId);
  const deleted = deleteMapFolder(latestMeta, folderId);
  if (!deleted.ok) {
    return {
      result: failedOperation({ kind: "error", message: formatMapFolderFailure(deleted.reason) }),
    };
  }
  return saveMetaChange(
    current,
    deleted.meta,
    `フォルダー「${target?.name ?? ""}」を削除しました。`,
  );
}

// 破損時（corrupt）のみの明示的初期化。ready や unavailable では自動・誤上書きを防ぐため拒否する（L-669）。
// ストレージ上の最新がまだ壊れているときだけ空で初期化し、別タブで回復済みなら最新を読み込むだけにする。
export function runResetLibraryMeta(
  current: PersistentLibraryState,
): LibraryMetaActionOutcome {
  if (current.libraryMetaStatus !== "corrupt") {
    return {
      result: failedOperation({
        kind: "error",
        message: "メタデータの初期化は破損時のみ実行できます。",
      }),
    };
  }
  // 初期化の直前にも最新を読む。別タブがすでに初期化・更新していたら、その内容を空で上書きしない
  const latest = readLatestLibraryMeta(current);
  if (latest.ok) {
    return {
      nextState: { libraryMeta: latest.meta, libraryMetaStatus: "ready" },
      result: succeededOperation(
        {
          kind: "warning",
          message:
            "別のタブでお気に入り・フォルダー情報がすでに回復していたため、初期化せずに最新の情報を読み込みました。",
        },
        false,
      ),
    };
  }
  if (latest.status === "unavailable") {
    return {
      nextState: { libraryMeta: current.libraryMeta, libraryMetaStatus: "unavailable" },
      result: failedOperation(metaStatusBlockedNotice("unavailable")),
    };
  }
  const written = resetMapLibraryMeta(current.storage);
  if (!written.ok) {
    return { result: failedOperation(metaWriteFailedNotice(written.reason)) };
  }
  return {
    nextState: {
      libraryMeta: createEmptyMapLibraryMeta(),
      libraryMetaStatus: "ready",
    },
    result: succeededOperation(
      { kind: "status", message: "お気に入り・フォルダー情報を初期化しました。" },
      false,
    ),
  };
}
