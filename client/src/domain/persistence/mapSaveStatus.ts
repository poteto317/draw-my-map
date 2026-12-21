import type { MapRestoreOrigin } from "@/types/mapStorageSession";
export type { MapRestoreOrigin } from "@/types/mapStorageSession";

import type { ConflictState } from "@/domain/mapLibrary/mapConflict";

export type MapSaveStatus =
  | "checking"
  | "saved"
  | "beforeSave"
  | "restoreFailed"
  | "pending"
  | "failed"
  | "protected"
  | "conflict"
  | "externallyDeleted";

export type MapSaveStatusInput = {
  hydrated: boolean;
  restoreOrigin: MapRestoreOrigin | null;
  contentRevision: number;
  confirmedContentRevision: number | null;
  initialPersistedContentRevision: number | null;
  /** 「この文字列を必ず書く」印。番号が一致しても null 以外なら saved にしない */
  forcedSnapshot: string | null;
  hasSaveFailure: boolean;
  storageMode: "persistent" | "protected";
  conflictState?: ConflictState;
};

export function deriveMapSaveStatus({
  hydrated,
  restoreOrigin,
  contentRevision,
  confirmedContentRevision,
  initialPersistedContentRevision,
  forcedSnapshot,
  hasSaveFailure,
  storageMode,
  conflictState,
}: MapSaveStatusInput): MapSaveStatus {
  if (conflictState === "conflict") return "conflict";
  if (conflictState === "externallyDeleted") return "externallyDeleted";
  if (storageMode === "protected") return "protected";
  if (!hydrated || restoreOrigin === null) return "checking";

  if (
    forcedSnapshot === null
    && confirmedContentRevision !== null
    && contentRevision === confirmedContentRevision
  ) {
    return "saved";
  }
  if (hasSaveFailure) return "failed";

  if (
    forcedSnapshot === null
    && initialPersistedContentRevision !== null
    && contentRevision === initialPersistedContentRevision
  ) {
    if (restoreOrigin === "empty") return "beforeSave";
    if (restoreOrigin === "failed") return "restoreFailed";
  }

  return "pending";
}

/**
 * 確定世代がまだ無いとき、V2/V3 復元（align）なら初期世代を確認済みにする。
 * V1（align false）は null のまま。1 回の書き戻しまで未保存にする。
 */
export function resolveConfirmedContentRevision(
  confirmedContentRevision: number | null,
  alignConfirmedBaseline: boolean,
  initialPersistedContentRevision: number | null,
): number | null {
  if (confirmedContentRevision !== null) return confirmedContentRevision;
  if (!alignConfirmedBaseline) return null;
  return initialPersistedContentRevision;
}

export function hasPendingContentEdits({
  hydrated,
  contentRevision,
  confirmedContentRevision,
  initialPersistedContentRevision,
  restoreOrigin,
}: Pick<
  MapSaveStatusInput,
  | "hydrated"
  | "contentRevision"
  | "confirmedContentRevision"
  | "initialPersistedContentRevision"
  | "restoreOrigin"
>): boolean {
  if (!hydrated) return false;
  if (confirmedContentRevision !== null) return contentRevision !== confirmedContentRevision;
  // V1 復元は confirmed を揃えず、1 回の書き戻しまで未保存
  if (restoreOrigin === "restored") return true;
  if (initialPersistedContentRevision !== null) {
    return contentRevision !== initialPersistedContentRevision;
  }
  return false;
}
