"use client";

import { useCallback } from "react";
import {
  branchExtractedToMapNotice,
  branchExtractFlushFailedNotice,
  branchExtractRejectedNotice,
  conflictBranchExtractRejectedNotice,
  branchMovedToMapNotice,
  branchMoveFlushFailedNotice,
  branchMoveRejectedNotice,
  mapIdUnavailableNotice,
} from "@/domain/mapLibrary/mapLibraryMessages";
import { conflictBranchMoveRejectedNotice } from "@/domain/mapLibrary/mapConflictMessages";
import { findMapEntry } from "@/domain/mapLibrary/mapIndex";
import { persistMapOpenedMeta } from "@/hooks/mapLibraryMetaPersistence";
import {
  failedOperation,
  protectedModeFailure,
  succeededOperation,
  type MapLibraryOperationResult,
  type PersistentLibraryState,
} from "@/hooks/mapLibraryState";
import { pickNewMapId } from "@/services/persistence/mapLibraryStorage";
import { hasStoredMapViewBookmarks } from "@/services/persistence/mapViewBookmarkStorage";
import { prepareBranchMutation, resolveBranchStorageFailure } from "@/hooks/mapLibraryBranchMutation";
import { extractStoredBranch } from "@/services/persistence/mapBranchExtract";
import { transferStoredBranch } from "@/services/persistence/mapBranchTransfer";
import { createProtectedStorageSession } from "@/services/persistence/protectedStorageSession";
import type { MapStorageSession } from "@/types/mapStorageSession";
import type { OperationNotice } from "@/types/operationNotice";
import type { MapLibraryActionContext } from "./mapLibraryActionContext";

export type MapLibraryBranchActions = {
  moveBranchToMap: (sourceSession: MapStorageSession, targetId: string, rootId: number) => MapLibraryOperationResult;
  extractBranchToNewMap: (sourceSession: MapStorageSession, rootId: number) => MapLibraryOperationResult;
};

export function useMapLibraryBranchActions({
  depsRef, libraryRef, advanceSessionNumber, commitLibrary, flushCurrentSession,
  commitNewSession, requirePersistent,
}: MapLibraryActionContext): MapLibraryBranchActions {
  const protectAfterBranchMove = useCallback((
    current: PersistentLibraryState,
    sourceJson: string | null,
    notice: OperationNotice,
  ) => {
    const entry = findMapEntry(current.index, current.index.currentMapId)!;
    advanceSessionNumber();
    commitLibrary({
      mode: "protected",
      entry,
      session: createProtectedStorageSession(entry.id, sourceJson),
      startupNotice: notice,
    });
  }, [advanceSessionNumber, commitLibrary]);

  const moveBranchToMap = useCallback((
    sourceSession: MapStorageSession,
    targetId: string,
    rootId: number,
  ): MapLibraryOperationResult => {
    const rejected = branchMoveRejectedNotice();
    return requirePersistent(rejected, (before) => {
      const flush = flushCurrentSession();
      const prepared = prepareBranchMutation({
        before,
        current: libraryRef.current,
        sourceSession,
        flush,
        notices: {
          conflict: conflictBranchMoveRejectedNotice(),
          failed: branchMoveFlushFailedNotice(),
          rejected,
        },
        validateBeforeFlush: (state) => (
          state.index.currentMapId === targetId || findMapEntry(state.index, targetId) === null
            ? failedOperation(rejected)
            : null
        ),
      });
      if (!("stored" in prepared)) return prepared;
      const { current, stored } = prepared;
      const moved = transferStoredBranch(
        current.storage,
        stored.index,
        sourceSession.mapId,
        targetId,
        rootId,
        depsRef.current.now(),
      );
      if (!moved.ok) {
        return resolveBranchStorageFailure(moved, (sourceJson, notice) => {
          protectAfterBranchMove(current, sourceJson, notice);
          return protectedModeFailure(notice);
        });
      }
      const { libraryMeta, notice } = persistMapOpenedMeta(
        current,
        targetId,
        depsRef.current.now().toISOString(),
        branchMovedToMapNotice(),
        "枝を移動しました",
      );
      commitNewSession(current, moved.index, libraryMeta);
      return succeededOperation(notice, true);
    });
  }, [commitNewSession, depsRef, flushCurrentSession, libraryRef, protectAfterBranchMove, requirePersistent]);

  const extractBranchToNewMap = useCallback((
    sourceSession: MapStorageSession,
    rootId: number,
  ): MapLibraryOperationResult => {
    const rejected = branchExtractRejectedNotice();
    return requirePersistent(rejected, (before) => {
      const flush = flushCurrentSession();
      const prepared = prepareBranchMutation({
        before,
        current: libraryRef.current,
        sourceSession,
        flush,
        notices: {
          conflict: conflictBranchExtractRejectedNotice(),
          failed: branchExtractFlushFailedNotice(),
          rejected,
        },
      });
      if (!("stored" in prepared)) return prepared;
      const { current, stored } = prepared;
      const now = depsRef.current.now();
      const nowIso = now.toISOString();
      const newMapId = pickNewMapId(
        current.storage,
        stored.index,
        depsRef.current.generateId,
        (candidate) => hasStoredMapViewBookmarks(current.storage, { id: candidate, createdAt: nowIso }),
      );
      if (newMapId === null) {
        return failedOperation(mapIdUnavailableNotice());
      }
      const extracted = extractStoredBranch(
        current.storage,
        stored.index,
        sourceSession.mapId,
        newMapId,
        rootId,
        now,
      );
      if (!extracted.ok) {
        return resolveBranchStorageFailure(extracted, (sourceJson, notice) => {
          protectAfterBranchMove(current, sourceJson, notice);
          return protectedModeFailure(notice);
        });
      }
      const { libraryMeta, notice } = persistMapOpenedMeta(
        current,
        newMapId,
        nowIso,
        branchExtractedToMapNotice(),
        "枝を別マップに切り出しました",
      );
      commitNewSession(current, extracted.index, libraryMeta);
      return succeededOperation(notice, true);
    });
  }, [commitNewSession, depsRef, flushCurrentSession, libraryRef, protectAfterBranchMove, requirePersistent]);

  return {
    moveBranchToMap,
    extractBranchToNewMap,
  };
}
