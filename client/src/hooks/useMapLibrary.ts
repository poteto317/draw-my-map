"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  createFlushFailedNotice,
  indexWriteFailedNotice,
  mapCreatedNotice,
  mapIdUnavailableNotice,
  mapRenamedNotice,
  mapSwitchedNotice,
  switchFlushFailedNotice,
} from "@/domain/mapLibrary/mapLibraryMessages";
import { conflictSwitchMapRejectedNotice } from "@/domain/mapLibrary/mapConflictMessages";
import {
  addMapEntry,
  createMapIndexEntry,
  findMapEntry,
  renameMapEntry,
  setCurrentMap,
  type MapIndexV1,
} from "@/domain/mapLibrary/mapIndex";
import type { MapLibraryMetaV1 } from "@/domain/mapLibrary/mapLibraryMeta";
import { validateMapNameInput } from "@/domain/mapLibrary/mapName";
import {
  loadStartupLibraryMeta,
  metaProtectedUnavailableNotice,
  persistMapOpenedMeta,
  runAssignFolder,
  runCreateFolder,
  runDeleteFolder,
  runRenameFolder,
  runResetLibraryMeta,
  runArchiveMap,
  runToggleFavorite,
  runUnarchiveMap,
  type LibraryMetaActionOutcome,
  type StartupLibraryMetaResult,
} from "@/hooks/mapLibraryMetaActions";
import {
  createPersistentMapSession,
  flushRegisteredSession,
  type BackupSnapshotRegistration,
  type FlushRegistration,
} from "@/hooks/mapLibrarySession";
import {
  failedOperation,
  succeededOperation,
  toMapLibraryView,
  UNCHANGED_OPERATION_RESULT,
  type LibraryState,
  type MapLibraryOperationResult,
  type MapLibraryView,
  type PersistentLibraryState,
} from "@/hooks/mapLibraryState";
import {
  pickNewMapId,
  removeMapBody,
  writeMapBody,
  writeMapIndex,
  type MapLibraryStorage,
} from "@/services/persistence/mapLibraryStorage";
import { readMapTrashState } from "@/services/persistence/mapTrashStorage";
import { hasStoredMapViewBookmarks } from "@/services/persistence/mapViewBookmarkStorage";
import { serializeMapDocument } from "@/domain/persistence/mapDocumentEncoder";
import {
  omitLearnFromMapDocument,
  omitTourFromMapDocument,
} from "@/domain/persistence/mapDocumentState";
import { findBuiltinTemplate } from "@/domain/templates/builtinTemplates";
import {
  runMapLibraryStartup,
  type MapLibraryStartupResult,
} from "@/services/persistence/mapLibraryStartupRunner";
import { createProtectedStorageSession } from "@/services/persistence/protectedStorageSession";
import type { MapFlushResult, MapStorageSession } from "@/types/mapStorageSession";
import type { OperationNotice } from "@/types/operationNotice";
import { operationError, RESTORE_RETRY, type MapLibraryActionContext, type MapLibraryDeps } from "./mapLibraryActionContext";
import { useMapLibraryTrashActions, type MapLibraryTrashActions } from "./useMapLibraryTrashActions";
import { useMapLibraryBranchActions, type MapLibraryBranchActions } from "./useMapLibraryBranchActions";
import { useMapLibraryBackupActions, type MapLibraryBackupActions } from "./useMapLibraryBackupActions";

export type { MapLibraryDeps } from "./mapLibraryActionContext";

// 表示用の値と操作の結果の型は mapLibraryState が定義する。既存の import 先を保つため再エクスポートする
export type { LibraryRestorePreview, MapLibraryOperationResult, MapLibraryView } from "@/hooks/mapLibraryState";

export type UseMapLibraryResult = MapLibraryTrashActions & MapLibraryBranchActions & MapLibraryBackupActions & {
  view: MapLibraryView;
  createMap: (nameInput: string) => MapLibraryOperationResult;
  switchMap: (id: string) => MapLibraryOperationResult;
  renameMap: (id: string, nameInput: string) => MapLibraryOperationResult;
  saveCurrentAsNewMap: (nameInput: string, snapshotJson: string) => MapLibraryOperationResult;
  createMapFromTemplate: (input: {
    name: string;
    templateId: string | null;
  }) => MapLibraryOperationResult;
  toggleFavorite: (mapId: string) => MapLibraryOperationResult;
  archiveMap: (mapId: string) => MapLibraryOperationResult;
  unarchiveMap: (mapId: string) => MapLibraryOperationResult;
  assignFolder: (mapId: string, folderId: string | null) => MapLibraryOperationResult;
  createFolder: (name: string) => MapLibraryOperationResult;
  renameFolder: (folderId: string, name: string) => MapLibraryOperationResult;
  deleteFolder: (folderId: string) => MapLibraryOperationResult;
  resetLibraryMeta: () => MapLibraryOperationResult;
};

export function useMapLibrary(deps: MapLibraryDeps): UseMapLibraryResult {
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const startupRef = useRef<MapLibraryStartupResult | null>(null);
  const startupMetaRef = useRef<StartupLibraryMetaResult | null>(null);
  const storageRef = useRef<MapLibraryStorage | null>(null);
  // 操作とセッションは ref だけを読むので、コミット後の値を layout effect で同期し、
  // 操作の中で次の値を計算したときにも書き換える（L-453、L-468、L-521）
  const depsRef = useRef(deps);
  const libraryRef = useRef<LibraryState | null>(null);
  // セッション番号の正本。進めるのは advanceSessionNumber だけで、state には写さない
  const sessionNumberRef = useRef(0);
  const flushRef = useRef<FlushRegistration | null>(null);
  const backupSnapshotRef = useRef<BackupSnapshotRegistration | null>(null);
  const revisionRef = useRef(0);
  const restoreLockRef = useRef(false);

  useLayoutEffect(() => {
    depsRef.current = deps;
    libraryRef.current = library;
  }, [deps, library]);

  const commitLibrary = useCallback((next: LibraryState) => {
    revisionRef.current += 1;
    libraryRef.current = next;
    setLibrary(next);
  }, []);

  // インデックスだけを差し替える。セッションとゴミ箱はそのまま
  const commitIndex = useCallback((index: MapIndexV1) => {
    const current = libraryRef.current;
    if (current === null || current.mode !== "persistent") return;
    commitLibrary({ ...current, index });
  }, [commitLibrary]);

  // writeBody・registerFlush は作られたときの mapId とセッション番号を閉じ込め、
  // 呼ばれた時点の ref と照合する（照合の規則は mapLibrarySession）
  const createPersistentSession = useCallback(
    (storage: MapLibraryStorage, mapId: string, session: number): MapStorageSession =>
      createPersistentMapSession({
        storage,
        mapId,
        sessionNumber: session,
        getActiveSessionNumber: () => sessionNumberRef.current,
        getActiveIndex: () => {
          const current = libraryRef.current;
          return current?.mode === "persistent" ? current.index : null;
        },
        now: () => depsRef.current.now(),
        commitIndex,
        flushSlot: flushRef,
        backupSnapshotSlot: backupSnapshotRef,
      }),
    [commitIndex],
  );

  // セッション番号だけを先に進める。旧セッションの writeBody と registerFlush は以後拒否される
  const advanceSessionNumber = useCallback((): number => {
    sessionNumberRef.current += 1;
    return sessionNumberRef.current;
  }, []);

  // 現在のマップが変わったときは、進めたセッション番号で新しいセッションを作りコミットする
  const commitNewSession = useCallback(
    (
      current: PersistentLibraryState,
      index: MapIndexV1,
      libraryMeta: MapLibraryMetaV1 = current.libraryMeta,
    ): number => {
      const sessionNumber = advanceSessionNumber();
      commitLibrary({
        ...current,
        index,
        session: createPersistentSession(current.storage, index.currentMapId, sessionNumber),
        libraryMeta,
      });
      return sessionNumber;
    },
    [advanceSessionNumber, commitLibrary, createPersistentSession],
  );

  // 起動の判定は書き込みを伴うので1回だけ確定させる。StrictMode の2回目の effect は
  // ref の結果を state に設定するだけ。購読やタイマーを持たないので cleanup は無い（L-469）。
  // 状態が確定した後の再実行（開発時の Fast Refresh）では、起動時の結果で設定し直すと
  // 起動後の操作（作成・切り替え・セッション番号の進み）が巻き戻るので何もしない。
  // StrictMode の擬似的な再マウントでは、layout effect が libraryRef をレンダー時の null に
  // 戻してから2回目が実行されるので、2回目も同じ起動の結果を設定する
  useEffect(() => {
    if (libraryRef.current !== null) return;
    const currentDeps = depsRef.current;
    if (startupRef.current === null) {
      storageRef.current = currentDeps.getStorage();
      const started = runMapLibraryStartup(storageRef.current, currentDeps);
      startupRef.current = started;
      if (started.mode === "persistent" && storageRef.current !== null) {
        startupMetaRef.current = loadStartupLibraryMeta(
          storageRef.current,
          started.index.currentMapId,
          currentDeps.now().toISOString(),
          started.notice,
        );
      }
    }
    const startup = startupRef.current;
    const storage = storageRef.current;
    if (startup.mode === "persistent" && storage !== null) {
      const startupMeta = startupMetaRef.current!;
      commitLibrary({
        mode: "persistent",
        storage,
        index: startup.index,
        session: createPersistentSession(
          storage,
          startup.index.currentMapId,
          sessionNumberRef.current,
        ),
        startupNotice: startupMeta.startupNotice,
        trash: readMapTrashState(storage),
        libraryMeta: startupMeta.libraryMeta,
        libraryMetaStatus: startupMeta.libraryMetaStatus,
      });
      return;
    }
    if (startup.mode === "persistent") {
      // runMapLibraryStartup は storage が null なら persistent を返さない
      throw new Error("保存先の無い persistent の起動結果は扱えません。");
    }
    commitLibrary({
      mode: "protected",
      entry: createMapIndexEntry(
        startup.mapId,
        startup.mapName,
        currentDeps.now().toISOString(),
      ),
      session: createProtectedStorageSession(startup.mapId, startup.initialJson),
      startupNotice: startup.notice,
    });
  }, [commitLibrary, createPersistentSession]);

  // 現在のセッション番号で登録された flush だけを呼ぶ。登録が無ければ unchanged
  const flushCurrentSession = useCallback(
    (): MapFlushResult => flushRegisteredSession(flushRef.current, sessionNumberRef.current),
    [],
  );

  const view = useMemo((): MapLibraryView => toMapLibraryView(library), [library]);

  const requirePersistent = useCallback(
    (
      fallbackNotice: OperationNotice,
      run: (current: PersistentLibraryState) => MapLibraryOperationResult,
    ): MapLibraryOperationResult => {
      if (restoreLockRef.current) return operationError(RESTORE_RETRY);
      const current = libraryRef.current;
      if (current?.mode !== "persistent") {
        return failedOperation(fallbackNotice);
      }
      return run(current);
    },
    [],
  );

  const createMap = useCallback(
    (nameInput: string): MapLibraryOperationResult =>
      requirePersistent(indexWriteFailedNotice("マップを作成"), () => {
        const validation = validateMapNameInput(nameInput);
        if (!validation.ok) {
          return failedOperation({ kind: "error", message: validation.message });
        }
        const createFlush = flushCurrentSession();
        if (createFlush.status === "failed") {
          return failedOperation(createFlushFailedNotice());
        }
        // flush で更新日時が変わるので、flush の後のインデックスを基準にする
        const current = libraryRef.current;
        if (current?.mode !== "persistent") {
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }
        const { storage, index } = current;
        const { generateId, now } = depsRef.current;
        const nowIso = now().toISOString();
        const id = pickNewMapId(storage, index, generateId, (candidate) =>
          hasStoredMapViewBookmarks(storage, { id: candidate, createdAt: nowIso }));
        if (id === null) {
          return failedOperation(mapIdUnavailableNotice());
        }
        const next = addMapEntry(
          index,
          createMapIndexEntry(id, validation.name, nowIso),
        );
        if (!writeMapIndex(storage, next).ok) {
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }
        const { libraryMeta, notice } = persistMapOpenedMeta(
          current,
          id,
          nowIso,
          mapCreatedNotice(validation.name),
          `「${validation.name}」を作成しました`,
        );
        commitNewSession(current, next, libraryMeta);
        return succeededOperation(notice, true);
      }),
    [commitNewSession, flushCurrentSession, requirePersistent],
  );

  const switchMap = useCallback(
    (id: string): MapLibraryOperationResult =>
      requirePersistent(indexWriteFailedNotice("マップを切り替え"), (before) => {
        if (findMapEntry(before.index, id) === null) {
          return failedOperation(indexWriteFailedNotice("マップを切り替え"));
        }
        if (before.index.currentMapId === id) {
          return UNCHANGED_OPERATION_RESULT;
        }
        const switchFlush = flushCurrentSession();
        if (switchFlush.status === "conflict") {
          return failedOperation(conflictSwitchMapRejectedNotice());
        }
        if (switchFlush.status === "failed") {
          return failedOperation(switchFlushFailedNotice());
        }
        // flush で更新日時が変わるので、flush の後のインデックスを基準にする
        const current = libraryRef.current;
        const next = current?.mode === "persistent" ? setCurrentMap(current.index, id) : null;
        const target = next === null ? null : findMapEntry(next, id);
        if (
          current?.mode !== "persistent"
          || next === null
          || target === null
          || !writeMapIndex(current.storage, next).ok
        ) {
          return failedOperation(indexWriteFailedNotice("マップを切り替え"));
        }
        const { libraryMeta, notice } = persistMapOpenedMeta(
          current,
          id,
          depsRef.current.now().toISOString(),
          mapSwitchedNotice(target.name),
          `「${target.name}」に切り替えました`,
        );
        const sessionNumber = commitNewSession(current, next, libraryMeta);
        return succeededOperation(notice, true, { sessionNumber });
      }),
    [commitNewSession, flushCurrentSession, requirePersistent],
  );

  const renameMap = useCallback(
    (id: string, nameInput: string): MapLibraryOperationResult =>
      requirePersistent(indexWriteFailedNotice("名前を変更"), (current) => {
        const validation = validateMapNameInput(nameInput);
        if (!validation.ok) {
          return failedOperation({ kind: "error", message: validation.message });
        }
        const target = findMapEntry(current.index, id);
        if (target === null) {
          return failedOperation(indexWriteFailedNotice("名前を変更"));
        }
        if (target.name === validation.name) {
          return UNCHANGED_OPERATION_RESULT;
        }
        const next = renameMapEntry(current.index, id, validation.name);
        if (next === null || !writeMapIndex(current.storage, next).ok) {
          return failedOperation(indexWriteFailedNotice("名前を変更"));
        }
        commitIndex(next);
        return succeededOperation(mapRenamedNotice(validation.name), false);
      }),
    [commitIndex, requirePersistent],
  );

  const context: MapLibraryActionContext = {
    depsRef, libraryRef, revisionRef, restoreLockRef,
    advanceSessionNumber, commitLibrary, createPersistentSession,
    commitNewSession, flushCurrentSession, requirePersistent,
  };
  const trashActions = useMapLibraryTrashActions(context);
  const branchActions = useMapLibraryBranchActions(context);
  const backupActions = useMapLibraryBackupActions(context);

  const saveCurrentAsNewMap = useCallback(
    (nameInput: string, snapshotJson: string): MapLibraryOperationResult =>
      requirePersistent(indexWriteFailedNotice("マップを作成"), (current) => {
        const validation = validateMapNameInput(nameInput);
        if (!validation.ok) {
          return failedOperation({ kind: "error", message: validation.message });
        }

        // 旧マップへの flush は完全にバイパス（知見 L-061）
        const { storage, index } = current;
        const { generateId, now } = depsRef.current;
        const nowIso = now().toISOString();
        const id = pickNewMapId(storage, index, generateId, (candidate) =>
          hasStoredMapViewBookmarks(storage, { id: candidate, createdAt: nowIso }));
        if (id === null) {
          return failedOperation(mapIdUnavailableNotice());
        }

        const writtenBody = writeMapBody(storage, id, snapshotJson);
        if (!writtenBody.ok) {
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }

        const entry = createMapIndexEntry(id, validation.name, nowIso);
        const withEntry = addMapEntry(index, entry);
        const next = setCurrentMap(withEntry, id);
        if (next === null || !writeMapIndex(storage, next).ok) {
          removeMapBody(storage, id);
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }

        const { libraryMeta, notice } = persistMapOpenedMeta(
          current,
          id,
          nowIso,
          mapCreatedNotice(validation.name),
          `「${validation.name}」を作成しました`,
        );
        commitNewSession(current, next, libraryMeta);
        return succeededOperation(notice, true);
      }),
    [commitNewSession, requirePersistent],
  );

  const createMapFromTemplate = useCallback(
    (input: { name: string; templateId: string | null }): MapLibraryOperationResult => {
      const templateId = input.templateId;
      if (templateId === null || templateId === "") {
        return createMap(input.name);
      }
      const template = findBuiltinTemplate(templateId);
      if (template === null) {
        return failedOperation({
          kind: "error",
          message: "テンプレートが見つかりません。選び直してください。",
        });
      }
      return requirePersistent(indexWriteFailedNotice("マップを作成"), () => {
        const validation = validateMapNameInput(input.name);
        if (!validation.ok) {
          return failedOperation({ kind: "error", message: validation.message });
        }
        const createFlush = flushCurrentSession();
        if (createFlush.status === "failed") {
          return failedOperation(createFlushFailedNotice());
        }
        // flush で更新日時が変わるので、flush の後のインデックスを基準にする
        const current = libraryRef.current;
        if (current?.mode !== "persistent") {
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }
        const { storage, index } = current;
        const { generateId, now } = depsRef.current;
        const nowIso = now().toISOString();
        const id = pickNewMapId(storage, index, generateId, (candidate) =>
          hasStoredMapViewBookmarks(storage, { id: candidate, createdAt: nowIso }));
        if (id === null) {
          return failedOperation(mapIdUnavailableNotice());
        }

        const snapshotJson = serializeMapDocument(
          omitLearnFromMapDocument(omitTourFromMapDocument(template.document)),
        );
        const writtenBody = writeMapBody(storage, id, snapshotJson);
        if (!writtenBody.ok) {
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }

        const entry = createMapIndexEntry(id, validation.name, nowIso);
        const withEntry = addMapEntry(index, entry);
        const next = setCurrentMap(withEntry, id);
        if (next === null || !writeMapIndex(storage, next).ok) {
          removeMapBody(storage, id);
          return failedOperation(indexWriteFailedNotice("マップを作成"));
        }

        const { libraryMeta, notice } = persistMapOpenedMeta(
          current,
          id,
          nowIso,
          mapCreatedNotice(validation.name),
          `「${validation.name}」を作成しました`,
        );
        commitNewSession(current, next, libraryMeta);
        return succeededOperation(notice, true);
      });
    },
    [commitNewSession, createMap, flushCurrentSession, requirePersistent],
  );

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
    [applyMetaAction],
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
    [applyMetaAction],
  );

  const renameFolder = useCallback(
    (folderId: string, name: string): MapLibraryOperationResult =>
      applyMetaAction((current) =>
        runRenameFolder(current, folderId, name, depsRef.current.now().toISOString()),
      ),
    [applyMetaAction],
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
    view,
    createMap,
    switchMap,
    renameMap,
    ...trashActions,
    ...branchActions,
    ...backupActions,
    saveCurrentAsNewMap,
    createMapFromTemplate,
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
