"use client";

import { useCallback } from "react";
import { metaProtectedUnavailableNotice } from "@/domain/mapLibrary/mapLibraryMessages";
import {
  runArchiveMap,
  runAssignFolder,
  runCreateFolder,
  runDeleteFolder,
  runRenameFolder,
  runResetLibraryMeta,
  runToggleFavorite,
  runUnarchiveMap,
  type LibraryMetaActionOutcome,
} from "@/hooks/mapLibraryMetaActions";
import type { MapLibraryOperationResult, PersistentLibraryState } from "@/hooks/mapLibraryState";
import type { MapLibraryActionContext } from "./mapLibraryActionContext";

export type MapLibraryMetaActions = {
  toggleFavorite: (mapId: string) => MapLibraryOperationResult;
  archiveMap: (mapId: string) => MapLibraryOperationResult;
  unarchiveMap: (mapId: string) => MapLibraryOperationResult;
  assignFolder: (mapId: string, folderId: string | null) => MapLibraryOperationResult;
  createFolder: (name: string) => MapLibraryOperationResult;
  renameFolder: (folderId: string, name: string) => MapLibraryOperationResult;
  deleteFolder: (folderId: string) => MapLibraryOperationResult;
  resetLibraryMeta: () => MapLibraryOperationResult;
};

export function useMapLibraryMetaActions({
  depsRef, commitLibrary, requirePersistent,
}: Pick<MapLibraryActionContext, "depsRef" | "commitLibrary" | "requirePersistent">): MapLibraryMetaActions {
  const applyMetaAction = useCallback(
    (
      run: (current: PersistentLibraryState) => LibraryMetaActionOutcome,
    ): MapLibraryOperationResult =>
      requirePersistent(metaProtectedUnavailableNotice(), (current) => {
        const outcome = run(current);
        if (outcome.nextState !== undefined) {
          commitLibrary({
            ...current,
            libraryMeta: outcome.nextState.libraryMeta,
            libraryMetaStatus: outcome.nextState.libraryMetaStatus,
          });
        }
        return outcome.result;
      }),
    [commitLibrary, requirePersistent],
  );

  const toggleFavorite = useCallback(
    (mapId: string): MapLibraryOperationResult =>
      applyMetaAction((current) => runToggleFavorite(current, mapId)),
    [applyMetaAction],
  );

  const archiveMap = useCallback(
    (mapId: string): MapLibraryOperationResult =>
      applyMetaAction((current) =>
        runArchiveMap(current, mapId, depsRef.current.now().toISOString()),
      ),
    [applyMetaAction, depsRef],
  );

  const unarchiveMap = useCallback(
    (mapId: string): MapLibraryOperationResult =>
      applyMetaAction((current) => runUnarchiveMap(current, mapId)),
    [applyMetaAction],
  );

  const assignFolder = useCallback(
    (mapId: string, folderId: string | null): MapLibraryOperationResult =>
      applyMetaAction((current) => runAssignFolder(current, mapId, folderId)),
    [applyMetaAction],
  );

  const createFolder = useCallback(
    (name: string): MapLibraryOperationResult =>
      applyMetaAction((current) =>
        runCreateFolder(
          current,
          name,
          depsRef.current.now().toISOString(),
          depsRef.current.generateId,
        ),
      ),
    [applyMetaAction, depsRef],
  );

  const renameFolder = useCallback(
    (folderId: string, name: string): MapLibraryOperationResult =>
      applyMetaAction((current) =>
        runRenameFolder(current, folderId, name, depsRef.current.now().toISOString()),
      ),
    [applyMetaAction, depsRef],
  );

  const deleteFolder = useCallback(
    (folderId: string): MapLibraryOperationResult =>
      applyMetaAction((current) => runDeleteFolder(current, folderId)),
    [applyMetaAction],
  );

  const resetLibraryMeta = useCallback(
    (): MapLibraryOperationResult =>
      applyMetaAction((current) => runResetLibraryMeta(current)),
    [applyMetaAction],
  );

  return {
    toggleFavorite,
    archiveMap,
    unarchiveMap,
    assignFolder,
    createFolder,
    renameFolder,
    deleteFolder,
    resetLibraryMeta,
  };
}
