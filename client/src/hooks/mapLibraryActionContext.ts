import type { RefObject } from "react";
import type { MapIndexV1 } from "@/domain/mapLibrary/mapIndex";
import type { MapLibraryMetaV1 } from "@/domain/mapLibrary/mapLibraryMeta";
import {
  failedOperation,
  type LibraryState,
  type MapLibraryOperationResult,
  type PersistentLibraryState,
} from "@/hooks/mapLibraryState";
import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";
import type { MapFlushResult, MapStorageSession } from "@/types/mapStorageSession";
import type { OperationNotice } from "@/types/operationNotice";

export type MapLibraryDeps = {
  getStorage: () => MapLibraryStorage | null;
  now: () => Date;
  generateId: () => string;
};

export type MapLibraryActionContext = {
  depsRef: RefObject<MapLibraryDeps>;
  libraryRef: RefObject<LibraryState | null>;
  revisionRef: RefObject<number>;
  restoreLockRef: RefObject<boolean>;
  advanceSessionNumber: () => number;
  commitLibrary: (next: LibraryState) => void;
  createPersistentSession: (storage: MapLibraryStorage, mapId: string, session: number) => MapStorageSession;
  commitNewSession: (current: PersistentLibraryState, index: MapIndexV1, libraryMeta?: MapLibraryMetaV1) => number;
  enterProtectedMode: (current: PersistentLibraryState, json: string | null, notice: OperationNotice) => void;
  flushCurrentSession: () => MapFlushResult;
  requirePersistent: (
    fallbackNotice: OperationNotice,
    run: (current: PersistentLibraryState) => MapLibraryOperationResult,
  ) => MapLibraryOperationResult;
};

export const RESTORE_RETRY = "マップ一覧が変わりました。バックアップからの復元を確認し直してください。";

export function operationError(message: string): MapLibraryOperationResult {
  return failedOperation({ kind: "error", message });
}
