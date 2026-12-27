import type { LibraryBackupV1 } from "@/domain/mapLibrary/libraryBackupCodec";
import {
  createEmptyMapLibraryMeta,
  MAX_MAP_FOLDERS,
  mergeLibraryMetaForRestore,
  pruneMapMetaForRemovedMap,
  recordMapOpened,
  type MapLibraryMetaStatus,
  type MapLibraryMetaV1,
} from "@/domain/mapLibrary/mapLibraryMeta";
import type { PersistentLibraryState } from "@/hooks/mapLibraryState";
import {
  readMapLibraryMeta,
  writeMapLibraryMeta,
  type MapLibraryMetaWriteResult,
} from "@/services/persistence/mapLibraryMetaStorage";
import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";
import type { OperationNotice } from "@/types/operationNotice";

export type StartupLibraryMetaResult = {
  readonly libraryMeta: MapLibraryMetaV1;
  readonly libraryMetaStatus: MapLibraryMetaStatus;
  readonly startupNotice: OperationNotice | null;
};

function startupMetaWriteWarningNotice(
  reason: Extract<MapLibraryMetaWriteResult, { ok: false }>["reason"],
): OperationNotice {
  if (reason === "quota") {
    return {
      kind: "warning",
      message:
        "保存領域の空きが足りず、最近使用したマップの記録を保存できませんでした。",
    };
  }
  return {
    kind: "warning",
    message: "最近使用したマップの記録を保存できませんでした。",
  };
}

type LatestLibraryMeta =
  | { readonly ok: true; readonly meta: MapLibraryMetaV1 }
  | { readonly ok: false; readonly status: Exclude<MapLibraryMetaStatus, "ready"> };

// 書き込みの直前に、ストレージ上の最新のメタデータを 1 回だけ読んで解析する。
// 起動時に読んだメモリ上の値を基に全体を書き直すと、別タブで付けたお気に入りやフォルダーを黙って消してしまうため、
// 変更は必ずこの最新の値に当てる（同じ項目を同時に変えたときは後勝ち）。読めない・壊れているときは書き込まない（L-669）。
export function readLatestLibraryMeta(current: PersistentLibraryState): LatestLibraryMeta {
  const read = readMapLibraryMeta(current.storage);
  if (!read.ok) {
    return { ok: false, status: read.reason === "corrupt" ? "corrupt" : "unavailable" };
  }
  return { ok: true, meta: read.meta };
}

// 一括バックアップの書き出しに使うメタデータ。他マップの本体と同じく、ストレージ上の最新を 1 回読む
// （別タブで付けたお気に入り・フォルダーを落とさない）。最新が壊れている・読めないときは、その状態として渡し
// メタデータ抜きで書き出す。読むだけで書き込まず、画面の状態も変えない
export function resolveBackupLibraryMeta(current: PersistentLibraryState): {
  readonly libraryMeta: MapLibraryMetaV1;
  readonly libraryMetaStatus: MapLibraryMetaStatus;
} {
  if (current.libraryMetaStatus !== "ready") {
    return { libraryMeta: current.libraryMeta, libraryMetaStatus: current.libraryMetaStatus };
  }
  const latest = readLatestLibraryMeta(current);
  if (!latest.ok) {
    return { libraryMeta: current.libraryMeta, libraryMetaStatus: latest.status };
  }
  return { libraryMeta: latest.meta, libraryMetaStatus: "ready" };
}

// 起動時のメタデータ読み込みと初期マップの最終閲覧日時記録。
// 破損・読込不能時は自動上書きせず、書込失敗時は既存の起動通知を優先する（L-001, L-002, L-669）。
export function loadStartupLibraryMeta(
  storage: MapLibraryStorage,
  currentMapId: string,
  nowIso: string,
  existingStartupNotice: OperationNotice | null,
): StartupLibraryMetaResult {
  const read = readMapLibraryMeta(storage);
  if (!read.ok) {
    return {
      libraryMeta: createEmptyMapLibraryMeta(),
      libraryMetaStatus: read.reason === "corrupt" ? "corrupt" : "unavailable",
      startupNotice: existingStartupNotice,
    };
  }
  const nextMeta = recordMapOpened(read.meta, currentMapId, nowIso);
  const written = writeMapLibraryMeta(storage, nextMeta);
  if (!written.ok) {
    return {
      libraryMeta: read.meta,
      libraryMetaStatus: "ready",
      startupNotice: existingStartupNotice ?? startupMetaWriteWarningNotice(written.reason),
    };
  }
  return {
    libraryMeta: nextMeta,
    libraryMetaStatus: "ready",
    startupNotice: existingStartupNotice,
  };
}

// マップ切替・作成・別名保存・枝移動・枝の切り出しの成功後に最終閲覧日時を保存する。
// 書込失敗や非 ready 状態でも主処理を巻き戻さない（L-001, L-575, L-669）。
export function persistMapOpenedMeta(
  current: PersistentLibraryState,
  mapId: string,
  nowIso: string,
  successNotice: OperationNotice,
  warningPrefix: string,
): { readonly libraryMeta: MapLibraryMetaV1; readonly notice: OperationNotice } {
  if (current.libraryMetaStatus !== "ready") {
    return { libraryMeta: current.libraryMeta, notice: successNotice };
  }
  const latest = readLatestLibraryMeta(current);
  const candidate = latest.ok ? recordMapOpened(latest.meta, mapId, nowIso) : null;
  const written = candidate === null ? null : writeMapLibraryMeta(current.storage, candidate);
  if (candidate === null || written === null || !written.ok) {
    return {
      libraryMeta: latest.ok ? latest.meta : current.libraryMeta,
      notice: {
        kind: "warning",
        message: `${warningPrefix}が、最近使用したマップの記録を保存できませんでした。`,
      },
    };
  }
  return { libraryMeta: candidate, notice: successNotice };
}

// マップ削除後の掃除と次マップの最終閲覧日時更新を 1 つの nextMeta に合成して 1 回だけ保存する（L-453, L-537）。
export function persistDeletionMeta(
  current: PersistentLibraryState,
  removedMapId: string,
  nextCurrentMapId: string | null,
  nowIso: string,
  baseNotice: OperationNotice,
): { readonly libraryMeta: MapLibraryMetaV1; readonly notice: OperationNotice } {
  if (current.libraryMetaStatus !== "ready") {
    return { libraryMeta: current.libraryMeta, notice: baseNotice };
  }
  const deletionMetaWarning: OperationNotice = {
    kind: "warning",
    message: `${baseNotice.message}ただし、お気に入り・フォルダー情報の更新を保存できませんでした。`,
  };
  const latest = readLatestLibraryMeta(current);
  if (!latest.ok) {
    return { libraryMeta: current.libraryMeta, notice: deletionMetaWarning };
  }
  const pruned = pruneMapMetaForRemovedMap(latest.meta, removedMapId);
  const candidate =
    nextCurrentMapId !== null ? recordMapOpened(pruned, nextCurrentMapId, nowIso) : pruned;
  if (candidate === latest.meta) {
    return { libraryMeta: latest.meta, notice: baseNotice };
  }
  const written = writeMapLibraryMeta(current.storage, candidate);
  if (!written.ok) {
    return {
      libraryMeta: latest.meta,
      notice: deletionMetaWarning,
    };
  }
  return { libraryMeta: candidate, notice: baseNotice };
}

// 一括復元確定後のメタデータ統合保存。失敗や上限超過でも確定済みマップ復元は巻き戻さない（L-001, L-575, L-669）。
export function persistRestoredMeta(
  current: PersistentLibraryState,
  backup: LibraryBackupV1,
  mapIdMapping: ReadonlyMap<string, string>,
  generateId: () => string,
): { readonly libraryMeta: MapLibraryMetaV1; readonly notice: OperationNotice } {
  const defaultSuccessNotice: OperationNotice = {
    kind: "status",
    message: "バックアップのマップを追加しました。",
  };
  if (backup.folders === undefined && backup.mapMeta === undefined) {
    return { libraryMeta: current.libraryMeta, notice: defaultSuccessNotice };
  }
  // 破損・読込不可のメタは上書きしない（L-669）。バックアップのお気に入り・フォルダーを反映しなかったことは伝える（L-001）
  const skippedNotice = (status: Exclude<MapLibraryMetaStatus, "ready">): OperationNotice => ({
    kind: "warning",
    message:
      status === "corrupt"
        ? "バックアップのマップを追加しましたが、お気に入り・フォルダー情報が破損しているため、バックアップのお気に入り・フォルダーは復元していません。"
        : "バックアップのマップを追加しましたが、お気に入り・フォルダー情報を読み込めなかったため、バックアップのお気に入り・フォルダーは復元していません。",
  });
  if (current.libraryMetaStatus !== "ready") {
    return { libraryMeta: current.libraryMeta, notice: skippedNotice(current.libraryMetaStatus) };
  }
  const latest = readLatestLibraryMeta(current);
  if (!latest.ok) {
    return { libraryMeta: current.libraryMeta, notice: skippedNotice(latest.status) };
  }
  const merged = mergeLibraryMetaForRestore(
    latest.meta,
    backup.folders,
    backup.mapMeta,
    mapIdMapping,
    generateId,
  );
  const written = writeMapLibraryMeta(current.storage, merged.meta);
  if (!written.ok) {
    return {
      libraryMeta: latest.meta,
      notice: {
        kind: "warning",
        message:
          written.reason === "quota"
            ? "バックアップのマップを追加しましたが、保存領域の空きが足りずお気に入り・フォルダー情報を保存できませんでした。"
            : "バックアップのマップを追加しましたが、お気に入り・フォルダー情報を保存できませんでした。",
      },
    };
  }
  if (merged.droppedFolderCount > 0) {
    return {
      libraryMeta: merged.meta,
      notice: {
        kind: "warning",
        message: `バックアップのマップを追加しましたが、フォルダー上限（${MAX_MAP_FOLDERS} 件）を超えた ${merged.droppedFolderCount} 件のフォルダーは未分類にしました。`,
      },
    };
  }
  return { libraryMeta: merged.meta, notice: defaultSuccessNotice };
}
