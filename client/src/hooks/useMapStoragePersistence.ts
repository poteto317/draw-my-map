"use client";

import { useCallback, useLayoutEffect } from "react";
import type { ConflictState } from "@/domain/mapLibrary/mapConflict";
import { useMapStorageAutoSave, type MapSaveTarget } from "@/hooks/useMapStorageAutoSave";
import { useMapStorageRestoration } from "@/hooks/useMapStorageRestoration";
import type { MapStorageSession } from "@/types/mapStorageSession";
import type { NodeMapState } from "@/types/nodeMapState";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapStoragePersistenceOptions = {
  contentRevision: number;
  getContentRevision: () => number;
  getDocumentSnapshot: () => string;
  saveTarget: MapSaveTarget;
  replaceMap: (state: NodeMapState) => void;
  publishNotice: (notice: OperationNotice) => void;
  storageSession: MapStorageSession;
  storageMode: "persistent" | "protected";
  clearSaveFailureNotice: () => void;
  conflictState?: ConflictState;
  onWriteConflict?: () => void;
  onConfirmedContentRevision?: (contentRevision: number) => void;
  localSaveEnabled?: boolean;
  getLocalSaveEnabled?: () => boolean;
};

export function useMapStoragePersistence({
  contentRevision,
  getContentRevision,
  getDocumentSnapshot,
  saveTarget,
  replaceMap,
  publishNotice,
  storageSession,
  storageMode,
  clearSaveFailureNotice,
  conflictState,
  onWriteConflict,
  onConfirmedContentRevision,
  localSaveEnabled = true,
  getLocalSaveEnabled,
}: UseMapStoragePersistenceOptions) {
  const restoration = useMapStorageRestoration({
    getContentRevision,
    replaceMap,
    publishNotice,
    readBody: storageSession.readBody,
  });

  const autoSave = useMapStorageAutoSave({
    contentRevision,
    getContentRevision,
    getDocumentSnapshot,
    hydrated: restoration.hydrated,
    initialPersistedContentRevision: restoration.initialPersistedContentRevision,
    alignConfirmedBaseline: restoration.alignConfirmedBaseline,
    restoreOrigin: restoration.restoreOrigin,
    storageMode,
    saveTarget,
    publishNotice,
    writeBody: storageSession.writeBody,
    clearSaveFailureNotice,
    conflictState,
    onWriteConflict,
    onConfirmedContentRevision,
    localSaveEnabled,
    getLocalSaveEnabled,
  });
  const { flushPendingSave, confirmContentRevision } = autoSave;

  // 切り替えなどの前に保存待ちを同期で書けるよう、セッションへ flush を登録する
  useLayoutEffect(
    () => storageSession.registerFlush(flushPendingSave),
    [flushPendingSave, storageSession],
  );

  const rebaseSnapshot = useCallback(
    (snapshotJson: string) => {
      storageSession.rebaseSnapshot?.(snapshotJson);
      confirmContentRevision(getContentRevision());
    },
    [storageSession, confirmContentRevision, getContentRevision],
  );

  return {
    ...autoSave,
    rebaseSnapshot,
    hydrated: restoration.hydrated,
    restoreOrigin: restoration.restoreOrigin,
    alignConfirmedBaseline: restoration.alignConfirmedBaseline,
    initialPersistedContentRevision: restoration.initialPersistedContentRevision,
  };
}
