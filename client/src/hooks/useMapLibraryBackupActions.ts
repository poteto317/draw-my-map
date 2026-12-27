"use client";

import { useCallback, useRef } from "react";
import { conflictRestoreRejectedNotice } from "@/domain/mapLibrary/mapConflictMessages";
import { findMapEntry } from "@/domain/mapLibrary/mapIndex";
import { persistRestoredMeta, resolveBackupLibraryMeta } from "@/hooks/mapLibraryMetaPersistence";
import {
  failedOperation,
  protectedModeFailure,
  succeededOperation,
  type MapLibraryOperationResult,
  type LibraryRestorePreview,
} from "@/hooks/mapLibraryState";
import { readMatchingIndexRaw } from "@/services/persistence/mapLibraryStorage";
import {
  downloadLibraryBackup,
  readLibraryBackupFile,
} from "@/services/persistence/libraryBackupFile";
import {
  isLibraryBackupPreviewCurrent,
  prepareLibraryBackup,
  type LibraryBackupPreview,
} from "@/services/persistence/libraryBackupExport";
import {
  planLibraryRestore,
  writeLibraryRestore,
} from "@/services/persistence/libraryRestoreTransaction";
import { parseMapDocumentJson } from "@/domain/persistence/mapDocumentDecoder";
import { isEligibleMapBackupSnapshot } from "@/domain/persistence/mapBackupSnapshot";
import { createProtectedStorageSession } from "@/services/persistence/protectedStorageSession";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { OperationNotice } from "@/types/operationNotice";
import { operationError, RESTORE_RETRY, type MapLibraryActionContext } from "./mapLibraryActionContext";

export type MapLibraryBackupActions = {
  prepareBackup: () => MapDocumentResult<LibraryBackupPreview>;
  downloadBackup: (preview: LibraryBackupPreview) => MapLibraryOperationResult;
  previewRestore: (file: File) => Promise<MapDocumentResult<LibraryRestorePreview>>;
  confirmRestore: (preview: LibraryRestorePreview) => MapLibraryOperationResult;
};

const BACKUP_RETRY = "マップ一覧を開き直して、バックアップを再試行してください。";
const RESTORE_FLUSH_FAILED = "現在のマップを保存できませんでした。保存してから復元を再試行してください。";

export function useMapLibraryBackupActions({
  depsRef, libraryRef, advanceSessionNumber, commitLibrary, flushCurrentSession,
  revisionRef, restoreLockRef,
}: MapLibraryActionContext): MapLibraryBackupActions {
  const backupPreviewsRef = useRef(new WeakMap<LibraryBackupPreview, number>());
  const restorePreviewsRef = useRef(new WeakMap<LibraryRestorePreview, number>());

  const prepareBackup = useCallback((): MapDocumentResult<LibraryBackupPreview> => {
    const current = libraryRef.current;
    if (restoreLockRef.current || current?.mode !== "persistent") {
      return { ok: false, error: BACKUP_RETRY };
    }
    const prepared = prepareLibraryBackup(
      current.storage,
      current.index,
      current.session,
      depsRef.current.now(),
      // 画面の状態へは反映しない。反映すると revisionRef が進み、開いている復元のプレビューまで古い扱いになるため
      resolveBackupLibraryMeta(current),
    );
    if (prepared.ok) backupPreviewsRef.current.set(prepared.value, revisionRef.current);
    return prepared;
  }, [depsRef, libraryRef, restoreLockRef, revisionRef]);

  const downloadBackup = useCallback((preview: LibraryBackupPreview): MapLibraryOperationResult => {
    const current = libraryRef.current;
    if (restoreLockRef.current || current?.mode !== "persistent" ||
      backupPreviewsRef.current.get(preview) !== revisionRef.current ||
      !isLibraryBackupPreviewCurrent(current.storage, current.index, current.session, preview)) {
      return operationError(BACKUP_RETRY);
    }
    try {
      downloadLibraryBackup(preview.json, preview.fileNameDate);
      return succeededOperation({ kind: "status", message: "バックアップのダウンロードを開始しました。" }, false);
    } catch {
      return operationError("バックアップのダウンロードを開始できませんでした。再試行してください。");
    }
  }, [libraryRef, restoreLockRef, revisionRef]);

  const previewRestore = useCallback(async (file: File): Promise<MapDocumentResult<LibraryRestorePreview>> => {
    const current = libraryRef.current;
    if (restoreLockRef.current || current?.mode !== "persistent") {
      return { ok: false, error: RESTORE_RETRY };
    }
    const indexRaw = readMatchingIndexRaw(current.storage, current.index);
    if (indexRaw === null) return { ok: false, error: RESTORE_RETRY };
    const revision = revisionRef.current;
    const read = await readLibraryBackupFile(file);
    // File.text() 中に切替や A→B→A が起きても、開始時の結果を採用しない。
    const latest = libraryRef.current;
    if (restoreLockRef.current || latest?.mode !== "persistent" ||
      latest.session !== current.session || revisionRef.current !== revision ||
      readMatchingIndexRaw(latest.storage, latest.index) !== indexRaw) {
      return { ok: false, error: RESTORE_RETRY };
    }
    if (!read.ok) return read;
    const preview = { backup: read.value, indexRaw, session: current.session };
    restorePreviewsRef.current.set(preview, revision);
    return { ok: true, value: preview };
  }, [libraryRef, restoreLockRef, revisionRef]);

  const confirmRestore = useCallback((preview: LibraryRestorePreview): MapLibraryOperationResult => {
    if (restoreLockRef.current) return operationError(RESTORE_RETRY);
    restoreLockRef.current = true;
    try {
      const before = libraryRef.current;
      if (before?.mode !== "persistent" || before.session !== preview.session ||
        restorePreviewsRef.current.get(preview) !== revisionRef.current) {
        return operationError(RESTORE_RETRY);
      }
      const restoreFlush = flushCurrentSession();
      if (restoreFlush.status === "conflict") return failedOperation(conflictRestoreRejectedNotice());
      if (restoreFlush.status === "failed") return operationError(RESTORE_FLUSH_FAILED);
      const current = libraryRef.current;
      if (current?.mode !== "persistent" || current.session !== preview.session ||
        restorePreviewsRef.current.get(preview) !== revisionRef.current ||
        readMatchingIndexRaw(current.storage, current.index) !== preview.indexRaw) return operationError(RESTORE_RETRY);

      // unchanged は保存や初回復元の証拠ではない。実際の editor 登録を確認する。
      const snapshot = current.session.readBackupSnapshot();
      if (!isEligibleMapBackupSnapshot(snapshot) ||
        !parseMapDocumentJson(snapshot.json).ok) {
        return operationError("現在のマップの復元が完了していません。マップを開き直してから再試行してください。");
      }
      const planned = planLibraryRestore(
        current.storage, current.index, preview.indexRaw, preview.backup, depsRef.current.generateId,
      );
      if (!planned.ok) return operationError(planned.error);
      if (libraryRef.current !== current || revisionRef.current !== restorePreviewsRef.current.get(preview) ||
        readMatchingIndexRaw(current.storage, current.index) !== preview.indexRaw) return operationError(RESTORE_RETRY);
      // 書込の直前に取得する。失敗時の保護 session に raw JSON を渡す。
      const latest = current.session.readBackupSnapshot();
      if (!isEligibleMapBackupSnapshot(latest) ||
        !parseMapDocumentJson(latest.json).ok) {
        return operationError("現在のマップの復元が完了していません。マップを開き直してから再試行してください。");
      }
      const written = writeLibraryRestore(current.storage, planned.value);
      if (written.status === "saved") {
        const { libraryMeta, notice } = persistRestoredMeta(
          current,
          preview.backup,
          planned.value.mapIdMapping,
          depsRef.current.generateId,
        );
        commitLibrary({
          ...current,
          index: planned.value.indexAfter,
          libraryMeta,
        });
        return succeededOperation(notice, false);
      }
      const notice: OperationNotice = { kind: "error", message: written.error };
      if (written.status === "failed") return failedOperation(notice);
      const entry = findMapEntry(current.index, current.index.currentMapId)!;
      advanceSessionNumber();
      commitLibrary({
        mode: "protected", entry,
        session: createProtectedStorageSession(entry.id, latest.json),
        startupNotice: notice,
      });
      return protectedModeFailure(notice);
    } catch {
      return operationError("バックアップから復元できませんでした。確認して再試行してください。");
    } finally {
      restoreLockRef.current = false;
    }
  }, [advanceSessionNumber, commitLibrary, depsRef, flushCurrentSession, libraryRef, restoreLockRef, revisionRef]);

  return {
    prepareBackup,
    downloadBackup,
    previewRestore,
    confirmRestore,
  };
}
