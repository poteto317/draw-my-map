import { useRef } from "react";
import { act, renderHook } from "@testing-library/react";
import { AUTO_SAVE_FAILURE_MESSAGE } from "@/domain/mapLibrary/mapLibraryMessages";
import {
  MAP_AUTOSAVE_DEBOUNCE_MS,
  observeForcedSave,
  useMapStorageAutoSave,
  type MapSaveTarget,
} from "@/hooks/useMapStorageAutoSave";
import {
  createTestStorageSession,
  type TestStorageSession,
} from "@/testing/createTestStorageSession";
import type { MapBodyWriteResult } from "@/types/mapStorageSession";
import type { ConflictState } from "@/domain/mapLibrary/mapConflict";

const emptyMapJson = `{
  "version": 2,
  "layoutMode": "manual",
  "nodes": []
}\n`;

const changedMapJson = `{
  "version": 2,
  "layoutMode": "auto",
  "nodes": []
}\n`;

const otherMapJson = `{
  "version": 2,
  "layoutMode": "manual",
  "nodes": [],
  "other": true
}\n`;

const targetA: MapSaveTarget = { mapId: "map-a", sessionNumber: 1 };
const targetB: MapSaveTarget = { mapId: "map-b", sessionNumber: 2 };

type HarnessProps = {
  snapshot: string;
  revision: number;
  hydrated?: boolean;
  initialRevision?: number | null;
  alignConfirmedBaseline?: boolean;
  restoreOrigin?: "restored" | "empty" | "failed" | null;
  storageMode?: "persistent" | "protected";
  saveTarget?: MapSaveTarget;
  writeBody: (json: string) => MapBodyWriteResult;
  publishNotice?: (notice: unknown) => void;
  clearSaveFailureNotice?: () => void;
  conflictState?: ConflictState;
  onWriteConflict?: () => void;
  localSaveEnabled?: boolean;
  getLocalSaveEnabled?: () => boolean;
  getContentRevision?: () => number;
  getDocumentSnapshot?: () => string;
  onConfirmedContentRevision?: (contentRevision: number) => void;
};

function useHarness({
  snapshot,
  revision,
  hydrated = true,
  initialRevision = 1,
  alignConfirmedBaseline,
  restoreOrigin = "restored",
  storageMode = "persistent",
  saveTarget = targetA,
  writeBody,
  publishNotice = jest.fn(),
  clearSaveFailureNotice = jest.fn(),
  conflictState,
  onWriteConflict,
  localSaveEnabled = true,
  getLocalSaveEnabled,
  getContentRevision,
  getDocumentSnapshot,
  onConfirmedContentRevision,
}: HarnessProps) {
  const snapshotRef = useRef(snapshot);
  const revisionRef = useRef(revision);
  // 自動保存 hook は同じ描画で getter を読む。effect へ移すと発火時点の文字列が古い。
  /* eslint-disable react-hooks/refs -- テストハーネスが同じ描画の最新値を ref に写す */
  snapshotRef.current = snapshot;
  revisionRef.current = revision;
  /* eslint-enable react-hooks/refs */
  const align = alignConfirmedBaseline ?? restoreOrigin === "restored";
  return useMapStorageAutoSave({
    contentRevision: revision,
    getContentRevision: getContentRevision ?? (() => revisionRef.current),
    getDocumentSnapshot: getDocumentSnapshot ?? (() => snapshotRef.current),
    hydrated,
    initialPersistedContentRevision: initialRevision,
    alignConfirmedBaseline: align,
    restoreOrigin,
    storageMode,
    saveTarget,
    publishNotice,
    writeBody,
    clearSaveFailureNotice,
    conflictState,
    onWriteConflict,
    localSaveEnabled,
    getLocalSaveEnabled,
    onConfirmedContentRevision,
  });
}

function flushInAct<T>(flush: () => T): T {
  let result!: T;
  act(() => { result = flush(); });
  return result;
}

describe("useMapStorageAutoSave", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("自動保存の予約後に保存条件が変わる場合", () => {
    function reserveSave() {
      const writeBody = jest.fn(createTestStorageSession().session.writeBody);
      const getLocalSaveEnabled = jest.fn(() => true);
      const initialProps: HarnessProps = {
        snapshot: emptyMapJson,
        revision: 1,
        conflictState: "none",
        writeBody,
        getLocalSaveEnabled,
      };
      const { result, rerender } = renderHook(useHarness, { initialProps });
      const changed = { ...initialProps, snapshot: changedMapJson, revision: 2 };
      rerender(changed);
      expect(writeBody).not.toHaveBeenCalled();
      return {
        writeBody,
        getLocalSaveEnabled,
        result,
        startConflict: () => rerender({ ...changed, conflictState: "conflict" }),
      };
    }

    function advanceToDeadline() {
      act(() => { jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS); });
    }

    it("保存許可が続けば変更内容を一度だけ書く", () => {
      const { writeBody } = reserveSave();
      advanceToDeadline();
      expect(writeBody).toHaveBeenCalledTimes(1);
      expect(writeBody).toHaveBeenCalledWith(changedMapJson);
    });

    it("再描画なしで保存禁止に変わればタイマー発火時に書かない", () => {
      const { writeBody, getLocalSaveEnabled } = reserveSave();
      getLocalSaveEnabled.mockReturnValue(false);
      advanceToDeadline();
      expect(writeBody).not.toHaveBeenCalled();
    });

    it("保存禁止中の flush は unchanged を返し、再許可後も旧予約で書かない", () => {
      const { writeBody, getLocalSaveEnabled, result } = reserveSave();
      getLocalSaveEnabled.mockReturnValue(false);
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      expect(writeBody).not.toHaveBeenCalled();
      getLocalSaveEnabled.mockReturnValue(true);
      advanceToDeadline();
      expect(writeBody).not.toHaveBeenCalled();
    });

    it("予約中に競合が発生すれば書かない", () => {
      const { writeBody, startConflict } = reserveSave();
      startConflict();
      advanceToDeadline();
      expect(writeBody).not.toHaveBeenCalled();
    });
  });

  it("同一 mount の writeBody saved だけを記録し、後の pending と failed でも保持する", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      (props: HarnessProps) => useHarness(props),
      {
        initialProps: {
          snapshot: emptyMapJson,
          revision: 1,
          restoreOrigin: "failed" as const,
          alignConfirmedBaseline: false,
          writeBody: storage.session.writeBody,
        },
      },
    );
    expect(result.current.hasSavedBodyThisMount()).toBe(false);
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });

    rerender({
      snapshot: changedMapJson,
      revision: 2,
      restoreOrigin: "failed",
      alignConfirmedBaseline: false,
      writeBody: storage.session.writeBody,
    });
    storage.setWriteOutcome("failed");
    expect(flushInAct(result.current.flushPendingSave).status).toBe("failed");
    expect(result.current.hasSavedBodyThisMount()).toBe(false);
    storage.setWriteOutcome("saved");
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
    expect(result.current.hasSavedBodyThisMount()).toBe(true);

    rerender({
      snapshot: otherMapJson,
      revision: 3,
      restoreOrigin: "failed",
      alignConfirmedBaseline: false,
      writeBody: storage.session.writeBody,
    });
    expect(result.current.saveStatus).toBe("pending");
    expect(result.current.hasSavedBodyThisMount()).toBe(true);
    storage.setWriteOutcome("failed");
    expect(flushInAct(result.current.flushPendingSave).status).toBe("failed");
    expect(result.current.hasSavedBodyThisMount()).toBe(true);
  });

  it("復元基準から変化した最新 snapshot をデバウンス後に保存する", () => {
    const storage = createTestStorageSession();
    const getDocumentSnapshot = jest.fn(() => emptyMapJson);
    const { rerender } = renderHook(
      (props: { snapshot: string; revision: number }) => useHarness({
        ...props,
        writeBody: storage.session.writeBody,
        getDocumentSnapshot: () => getDocumentSnapshot() && props.snapshot,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );

    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([]);
    expect(getDocumentSnapshot).not.toHaveBeenCalled();

    getDocumentSnapshot.mockImplementation(() => changedMapJson);
    rerender({ snapshot: changedMapJson, revision: 2 });
    expect(getDocumentSnapshot).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([changedMapJson]);
    expect(getDocumentSnapshot).toHaveBeenCalledTimes(1);
  });

  it("ドラッグ中の世代更新ではシリアライズせず、デバウンス後に 1 回だけ読む", () => {
    const storage = createTestStorageSession();
    const getDocumentSnapshot = jest.fn(() => changedMapJson);
    const { rerender } = renderHook(
      ({ revision }: { revision: number }) => useHarness({
        snapshot: changedMapJson,
        revision,
        writeBody: storage.session.writeBody,
        getDocumentSnapshot,
      }),
      { initialProps: { revision: 1 } },
    );

    rerender({ revision: 2 });
    rerender({ revision: 3 });
    rerender({ revision: 4 });
    expect(getDocumentSnapshot).not.toHaveBeenCalled();

    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS - 1));
    expect(getDocumentSnapshot).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(getDocumentSnapshot).toHaveBeenCalledTimes(1);
    expect(storage.writes).toEqual([changedMapJson]);
  });

  it("明示要求は渡された文字列を書き、ライブの再シリアライズはしない", () => {
    const storage = createTestStorageSession();
    const getDocumentSnapshot = jest.fn(() => "live-serialize");
    const { result } = renderHook(() => useHarness({
      snapshot: emptyMapJson,
      revision: 1,
      writeBody: storage.session.writeBody,
      getDocumentSnapshot,
    }));

    act(() => result.current.requestSnapshotSave(emptyMapJson));
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([emptyMapJson]);
    expect(getDocumentSnapshot).not.toHaveBeenCalled();
  });

  it("取り込み要求のあと世代が 1 つ進んでも、渡された文字列を書く", () => {
    const storage = createTestStorageSession();
    const getDocumentSnapshot = jest.fn(() => "replaced-present");
    let reported = 1;
    const { result } = renderHook(() => useHarness({
      snapshot: "replaced-present",
      revision: 2,
      writeBody: storage.session.writeBody,
      getDocumentSnapshot,
      getContentRevision: () => reported,
    }));

    act(() => {
      reported = 1;
      result.current.requestSnapshotSave("imported-bytes");
      reported = 2;
    });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual(["imported-bytes"]);
    expect(getDocumentSnapshot).not.toHaveBeenCalled();
  });

  it("明示要求の次の編集はライブのスナップショットを書く", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { snapshot: changedMapJson, revision: 2 } },
    );

    act(() => result.current.requestSnapshotSave("forced-a"));
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([otherMapJson]);
  });

  it("保存成功の confirmed は書込開始時の世代で、書込中に進んだ世代は未保存のまま", () => {
    const storage = createTestStorageSession();
    let revision = 2;
    const { result, rerender } = renderHook(
      ({ shown }: { shown: number }) => useHarness({
        snapshot: changedMapJson,
        revision: shown,
        writeBody: (json) => {
          revision += 1;
          return storage.session.writeBody(json);
        },
        getContentRevision: () => revision,
      }),
      { initialProps: { shown: 2 } },
    );

    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    rerender({ shown: 3 });
    expect(result.current.hasPendingEdits).toBe(true);
    expect(result.current.saveStatus).toBe("pending");
    expect(storage.writes).toEqual([changedMapJson]);
  });

  it("予約した保存先と発火時の保存先が違えば書かない", () => {
    const writeA = jest.fn((_json: string): MapBodyWriteResult => ({ status: "saved" }));
    const writeB = jest.fn((_json: string): MapBodyWriteResult => ({ status: "saved" }));
    const { rerender } = renderHook(
      ({ revision, saveTarget, writeBody }: Pick<HarnessProps, "revision" | "saveTarget" | "writeBody">) => useHarness({
        snapshot: changedMapJson,
        revision,
        saveTarget,
        writeBody,
      }),
      { initialProps: { revision: 2, saveTarget: targetA, writeBody: writeA } },
    );

    rerender({ revision: 2, saveTarget: targetB, writeBody: writeB });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(writeA).not.toHaveBeenCalled();
    expect(writeB).not.toHaveBeenCalled();
  });

  it("切替前の flush は予約した保存先へ最新の内容を書く", () => {
    const writeA = jest.fn((json: string): MapBodyWriteResult => ({ status: "saved" }));
    const writeB = jest.fn((_json: string): MapBodyWriteResult => ({ status: "saved" }));
    const { result, rerender } = renderHook(
      ({ snapshot, revision, saveTarget, writeBody }: Pick<HarnessProps, "snapshot" | "revision" | "saveTarget" | "writeBody">) => useHarness({
        snapshot,
        revision,
        saveTarget,
        writeBody,
      }),
      { initialProps: { snapshot: changedMapJson, revision: 2, saveTarget: targetA, writeBody: writeA } },
    );

    rerender({ snapshot: otherMapJson, revision: 3, saveTarget: targetA, writeBody: writeA });
    rerender({ snapshot: otherMapJson, revision: 3, saveTarget: targetB, writeBody: writeB });
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
    expect(writeA).toHaveBeenCalledWith(otherMapJson);
    expect(writeB).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(writeB).not.toHaveBeenCalled();
  });

  it("同じ保存先のあいだは発火時の最新世代を書く", () => {
    const storage = createTestStorageSession();
    const { rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { snapshot: changedMapJson, revision: 2 } },
    );

    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS - 1));
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([otherMapJson]);
  });

  it("undo で内容が保存時と同じでも世代が進んだら pending のまま", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );

    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.hasPendingEdits).toBe(false);

    rerender({ snapshot: changedMapJson, revision: 3 });
    expect(result.current.hasPendingEdits).toBe(true);
    expect(result.current.saveStatus).toBe("pending");
  });

  it("V1 は復元直後に confirmed へ揃えず 1 回書き戻す", () => {
    const storage = createTestStorageSession();
    const { result } = renderHook(() => useHarness({
      snapshot: changedMapJson,
      revision: 4,
      initialRevision: 4,
      alignConfirmedBaseline: false,
      restoreOrigin: "restored",
      writeBody: storage.session.writeBody,
    }));

    expect(result.current.saveStatus).toBe("pending");
    expect(result.current.hasPendingEdits).toBe(true);
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([changedMapJson]);
    expect(result.current.saveStatus).toBe("saved");
    expect(result.current.hasPendingEdits).toBe(false);
  });

  it("保存の失敗を 1 回通知し、次の世代で再試行する", () => {
    const storage = createTestStorageSession();
    const publishNotice = jest.fn();
    const { rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
        publishNotice,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );

    storage.setWriteOutcome("failed");
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([]);
    expect(publishNotice).toHaveBeenCalledTimes(1);
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "error",
      message: AUTO_SAVE_FAILURE_MESSAGE,
    });

    storage.setWriteOutcome("saved");
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([otherMapJson]);
    expect(publishNotice).toHaveBeenCalledTimes(1);
  });

  it("保存先が無効なときは通知せず、次の世代で再試行する", () => {
    const storage = createTestStorageSession();
    const publishNotice = jest.fn();
    const { rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
        publishNotice,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );

    storage.setWriteOutcome("inactive");
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([]);
    expect(publishNotice).not.toHaveBeenCalled();

    storage.setWriteOutcome("saved");
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([otherMapJson]);
  });

  it("復元前は checking で保存せず、復元失敗の仮基準は保存済みにしない", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ hydrated, origin }: { hydrated: boolean; origin: "failed" | null }) => useHarness({
        snapshot: emptyMapJson,
        revision: 1,
        hydrated,
        restoreOrigin: origin,
        alignConfirmedBaseline: false,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { hydrated: false, origin: null as "failed" | null } },
    );
    expect(result.current.saveStatus).toBe("checking");
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
    rerender({ hydrated: true, origin: "failed" });
    expect(result.current.saveStatus).toBe("restoreFailed");
    expect(storage.writes).toEqual([]);
  });

  it("失敗後は編集しても failed を維持し、確認済み世代へ戻ると通知を消す", () => {
    const storage = createTestStorageSession();
    const clearSaveFailureNotice = jest.fn();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
        clearSaveFailureNotice,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    expect(result.current.saveStatus).toBe("saved");
    storage.setWriteOutcome("failed");
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("failed");
    rerender({ snapshot: otherMapJson, revision: 3 });
    expect(result.current.saveStatus).toBe("failed");
    rerender({ snapshot: emptyMapJson, revision: 1 });
    expect(result.current.saveStatus).toBe("saved");
    expect(clearSaveFailureNotice).toHaveBeenCalledTimes(1);
  });

  it("タイマー保存成功で failed と失敗通知を消す", () => {
    const storage = createTestStorageSession();
    const clearSaveFailureNotice = jest.fn();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
        clearSaveFailureNotice,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    storage.setWriteOutcome("failed");
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("failed");
    storage.setWriteOutcome("saved");
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("saved");
    expect(clearSaveFailureNotice).toHaveBeenCalledTimes(1);
  });

  it("強制保存 A の失敗後に B の保存が成功すると古い要求を解消する", () => {
    const storage = createTestStorageSession();
    const clearSaveFailureNotice = jest.fn();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
        clearSaveFailureNotice,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => result.current.requestSnapshotSave(changedMapJson));
    storage.setWriteOutcome("failed");
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("failed");

    storage.setWriteOutcome("saved");
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("saved");
    expect(clearSaveFailureNotice).toHaveBeenCalledTimes(1);
    expect(storage.writes).toEqual([otherMapJson]);
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
  });

  it("強制保存 A のあと確認済み世代へ戻ると古い要求を失効し、書かない", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => result.current.requestSnapshotSave(changedMapJson));
    expect(result.current.saveStatus).toBe("pending");
    rerender({ snapshot: emptyMapJson, revision: 1 });
    expect(result.current.saveStatus).toBe("saved");
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([]);
  });

  it("強制保存 A の失敗後に仮基準へ戻っても失敗を維持する", () => {
    const storage = createTestStorageSession();
    const clearSaveFailureNotice = jest.fn();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        restoreOrigin: "empty",
        alignConfirmedBaseline: false,
        writeBody: storage.session.writeBody,
        clearSaveFailureNotice,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => result.current.requestSnapshotSave(changedMapJson));
    storage.setWriteOutcome("failed");
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    rerender({ snapshot: emptyMapJson, revision: 1 });
    expect(result.current.saveStatus).toBe("failed");
    expect(clearSaveFailureNotice).not.toHaveBeenCalled();
    expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
  });

  it("A の書込中に発生した新しい B の強制要求は A の成功で消さない", () => {
    const storage = createTestStorageSession();
    let requestNewSave: (() => void) | null = null;
    const writeBody = (snapshot: string) => {
      if (snapshot === changedMapJson) requestNewSave?.();
      return storage.session.writeBody(snapshot);
    };
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        writeBody,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    rerender({ snapshot: changedMapJson, revision: 2 });
    requestNewSave = () => result.current.requestSnapshotSave(otherMapJson);
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("pending");
    rerender({ snapshot: otherMapJson, revision: 3 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(storage.writes).toEqual([changedMapJson, otherMapJson]);
    expect(result.current.saveStatus).toBe("saved");
  });

  it("空の仮基準は beforeSave で、失敗後は戻っても failed を維持する", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ snapshot, revision }: { snapshot: string; revision: number }) => useHarness({
        snapshot,
        revision,
        restoreOrigin: "empty",
        alignConfirmedBaseline: false,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { snapshot: emptyMapJson, revision: 1 } },
    );
    expect(result.current.saveStatus).toBe("beforeSave");
    storage.setWriteOutcome("failed");
    rerender({ snapshot: changedMapJson, revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("failed");
    rerender({ snapshot: emptyMapJson, revision: 1 });
    expect(result.current.saveStatus).toBe("failed");
    expect(storage.writes).toEqual([]);
  });

  it("保護モードは復元結果や編集より優先する", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) => useHarness({
        snapshot: emptyMapJson,
        revision,
        storageMode: "protected",
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { revision: 1 } },
    );
    expect(result.current.saveStatus).toBe("protected");
    rerender({ revision: 2 });
    expect(result.current.saveStatus).toBe("protected");
  });

  it("同じ世代の強制要求は保存完了まで pending を保つ", () => {
    const storage = createTestStorageSession();
    const { result } = renderHook(() => useHarness({
      snapshot: emptyMapJson,
      revision: 1,
      writeBody: storage.session.writeBody,
    }));
    act(() => result.current.requestSnapshotSave(emptyMapJson));
    expect(result.current.saveStatus).toBe("pending");
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("saved");
  });

  it("inactive は保存成功にせず pending を保つ", () => {
    const storage = createTestStorageSession();
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) => useHarness({
        snapshot: changedMapJson,
        revision,
        writeBody: storage.session.writeBody,
      }),
      { initialProps: { revision: 1 } },
    );
    storage.setWriteOutcome("inactive");
    rerender({ revision: 2 });
    act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
    expect(result.current.saveStatus).toBe("pending");
    expect(storage.writes).toEqual([]);
  });

  describe("flushPendingSave", () => {
    function renderAutoSave(storage: TestStorageSession, options: { hydrated?: boolean } = {}) {
      const publishNotice = jest.fn();
      const clearSaveFailureNotice = jest.fn();
      const rendered = renderHook(
        ({ snapshot, revision, hydrated }: { snapshot: string; revision: number; hydrated: boolean }) => useHarness({
          snapshot,
          revision,
          hydrated,
          writeBody: storage.session.writeBody,
          publishNotice,
          clearSaveFailureNotice,
        }),
        { initialProps: { snapshot: emptyMapJson, revision: 1, hydrated: options.hydrated ?? true } },
      );
      return { ...rendered, publishNotice, clearSaveFailureNotice };
    }

    it("デバウンス未満の保存待ちを同期で 1 回だけ書き、後からタイマーで書き直さない", () => {
      const storage = createTestStorageSession();
      const { result, rerender, clearSaveFailureNotice } = renderAutoSave(storage);

      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS - 1));
      expect(storage.writes).toEqual([]);

      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([changedMapJson]);
      expect(clearSaveFailureNotice).toHaveBeenCalledTimes(1);

      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([changedMapJson]);
    });

    it("変更が無ければ unchanged を返して書かない", () => {
      const storage = createTestStorageSession();
      const { result, clearSaveFailureNotice } = renderAutoSave(storage);
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      expect(storage.writes).toEqual([]);
      expect(clearSaveFailureNotice).not.toHaveBeenCalled();
    });

    it("保存した後の再度の flush は unchanged を返す", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderAutoSave(storage);
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      expect(storage.writes).toEqual([changedMapJson]);
    });

    it("復元前は unchanged を返して書かない", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderAutoSave(storage, { hydrated: false });
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: false });
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
    });

    it("書き込みの失敗は failed を返し、通知し、保存待ちのタイマーも取り消す", () => {
      const storage = createTestStorageSession();
      const { result, rerender, publishNotice, clearSaveFailureNotice } = renderAutoSave(storage);
      storage.setWriteOutcome("failed");
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      expect(flushInAct(result.current.flushPendingSave)).toEqual({
        status: "failed",
        error: "テスト用の保存失敗",
      });
      expect(publishNotice).toHaveBeenCalledWith({
        kind: "error",
        message: AUTO_SAVE_FAILURE_MESSAGE,
      });
      expect(clearSaveFailureNotice).not.toHaveBeenCalled();

      storage.setWriteOutcome("saved");
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);

      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([changedMapJson]);
    });

    it("保存先が無効なら unchanged を返し、通知も保存済みの更新もしない", () => {
      const storage = createTestStorageSession();
      const { result, rerender, publishNotice, clearSaveFailureNotice } = renderAutoSave(storage);
      storage.setWriteOutcome("inactive");
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      expect(publishNotice).not.toHaveBeenCalled();
      expect(clearSaveFailureNotice).not.toHaveBeenCalled();

      storage.setWriteOutcome("saved");
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([changedMapJson]);
    });

    it("明示要求の直後の flush は同じ内容でも書く", () => {
      const storage = createTestStorageSession();
      const { result } = renderAutoSave(storage);
      act(() => result.current.requestSnapshotSave(emptyMapJson));
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([emptyMapJson]);
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      expect(storage.writes).toEqual([emptyMapJson]);
    });

    it("rerender 直後の flush は最新の内容を書く", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderAutoSave(storage);
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      rerender({ snapshot: otherMapJson, revision: 3, hydrated: true });
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([otherMapJson]);
    });

    it("flushPendingSave は再レンダーで同じ関数のまま変わらない", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderAutoSave(storage);
      const first = result.current.flushPendingSave;
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      expect(result.current.flushPendingSave).toBe(first);
    });

    it("アンマウントでは保存待ちを書かずに破棄する", () => {
      const storage = createTestStorageSession();
      const { rerender, unmount } = renderAutoSave(storage);
      rerender({ snapshot: changedMapJson, revision: 2, hydrated: true });
      unmount();
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
    });

    it("writeBody が conflict を返したとき onWriteConflict を呼びタイマーを停止する", () => {
      const storage = createTestStorageSession();
      const onWriteConflict = jest.fn();
      const { result, rerender } = renderHook(
        ({ revision }: { revision: number }) => useHarness({
          snapshot: changedMapJson,
          revision,
          writeBody: storage.session.writeBody,
          onWriteConflict,
        }),
        { initialProps: { revision: 1 } },
      );
      storage.setWriteOutcome("conflict");
      rerender({ revision: 2 });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(onWriteConflict).toHaveBeenCalledTimes(1);
      expect(result.current.hasSavedBodyThisMount()).toBe(false);
    });

    it("localSaveEnabled=false のとき autosave／flush を拒否する", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ revision, localSaveEnabled }: { revision: number; localSaveEnabled: boolean }) => useHarness({
          snapshot: changedMapJson,
          revision,
          localSaveEnabled,
          writeBody: storage.session.writeBody,
        }),
        { initialProps: { revision: 1, localSaveEnabled: false } },
      );
      rerender({ revision: 2, localSaveEnabled: false });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      act(() => result.current.requestSnapshotSave(changedMapJson));
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
      expect(storage.writes).toEqual([]);
    });

    it("競合中に要求したあと世代が2以上進むと、解除後はライブの JSON だけを書き要求文字列では確定しない", () => {
      const storage = createTestStorageSession();
      const onConfirmedContentRevision = jest.fn();
      const { result, rerender } = renderHook(
        ({
          revision,
          conflictState,
          snapshot,
        }: {
          revision: number;
          conflictState: ConflictState;
          snapshot: string;
        }) => useHarness({
          snapshot,
          revision,
          conflictState,
          writeBody: storage.session.writeBody,
          onConfirmedContentRevision,
        }),
        {
          initialProps: {
            revision: 2,
            conflictState: "conflict" as ConflictState,
            snapshot: "live-at-2",
          },
        },
      );

      act(() => result.current.requestSnapshotSave("imported-bytes"));
      rerender({ revision: 3, conflictState: "conflict", snapshot: "live-at-3" });
      rerender({ revision: 4, conflictState: "conflict", snapshot: "live-at-4" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
      expect(onConfirmedContentRevision).not.toHaveBeenCalled();

      rerender({ revision: 4, conflictState: "none", snapshot: "live-at-4" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual(["live-at-4"]);
      expect(onConfirmedContentRevision).toHaveBeenCalledTimes(1);
      expect(onConfirmedContentRevision).toHaveBeenCalledWith(4);
      expect(result.current.hasPendingEdits).toBe(false);
      expect(result.current.saveStatus).toBe("saved");
    });

    it("競合中に世代が1度に2以上飛ぶと、解除後はライブの JSON だけを書く", () => {
      const storage = createTestStorageSession();
      const onConfirmedContentRevision = jest.fn();
      const { result, rerender } = renderHook(
        ({
          revision,
          conflictState,
          snapshot,
        }: {
          revision: number;
          conflictState: ConflictState;
          snapshot: string;
        }) => useHarness({
          snapshot,
          revision,
          conflictState,
          writeBody: storage.session.writeBody,
          onConfirmedContentRevision,
        }),
        {
          initialProps: {
            revision: 2,
            conflictState: "conflict" as ConflictState,
            snapshot: "live-at-2",
          },
        },
      );

      act(() => result.current.requestSnapshotSave("imported-bytes"));
      rerender({ revision: 4, conflictState: "conflict", snapshot: "live-at-4" });
      rerender({ revision: 4, conflictState: "none", snapshot: "live-at-4" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual(["live-at-4"]);
      expect(onConfirmedContentRevision).toHaveBeenCalledTimes(1);
      expect(onConfirmedContentRevision).toHaveBeenCalledWith(4);
    });

    it("競合中の世代が1回だけ進んだ要求は、解除後もその文字列を書く", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({
          revision,
          conflictState,
          snapshot,
        }: {
          revision: number;
          conflictState: ConflictState;
          snapshot: string;
        }) => useHarness({
          snapshot,
          revision,
          conflictState,
          writeBody: storage.session.writeBody,
        }),
        {
          initialProps: {
            revision: 2,
            conflictState: "conflict" as ConflictState,
            snapshot: "live-at-2",
          },
        },
      );

      act(() => result.current.requestSnapshotSave("imported-bytes"));
      rerender({ revision: 3, conflictState: "conflict", snapshot: "live-at-3" });
      rerender({ revision: 3, conflictState: "none", snapshot: "live-at-3" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual(["imported-bytes"]);
    });

    it("contentRevision 進行後の requestSnapshotSave から保存済み世代へ戻ると forcedSnapshot が解消される", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ revision, snapshot }: { revision: number; snapshot: string }) => useHarness({
          snapshot,
          revision,
          initialRevision: 1,
          writeBody: storage.session.writeBody,
        }),
        { initialProps: { revision: 1, snapshot: emptyMapJson } },
      );

      // 編集が進んだ後に requestSnapshotSave → 保存済み世代（1）へ Undo
      rerender({ revision: 2, snapshot: changedMapJson });
      act(() => {
        result.current.requestSnapshotSave("forced-at-2");
      });
      rerender({ revision: 1, snapshot: emptyMapJson });

      expect(result.current.saveStatus).toBe("saved");
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
    });

    it("conflict または externallyDeleted のとき自動保存も flush も拒否する", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ revision, conflictState }: { revision: number; conflictState: "conflict" | "externallyDeleted" }) => useHarness({
          snapshot: changedMapJson,
          revision,
          conflictState,
          writeBody: storage.session.writeBody,
        }),
        { initialProps: { revision: 1, conflictState: "conflict" as "conflict" | "externallyDeleted" } },
      );
      expect(result.current.saveStatus).toBe("conflict");
      rerender({ revision: 2, conflictState: "conflict" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "conflict" });
      rerender({ revision: 2, conflictState: "externallyDeleted" });
      expect(result.current.saveStatus).toBe("externallyDeleted");
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "conflict" });
    });

    it("externalUpdate のとき自動保存を抑止し flush は unchanged を返す", () => {
      const storage = createTestStorageSession();
      const { rerender, result } = renderHook(
        ({ revision }: { revision: number }) => useHarness({
          snapshot: changedMapJson,
          revision,
          conflictState: "externalUpdate",
          writeBody: storage.session.writeBody,
        }),
        { initialProps: { revision: 1 } },
      );
      rerender({ revision: 2 });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
      expect(flushInAct(result.current.flushPendingSave)).toEqual({ status: "unchanged" });
    });

    it("未保存編集の有無を世代で導出する", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ revision }: { revision: number }) => useHarness({
          snapshot: emptyMapJson,
          revision,
          writeBody: storage.session.writeBody,
        }),
        { initialProps: { revision: 1 } },
      );
      expect(result.current.hasPendingEdits).toBe(false);
      rerender({ revision: 2 });
      expect(result.current.hasPendingEdits).toBe(true);
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(result.current.hasPendingEdits).toBe(false);
    });

    it("confirmContentRevision で confirmed を合わせ未保存を解消する", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ revision }: { revision: number }) => useHarness({
          snapshot: changedMapJson,
          revision,
          writeBody: storage.session.writeBody,
        }),
        { initialProps: { revision: 1 } },
      );
      rerender({ revision: 2 });
      expect(result.current.hasPendingEdits).toBe(true);
      act(() => {
        result.current.confirmContentRevision(2);
      });
      expect(result.current.hasPendingEdits).toBe(false);
      expect(result.current.saveStatus).toBe("saved");
    });
  });
});

describe("observeForcedSave", () => {
  const force = { snapshot: "forced-json", baseRevision: 2, anchored: false };

  function watch(revision: number, current = force) {
    return { force: current, seenRevision: revision };
  }

  it("入力の印と見た世代を書き換えない", () => {
    const input = watch(1);
    observeForcedSave(input, 2, "see");
    expect(input).toEqual(watch(1));
  });

  it("要求世代を見たら文字列を残して印を付ける", () => {
    expect(observeForcedSave(watch(1), 2, "see").force).toEqual({
      snapshot: "forced-json",
      baseRevision: 2,
      anchored: true,
    });
  });

  it("要求世代を見たあとの別の世代では文字列を捨てる", () => {
    const seen = observeForcedSave(watch(1), 2, "see");
    expect(observeForcedSave(seen, 3, "see").force).toBeNull();
  });

  it("印が付く前の +1 だけは付け替えて残し、その次の世代では捨てる", () => {
    const advanced = observeForcedSave(watch(1), 3, "see");
    expect(advanced.force).toEqual({ snapshot: "forced-json", baseRevision: 3, anchored: true });
    expect(observeForcedSave(advanced, 4, "see").force).toBeNull();
  });

  it("1世代を超える飛びは要求文字列を捨てる", () => {
    expect(observeForcedSave(watch(1), 4, "see").force).toBeNull();
  });

  it("印が無ければ null", () => {
    expect(observeForcedSave({ force: null, seenRevision: 0 }, 1, "see").force).toBeNull();
  });

  it("書かないあいだは同じ世代を見ても印を付けず、続く +1 だけ文字列を残す", () => {
    const held = observeForcedSave(watch(2), 2, "skip");
    expect(held.force).toEqual(force);
    expect(held.seenRevision).toBe(2);
    expect(observeForcedSave(held, 3, "skip").force).toEqual({
      snapshot: "forced-json",
      baseRevision: 3,
      anchored: true,
    });
  });

  it("書くときは同じ世代で印を付け、続く別の世代では捨てる", () => {
    const seen = observeForcedSave(watch(2), 2, "see");
    expect(seen.force).toEqual({
      snapshot: "forced-json",
      baseRevision: 2,
      anchored: true,
    });
    expect(observeForcedSave(seen, 3, "see").force).toBeNull();
  });
});
