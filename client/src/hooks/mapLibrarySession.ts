import { areMapSnapshotsEqual } from "@/domain/mapLibrary/mapSnapshot";
import {
  findMapEntry,
  touchMapEntry,
  type MapIndexV1,
} from "@/domain/mapLibrary/mapIndex";
import {
  readMapBody,
  writeMapBody,
  writeMapIndex,
  type MapLibraryStorage,
} from "@/services/persistence/mapLibraryStorage";
import type { MapBackupSnapshot, MapFlushResult, MapStorageSession } from "@/types/mapStorageSession";

// useMapLibrary が通常のモードのマップごとに渡す保存のセッション。
// セッション番号で古いエディタからの保存と flush の登録を拒み、一覧の更新日時は初回保存後、5秒以上の間隔で進める

const INDEX_UPDATE_INTERVAL_MS = 5_000;

export type FlushRegistration = { session: number; flush: () => MapFlushResult };
export type BackupSnapshotRegistration = { session: number; snapshot: () => MapBackupSnapshot };

export type PersistentMapSessionContext = {
  storage: MapLibraryStorage;
  mapId: string;
  // このセッションを作ったときのセッション番号。writeBody・registerFlush が閉じ込める
  sessionNumber: number;
  // 呼ばれた時点のセッション番号の正本
  getActiveSessionNumber: () => number;
  // 呼ばれた時点の通常のモードのインデックス。通常のモードでなければ null
  getActiveIndex: () => MapIndexV1 | null;
  now: () => Date;
  // 更新日時を進めたインデックスを書けたときに、状態へ反映する
  commitIndex: (index: MapIndexV1) => void;
  // 現在のセッションの flush の登録先。1つだけ持つ
  flushSlot: { current: FlushRegistration | null };
  backupSnapshotSlot: { current: BackupSnapshotRegistration | null };
};

export function createPersistentMapSession(
  context: PersistentMapSessionContext,
): MapStorageSession {
  const { storage, mapId, sessionNumber, flushSlot, backupSnapshotSlot } = context;
  const initialBody = readMapBody(storage, mapId);
  let lastIndexWriteAt: number | null = null;
  let isSnapshotInitialized = initialBody.ok;
  let lastPersistedSnapshotRef: string | null = initialBody.ok ? initialBody.value : null;

  return {
    mapId,
    sessionNumber,
    storage,
    readBody: () => {
      const result = readMapBody(storage, mapId);
      if (!isSnapshotInitialized && result.ok) {
        lastPersistedSnapshotRef = result.value;
        isSnapshotInitialized = true;
      }
      return result;
    },
    writeBody: (json) => {
      const index = context.getActiveIndex();
      // セッション番号で照合する。マップ id だけでは A → B → A を区別できない（L-571、L-103）
      if (
        sessionNumber !== context.getActiveSessionNumber()
        || index === null
        || findMapEntry(index, mapId) === null
      ) {
        return { status: "inactive" };
      }
      const currentResult = readMapBody(storage, mapId);
      if (!currentResult.ok) {
        return { status: "failed", error: currentResult.error };
      }
      if (!areMapSnapshotsEqual(lastPersistedSnapshotRef, currentResult.value)) {
        return { status: "conflict" };
      }
      const written = writeMapBody(storage, mapId, json);
      if (!written.ok) return { status: "failed", error: written.error };
      lastPersistedSnapshotRef = json;
      isSnapshotInitialized = true;
      if (lastIndexWriteAt !== null && performance.now() - lastIndexWriteAt < INDEX_UPDATE_INTERVAL_MS) {
        return { status: "saved" };
      }
      // 更新日時の書き込みに失敗しても本体は保存済み。次の保存で書き直す
      const touched = touchMapEntry(index, mapId, context.now().toISOString());
      if (touched !== null && writeMapIndex(storage, touched).ok) {
        lastIndexWriteAt = performance.now();
        context.commitIndex(touched);
      }
      return { status: "saved" };
    },
    registerFlush: (flush) => {
      // 古いセッションの登録で、現在のセッションの登録を上書きしない
      if (sessionNumber !== context.getActiveSessionNumber()) {
        return () => {};
      }
      const guardedFlush = (): MapFlushResult => {
        const outcome = flush();
        if (outcome.status === "unchanged") {
          return { status: "unchanged" };
        }
        return outcome;
      };
      const registration: FlushRegistration = { session: sessionNumber, flush: guardedFlush };
      flushSlot.current = registration;
      return () => {
        if (flushSlot.current === registration) flushSlot.current = null;
      };
    },
    registerBackupSnapshot: (snapshot) => {
      if (sessionNumber !== context.getActiveSessionNumber() || context.getActiveIndex() === null) {
        return () => {};
      }
      const registration: BackupSnapshotRegistration = { session: sessionNumber, snapshot };
      backupSnapshotSlot.current = registration;
      return () => {
        if (backupSnapshotSlot.current === registration) backupSnapshotSlot.current = null;
      };
    },
    readBackupSnapshot: () => {
      const registration = backupSnapshotSlot.current;
      if (
        sessionNumber !== context.getActiveSessionNumber()
        || context.getActiveIndex() === null
        || registration === null
        || registration.session !== sessionNumber
      ) return null;
      return registration.snapshot();
    },
    rebaseSnapshot: (snapshotJson: string) => {
      lastPersistedSnapshotRef = snapshotJson;
      isSnapshotInitialized = true;
    },
  };
}

// 現在のセッション番号で登録された flush だけを呼ぶ。登録が無ければ unchanged
export function flushRegisteredSession(
  registration: FlushRegistration | null,
  activeSessionNumber: number,
): MapFlushResult {
  if (registration === null || registration.session !== activeSessionNumber) {
    return { status: "unchanged" };
  }
  return registration.flush();
}
