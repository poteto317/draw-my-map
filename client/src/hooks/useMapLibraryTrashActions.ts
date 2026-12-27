"use client";

import { useCallback } from "react";
import { autoSaveFailedNotice, indexWriteFailedNotice } from "@/domain/mapLibrary/mapLibraryMessages";
import type { MapTrashState } from "@/domain/mapLibrary/mapTrash";
import {
  trashEmptyFailedNotice,
  trashPermanentDeleteFailedNotice,
  trashRestoreWriteFailedNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import { persistDeletionMeta } from "@/hooks/mapLibraryMetaPersistence";
import {
  failedOperation,
  failedPermanentDeleteOperation,
  isSameTrashState,
  succeededOperation,
  type MapLibraryOperationResult,
  type PersistentLibraryState,
} from "@/hooks/mapLibraryState";
import { removeMapBody } from "@/services/persistence/mapLibraryStorage";
import {
  moveMapToTrash,
  permanentlyDeleteActiveMapIndex,
  type DeleteNotices,
  type PlannedMapDeletion,
} from "@/services/persistence/mapDeleteTransaction";
import { restoreMapFromTrash } from "@/services/persistence/mapTrashRestoreTransaction";
import {
  emptyTrashStorage,
  permanentlyDeleteTrashEntry,
  refreshTrashState,
  type TrashTransactionFailure,
} from "@/services/persistence/mapTrashTransaction";
import type { MapLibraryActionContext } from "./mapLibraryActionContext";

export type MapLibraryTrashActions = {
  deleteMap: (id: string) => MapLibraryOperationResult;
  permanentlyDeleteMap: (id: string) => MapLibraryOperationResult;
  refreshTrash: () => void;
  restoreFromTrash: (trashId: string) => MapLibraryOperationResult;
  permanentlyDeleteFromTrash: (trashId: string) => MapLibraryOperationResult;
  emptyTrash: () => MapLibraryOperationResult;
};

function toFailedOperationResult(failure: TrashTransactionFailure): MapLibraryOperationResult {
  return failure.canPermanentDelete
    ? failedPermanentDeleteOperation(failure.notice)
    : failedOperation(failure.notice);
}

export function useMapLibraryTrashActions({
  depsRef, libraryRef, advanceSessionNumber, commitLibrary, flushCurrentSession,
  createPersistentSession, requirePersistent,
}: MapLibraryActionContext): MapLibraryTrashActions {
  // ゴミ箱状態が変化したときだけ差し替える
  const commitTrashIfChanged = useCallback((trash: MapTrashState) => {
    const current = libraryRef.current;
    if (current === null || current.mode !== "persistent") return;
    if (isSameTrashState(current.trash, trash)) return;
    commitLibrary({ ...current, trash });
  }, [commitLibrary, libraryRef]);

  // アクティブ一覧更新後の後始末（旧本体削除・状態更新・非現在マップ削除後の flush 再試行）の共通ヘルパー。
  // 開いているマップの削除時は先にセッション番号を進め、旧エディタからの書き戻しを防ぐ。
  const completeActiveMapDeletion = useCallback(
    (
      current: PersistentLibraryState,
      plan: PlannedMapDeletion,
      nextTrash: MapTrashState,
      notices: DeleteNotices,
    ): MapLibraryOperationResult => {
      if (plan.isCurrent) {
        const sessionNumber = advanceSessionNumber();
        const removed = removeMapBody(current.storage, plan.target.id);
        const baseNotice = removed.ok ? notices.removed : notices.bodyRemains;
        const { libraryMeta, notice } = persistDeletionMeta(
          current,
          plan.target.id,
          plan.nextIndex.currentMapId,
          depsRef.current.now().toISOString(),
          baseNotice,
        );
        commitLibrary({
          ...current,
          index: plan.nextIndex,
          session: createPersistentSession(
            current.storage,
            plan.nextIndex.currentMapId,
            sessionNumber,
          ),
          trash: nextTrash,
          libraryMeta,
        });
        return succeededOperation(notice, true);
      }
      const removed = removeMapBody(current.storage, plan.target.id);
      const baseNotice = removed.ok ? notices.removed : notices.bodyRemains;
      const { libraryMeta, notice } = persistDeletionMeta(
        current,
        plan.target.id,
        null,
        depsRef.current.now().toISOString(),
        baseNotice,
      );
      commitLibrary({ ...current, index: plan.nextIndex, trash: nextTrash, libraryMeta });
      const saveRetryNotice =
        flushCurrentSession().status === "failed" ? autoSaveFailedNotice() : null;
      return { ok: true, remounted: false, notice, saveRetryNotice };
    },
    [advanceSessionNumber, commitLibrary, createPersistentSession, depsRef, flushCurrentSession],
  );

  const deleteMap = useCallback(
    (id: string): MapLibraryOperationResult =>
      requirePersistent(indexWriteFailedNotice("マップを削除"), (current) => {
        const snapshot =
          id === current.index.currentMapId ? current.session.readBackupSnapshot() : null;
        const tx = moveMapToTrash({
          storage: current.storage,
          index: current.index,
          id,
          currentMapBackupSnapshot: snapshot,
          now: depsRef.current.now(),
          generateId: depsRef.current.generateId,
        });
        if (!tx.ok) {
          if (tx.nextTrash !== undefined) commitTrashIfChanged(tx.nextTrash);
          return toFailedOperationResult(tx);
        }
        return completeActiveMapDeletion(current, tx.plan, tx.nextTrash, tx.notices);
      }),
    [commitTrashIfChanged, completeActiveMapDeletion, depsRef, requirePersistent],
  );

  const permanentlyDeleteMap = useCallback(
    (id: string): MapLibraryOperationResult =>
      requirePersistent(indexWriteFailedNotice("マップを削除"), (current) => {
        const tx = permanentlyDeleteActiveMapIndex({
          storage: current.storage,
          index: current.index,
          id,
          now: depsRef.current.now(),
          generateId: depsRef.current.generateId,
        });
        if (!tx.ok) {
          return toFailedOperationResult(tx);
        }
        return completeActiveMapDeletion(current, tx.plan, current.trash, tx.notices);
      }),
    [completeActiveMapDeletion, depsRef, requirePersistent],
  );

  const refreshTrash = useCallback(() => {
    const current = libraryRef.current;
    if (current?.mode !== "persistent") return;
    commitTrashIfChanged(refreshTrashState(current.storage, depsRef.current.now()));
  }, [commitTrashIfChanged, depsRef, libraryRef]);

  const restoreFromTrash = useCallback(
    (trashId: string): MapLibraryOperationResult =>
      requirePersistent(trashRestoreWriteFailedNotice(), (current) => {
        const tx = restoreMapFromTrash({
          storage: current.storage,
          index: current.index,
          trashId,
          now: depsRef.current.now(),
          generateId: depsRef.current.generateId,
        });
        if (!tx.ok) {
          if (tx.nextTrash !== undefined) commitTrashIfChanged(tx.nextTrash);
          return toFailedOperationResult(tx);
        }
        commitLibrary({ ...current, index: tx.nextIndex, trash: tx.nextTrash });
        return succeededOperation(tx.notice, false);
      }),
    [commitLibrary, commitTrashIfChanged, depsRef, requirePersistent],
  );

  const permanentlyDeleteFromTrash = useCallback(
    (trashId: string): MapLibraryOperationResult =>
      requirePersistent(trashPermanentDeleteFailedNotice(), (current) => {
        const tx = permanentlyDeleteTrashEntry({
          storage: current.storage,
          trashId,
          now: depsRef.current.now(),
        });
        if (!tx.ok) {
          if (tx.nextTrash !== undefined) commitTrashIfChanged(tx.nextTrash);
          return toFailedOperationResult(tx);
        }
        commitTrashIfChanged(tx.nextTrash);
        return succeededOperation(tx.notice, false);
      }),
    [commitTrashIfChanged, depsRef, requirePersistent],
  );

  const emptyTrash = useCallback(
    (): MapLibraryOperationResult =>
      requirePersistent(trashEmptyFailedNotice(), (current) => {
        const tx = emptyTrashStorage(current.storage, current.trash.status);
        if (tx.nextTrash !== undefined) commitTrashIfChanged(tx.nextTrash);
        if (!tx.ok) {
          return toFailedOperationResult(tx);
        }
        return succeededOperation(tx.notice, false);
      }),
    [commitTrashIfChanged, requirePersistent],
  );

  return {
    deleteMap,
    permanentlyDeleteMap,
    refreshTrash,
    restoreFromTrash,
    permanentlyDeleteFromTrash,
    emptyTrash,
  };
}
