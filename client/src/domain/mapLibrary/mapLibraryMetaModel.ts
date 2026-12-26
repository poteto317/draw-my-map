import { codePointLength } from "@/domain/shared/codePointLength";
import { nameComparisonKey } from "@/domain/shared/nameComparisonKey";
import { normalizeSingleLineName } from "@/domain/shared/normalizeSingleLineName";
import type { MapFolder, MapUserMeta } from "@/types/mapLibrary";
export type { MapFolder, MapUserMeta } from "@/types/mapLibrary";

export const MAX_MAP_FOLDERS = 50;
export const MAX_MAP_FOLDER_NAME_LENGTH = 50;
export const MAX_MAP_FOLDER_NAME_INPUT_LENGTH = 256;
export const MAX_RECENT_MAPS = 20;
export const MAP_FOLDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const DEFAULT_MAX_FOLDER_ID_ATTEMPTS = 10;

export type MapLibraryMetaV1 = {
  readonly version: 1;
  readonly folders: readonly MapFolder[];
  readonly mapMeta: Readonly<Record<string, MapUserMeta>>;
};

export type MapLibraryMetaStatus = "ready" | "corrupt" | "unavailable";

export type MapListTab = "all" | "favorites" | "recent" | "archived";

export type MapListFolderFilter =
  | { readonly kind: "all" }
  | { readonly kind: "unclassified" }
  | { readonly kind: "folder"; readonly folderId: string };

export type MapListFilter = {
  readonly tab: MapListTab;
  readonly folderFilter: MapListFolderFilter;
};

export type MapFolderNameFailureReason = "empty" | "too-long" | "invalid";

export type MapFolderNameResult =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly reason: MapFolderNameFailureReason };

export type MapFolderFailureReason =
  | MapFolderNameFailureReason
  | "duplicate"
  | "too-many"
  | "folder-missing"
  | "invalid-id";

export type DecodeMapLibraryMetaResult =
  | {
      readonly ok: true;
      readonly meta: MapLibraryMetaV1;
      readonly repaired: boolean;
    }
  | { readonly ok: false; readonly reason: "corrupt" };

export type AssignMapFolderResult =
  | { readonly ok: true; readonly meta: MapLibraryMetaV1 }
  | { readonly ok: false; readonly reason: "folder-missing" };

export type CreateMapFolderFailureReason =
  | MapFolderNameFailureReason
  | "duplicate"
  | "too-many"
  | "invalid-id";

export type CreateMapFolderResult =
  | {
      readonly ok: true;
      readonly meta: MapLibraryMetaV1;
      readonly folder: MapFolder;
    }
  | { readonly ok: false; readonly reason: CreateMapFolderFailureReason };

export type RenameMapFolderFailureReason =
  | MapFolderNameFailureReason
  | "duplicate"
  | "folder-missing";

export type RenameMapFolderResult =
  | {
      readonly ok: true;
      readonly meta: MapLibraryMetaV1;
      readonly folder: MapFolder;
    }
  | { readonly ok: false; readonly reason: RenameMapFolderFailureReason };

export type DeleteMapFolderResult =
  | { readonly ok: true; readonly meta: MapLibraryMetaV1 }
  | { readonly ok: false; readonly reason: "folder-missing" };

export type MergeLibraryMetaForRestoreResult = {
  readonly meta: MapLibraryMetaV1;
  readonly droppedFolderCount: number;
};

export type ValidateBackupLibraryMetaResult =
  | {
      readonly ok: true;
      readonly folders?: MapFolder[];
      readonly mapMeta?: Record<string, MapUserMeta>;
    }
  | { readonly ok: false; readonly error: string };

export type ValidateCreateMapFolderNameResult =
  | { readonly ok: true; readonly name: string }
  | {
      readonly ok: false;
      readonly reason: MapFolderNameFailureReason | "duplicate" | "too-many";
    };

export type ValidateRenameMapFolderNameResult =
  | { readonly ok: true; readonly name: string }
  | {
      readonly ok: false;
      readonly reason: MapFolderNameFailureReason | "duplicate";
    };

export function isValidMapFolderId(value: unknown): value is string {
  return typeof value === "string" && MAP_FOLDER_ID_PATTERN.test(value);
}

// 共有定数参照を避け、呼び出しごとに新しいオブジェクト・配列を返す（L-461）
export function createEmptyMapLibraryMeta(): MapLibraryMetaV1 {
  return {
    version: 1,
    folders: [],
    mapMeta: {},
  };
}

// フォルダー名を正規化する。上限はコードポイント数 50 で判定する（L-836）
export function normalizeMapFolderName(raw: string): MapFolderNameResult {
  return normalizeSingleLineName(raw, {
    inputMaxLength: MAX_MAP_FOLDER_NAME_INPUT_LENGTH,
    maxLength: MAX_MAP_FOLDER_NAME_LENGTH,
    countLength: codePointLength,
  });
}

export function validateCreateMapFolderName(
  folders: readonly MapFolder[],
  rawName: string,
): ValidateCreateMapFolderNameResult {
  const normalized = normalizeMapFolderName(rawName);
  if (!normalized.ok) {
    return normalized;
  }
  const key = nameComparisonKey(normalized.name);
  if (folders.some((folder) => nameComparisonKey(folder.name) === key)) {
    return { ok: false, reason: "duplicate" };
  }
  if (folders.length >= MAX_MAP_FOLDERS) {
    return { ok: false, reason: "too-many" };
  }
  return { ok: true, name: normalized.name };
}

export function validateRenameMapFolderName(
  folders: readonly MapFolder[],
  folderId: string,
  rawName: string,
): ValidateRenameMapFolderNameResult {
  const normalized = normalizeMapFolderName(rawName);
  if (!normalized.ok) {
    return normalized;
  }
  const key = nameComparisonKey(normalized.name);
  if (
    folders.some(
      (folder) =>
        folder.id !== folderId && nameComparisonKey(folder.name) === key,
    )
  ) {
    return { ok: false, reason: "duplicate" };
  }
  return { ok: true, name: normalized.name };
}

export function formatMapFolderFailure(reason: MapFolderFailureReason): string {
  switch (reason) {
    case "empty":
      return "フォルダー名を入力してください。";
    case "too-long":
      return `フォルダー名は ${MAX_MAP_FOLDER_NAME_LENGTH} 文字以内で入力してください。`;
    case "invalid":
      return "フォルダー名に使えない文字が含まれています。";
    case "duplicate":
      return "同じ名前のフォルダーがすでに存在します。";
    case "too-many":
      return `フォルダーは最大 ${MAX_MAP_FOLDERS} 件まで作成できます。`;
    case "folder-missing":
      return "指定されたフォルダーが見つかりません。";
    case "invalid-id":
      return "フォルダー ID が正しくありません。";
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}

export function pickUnusedMapFolderId(
  usedIds: ReadonlySet<string>,
  generateId: () => string,
  maxAttempts: number = DEFAULT_MAX_FOLDER_ID_ATTEMPTS,
): string | null {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = generateId();
    if (isValidMapFolderId(candidate) && !usedIds.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function buildMapUserMeta(fields: {
  favorite?: boolean;
  lastOpenedAt?: string;
  folderId?: string;
  archivedAt?: string;
}): MapUserMeta | null {
  const next: {
    favorite?: boolean;
    lastOpenedAt?: string;
    folderId?: string;
    archivedAt?: string;
  } = {};
  if (fields.favorite === true) {
    next.favorite = true;
  }
  if (fields.lastOpenedAt !== undefined) {
    next.lastOpenedAt = fields.lastOpenedAt;
  }
  if (fields.folderId !== undefined) {
    next.folderId = fields.folderId;
  }
  if (fields.archivedAt !== undefined) {
    next.archivedAt = fields.archivedAt;
  }
  return Object.keys(next).length === 0 ? null : next;
}

// "__proto__" などの危険キーでもプロトタイプを書き換えずに own property として設定する
export function setOwnMapUserMeta(
  target: Record<string, MapUserMeta>,
  mapId: string,
  entry: MapUserMeta,
): void {
  Object.defineProperty(target, mapId, {
    value: entry,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export function cloneMapMeta(
  source: Readonly<Record<string, MapUserMeta>>,
): Record<string, MapUserMeta> {
  const copy: Record<string, MapUserMeta> = {};
  for (const key of Object.keys(source)) {
    setOwnMapUserMeta(copy, key, source[key]);
  }
  return copy;
}

export function getMapUserMeta(
  meta: MapLibraryMetaV1,
  mapId: string,
): MapUserMeta | undefined {
  return Object.prototype.hasOwnProperty.call(meta.mapMeta, mapId)
    ? meta.mapMeta[mapId]
    : undefined;
}

export function isMapArchived(meta: MapUserMeta | undefined): boolean {
  return meta?.archivedAt !== undefined;
}

export function withUpdatedMapUserMeta(
  meta: MapLibraryMetaV1,
  mapId: string,
  nextEntry: MapUserMeta | null,
): MapLibraryMetaV1 {
  const nextMapMeta: Record<string, MapUserMeta> = {};
  for (const key of Object.keys(meta.mapMeta)) {
    if (key === mapId) continue;
    setOwnMapUserMeta(nextMapMeta, key, meta.mapMeta[key]);
  }
  if (nextEntry !== null) {
    setOwnMapUserMeta(nextMapMeta, mapId, nextEntry);
  }
  return {
    ...meta,
    mapMeta: nextMapMeta,
  };
}
