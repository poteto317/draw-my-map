"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ConflictState } from "@/domain/mapLibrary/mapConflict";
import { isAutoSaveFailedNotice } from "@/domain/mapLibrary/mapLibraryMessages";
import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import { mapDocumentOptionsFromState } from "@/domain/persistence/mapDocumentState";
import {
  hasPendingContentEdits,
  resolveConfirmedContentRevision,
  type MapSaveStatus,
} from "@/domain/persistence/mapSaveStatus";
import { useMapConflictController } from "@/hooks/useMapConflictController";
import { useMapFilePersistence } from "@/hooks/useMapFilePersistence";
import type { MapLibraryOperationResult } from "@/hooks/useMapLibrary";
import { useMapStorageAutoSave } from "@/hooks/useMapStorageAutoSave";
import { useMapStorageRestoration } from "@/hooks/useMapStorageRestoration";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { MapStorageSession } from "@/types/mapStorageSession";
import type { NodeMapState } from "@/types/nodeMapState";
import type { OperationNotice } from "@/types/operationNotice";

export interface UseMapPersistenceOptions {
  /** 履歴の正本。スナップショットはここから要求時だけ作る。既定値は付けない（L-060） */
  getPresent: () => NodeMapState;
  /** apply 内で更新した世代の同期読み。既定値は付けない（L-060） */
  getContentRevision: () => number;
  replaceMap: (state: NodeMapState) => void;
  storageSession: MapStorageSession;
  storageMode: "persistent" | "protected";
  mapName: string;
  downloadJson?: (json: string, mapName: string) => void;
  readFile?: (file: File) => Promise<MapDocumentResult<string>>;
  conflictState?: ConflictState;
  onWriteConflict?: () => void;
  onSaveCurrentAsNewMap?: (name: string, snapshotJson: string) => MapLibraryOperationResult;
  /** false のときタブ競合監視を止める（共同編集中・L-061） */
  conflictMonitorEnabled?: boolean;
  /**
   * 後段で導出した競合監視可否。指定時はイベント時にこれを読む（render 中 setState ミラー不要）。
   */
  getConflictMonitorEnabled?: () => boolean;
  /** false のとき localStorage autosave／flush を拒否（共同編集中・L-061 E1） */
  localSaveEnabled?: boolean;
  /**
   * 後段で導出した localSave 可否。指定時は effect／flush 時にこれを読む。
   */
  getLocalSaveEnabled?: () => boolean;
  /** JSON 取り込みの適用直前に読む。true なら取り込まない */
  isImportBlocked?: () => boolean;
}

export interface UseMapPersistenceResult {
  exportJson: () => void;
  importJsonFile: (file: File) => Promise<void>;
  /** 要求時だけ present からシリアライズする */
  getDocumentSnapshot: () => string;
  /** 表示用。保存成功の confirmed は同期の getContentRevision() */
  contentRevision: number;
  notice: OperationNotice | null;
  saveStatus: MapSaveStatus;
  hydrated: boolean;
  hasPendingEdits: boolean;
  rebaseSnapshot: (snapshotJson: string) => void;
  conflictState: ConflictState;
  isConfirmOpen: boolean;
  conflictActionNotice: OperationNotice | null;
  handleSaveAsCopy: () => void;
  handleReloadExternal: () => void;
  handleConfirmReload: () => void;
  handleCancelConfirm: () => void;
}

export function useMapPersistence({
  getPresent,
  getContentRevision,
  replaceMap,
  storageSession,
  storageMode,
  mapName,
  downloadJson,
  readFile,
  conflictState: externalConflictState,
  onWriteConflict: externalOnWriteConflict,
  onSaveCurrentAsNewMap,
  conflictMonitorEnabled = true,
  getConflictMonitorEnabled,
  localSaveEnabled = true,
  getLocalSaveEnabled,
  isImportBlocked,
}: UseMapPersistenceOptions): UseMapPersistenceResult {
  const [notice, setNotice] = useState<OperationNotice | null>(null);
  const [confirmedContentRevision, setConfirmedContentRevision] = useState<number | null>(null);
  const getPresentRef = useRef(getPresent);
  const rebaseSnapshotRef = useRef<(snapshotJson: string) => void>(() => {});

  const contentRevision = getContentRevision();

  const getDocumentSnapshot = useCallback(() => {
    const present = getPresentRef.current();
    return serializeMapDocument(createMapDocument(
      present.nodes,
      present.layoutMode,
      mapDocumentOptionsFromState(present),
    ));
  }, []);

  const restoration = useMapStorageRestoration({
    getContentRevision,
    getPresent,
    replaceMap,
    publishNotice: setNotice,
    readBody: storageSession.readBody,
  });

  const effectiveConfirmed = resolveConfirmedContentRevision(
    confirmedContentRevision,
    restoration.alignConfirmedBaseline,
    restoration.initialPersistedContentRevision,
  );
  const hasPendingEdits = hasPendingContentEdits({
    hydrated: restoration.hydrated,
    contentRevision,
    confirmedContentRevision: effectiveConfirmed,
    initialPersistedContentRevision: restoration.initialPersistedContentRevision,
    restoreOrigin: restoration.restoreOrigin,
  });
  const getHasPendingEdits = useCallback(() => hasPendingEdits, [hasPendingEdits]);

  const conflictController = useMapConflictController({
    storageSession,
    getDocumentSnapshot,
    getContentRevision,
    mapName,
    getHasPendingEdits,
    replaceMapAndReset: replaceMap,
    onSaveCurrentAsNewMap,
    conflictMonitorEnabled,
    getConflictMonitorEnabled,
    rebaseSnapshot: (json) => {
      rebaseSnapshotRef.current(json);
    },
  });

  const effectiveConflictState = externalConflictState ?? conflictController.conflictState;
  const effectiveOnWriteConflict = externalOnWriteConflict ?? conflictController.onWriteConflict;

  const clearSaveFailureNotice = useCallback(() => {
    setNotice((current) => (isAutoSaveFailedNotice(current) ? null : current));
  }, []);

  const autoSave = useMapStorageAutoSave({
    contentRevision,
    getContentRevision,
    getDocumentSnapshot,
    hydrated: restoration.hydrated,
    initialPersistedContentRevision: restoration.initialPersistedContentRevision,
    alignConfirmedBaseline: restoration.alignConfirmedBaseline,
    restoreOrigin: restoration.restoreOrigin,
    storageMode,
    saveTarget: {
      mapId: storageSession.mapId,
      sessionNumber: storageSession.sessionNumber,
    },
    publishNotice: setNotice,
    writeBody: storageSession.writeBody,
    clearSaveFailureNotice,
    conflictState: effectiveConflictState,
    onWriteConflict: effectiveOnWriteConflict,
    onConfirmedContentRevision: setConfirmedContentRevision,
    localSaveEnabled,
    getLocalSaveEnabled,
  });

  const rebaseSnapshot = useCallback((snapshotJson: string) => {
    storageSession.rebaseSnapshot?.(snapshotJson);
    // 呼び出し側は、置換が世代を進めたあとだけ呼ぶ。ここは今の世代を確定する。
    autoSave.confirmContentRevision(getContentRevision());
  }, [autoSave.confirmContentRevision, getContentRevision, storageSession]);

  useLayoutEffect(() => {
    getPresentRef.current = getPresent;
    rebaseSnapshotRef.current = rebaseSnapshot;
  });

  useLayoutEffect(
    () => storageSession.registerFlush(autoSave.flushPendingSave),
    [autoSave.flushPendingSave, storageSession],
  );

  useLayoutEffect(
    () => storageSession.registerBackupSnapshot(() => ({
      json: getDocumentSnapshot(),
      hydrated: restoration.hydrated,
      restoreOrigin: restoration.restoreOrigin,
      hasSavedBodyThisMount: autoSave.hasSavedBodyThisMount(),
    })),
    [
      autoSave.hasSavedBodyThisMount,
      getDocumentSnapshot,
      restoration.hydrated,
      restoration.restoreOrigin,
      storageSession,
    ],
  );

  const { exportJson, importJsonFile } = useMapFilePersistence({
    getDocumentSnapshot,
    mapName,
    replaceMap,
    requestSnapshotSave: autoSave.requestSnapshotSave,
    publishNotice: setNotice,
    downloadJson,
    readFile,
    isImportBlocked,
  });

  return {
    exportJson,
    importJsonFile,
    getDocumentSnapshot,
    contentRevision,
    notice,
    saveStatus: autoSave.saveStatus,
    hydrated: restoration.hydrated,
    hasPendingEdits,
    rebaseSnapshot,
    conflictState: effectiveConflictState,
    isConfirmOpen: conflictController.isConfirmOpen,
    conflictActionNotice: conflictController.conflictActionNotice,
    handleSaveAsCopy: conflictController.handleSaveAsCopy,
    handleReloadExternal: conflictController.handleReloadExternal,
    handleConfirmReload: conflictController.handleConfirmReload,
    handleCancelConfirm: conflictController.handleCancelConfirm,
  };
}
