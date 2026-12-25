"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { autoSaveFailedNotice } from "@/domain/mapLibrary/mapLibraryMessages";
import type { ConflictState } from "@/domain/mapLibrary/mapConflict";
import {
  deriveMapSaveStatus,
  hasPendingContentEdits,
  resolveConfirmedContentRevision,
  type MapRestoreOrigin,
  type MapSaveStatus,
} from "@/domain/persistence/mapSaveStatus";
import type { MapBodyWriteResult, MapFlushResult } from "@/types/mapStorageSession";
import type { OperationNotice } from "@/types/operationNotice";

/** ローカル自動保存のデバウンス。テストはこの定数から進める（L-295） */
export const MAP_AUTOSAVE_DEBOUNCE_MS = 300;

export type MapSaveTarget = {
  mapId: string;
  sessionNumber: number;
};

type ReservedSave = {
  target: MapSaveTarget;
  writeBody: (json: string) => MapBodyWriteResult;
};

type UseMapStorageAutoSaveOptions = {
  /** 描画用。effect の依存はこれ。成功判定は getContentRevision */
  contentRevision: number;
  getContentRevision: () => number;
  /** 発火時・flush 時だけ呼ぶ。forced な文字列があるときは呼ばない */
  getDocumentSnapshot: () => string;
  hydrated: boolean;
  initialPersistedContentRevision: number | null;
  /**
   * V2/V3 復元は true（baseline の世代を confirmed に揃える）。
   * V1 は false（1 回書き戻すまで揃えない）。既定値は付けない。
   */
  alignConfirmedBaseline: boolean;
  restoreOrigin: MapRestoreOrigin | null;
  storageMode: "persistent" | "protected";
  saveTarget: MapSaveTarget;
  publishNotice: (notice: OperationNotice) => void;
  writeBody: (json: string) => MapBodyWriteResult;
  clearSaveFailureNotice: () => void;
  conflictState?: ConflictState;
  onWriteConflict?: () => void;
  onConfirmedContentRevision?: (contentRevision: number) => void;
  /** false のとき autosave／flush を拒否（共同編集中・L-061 E1） */
  localSaveEnabled?: boolean;
  /** 後段導出の上書き。指定時は effect／flush 時にこれを読む */
  getLocalSaveEnabled?: () => boolean;
};

type UseMapStorageAutoSaveResult = {
  requestSnapshotSave: (snapshot: string) => void;
  flushPendingSave: () => MapFlushResult;
  saveStatus: MapSaveStatus;
  hasSavedBodyThisMount: () => boolean;
  hasPendingEdits: boolean;
  /** 置換後の世代へ confirmed を合わせる */
  confirmContentRevision: (contentRevision: number) => void;
};

function isSameSaveTarget(left: MapSaveTarget, right: MapSaveTarget): boolean {
  return left.mapId === right.mapId && left.sessionNumber === right.sessionNumber;
}

type ForcedSave = {
  snapshot: string;
  baseRevision: number;
  /** 要求世代を一度見たら true。見たあとの別世代では文字列を捨てる */
  anchored: boolean;
};

type ForcedSaveWatch = {
  force: ForcedSave | null;
  /** 印に通した最後の世代 */
  seenRevision: number;
};

function forcedStamp(force: ForcedSave | null): string | null {
  return force?.snapshot ?? null;
}

/** 印だけの遷移。見た世代の記録は observeForcedSave が持つ */
function noteForcedRevision(force: ForcedSave | null, revision: number): ForcedSave | null {
  if (!force) return null;
  if (revision === force.baseRevision) {
    return force.anchored ? force : { ...force, anchored: true };
  }
  if (force.anchored || revision !== force.baseRevision + 1) return null;
  return { snapshot: force.snapshot, baseRevision: revision, anchored: true };
}

/**
 * 見た世代を記録し、強制保存の次の印を返す。引数の印は書き換えない。
 *
 * - 要求世代を見たら印を付けるだけ（文字列は残す）
 * - 印が付いたあと別の世代を見たら捨てる
 * - 印が付く前に、要求世代を見ないまま +1 だけ進んだときだけ付け替えて残す
 * - それより大きい飛びは捨てる
 *
 * `"skip"`（書かないあいだ）は、記録済みの世代をもう一度渡しても印を進めない。
 * 同じ世代に置かれた要求はここでは見ない。続く +1 だけは文字列が残る。
 * `"see"`（書くとき）は、同じ世代でも要求世代を見る。続く別の世代では印を捨てる。
 */
export function observeForcedSave(
  watch: ForcedSaveWatch,
  revision: number,
  sight: "skip" | "see",
): ForcedSaveWatch {
  if (sight === "skip" && watch.seenRevision === revision) return watch;
  return {
    seenRevision: revision,
    force: noteForcedRevision(watch.force, revision),
  };
}

export function useMapStorageAutoSave({
  contentRevision,
  getContentRevision,
  getDocumentSnapshot,
  hydrated,
  initialPersistedContentRevision,
  alignConfirmedBaseline,
  restoreOrigin,
  storageMode,
  saveTarget,
  publishNotice,
  writeBody,
  clearSaveFailureNotice,
  conflictState,
  onWriteConflict,
  onConfirmedContentRevision,
  localSaveEnabled = true,
  getLocalSaveEnabled,
}: UseMapStorageAutoSaveOptions): UseMapStorageAutoSaveResult {
  const [saveRequestRevision, setSaveRequestRevision] = useState(0);
  const resolveLocalSaveEnabled = useCallback(
    () => getLocalSaveEnabled?.() ?? localSaveEnabled,
    [getLocalSaveEnabled, localSaveEnabled],
  );
  const [statusEvidence, setStatusEvidence] = useState<{
    confirmedContentRevision: number | null;
    forcedSnapshot: string | null;
    hasSaveFailure: boolean;
  }>({ confirmedContentRevision: null, forcedSnapshot: null, hasSaveFailure: false });
  const [trackedRevision, setTrackedRevision] = useState(contentRevision);
  const baselineInitializedRef = useRef(false);
  const lastPersistedRevisionRef = useRef<number | null>(null);
  const confirmedRevisionRef = useRef<number | null>(null);
  const hasSaveFailureRef = useRef(false);
  const hasSavedBodyThisMountRef = useRef(false);
  const forcedWatchRef = useRef<ForcedSaveWatch>({
    force: null,
    seenRevision: contentRevision,
  });
  const forceGenerationRef = useRef(0);
  const pendingTimerRef = useRef<number | null>(null);
  const reservedSaveRef = useRef<ReservedSave | null>(null);
  const seenRevisionRef = useRef<number | null>(null);
  const saveTargetRef = useRef(saveTarget);
  const writeBodyRef = useRef(writeBody);
  const publishNoticeRef = useRef(publishNotice);
  const clearSaveFailureNoticeRef = useRef(clearSaveFailureNotice);
  const conflictStateRef = useRef(conflictState);
  const onWriteConflictRef = useRef(onWriteConflict);
  const onConfirmedRef = useRef(onConfirmedContentRevision);
  const getContentRevisionRef = useRef(getContentRevision);
  const getDocumentSnapshotRef = useRef(getDocumentSnapshot);
  const localSaveEnabledRef = useRef(localSaveEnabled);
  const handleWriteResultRef = useRef<
    (written: MapBodyWriteResult, forceGeneration: number, writtenRevision: number) => MapFlushResult
  >(() => ({ status: "unchanged" }));

  const confirmedContentRevision = resolveConfirmedContentRevision(
    statusEvidence.confirmedContentRevision,
    alignConfirmedBaseline,
    initialPersistedContentRevision,
  );

  const hasPendingEdits = hasPendingContentEdits({
    hydrated,
    contentRevision,
    confirmedContentRevision,
    initialPersistedContentRevision,
    restoreOrigin,
  });

  // hasSaveFailure / forcedSnapshot が立っている間だけ世代の変化を追従する
  // （通常編集のたびに描画中で setState すると MapEditor がやり直されるため、
  //   フラグを立てる handleWriteResultRef / requestSnapshotSave 側でも setTrackedRevision を同期する）。
  if (
    trackedRevision !== contentRevision
    && (statusEvidence.hasSaveFailure || statusEvidence.forcedSnapshot !== null)
  ) {
    setTrackedRevision(contentRevision);
    if (confirmedContentRevision !== null && contentRevision === confirmedContentRevision) {
      setStatusEvidence((previous) => ({
        ...previous,
        forcedSnapshot: null,
        hasSaveFailure: false,
      }));
    }
  }

  const saveStatus = deriveMapSaveStatus({
    hydrated,
    restoreOrigin,
    contentRevision,
    confirmedContentRevision,
    initialPersistedContentRevision,
    forcedSnapshot: statusEvidence.forcedSnapshot,
    hasSaveFailure: statusEvidence.hasSaveFailure,
    storageMode,
    conflictState,
  });

  const publishConfirmed = useCallback((revision: number) => {
    onConfirmedRef.current?.(revision);
  }, []);

  useLayoutEffect(() => {
    saveTargetRef.current = saveTarget;
    writeBodyRef.current = writeBody;
    publishNoticeRef.current = publishNotice;
    clearSaveFailureNoticeRef.current = clearSaveFailureNotice;
    conflictStateRef.current = conflictState;
    onWriteConflictRef.current = onWriteConflict;
    onConfirmedRef.current = onConfirmedContentRevision;
    getContentRevisionRef.current = getContentRevision;
    getDocumentSnapshotRef.current = getDocumentSnapshot;
    localSaveEnabledRef.current = resolveLocalSaveEnabled();
    confirmedRevisionRef.current = confirmedContentRevision;
    handleWriteResultRef.current = (written, forceGeneration, writtenRevision) => {
      if (written.status === "conflict") {
        onWriteConflictRef.current?.();
        if (pendingTimerRef.current !== null) {
          window.clearTimeout(pendingTimerRef.current);
          pendingTimerRef.current = null;
        }
        return { status: "conflict" };
      }
      if (written.status === "failed") {
        hasSaveFailureRef.current = true;
        publishNoticeRef.current(autoSaveFailedNotice());
        setTrackedRevision(writtenRevision);
        setStatusEvidence((previous) => ({ ...previous, hasSaveFailure: true }));
        return { status: "failed", error: written.error };
      }
      if (written.status === "inactive") return { status: "unchanged" };

      lastPersistedRevisionRef.current = writtenRevision;
      hasSavedBodyThisMountRef.current = true;
      confirmedRevisionRef.current = writtenRevision;
      // 成功した書込より後の明示要求だけを残す。古い要求は新しい編集の保存で置換される。
      if (forceGenerationRef.current === forceGeneration) {
        forcedWatchRef.current = { ...forcedWatchRef.current, force: null };
      }
      hasSaveFailureRef.current = false;
      clearSaveFailureNoticeRef.current();
      setTrackedRevision(writtenRevision);
      setStatusEvidence({
        confirmedContentRevision: writtenRevision,
        forcedSnapshot: forcedStamp(forcedWatchRef.current.force),
        hasSaveFailure: false,
      });
      publishConfirmed(writtenRevision);
      return { status: "saved" };
    };
    if (hydrated && !baselineInitializedRef.current) {
      baselineInitializedRef.current = true;
      if (alignConfirmedBaseline && initialPersistedContentRevision !== null) {
        lastPersistedRevisionRef.current = initialPersistedContentRevision;
      } else if (restoreOrigin === "empty" || restoreOrigin === "failed") {
        lastPersistedRevisionRef.current = initialPersistedContentRevision;
      } else {
        // V1: 正規化後の世代はまだディスクと違う。lastPersisted を置かず 1 回書く
        lastPersistedRevisionRef.current = null;
      }
    }
    const revisionChanged = seenRevisionRef.current !== null && seenRevisionRef.current !== contentRevision;
    if (
      revisionChanged
      && lastPersistedRevisionRef.current !== null
      && contentRevision === lastPersistedRevisionRef.current
    ) {
      // 保存済み世代へ戻ったら、別文字列向けの明示要求は書かない
      forcedWatchRef.current = { ...forcedWatchRef.current, force: null };
      if (
        confirmedRevisionRef.current !== null
        && contentRevision === confirmedRevisionRef.current
        && hasSaveFailureRef.current
      ) {
        hasSaveFailureRef.current = false;
        clearSaveFailureNoticeRef.current();
      }
    }
    seenRevisionRef.current = contentRevision;
  }, [
    alignConfirmedBaseline,
    clearSaveFailureNotice,
    conflictState,
    confirmedContentRevision,
    contentRevision,
    getContentRevision,
    getDocumentSnapshot,
    hydrated,
    initialPersistedContentRevision,
    onConfirmedContentRevision,
    onWriteConflict,
    publishConfirmed,
    publishNotice,
    resolveLocalSaveEnabled,
    restoreOrigin,
    saveTarget,
    writeBody,
  ]);

  const commitWrite = useCallback((write: (json: string) => MapBodyWriteResult): MapFlushResult => {
    const forceGeneration = forceGenerationRef.current;
    // 書込開始後に進んだ世代は confirmed にしない（L-861）
    const writtenRevision = getContentRevisionRef.current();
    const force = noteForcedRevision(forcedWatchRef.current.force, writtenRevision);
    forcedWatchRef.current = { ...forcedWatchRef.current, force };
    const snapshot = force ? force.snapshot : getDocumentSnapshotRef.current();
    const written = write(snapshot);
    return handleWriteResultRef.current(written, forceGeneration, writtenRevision);
  }, []);

  useEffect(() => {
    const saveBlocked =
      !hydrated
      || !resolveLocalSaveEnabled()
      || (conflictState !== undefined && conflictState !== "none");
    if (saveBlocked) {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      // 書かない。同じ世代は印を進めず、世代が変わったときだけ寿命を進める。
      forcedWatchRef.current = observeForcedSave(forcedWatchRef.current, contentRevision, "skip");
      return;
    }

    forcedWatchRef.current = observeForcedSave(forcedWatchRef.current, contentRevision, "see");
    const mustForce = forcedWatchRef.current.force !== null;
    if (!mustForce && contentRevision === lastPersistedRevisionRef.current) return;

    const reserved: ReservedSave = {
      target: {
        mapId: saveTargetRef.current.mapId,
        sessionNumber: saveTargetRef.current.sessionNumber,
      },
      writeBody: writeBodyRef.current,
    };
    reservedSaveRef.current = reserved;

    const timer = window.setTimeout(() => {
      pendingTimerRef.current = null;
      // 予約した保存先と今の保存先が違えば書かない（L-1332）
      if (!isSameSaveTarget(reserved.target, saveTargetRef.current)) return;
      if (!resolveLocalSaveEnabled()) return;
      if (conflictStateRef.current && conflictStateRef.current !== "none") return;
      commitWrite(reserved.writeBody);
    }, MAP_AUTOSAVE_DEBOUNCE_MS);
    pendingTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (pendingTimerRef.current === timer) pendingTimerRef.current = null;
    };
  }, [
    alignConfirmedBaseline,
    commitWrite,
    conflictState,
    contentRevision,
    hydrated,
    initialPersistedContentRevision,
    resolveLocalSaveEnabled,
    restoreOrigin,
    saveRequestRevision,
  ]);

  const requestSnapshotSave = useCallback((snapshot: string) => {
    if (!resolveLocalSaveEnabled()) return;
    const baseRevision = getContentRevisionRef.current();
    forceGenerationRef.current += 1;
    forcedWatchRef.current = {
      seenRevision: forcedWatchRef.current.seenRevision,
      force: {
        snapshot,
        baseRevision,
        anchored: false,
      },
    };
    setTrackedRevision(baseRevision);
    setStatusEvidence((previous) => ({ ...previous, forcedSnapshot: snapshot }));
    setSaveRequestRevision((revision) => revision + 1);
  }, [resolveLocalSaveEnabled]);

  const flushPendingSave = useCallback((): MapFlushResult => {
    if (!resolveLocalSaveEnabled()) {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      return { status: "unchanged" };
    }
    if (conflictStateRef.current === "conflict" || conflictStateRef.current === "externallyDeleted") {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      return { status: "conflict" };
    }
    if (conflictStateRef.current === "externalUpdate") {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      return { status: "unchanged" };
    }

    if (!baselineInitializedRef.current) return { status: "unchanged" };

    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }

    const reserved = reservedSaveRef.current;
    const write = reserved?.writeBody ?? writeBodyRef.current;
    const revisionNow = getContentRevisionRef.current();
    const force = noteForcedRevision(forcedWatchRef.current.force, revisionNow);
    forcedWatchRef.current = { ...forcedWatchRef.current, force };
    const mustForce = force !== null;
    if (!mustForce && getContentRevisionRef.current() === lastPersistedRevisionRef.current) {
      return { status: "unchanged" };
    }
    return commitWrite(write);
  }, [commitWrite, resolveLocalSaveEnabled]);

  const hasSavedBodyThisMount = useCallback(() => hasSavedBodyThisMountRef.current, []);

  const confirmContentRevision = useCallback((revision: number) => {
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    baselineInitializedRef.current = true;
    lastPersistedRevisionRef.current = revision;
    confirmedRevisionRef.current = revision;
    forcedWatchRef.current = { ...forcedWatchRef.current, force: null };
    hasSaveFailureRef.current = false;
    setStatusEvidence({
      confirmedContentRevision: revision,
      forcedSnapshot: null,
      hasSaveFailure: false,
    });
    publishConfirmed(revision);
  }, [publishConfirmed]);

  return {
    requestSnapshotSave,
    flushPendingSave,
    saveStatus,
    hasSavedBodyThisMount,
    hasPendingEdits,
    confirmContentRevision,
  };
}
