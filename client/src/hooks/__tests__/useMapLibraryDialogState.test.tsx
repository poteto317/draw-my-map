import { useLayoutEffect, useMemo, useState } from "react";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MapLibraryDialog } from "@/components/layout/MapLibraryDialog";
import {
  AUTO_SAVE_FAILURE_MESSAGE,
  bodyRemovalFailedNotice,
  createFlushFailedNotice,
  currentBodyRemovalFailedNotice,
  currentMapDeletedNotice,
  indexWriteFailedNotice,
  lastBodyRemovalFailedNotice,
  lastMapDeletedNotice,
  mapCreatedNotice,
  mapDeletedNotice,
  mapIdUnavailableNotice,
  mapRenamedNotice,
  mapSwitchedNotice,
  switchFlushFailedNotice,
} from "@/domain/mapLibrary/mapLibraryMessages";
import type { MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
import { createEmptyMapLibraryMeta, type MapLibraryMetaV1 } from "@/domain/mapLibrary/mapLibraryMeta";
import type { MapTrashEntry } from "@/domain/mapLibrary/mapTrash";
import {
  mapPermanentlyDeletedNotice,
  trashEmptiedNotice,
  trashEmptyFailedNotice,
  trashEntryNotFoundNotice,
  trashEntryPermanentlyDeletedNotice,
  trashPermanentDeleteFailedNotice,
  trashQuotaExceededNotice,
  trashRestoreBodyCorruptNotice,
  trashRestoreBodyMissingNotice,
  trashRestoreWriteFailedNotice,
  trashRestoredCleanupFailedNotice,
  trashRestoredNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import type {
  MapLibraryOperationResult,
  UseMapLibraryResult,
} from "@/hooks/useMapLibrary";
import {
  selectFocusAfterRemoval,
  useMapLibraryDialogState,
} from "@/hooks/useMapLibraryDialogState";
import { createProtectedStorageSession } from "@/services/persistence/protectedStorageSession";
import type { MapStorageSession } from "@/types/mapStorageSession";
import type { OperationNotice } from "@/types/operationNotice";
import type { LibraryBackupPreview } from "@/services/persistence/libraryBackupExport";
import type { LibraryRestorePreview } from "@/hooks/mapLibraryState";

type FakeLibrary = Pick<
  UseMapLibraryResult,
  | "createMap"
  | "createMapFromTemplate"
  | "switchMap"
  | "renameMap"
  | "deleteMap"
  | "permanentlyDeleteMap"
  | "refreshTrash"
  | "restoreFromTrash"
  | "permanentlyDeleteFromTrash"
  | "emptyTrash"
  | "moveBranchToMap"
  | "extractBranchToNewMap"
  | "prepareBackup"
  | "downloadBackup"
  | "previewRestore"
  | "confirmRestore"
  | "toggleFavorite"
  | "archiveMap"
  | "unarchiveMap"
  | "assignFolder"
  | "createFolder"
  | "renameFolder"
  | "deleteFolder"
  | "resetLibraryMeta"
>;

function entry(id: string, name: string): MapIndexEntry {
  return {
    id,
    name,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-21T00:00:00.000Z",
  };
}

function trashItem(id: string, name: string): MapTrashEntry {
  return {
    id,
    originalMapId: `orig-${id}`,
    name,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-21T00:00:00.000Z",
    deletedAt: "2026-11-10T00:00:00.000Z",
    expiresAt: "2026-12-10T00:00:00.000Z",
    hasBody: true,
  };
}

// 表示順
const threeMaps: MapIndexEntry[] = [entry("a", "A"), entry("b", "B"), entry("c", "C")];
const threeTrash: MapTrashEntry[] = [trashItem("t1", "T1"), trashItem("t2", "T2"), trashItem("t3", "T3")];

// 本物と同じ結果型を返す（L-171）。既定は本物が開いているマップの切り替えなどで返す「変化なし」
const UNCHANGED: MapLibraryOperationResult = {
  ok: true,
  remounted: false,
  notice: null,
  saveRetryNotice: null,
};

function remountedResult(notice: OperationNotice): MapLibraryOperationResult {
  return { ok: true, remounted: true, notice, saveRetryNotice: null };
}

function keptResult(
  notice: OperationNotice | null,
  saveRetryNotice: OperationNotice | null = null,
): MapLibraryOperationResult {
  return { ok: true, remounted: false, notice, saveRetryNotice };
}

function failedResult(notice: OperationNotice): MapLibraryOperationResult {
  return { ok: false, notice };
}

function createFakeLibrary(): jest.Mocked<FakeLibrary> {
  return {
    createMap: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    createMapFromTemplate: jest.fn<
      MapLibraryOperationResult,
      [{ name: string; templateId: string | null }]
    >(() => UNCHANGED),
    switchMap: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    renameMap: jest.fn<MapLibraryOperationResult, [string, string]>(() => UNCHANGED),
    deleteMap: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    permanentlyDeleteMap: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    refreshTrash: jest.fn<void, []>(),
    restoreFromTrash: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    permanentlyDeleteFromTrash: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    emptyTrash: jest.fn<MapLibraryOperationResult, []>(() => UNCHANGED),
    moveBranchToMap: jest.fn<MapLibraryOperationResult, [MapStorageSession, string, number]>(() => UNCHANGED),
    extractBranchToNewMap: jest.fn<MapLibraryOperationResult, [MapStorageSession, number]>(() => UNCHANGED),
    prepareBackup: jest.fn(() => ({ ok: false as const, error: "準備失敗" })),
    downloadBackup: jest.fn<MapLibraryOperationResult, [LibraryBackupPreview]>(() => UNCHANGED),
    previewRestore: jest.fn<Promise<{ ok: false; error: string }>, [File]>(async () => ({ ok: false, error: "読込失敗" })),
    confirmRestore: jest.fn<MapLibraryOperationResult, [LibraryRestorePreview]>(() => UNCHANGED),
    toggleFavorite: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    archiveMap: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    unarchiveMap: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    assignFolder: jest.fn<MapLibraryOperationResult, [string, string | null]>(() => UNCHANGED),
    createFolder: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    renameFolder: jest.fn<MapLibraryOperationResult, [string, string]>(() => UNCHANGED),
    deleteFolder: jest.fn<MapLibraryOperationResult, [string]>(() => UNCHANGED),
    resetLibraryMeta: jest.fn<MapLibraryOperationResult, []>(() => UNCHANGED),
  };
}

type HookProps = {
  library: FakeLibrary;
  maps: readonly MapIndexEntry[];
  trashEntries: readonly MapTrashEntry[];
  libraryMeta: MapLibraryMetaV1;
  startupNotice: OperationNotice | null;
};

function renderDialogState(overrides: Partial<HookProps> = {}) {
  const initialProps: HookProps = {
    library: createFakeLibrary(),
    maps: threeMaps,
    trashEntries: [],
    libraryMeta: createEmptyMapLibraryMeta(),
    startupNotice: null,
    ...overrides,
  };
  const rendered = renderHook(
    (props: HookProps) => useMapLibraryDialogState(props),
    { initialProps },
  );
  return { ...rendered, props: initialProps };
}

const EMPTY_NOTICES = { status: "", alert: "", sequence: expect.any(Number) };

describe("既存操作後のバックアップ・復元の入口", () => {
  it("名前変更成功後の一覧からバックアップ確認を開ける", () => {
    const library = createFakeLibrary();
    const preview = { missingBodyNames: [], orphanBodyCount: 0 } as unknown as LibraryBackupPreview;
    library.prepareBackup.mockReturnValue({ ok: true, value: preview });
    const { result } = renderDialogState({ library });
    act(() => {
      result.current.openList();
      result.current.openRename("b");
      result.current.submitRename("b", "変更後");
    });
    expect(result.current.screen).toEqual({ kind: "list" });

    act(() => result.current.prepareBackup());

    expect(library.prepareBackup).toHaveBeenCalledTimes(1);
    expect(result.current.screen).toEqual({ kind: "backupConfirm", preview });
  });

  it("非再マウントの削除成功後の一覧からファイルを読み込める", async () => {
    const library = createFakeLibrary();
    const file = new File(["{}"], "backup.json");
    const { result } = renderDialogState({ library });
    act(() => {
      result.current.openList();
      result.current.openDelete("b");
      result.current.confirmDelete("b");
    });
    expect(result.current.screen).toEqual({ kind: "list" });

    await act(async () => result.current.selectRestoreFile(file));

    expect(library.previewRestore).toHaveBeenCalledWith(file);
    expect(result.current.notices.alert).toBe("読込失敗");
  });
});

describe("useMapLibraryDialogState の枝の別マップへの移動", () => {
  const session = createProtectedStorageSession("a", null);
  const moveFailure: OperationNotice = { kind: "error", message: "枝を移動できませんでした。" };

  it("移動先を開いた成功はシェルの通知に出し、ヘッダーの「マップ一覧」へ戻す", () => {
    const library = createFakeLibrary();
    const notice: OperationNotice = { kind: "status", message: "枝を移動しました。" };
    const success = remountedResult(notice);
    library.moveBranchToMap.mockReturnValue(success);
    const { result } = renderDialogState({ library });
    let returned: MapLibraryOperationResult | undefined;

    act(() => {
      returned = result.current.moveBranchToMap(session, "b", 2);
    });

    expect(library.moveBranchToMap).toHaveBeenCalledWith(session, "b", 2);
    expect(returned).toBe(success);
    expect(result.current.shellNotice).toEqual({ sequence: 1, notice });
    expect(result.current.headerFocusRequest).toBe("list");
  });

  it("保護モードへ移った失敗はシェルの通知に出し、ヘッダーの「JSON書き出し」へ移す", () => {
    const library = createFakeLibrary();
    library.moveBranchToMap.mockReturnValue({ ok: false, notice: moveFailure, enteredProtectedMode: true });
    const { result } = renderDialogState({ library });

    act(() => {
      result.current.moveBranchToMap(session, "b", 2);
    });

    expect(result.current.shellNotice).toEqual({ sequence: 1, notice: moveFailure });
    expect(result.current.headerFocusRequest).toBe("export");
  });

  it("保護モードへ移らない失敗はシェルの状態を変えず、枝の移動のダイアログへ任せる", () => {
    const library = createFakeLibrary();
    library.moveBranchToMap.mockReturnValue(failedResult(moveFailure));
    const { result } = renderDialogState({ library });

    act(() => {
      result.current.moveBranchToMap(session, "b", 2);
    });

    expect(result.current.shellNotice).toBeNull();
    expect(result.current.headerFocusRequest).toBeNull();
  });

  it("起動の通知を出した後でも、保護モードへ移った失敗をシェルの通知に出す", () => {
    const library = createFakeLibrary();
    library.moveBranchToMap.mockReturnValue({ ok: false, notice: moveFailure, enteredProtectedMode: true });
    const startupNotice: OperationNotice = { kind: "warning", message: "一覧を作り直しました。" };
    const { result } = renderDialogState({ library, startupNotice });
    expect(result.current.shellNotice).toEqual({ sequence: 1, notice: startupNotice });

    act(() => {
      result.current.moveBranchToMap(session, "b", 2);
    });

    expect(result.current.shellNotice).toEqual({ sequence: 2, notice: moveFailure });
  });
});

describe("useMapLibraryDialogState", () => {
  it("最初は閉じていて、通知もフォーカスの要求も無い", () => {
    const { result } = renderDialogState();

    expect(result.current.screen).toEqual({ kind: "closed" });
    expect(result.current.notices).toEqual(EMPTY_NOTICES);
    expect(result.current.focusTarget).toBeNull();
    expect(result.current.headerFocusRequest).toBeNull();
    expect(result.current.shellNotice).toBeNull();
  });

  describe("画面を開く", () => {
    it.each([
      ["openList", { kind: "list" }],
      ["openCreateFromHeader", { kind: "create", origin: "header" }],
      ["openCreateFromList", { kind: "create", origin: "list" }],
    ] as const)("%s で対応する画面を開き、既定のフォーカス先にする", (method, expected) => {
      const { result } = renderDialogState();

      act(() => result.current[method]());

      expect(result.current.screen).toEqual(expected);
      expect(result.current.focusTarget).toEqual({ kind: "screenDefault" });
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
    });

    it("openRename・openDelete で対象の画面を開き、前の通知を空にする", () => {
      const library = createFakeLibrary();
      library.renameMap.mockReturnValue(failedResult(indexWriteFailedNotice("名前を変更")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openRename("b"));
      act(() => result.current.submitRename("b", "新しい名前"));
      expect(result.current.notices.alert).not.toBe("");

      act(() => result.current.openDelete("c"));

      expect(result.current.screen).toEqual({ kind: "delete", mapId: "c" });
      expect(result.current.focusTarget).toEqual({ kind: "screenDefault" });
      expect(result.current.notices).toEqual(EMPTY_NOTICES);

      act(() => result.current.openRename("a"));
      expect(result.current.screen).toEqual({ kind: "rename", mapId: "a" });
    });
  });

  describe("back と close の行き先", () => {
    it("ヘッダーから開いた新規作成では、閉じてヘッダーの「新しいマップ」へ戻す", () => {
      const { result } = renderDialogState();
      act(() => result.current.openCreateFromHeader());

      act(() => result.current.back());

      expect(result.current.screen).toEqual({ kind: "closed" });
      expect(result.current.headerFocusRequest).toBe("create");
      expect(result.current.focusTarget).toBeNull();
    });

    it("一覧から開いた新規作成では、一覧の「新しいマップ」へ戻す", () => {
      const { result } = renderDialogState();
      act(() => result.current.openList());
      act(() => result.current.openCreateFromList());

      act(() => result.current.back());

      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.focusTarget).toEqual({ kind: "listCreateButton" });
      expect(result.current.headerFocusRequest).toBeNull();
    });

    it.each([
      ["openRename", "rename"],
      ["openDelete", "delete"],
    ] as const)("%s から戻ると、一覧のその行の同じボタンへ戻す", (method, action) => {
      const { result } = renderDialogState();
      act(() => result.current.openList());
      act(() => result.current[method]("b"));

      act(() => result.current.back());

      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "b", action });
    });

    it("一覧へ戻るときは、戻る前の画面の失敗の通知を空にする", () => {
      const library = createFakeLibrary();
      library.renameMap.mockReturnValue(failedResult(indexWriteFailedNotice("名前を変更")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openRename("b"));
      act(() => result.current.submitRename("b", "新しい名前"));

      act(() => result.current.back());

      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
    });

    it("閉じているときの back は何も変えず、ヘッダーへのフォーカスも求めない", () => {
      const { result } = renderDialogState();
      const before = {
        screen: result.current.screen,
        focusTarget: result.current.focusTarget,
        headerFocusRequest: result.current.headerFocusRequest,
        notices: result.current.notices,
      };
      expect(before.screen).toEqual({ kind: "closed" });

      act(() => result.current.back());

      expect(result.current.screen).toBe(before.screen);
      expect(result.current.focusTarget).toBe(before.focusTarget);
      expect(result.current.headerFocusRequest).toBeNull();
      expect(result.current.notices).toBe(before.notices);
    });

    it("一覧で戻ると、閉じてヘッダーの「マップ一覧」へ戻す", () => {
      const { result } = renderDialogState();
      act(() => result.current.openList());

      act(() => result.current.back());

      expect(result.current.screen).toEqual({ kind: "closed" });
      expect(result.current.headerFocusRequest).toBe("list");
    });

    it("close は閉じて、ダイアログ内の通知を空にし、ヘッダーの「マップ一覧」へ戻す", () => {
      const library = createFakeLibrary();
      library.switchMap.mockReturnValue(failedResult(indexWriteFailedNotice("マップを切り替え")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.switchTo("b"));
      expect(result.current.notices.alert).not.toBe("");

      act(() => result.current.close());

      expect(result.current.screen).toEqual({ kind: "closed" });
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
      expect(result.current.headerFocusRequest).toBe("list");
      expect(result.current.focusTarget).toBeNull();
    });
  });

  describe("テンプレートからの作成", () => {
    it("submitCreate は templateId 付きで createMapFromTemplate を呼び、createMap には落とさない", () => {
      const library = createFakeLibrary();
      library.createMapFromTemplate.mockReturnValue(remountedResult(mapCreatedNotice("週次")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openCreateFromList());
      act(() => result.current.submitCreate("週次", "meeting-minutes"));

      expect(library.createMapFromTemplate).toHaveBeenCalledWith({
        name: "週次",
        templateId: "meeting-minutes",
      });
      expect(library.createMap).not.toHaveBeenCalled();
      expect(result.current.screen).toEqual({ kind: "closed" });
    });
  });

  describe("再マウントを伴う成功", () => {

    it.each([
      [
        "作成",
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.createMapFromTemplate.mockReturnValue(remountedResult(mapCreatedNotice("読書メモ"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.submitCreate("読書メモ"),
        mapCreatedNotice("読書メモ"),
      ],
      [
        "切り替え",
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.switchMap.mockReturnValue(remountedResult(mapSwitchedNotice("B"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.switchTo("b"),
        mapSwitchedNotice("B"),
      ],
      [
        "開いているマップの削除",
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.deleteMap.mockReturnValue(remountedResult(currentMapDeletedNotice("A", "B"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.confirmDelete("a"),
        currentMapDeletedNotice("A", "B"),
      ],
      [
        "最後の削除",
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.deleteMap.mockReturnValue(remountedResult(lastMapDeletedNotice("A"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.confirmDelete("a"),
        lastMapDeletedNotice("A"),
      ],
      [
        "開いているマップの本体を消せなかった削除",
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.deleteMap.mockReturnValue(
            remountedResult(currentBodyRemovalFailedNotice("A", "B")),
          ),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.confirmDelete("a"),
        currentBodyRemovalFailedNotice("A", "B"),
      ],
      [
        "最後のマップの本体を消せなかった削除",
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.deleteMap.mockReturnValue(remountedResult(lastBodyRemovalFailedNotice("A"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.confirmDelete("a"),
        lastBodyRemovalFailedNotice("A"),
      ],
    ])("%sの成功で閉じ、シェルの通知に出してヘッダーの「マップ一覧」へ戻す", (_, setup, run, notice) => {
      const library = createFakeLibrary();
      setup(library);
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());

      act(() => run(result.current));

      expect(result.current.screen).toEqual({ kind: "closed" });
      expect(result.current.shellNotice).toEqual({ sequence: 1, notice });
      expect(result.current.headerFocusRequest).toBe("list");
      // 同じ結果をダイアログ内とシェルに重ねない（L-249）
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
      expect(result.current.focusTarget).toBeNull();
    });

    it("成功のたびにシェルの通知の sequence が1ずつ増える", () => {
      const library = createFakeLibrary();
      library.switchMap
        .mockReturnValueOnce(remountedResult(mapSwitchedNotice("B")))
        .mockReturnValueOnce(remountedResult(mapSwitchedNotice("B")));
      const { result } = renderDialogState({ library });

      act(() => result.current.openList());
      act(() => result.current.switchTo("b"));
      expect(result.current.shellNotice?.sequence).toBe(1);

      act(() => result.current.openList());
      act(() => result.current.switchTo("b"));
      expect(result.current.shellNotice).toEqual({
        sequence: 2,
        notice: mapSwitchedNotice("B"),
      });
    });

    it("開いているマップの「開く」は、何もせず閉じてヘッダーの「マップ一覧」へ戻し、シェルの通知を変えない", () => {
      const library = createFakeLibrary();
      library.switchMap.mockReturnValueOnce(remountedResult(mapSwitchedNotice("B")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.switchTo("b"));
      const shellNotice = result.current.shellNotice;
      act(() => result.current.consumeHeaderFocusRequest());

      act(() => result.current.openList());
      act(() => result.current.switchTo("b"));

      expect(library.switchMap).toHaveBeenLastCalledWith("b");
      expect(result.current.screen).toEqual({ kind: "closed" });
      expect(result.current.headerFocusRequest).toBe("list");
      expect(result.current.shellNotice).toBe(shellNotice);
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
    });
  });

  describe("失敗", () => {
    const startupWarning: OperationNotice = {
      kind: "warning",
      message: "保存データを復元できませんでした。空のマップで開始します。",
    };

    it.each([
      [
        "削除のインデックスの失敗",
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.openDelete("b"),
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.deleteMap.mockReturnValue(failedResult(indexWriteFailedNotice("マップを削除"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.confirmDelete("b"),
        { kind: "delete", mapId: "b" },
        indexWriteFailedNotice("マップを削除"),
      ],
      [
        "作成のインデックスの失敗",
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.openCreateFromList(),
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.createMapFromTemplate.mockReturnValue(failedResult(indexWriteFailedNotice("マップを作成"))),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.submitCreate("読書メモ"),
        { kind: "create", origin: "list" },
        indexWriteFailedNotice("マップを作成"),
      ],
      [
        "id を決められない作成",
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.openCreateFromHeader(),
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.createMapFromTemplate.mockReturnValue(failedResult(mapIdUnavailableNotice())),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.submitCreate("読書メモ"),
        { kind: "create", origin: "header" },
        mapIdUnavailableNotice(),
      ],
      [
        "切り替えの前の flush の失敗",
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.openList(),
        (lib: jest.Mocked<FakeLibrary>) =>
          lib.switchMap.mockReturnValue(failedResult(switchFlushFailedNotice())),
        (state: ReturnType<typeof useMapLibraryDialogState>) => state.switchTo("b"),
        { kind: "list" },
        switchFlushFailedNotice(),
      ],
    ])("%sでは、画面・フォーカス先・シェルの通知を変えず、alert だけに文言を出す", (_, open, setup, run, expectedScreen, notice) => {
      const library = createFakeLibrary();
      setup(library);
      const { result } = renderDialogState({ library, startupNotice: startupWarning });
      act(() => open(result.current));
      const focusTarget = result.current.focusTarget;
      const shellNotice = result.current.shellNotice;

      act(() => run(result.current));

      expect(result.current.screen).toEqual(expectedScreen);
      expect(result.current.focusTarget).toBe(focusTarget);
      expect(result.current.notices).toEqual({ status: "", alert: notice.message, sequence: expect.any(Number) });
      expect(result.current.shellNotice).toBe(shellNotice);
      expect(result.current.headerFocusRequest).toBeNull();
    });

    it("画面とフォーカス先を変えずに alert に文言を出し、続けて成功すると alert が空になる", () => {
      const library = createFakeLibrary();
      library.createMapFromTemplate
        .mockReturnValueOnce(failedResult(createFlushFailedNotice()))
        .mockReturnValueOnce(remountedResult(mapCreatedNotice("読書メモ")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openCreateFromList());
      const focusTarget = result.current.focusTarget;

      act(() => result.current.submitCreate("読書メモ"));

      expect(result.current.screen).toEqual({ kind: "create", origin: "list" });
      expect(result.current.focusTarget).toBe(focusTarget);
      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: "",
        alert: createFlushFailedNotice().message,
      });
      expect(result.current.shellNotice).toBeNull();

      act(() => result.current.submitCreate("読書メモ"));

      expect(result.current.screen).toEqual({ kind: "closed" });
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
    });

    it("同じ失敗が続くと、文言は同じまま notices の sequence を進める", () => {
      const library = createFakeLibrary();
      library.switchMap.mockReturnValue(failedResult(indexWriteFailedNotice("マップを切り替え")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());

      act(() => result.current.switchTo("b"));
      const first = result.current.notices;
      act(() => result.current.switchTo("b"));
      const second = result.current.notices;

      expect(second.alert).toBe(first.alert);
      expect(second.sequence).toBeGreaterThan(first.sequence);
    });

    it("失敗すると前の status を空にする", () => {
      const library = createFakeLibrary();
      library.renameMap
        .mockReturnValueOnce(keptResult(mapRenamedNotice("新しい名前")))
        .mockReturnValueOnce(failedResult(indexWriteFailedNotice("名前を変更")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openRename("b"));
      act(() => result.current.submitRename("b", "新しい名前"));
      expect(result.current.notices.status).not.toBe("");

      act(() => result.current.submitRename("b", "別の名前"));

      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: "",
        alert: indexWriteFailedNotice("名前を変更").message,
      });
    });

    it("一覧からの切り替えの失敗では、一覧のまま alert に文言を出す", () => {
      const library = createFakeLibrary();
      library.switchMap.mockReturnValue(failedResult(indexWriteFailedNotice("マップを切り替え")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());

      act(() => result.current.switchTo("b"));

      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.notices.alert).toBe(
        indexWriteFailedNotice("マップを切り替え").message,
      );
      expect(result.current.headerFocusRequest).toBeNull();
    });
  });

  describe("名前変更の成功", () => {
    it("一覧へ戻り、status に通知を出し、その行の「名前を変更」へ戻す", () => {
      const library = createFakeLibrary();
      library.renameMap.mockReturnValue(keptResult(mapRenamedNotice("読書メモ")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openRename("b"));

      act(() => result.current.submitRename("b", " 読書メモ"));

      expect(library.renameMap).toHaveBeenCalledWith("b", " 読書メモ");
      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: "マップの名前を「読書メモ」に変更しました。",
        alert: "",
      });
      expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "b", action: "rename" });
      expect(result.current.shellNotice).toBeNull();
    });

    it("名前が変わらないとき（notice: null）は、通知を空のまま一覧へ戻る", () => {
      const { result } = renderDialogState();
      act(() => result.current.openList());
      act(() => result.current.openRename("b"));

      act(() => result.current.submitRename("b", "B"));

      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.notices).toEqual(EMPTY_NOTICES);
      expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "b", action: "rename" });
    });
  });

  describe("開いていないマップの削除の成功", () => {
    it.each([
      ["b", { kind: "row", mapId: "c", action: "open" }],
      ["c", { kind: "row", mapId: "b", action: "open" }],
    ] as const)("[A, B, C] で %s を消すと、フォーカス先は %o", (removedId, expected) => {
      const library = createFakeLibrary();
      library.deleteMap.mockReturnValue(keptResult(mapDeletedNotice("X")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openDelete(removedId));

      act(() => result.current.confirmDelete(removedId));

      expect(library.deleteMap).toHaveBeenCalledWith(removedId);
      expect(result.current.screen).toEqual({ kind: "list" });
      expect(result.current.focusTarget).toEqual(expected);
      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: mapDeletedNotice("X").message,
        alert: "",
      });
      expect(result.current.shellNotice).toBeNull();
    });

    it("保存の再試行の失敗があると、status と alert の両方に文言を出す", () => {
      const library = createFakeLibrary();
      library.deleteMap.mockReturnValue(
        keptResult(mapDeletedNotice("B"), { kind: "error", message: AUTO_SAVE_FAILURE_MESSAGE }),
      );
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openDelete("b"));

      act(() => result.current.confirmDelete("b"));

      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: mapDeletedNotice("B").message,
        alert: AUTO_SAVE_FAILURE_MESSAGE,
      });
    });

    it("本体の削除の失敗の warning と保存の再試行の失敗が重なると、alert に両方の文言を出す", () => {
      const library = createFakeLibrary();
      library.deleteMap.mockReturnValue(
        keptResult(bodyRemovalFailedNotice("B"), {
          kind: "error",
          message: AUTO_SAVE_FAILURE_MESSAGE,
        }),
      );
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openDelete("b"));

      act(() => result.current.confirmDelete("b"));

      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: "",
        alert: `${bodyRemovalFailedNotice("B").message} ${AUTO_SAVE_FAILURE_MESSAGE}`,
      });
    });

    it("本体の削除の失敗の warning は alert だけに出す", () => {
      const library = createFakeLibrary();
      library.deleteMap.mockReturnValue(keptResult(bodyRemovalFailedNotice("B")));
      const { result } = renderDialogState({ library });
      act(() => result.current.openList());
      act(() => result.current.openDelete("b"));

      act(() => result.current.confirmDelete("b"));

      expect(result.current.notices).toEqual({
        sequence: expect.any(Number),
        status: "",
        alert: bodyRemovalFailedNotice("B").message,
      });
    });
  });

  describe("selectFocusAfterRemoval", () => {
    it("次の行があれば次の行の「開く」", () => {
      expect(selectFocusAfterRemoval(threeMaps, "a")).toEqual({
        kind: "row",
        mapId: "b",
        action: "open",
      });
    });

    it("次の行が無ければ前の行の「開く」", () => {
      expect(selectFocusAfterRemoval(threeMaps, "c")).toEqual({
        kind: "row",
        mapId: "b",
        action: "open",
      });
    });

    it("1件だけなら一覧の「新しいマップ」", () => {
      expect(selectFocusAfterRemoval([entry("a", "A")], "a")).toEqual({
        kind: "listCreateButton",
      });
    });
  });

  describe("フォーカスの要求を使い切る", () => {
    it("consumeFocusTarget で null に戻り、再描画しても新しい要求を作らない", () => {
      const { result, rerender, props } = renderDialogState();
      act(() => result.current.openList());
      const focusTarget = result.current.focusTarget;
      rerender({ ...props });
      // 描画のたびに新しいオブジェクトを作らない
      expect(result.current.focusTarget).toBe(focusTarget);

      act(() => result.current.consumeFocusTarget());
      expect(result.current.focusTarget).toBeNull();

      rerender({ ...props });
      expect(result.current.focusTarget).toBeNull();
    });

    it("consumeHeaderFocusRequest で null に戻る", () => {
      const { result } = renderDialogState();
      act(() => result.current.openList());
      act(() => result.current.close());
      expect(result.current.headerFocusRequest).toBe("list");

      act(() => result.current.consumeHeaderFocusRequest());

      expect(result.current.headerFocusRequest).toBeNull();
    });

    it("操作の関数は、再描画や library・maps の差し替えで変わらない", () => {
      const { result, rerender, props } = renderDialogState();
      const first = result.current;

      act(() => result.current.openList());
      rerender({ ...props, library: createFakeLibrary(), maps: [...threeMaps] });

      const methods = [
        "openList",
        "openCreateFromHeader",
        "openCreateFromList",
        "openRename",
        "openDelete",
        "openTrash",
        "openFolders",
        "openFolderRename",
        "openFolderDelete",
        "back",
        "close",
        "closeSilently",
        "publishShellNotice",
        "setListTab",
        "setFolderFilter",
        "submitCreate",
        "switchTo",
        "submitRename",
        "confirmDelete",
        "confirmPermanentDeleteActive",
        "restoreTrash",
        "openTrashPermanentDelete",
        "confirmTrashPermanentDelete",
        "openEmptyTrash",
        "confirmEmptyTrash",
        "toggleFavorite",
        "archiveMap",
        "unarchiveMap",
        "assignFolder",
        "submitCreateFolder",
        "submitRenameFolder",
        "confirmDeleteFolder",
        "resetLibraryMeta",
        "prepareBackup",
        "downloadBackup",
        "selectRestoreFile",
        "confirmRestore",
        "moveBranchToMap",
        "extractBranchToNewMap",
        "consumeFocusTarget",
        "consumeHeaderFocusRequest",
      ] as const;
      for (const method of methods) {
        expect(result.current[method]).toBe(first[method]);
      }
    });

    it("差し替えた後の library と maps を使う", () => {
      const { result, rerender, props } = renderDialogState();
      const library = createFakeLibrary();
      library.deleteMap.mockReturnValue(keptResult(mapDeletedNotice("B")));
      rerender({ ...props, library, maps: [entry("b", "B"), entry("a", "A")] });
      act(() => result.current.openList());

      act(() => result.current.confirmDelete("b"));

      expect(library.deleteMap).toHaveBeenCalledWith("b");
      expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "a", action: "open" });
    });
  });

  describe("startupNotice", () => {
    const warning: OperationNotice = {
      kind: "warning",
      message: "保存データを復元できませんでした。空のマップで開始します。",
    };

    it("null から値に変わったときに1回だけシェルの通知にする", () => {
      const { result, rerender, props } = renderDialogState();
      expect(result.current.shellNotice).toBeNull();

      rerender({ ...props, startupNotice: warning });
      expect(result.current.shellNotice).toEqual({ sequence: 1, notice: warning });
      const shown = result.current.shellNotice;

      rerender({ ...props, startupNotice: { ...warning, message: "別の通知" } });
      expect(result.current.shellNotice).toBe(shown);

      rerender({ ...props, startupNotice: null });
      rerender({ ...props, startupNotice: warning });
      expect(result.current.shellNotice).toBe(shown);
    });

    it("最初から値がある場合も sequence: 1 で1回だけ", () => {
      const { result, rerender, props } = renderDialogState({ startupNotice: warning });
      expect(result.current.shellNotice).toEqual({ sequence: 1, notice: warning });

      rerender({ ...props, startupNotice: { ...warning } });
      expect(result.current.shellNotice).toEqual({ sequence: 1, notice: warning });
    });

    it("起動の通知の後に作成に成功すると、sequence: 2 の作成の通知になる", () => {
      const library = createFakeLibrary();
      library.createMapFromTemplate.mockReturnValue(remountedResult(mapCreatedNotice("読書メモ")));
      const { result } = renderDialogState({ library, startupNotice: warning });
      act(() => result.current.openCreateFromHeader());

      act(() => result.current.submitCreate("読書メモ"));

      expect(result.current.shellNotice).toEqual({
        sequence: 2,
        notice: mapCreatedNotice("読書メモ"),
      });
    });
  });
});

// 設計書の「フォーカスの戻し先」の表を、ダイアログと組み合わせて実際のフォーカスで確かめる
describe("useMapLibraryDialogState と MapLibraryDialog のフォーカスの戻し先", () => {
  const EMPTY_HARNESS_META = createEmptyMapLibraryMeta();

  function Harness({
    fakeLibrary,
    initialMaps,
    initialTrash = [],
    onHeaderFocusRequest,
  }: {
    fakeLibrary: FakeLibrary;
    initialMaps: readonly MapIndexEntry[];
    initialTrash?: readonly MapTrashEntry[];
    onHeaderFocusRequest: (request: string) => void;
  }) {
    const [maps, setMaps] = useState(initialMaps);
    const [trashEntries, setTrashEntries] = useState(initialTrash);
    // 本物の useMapLibrary と同じく、開いていないマップの削除の成功で maps から対象を除く
    const library = useMemo<FakeLibrary>(() => ({
      ...fakeLibrary,
      deleteMap: (id) => {
        const result = fakeLibrary.deleteMap(id);
        if (result.ok && !result.remounted) {
          setMaps((current) => current.filter((map) => map.id !== id));
        }
        return result;
      },
      restoreFromTrash: (trashId) => {
        const result = fakeLibrary.restoreFromTrash(trashId);
        setTrashEntries((current) => current.filter((item) => item.id !== trashId));
        return result;
      },
      permanentlyDeleteFromTrash: (trashId) => {
        const result = fakeLibrary.permanentlyDeleteFromTrash(trashId);
        setTrashEntries((current) => current.filter((item) => item.id !== trashId));
        return result;
      },
      emptyTrash: () => {
        const result = fakeLibrary.emptyTrash();
        if (result.ok) {
          setTrashEntries([]);
        }
        return result;
      },
    }), [fakeLibrary]);
    const state = useMapLibraryDialogState({
      library,
      maps,
      trashEntries,
      libraryMeta: EMPTY_HARNESS_META,
      startupNotice: null,
    });
    useLayoutEffect(() => {
      if (state.headerFocusRequest !== null) onHeaderFocusRequest(state.headerFocusRequest);
    }, [state.headerFocusRequest, onHeaderFocusRequest]);
    return (
      <>
        <button type="button" onClick={state.openList}>
          ヘッダーのマップ一覧
        </button>
        <button type="button" onClick={state.openCreateFromHeader}>
          ヘッダーの新しいマップ
        </button>
        {state.screen.kind !== "closed" && (
          <MapLibraryDialog
            screen={state.screen}
            maps={maps}
            currentMapId="a"
            trashEntries={trashEntries}
            trashStatus="ok"
            libraryMeta={EMPTY_HARNESS_META}
            libraryMetaStatus="ready"
            listTab={state.listTab}
            folderFilter={state.folderFilter}
            onChangeListTab={state.setListTab}
            onChangeFolderFilter={state.setFolderFilter}
            onOpenFolders={state.openFolders}
            onOpenFolderRename={state.openFolderRename}
            onOpenFolderDelete={state.openFolderDelete}
            onToggleFavorite={state.toggleFavorite}
            onArchiveMap={state.archiveMap}
            onUnarchiveMap={state.unarchiveMap}
            onAssignFolder={state.assignFolder}
            onCreateFolder={state.submitCreateFolder}
            onSubmitRenameFolder={state.submitRenameFolder}
            onConfirmDeleteFolder={state.confirmDeleteFolder}
            onResetLibraryMeta={state.resetLibraryMeta}
            now={new Date("2026-11-14T12:00:00.000Z")}
            notices={state.notices}
            focusTarget={state.focusTarget}
            onFocusTargetApplied={state.consumeFocusTarget}
            onEscape={state.back}
            onClose={state.close}
            onOpenCreate={state.openCreateFromList}
            onOpenRename={state.openRename}
            onOpenDelete={state.openDelete}
            onOpenTrash={state.openTrash}
            onOpenBrokenLinks={() => {}}
            onSwitch={state.switchTo}
            onCancel={state.back}
            onSubmitCreate={state.submitCreate}
            onSubmitRename={state.submitRename}
            onConfirmDelete={state.confirmDelete}
            onConfirmPermanentDeleteActive={state.confirmPermanentDeleteActive}
            onRestoreTrash={state.restoreTrash}
            onOpenTrashPermanentDelete={state.openTrashPermanentDelete}
            onConfirmTrashPermanentDelete={state.confirmTrashPermanentDelete}
            onOpenEmptyTrash={state.openEmptyTrash}
            onConfirmEmptyTrash={state.confirmEmptyTrash}
            onPrepareBackup={state.prepareBackup}
            onDownloadBackup={state.downloadBackup}
            onSelectRestoreFile={state.selectRestoreFile}
            onConfirmRestore={state.confirmRestore}
            storageMode="persistent"
            onMouseClick={() => {}}
          />
        )}
      </>
    );
  }

  function renderHarness(
    initialMaps: readonly MapIndexEntry[],
    library: jest.Mocked<FakeLibrary> = createFakeLibrary(),
    initialTrash: readonly MapTrashEntry[] = [],
  ) {
    const onHeaderFocusRequest = jest.fn();
    library.deleteMap.mockImplementation((id) => {
      const target = initialMaps.find((map) => map.id === id);
      return keptResult(mapDeletedNotice(target?.name ?? ""));
    });
    render(
      <Harness
        fakeLibrary={library}
        initialMaps={initialMaps}
        initialTrash={initialTrash}
        onHeaderFocusRequest={onHeaderFocusRequest}
      />,
    );
    return { library, onHeaderFocusRequest };
  }

  async function openList(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "ヘッダーのマップ一覧" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^A/ })).toHaveFocus());
  }

  async function deleteFromList(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole("button", { name: `削除: ${name}` }));
    await user.click(screen.getByRole("button", { name: "このマップを削除" }));
  }

  it("開いていない別のマップの削除の成功で、次の行の「開く」、次の行が無ければ前の行の「開く」へ戻す", async () => {
    const user = userEvent.setup();
    renderHarness([entry("a", "A"), entry("b", "B"), entry("c", "C"), entry("d", "D")]);
    await openList(user);

    await deleteFromList(user, "B");
    await waitFor(() => expect(screen.getByRole("button", { name: /^C/ })).toHaveFocus());

    await deleteFromList(user, "D");
    await waitFor(() => expect(screen.getByRole("button", { name: /^C/ })).toHaveFocus());
    // ダイアログ内の通知は次のフレームで入る
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("マップ「D」をゴミ箱に移動しました。"),
    );
  });

  it("名前変更の成功で、その行の「名前を変更」へ戻す", async () => {
    const user = userEvent.setup();
    const library = createFakeLibrary();
    library.renameMap.mockReturnValue(keptResult(mapRenamedNotice("読書メモ")));
    renderHarness([entry("a", "A"), entry("b", "B")], library);
    await openList(user);

    await user.click(screen.getByRole("button", { name: "名前を変更: B" }));
    await user.type(screen.getByRole("textbox", { name: "マップ名" }), "読書メモ{Enter}");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "名前を変更: B" })).toHaveFocus(),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "マップの名前を「読書メモ」に変更しました。",
      ),
    );
  });

  it.each([
    ["名前を変更: B", "キャンセル"],
    ["削除: B", "キャンセル"],
    ["名前を変更: B", "{Escape}"],
  ])("「%s」から開いた画面を %s で閉じると、その行の同じボタンへ戻す", async (rowButton, how) => {
    const user = userEvent.setup();
    renderHarness([entry("a", "A"), entry("b", "B")]);
    await openList(user);

    await user.click(screen.getByRole("button", { name: rowButton }));
    if (how === "{Escape}") {
      await user.keyboard("{Escape}");
    } else {
      await user.click(screen.getByRole("button", { name: how }));
    }

    await waitFor(() => expect(screen.getByRole("button", { name: rowButton })).toHaveFocus());
  });

  it("操作の失敗では、画面とフォーカスを変えない", async () => {
    const user = userEvent.setup();
    const library = createFakeLibrary();
    library.renameMap.mockReturnValue(failedResult(indexWriteFailedNotice("名前を変更")));
    renderHarness([entry("a", "A"), entry("b", "B")], library);
    await openList(user);
    await user.click(screen.getByRole("button", { name: "名前を変更: B" }));
    const input = screen.getByRole("textbox", { name: "マップ名" });

    await user.type(input, "読書メモ{Enter}");

    expect(input).toHaveFocus();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        indexWriteFailedNotice("名前を変更").message,
      ),
    );
  });

  it.each([
    ["閉じる", "list"],
    ["開いているマップの「開く」", "list"],
    ["Escape", "list"],
  ])("一覧を %s で閉じると、ヘッダーの「マップ一覧」への要求を出す", async (how, request) => {
    const user = userEvent.setup();
    const { onHeaderFocusRequest, library } = renderHarness([entry("a", "A"), entry("b", "B")]);
    await openList(user);

    if (how === "閉じる") {
      await user.click(screen.getByRole("button", { name: "閉じる" }));
    } else if (how === "Escape") {
      await user.keyboard("{Escape}");
    } else {
      await user.click(screen.getByRole("button", { name: /^A/ }));
      expect(library.switchMap).toHaveBeenCalledWith("a");
    }

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onHeaderFocusRequest).toHaveBeenLastCalledWith(request);
  });

  it("ヘッダーから開いた新規作成を Escape で閉じると、ヘッダーの「新しいマップ」への要求を出す", async () => {
    const user = userEvent.setup();
    const { onHeaderFocusRequest } = renderHarness([entry("a", "A")]);

    await user.click(screen.getByRole("button", { name: "ヘッダーの新しいマップ" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onHeaderFocusRequest).toHaveBeenLastCalledWith("create");
  });

  it("再マウントを伴う成功では、ダイアログを閉じてヘッダーの「マップ一覧」への要求を出す", async () => {
    const user = userEvent.setup();
    const library = createFakeLibrary();
    library.switchMap.mockReturnValue(remountedResult(mapSwitchedNotice("B")));
    const { onHeaderFocusRequest } = renderHarness([entry("a", "A"), entry("b", "B")], library);
    await openList(user);

    await user.click(screen.getByRole("button", { name: /^B/ }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onHeaderFocusRequest).toHaveBeenLastCalledWith("list");
  });

  it("ゴミ箱から個別完全削除で対象不在なら一覧に戻るへ落ち、成功後も一覧に戻るへ移す", async () => {
    const user = userEvent.setup();
    const library = createFakeLibrary();
    library.permanentlyDeleteFromTrash
      .mockReturnValueOnce(failedResult(trashEntryNotFoundNotice()))
      .mockReturnValueOnce(keptResult(trashEntryPermanentlyDeletedNotice("T2")));
    renderHarness([entry("a", "A")], library, [trashItem("t1", "T1"), trashItem("t2", "T2")]);
    await openList(user);

    await user.click(screen.getByRole("button", { name: "ゴミ箱（2）" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "復元: T1" })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "完全に削除: T1" }));
    await user.click(screen.getByRole("button", { name: "完全に削除" }));

    // 対象不在で行が描画されないときは隣の行へ移さず、「一覧に戻る」へ落ちる
    await waitFor(() => expect(screen.getByRole("button", { name: "一覧に戻る" })).toHaveFocus());
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(trashEntryNotFoundNotice().message),
    );

    await user.click(screen.getByRole("button", { name: "完全に削除: T2" }));
    await user.click(screen.getByRole("button", { name: "完全に削除" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "一覧に戻る" })).toHaveFocus());
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("マップ「T2」を完全に削除しました。"),
    );
  });

  it("trashPermanentDelete と trashEmptyConfirm からキャンセルや Escape で戻った後、続けて別のゴミ箱操作ができる", async () => {
    const user = userEvent.setup();
    const library = createFakeLibrary();
    library.restoreFromTrash.mockReturnValue(keptResult(trashRestoredNotice("T2")));
    library.emptyTrash.mockReturnValue(keptResult(trashEmptiedNotice()));
    renderHarness([entry("a", "A")], library, [trashItem("t1", "T1"), trashItem("t2", "T2")]);
    await openList(user);

    await user.click(screen.getByRole("button", { name: "ゴミ箱（2）" }));
    await user.click(screen.getByRole("button", { name: "完全に削除: T1" }));
    await user.click(screen.getByRole("button", { name: "キャンセル" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "完全に削除: T1" })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "ゴミ箱を空にする" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: "ゴミ箱を空にする" })).toHaveFocus());

    // 戻った後に別のゴミ箱操作（T2 の復元 → ゴミ箱を空にする）を続けて実行できる
    await user.click(screen.getByRole("button", { name: "復元: T2" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("マップ「T2」をマップ一覧に復元しました。"),
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "復元: T1" })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "ゴミ箱を空にする" }));
    await user.click(screen.getByRole("button", { name: "ゴミ箱を空にする" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("ゴミ箱を空にしました。"),
    );
  });
});

describe("useMapLibraryDialogState のゴミ箱遷移と完全削除フォールバック", () => {
  it("openList と openTrash は refreshTrash を呼び、back は 2 階層を順に元のボタンへ戻す", () => {
    const library = createFakeLibrary();
    const { result } = renderDialogState({ library, trashEntries: threeTrash });

    act(() => result.current.openList());
    expect(library.refreshTrash).toHaveBeenCalledTimes(1);

    act(() => result.current.openTrash());
    expect(library.refreshTrash).toHaveBeenCalledTimes(2);
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "screenDefault" });

    act(() => result.current.openTrashPermanentDelete("t2"));
    expect(result.current.screen).toEqual({ kind: "trashPermanentDelete", trashId: "t2" });
    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({
      kind: "trashRow",
      trashId: "t2",
      action: "permanentDelete",
    });

    act(() => result.current.openEmptyTrash());
    expect(result.current.screen).toEqual({ kind: "trashEmptyConfirm" });
    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "emptyTrashButton" });

    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "list" });
    expect(result.current.focusTarget).toEqual({ kind: "trashButton" });
  });

  it("confirmDelete が canPermanentDelete: true で失敗すると完全削除を許可し、back で破棄される", () => {
    const library = createFakeLibrary();
    library.deleteMap.mockReturnValue({
      ok: false,
      notice: trashQuotaExceededNotice(),
      canPermanentDelete: true,
    });
    const { result } = renderDialogState({ library });
    act(() => result.current.openList());
    act(() => result.current.openDelete("b"));

    act(() => result.current.confirmDelete("b"));
    expect(result.current.screen).toEqual({
      kind: "delete",
      mapId: "b",
      allowPermanentDelete: true,
    });
    expect(result.current.notices.alert).toBe(trashQuotaExceededNotice().message);

    act(() => result.current.back());
    act(() => result.current.openDelete("b"));
    expect(result.current.screen).toEqual({ kind: "delete", mapId: "b" });
  });

  it("confirmPermanentDeleteActive は通常成功・再マウント成功・通常失敗（allowPermanentDelete 維持）・保護モード遷移を処理する", () => {
    const library = createFakeLibrary();
    const protectedNotice: OperationNotice = { kind: "error", message: "保護モードへ移行しました。" };
    library.deleteMap.mockReturnValueOnce({
      ok: false,
      notice: trashQuotaExceededNotice(),
      canPermanentDelete: true,
    });
    library.permanentlyDeleteMap
      .mockReturnValueOnce(failedResult(indexWriteFailedNotice("マップを削除")))
      .mockReturnValueOnce(keptResult(mapPermanentlyDeletedNotice("B")))
      .mockReturnValueOnce(remountedResult(mapPermanentlyDeletedNotice("A")))
      .mockReturnValueOnce({ ok: false, notice: protectedNotice, enteredProtectedMode: true });
    const { result } = renderDialogState({ library });
    act(() => result.current.openList());
    act(() => result.current.openDelete("b"));
    act(() => result.current.confirmDelete("b"));
    expect(result.current.screen).toEqual({
      kind: "delete",
      mapId: "b",
      allowPermanentDelete: true,
    });

    // 通常失敗時は allowPermanentDelete: true 画面に留まり alert を出す
    act(() => result.current.confirmPermanentDeleteActive("b"));
    expect(result.current.screen).toEqual({
      kind: "delete",
      mapId: "b",
      allowPermanentDelete: true,
    });
    expect(result.current.notices.alert).toBe(indexWriteFailedNotice("マップを削除").message);

    // 非再マウント成功
    act(() => result.current.confirmPermanentDeleteActive("b"));
    expect(result.current.screen).toEqual({ kind: "list" });
    expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "c", action: "open" });
    expect(result.current.notices.status).toBe(mapPermanentlyDeletedNotice("B").message);

    // 再マウント成功
    act(() => result.current.openDelete("a"));
    act(() => result.current.confirmPermanentDeleteActive("a"));
    expect(result.current.screen).toEqual({ kind: "closed" });
    expect(result.current.shellNotice?.notice).toEqual(mapPermanentlyDeletedNotice("A"));

    // enteredProtectedMode: true による保護モード遷移
    act(() => result.current.openList());
    act(() => result.current.openDelete("c"));
    act(() => result.current.confirmPermanentDeleteActive("c"));
    expect(result.current.screen).toEqual({ kind: "closed" });
    expect(result.current.shellNotice?.notice).toEqual(protectedNotice);
    expect(result.current.headerFocusRequest).toBe("export");
  });

  it("ゴミ箱操作で enteredProtectedMode: true が返るとダイアログを閉じて保護モードへ遷移する", () => {
    const library = createFakeLibrary();
    const protectedNotice: OperationNotice = { kind: "error", message: "保護モードへ移行しました。" };
    library.restoreFromTrash.mockReturnValueOnce({
      ok: false,
      notice: protectedNotice,
      enteredProtectedMode: true,
    });
    const { result } = renderDialogState({ library, trashEntries: threeTrash });
    act(() => result.current.openTrash());

    act(() => result.current.restoreTrash("t1"));
    expect(result.current.screen).toEqual({ kind: "closed" });
    expect(result.current.shellNotice?.notice).toEqual(protectedNotice);
    expect(result.current.headerFocusRequest).toBe("export");
  });

  it("trashPermanentDelete / trashEmptyConfirm から back で戻った後に続けて別のゴミ箱操作を行える", () => {
    const library = createFakeLibrary();
    library.restoreFromTrash.mockReturnValue(keptResult(trashRestoredNotice("T1")));
    library.permanentlyDeleteFromTrash.mockReturnValue(keptResult(trashEntryPermanentlyDeletedNotice("T2")));
    const { result } = renderDialogState({ library, trashEntries: threeTrash });
    act(() => result.current.openTrash());

    act(() => result.current.openTrashPermanentDelete("t1"));
    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({
      kind: "trashRow",
      trashId: "t1",
      action: "permanentDelete",
    });

    act(() => result.current.restoreTrash("t1"));
    expect(result.current.notices.status).toBe(trashRestoredNotice("T1").message);

    act(() => result.current.openEmptyTrash());
    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "emptyTrashButton" });

    act(() => result.current.openTrashPermanentDelete("t2"));
    act(() => result.current.confirmTrashPermanentDelete("t2"));
    expect(result.current.notices.status).toBe(trashEntryPermanentlyDeletedNotice("T2").message);
  });

  it("restoreTrash は成功・後始末警告・失敗のそれぞれで安全なフォーカス先と通知を設定する", () => {
    const library = createFakeLibrary();
    library.restoreFromTrash
      .mockReturnValueOnce(keptResult(trashRestoredNotice("T1")))
      .mockReturnValueOnce(keptResult(trashRestoredCleanupFailedNotice("T2")))
      .mockReturnValueOnce(failedResult(trashEntryNotFoundNotice()));
    const { result } = renderDialogState({ library, trashEntries: threeTrash });
    act(() => result.current.openTrash());

    act(() => result.current.restoreTrash("t1"));
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "trashRow", trashId: "t2", action: "restore" });
    expect(result.current.notices.status).toBe(trashRestoredNotice("T1").message);

    act(() => result.current.restoreTrash("t2"));
    expect(result.current.notices.status).toBe("");
    expect(result.current.notices.alert).toBe(trashRestoredCleanupFailedNotice("T2").message);

    act(() => result.current.restoreTrash("t3"));
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "trashRow", trashId: "t3", action: "restore" });
    expect(result.current.notices.alert).toBe(trashEntryNotFoundNotice().message);
  });

  it.each([
    ["本体欠落", trashRestoreBodyMissingNotice()],
    ["本体破損", trashRestoreBodyCorruptNotice()],
    ["書き込み失敗", trashRestoreWriteFailedNotice()],
  ])("restoreTrash が%sで失敗すると、隣の行へ移さず同じ行の「復元」に残す", (_label, notice) => {
    const library = createFakeLibrary();
    library.restoreFromTrash.mockReturnValueOnce(failedResult(notice));
    const { result } = renderDialogState({ library, trashEntries: threeTrash });
    act(() => result.current.openTrash());

    act(() => result.current.restoreTrash("t1"));
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "trashRow", trashId: "t1", action: "restore" });
    expect(result.current.notices.alert).toBe(notice.message);
  });

  it("confirmTrashPermanentDelete が失敗すると、隣の行へ移さずその行の「完全に削除」に残す", () => {
    const library = createFakeLibrary();
    library.permanentlyDeleteFromTrash.mockReturnValueOnce(
      failedResult(trashPermanentDeleteFailedNotice()),
    );
    const { result } = renderDialogState({ library, trashEntries: threeTrash });
    act(() => result.current.openTrash());
    act(() => result.current.openTrashPermanentDelete("t2"));

    act(() => result.current.confirmTrashPermanentDelete("t2"));
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({
      kind: "trashRow",
      trashId: "t2",
      action: "permanentDelete",
    });
    expect(result.current.notices.alert).toBe(trashPermanentDeleteFailedNotice().message);
  });

  it("confirmEmptyTrash は成功時に backToListButton、失敗時に emptyTrashButton へ戻す", () => {
    const library = createFakeLibrary();
    library.emptyTrash
      .mockReturnValueOnce(failedResult(trashEmptyFailedNotice()))
      .mockReturnValueOnce(keptResult(trashEmptiedNotice()));
    const { result } = renderDialogState({ library, trashEntries: threeTrash });
    act(() => result.current.openTrash());
    act(() => result.current.openEmptyTrash());

    act(() => result.current.confirmEmptyTrash());
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "emptyTrashButton" });
    expect(result.current.notices.alert).toBe(trashEmptyFailedNotice().message);

    act(() => result.current.openEmptyTrash());
    act(() => result.current.confirmEmptyTrash());
    expect(result.current.screen).toEqual({ kind: "trash" });
    expect(result.current.focusTarget).toEqual({ kind: "backToListButton" });
    expect(result.current.notices.status).toBe(trashEmptiedNotice().message);
  });
});

describe("useMapLibraryDialogState のお気に入り・フォルダー管理・絞り込み・補助操作", () => {
  const metaWithTwoFolders: MapLibraryMetaV1 = {
    version: 1,
    folders: [
      {
        id: "f1",
        name: "仕事",
        createdAt: "2026-10-01T00:00:00.000Z",
        updatedAt: "2026-10-01T00:00:00.000Z",
      },
      {
        id: "f2",
        name: "読書",
        createdAt: "2026-10-01T00:00:00.000Z",
        updatedAt: "2026-10-01T00:00:00.000Z",
      },
    ],
    mapMeta: {
      a: { favorite: true, folderId: "f1" },
      b: { folderId: "f2" },
      c: { favorite: true, folderId: "f1" },
    },
  };

  it("folders / folderRename / folderDeleteConfirm 間の遷移と back、作成・名前変更・削除が動作する", () => {
    const library = createFakeLibrary();
    library.createFolder
      .mockReturnValueOnce(failedResult({ kind: "error", message: "重複しています。" }))
      .mockReturnValueOnce({
        ok: true,
        remounted: false,
        notice: { kind: "status", message: "フォルダー「企画」を作成しました。" },
        saveRetryNotice: null,
        folderId: "f3",
      });
    library.renameFolder.mockReturnValueOnce(
      keptResult({ kind: "status", message: "フォルダー名を「業務」に変更しました。" }),
    );
    library.deleteFolder.mockReturnValueOnce(
      keptResult({ kind: "status", message: "フォルダー「仕事」を削除しました。" }),
    );

    const { result } = renderDialogState({ library, libraryMeta: metaWithTwoFolders });
    act(() => result.current.openList());
    act(() => result.current.openFolders());
    expect(result.current.screen).toEqual({ kind: "folders" });

    let created = true;
    act(() => {
      created = result.current.submitCreateFolder("仕事");
    });
    expect(created).toBe(false);
    expect(result.current.notices.alert).toBe("重複しています。");

    act(() => {
      created = result.current.submitCreateFolder("企画");
    });
    expect(created).toBe(true);
    expect(result.current.screen).toEqual({ kind: "folders" });
    expect(result.current.notices.status).toBe("フォルダー「企画」を作成しました。");
    expect(result.current.focusTarget).toEqual({ kind: "folderCreateInput" });

    act(() => result.current.openFolderRename("f1"));
    expect(result.current.screen).toEqual({ kind: "folderRename", folderId: "f1" });
    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "folders" });
    expect(result.current.focusTarget).toEqual({
      kind: "folderRow",
      folderId: "f1",
      action: "rename",
    });

    act(() => result.current.openFolderRename("f1"));
    act(() => result.current.submitRenameFolder("f1", "業務"));
    expect(result.current.screen).toEqual({ kind: "folders" });
    expect(result.current.focusTarget).toEqual({
      kind: "folderRow",
      folderId: "f1",
      action: "rename",
    });
    expect(result.current.notices.status).toBe("フォルダー名を「業務」に変更しました。");

    act(() => result.current.openFolderDelete("f1"));
    expect(result.current.screen).toEqual({ kind: "folderDeleteConfirm", folderId: "f1" });
    act(() => result.current.confirmDeleteFolder("f1"));
    expect(result.current.screen).toEqual({ kind: "folders" });
    expect(result.current.focusTarget).toEqual({
      kind: "folderRow",
      folderId: "f2",
      action: "rename",
    });

    act(() => result.current.back());
    expect(result.current.screen).toEqual({ kind: "list" });
    expect(result.current.focusTarget).toEqual({ kind: "folderButton" });
  });

  it("選択中フォルダーを削除したら folderFilter を { kind: 'all' } へ自動リセットする（L-475）", () => {
    const library = createFakeLibrary();
    library.deleteFolder.mockReturnValue(
      keptResult({ kind: "status", message: "フォルダー「仕事」を削除しました。" }),
    );
    const { result } = renderDialogState({ library, libraryMeta: metaWithTwoFolders });

    act(() => {
      result.current.openList();
      result.current.setFolderFilter({ kind: "folder", folderId: "f1" });
      result.current.openFolders();
      result.current.openFolderDelete("f1");
    });
    expect(result.current.folderFilter).toEqual({ kind: "folder", folderId: "f1" });

    act(() => result.current.confirmDeleteFolder("f1"));
    expect(result.current.folderFilter).toEqual({ kind: "all" });
  });

  it("絞り込み中にマップを削除したときは filteredMaps 基準で隣行にフォーカスする（L-460）", () => {
    const library = createFakeLibrary();
    library.deleteMap.mockReturnValue(keptResult(mapDeletedNotice("A")));
    const { result } = renderDialogState({ library, libraryMeta: metaWithTwoFolders });

    // threeMaps は [a, b, c] だが、お気に入り絞り込み後は [a, c] のみ
    act(() => {
      result.current.openList();
      result.current.setListTab("favorites");
      result.current.openDelete("a");
    });
    act(() => result.current.confirmDelete("a"));

    expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "c", action: "open" });
  });

  it("選択中フォルダーが libraryMeta の更新で消失した場合も folderFilter を自動リセットする（L-475, L-521）", () => {
    const { result, rerender, props } = renderDialogState({ libraryMeta: metaWithTwoFolders });
    act(() => result.current.setFolderFilter({ kind: "folder", folderId: "f1" }));
    expect(result.current.folderFilter).toEqual({ kind: "folder", folderId: "f1" });

    rerender({ ...props, libraryMeta: createEmptyMapLibraryMeta() });
    expect(result.current.folderFilter).toEqual({ kind: "all" });
  });

  it("toggleFavorite / assignFolder / resetLibraryMeta は画面を維持して通知を出し、publishShellNotice と closeSilently が動作する", () => {
    const library = createFakeLibrary();
    library.toggleFavorite.mockReturnValueOnce(
      keptResult({ kind: "status", message: "お気に入りに追加しました。" }),
    );
    library.assignFolder.mockReturnValueOnce(
      failedResult({ kind: "error", message: "保存できませんでした。" }),
    );
    library.resetLibraryMeta.mockReturnValueOnce(
      keptResult({ kind: "status", message: "初期化しました。" }),
    );
    const { result } = renderDialogState({ library, libraryMeta: metaWithTwoFolders });

    act(() => result.current.openList());
    act(() => result.current.toggleFavorite("b"));
    expect(result.current.screen).toEqual({ kind: "list" });
    expect(result.current.notices.status).toBe("お気に入りに追加しました。");

    act(() => result.current.assignFolder("b", "f1"));
    expect(result.current.screen).toEqual({ kind: "list" });
    expect(result.current.notices.alert).toBe("保存できませんでした。");

    act(() => result.current.setFolderFilter({ kind: "folder", folderId: "f1" }));
    act(() => result.current.resetLibraryMeta());
    expect(result.current.notices.status).toBe("初期化しました。");
    expect(result.current.folderFilter).toEqual({ kind: "all" });

    act(() => result.current.publishShellNotice({ kind: "error", message: "切替に失敗" }));
    expect(result.current.shellNotice).toEqual({
      sequence: 1,
      notice: { kind: "error", message: "切替に失敗" },
    });

    act(() => result.current.closeSilently());
    expect(result.current.screen).toEqual({ kind: "closed" });
    expect(result.current.headerFocusRequest).toBeNull();
  });

  it("DOM から操作元が消える resetLibraryMeta・お気に入り解除・絞り込み中フォルダー変更でフォーカス先を復帰する（L-397, L-460）", () => {
    const library = createFakeLibrary();
    library.resetLibraryMeta.mockReturnValue(
      keptResult({ kind: "status", message: "初期化しました。" }),
    );
    library.toggleFavorite.mockReturnValue(
      keptResult({ kind: "status", message: "お気に入りから外しました。" }),
    );
    library.assignFolder.mockReturnValue(
      keptResult({ kind: "status", message: "フォルダーを変更しました。" }),
    );
    const { result } = renderDialogState({ library, libraryMeta: metaWithTwoFolders });

    // 1. resetLibraryMeta 成功時: 破損バナー消失に備え folderButton へ戻す
    act(() => result.current.openList());
    act(() => result.current.consumeFocusTarget());
    act(() => result.current.resetLibraryMeta());
    expect(result.current.focusTarget).toEqual({ kind: "folderButton" });

    // 2. お気に入りタブでお気に入り解除して行が消える場合: filteredMaps [a, c] 基準で c へ戻す
    act(() => {
      result.current.consumeFocusTarget();
      result.current.setListTab("favorites");
    });
    act(() => result.current.toggleFavorite("a"));
    expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "c", action: "open" });

    // 通常タブ（行が消えない）では focusTarget を設定しない
    act(() => {
      result.current.consumeFocusTarget();
      result.current.setListTab("all");
    });
    act(() => result.current.toggleFavorite("a"));
    expect(result.current.focusTarget).toBeNull();

    // 3a. フォルダー絞り込み中（f1: [a, c]）に a を未分類へ移すと行が消える → c へ戻す
    act(() => result.current.setFolderFilter({ kind: "folder", folderId: "f1" }));
    act(() => result.current.assignFolder("a", null));
    expect(result.current.focusTarget).toEqual({ kind: "row", mapId: "c", action: "open" });

    // 3b. 同じフォルダー再選択（行が消えない）は focusTarget を設定しない
    act(() => result.current.consumeFocusTarget());
    act(() => result.current.assignFolder("a", "f1"));
    expect(result.current.focusTarget).toBeNull();

    // 3c. 未分類絞り込み中にフォルダーを割り当てると行が消える
    const metaWithUnclassified: MapLibraryMetaV1 = {
      ...metaWithTwoFolders,
      mapMeta: { a: {}, b: {}, c: { folderId: "f1" } },
    };
    const { result: unclassifiedResult } = renderDialogState({
      library,
      libraryMeta: metaWithUnclassified,
    });
    act(() => {
      unclassifiedResult.current.openList();
      unclassifiedResult.current.consumeFocusTarget();
      unclassifiedResult.current.setFolderFilter({ kind: "unclassified" });
    });
    act(() => unclassifiedResult.current.assignFolder("a", "f1"));
    expect(unclassifiedResult.current.focusTarget).toEqual({
      kind: "row",
      mapId: "b",
      action: "open",
    });
  });

  it("結合確認: resetLibraryMeta・お気に入りタブ解除・フォルダー絞り込み中移動で実フォーカスが遷移する（L-397, L-460）", async () => {
    const user = userEvent.setup();
    function MetaFocusHarness() {
      const [meta, setMeta] = useState<MapLibraryMetaV1>(metaWithTwoFolders);
      const [metaStatus, setMetaStatus] = useState<"ready" | "corrupt">("corrupt");
      const library = useMemo<FakeLibrary>(() => ({
        ...createFakeLibrary(),
        resetLibraryMeta: () => {
          setMetaStatus("ready");
          return keptResult({ kind: "status", message: "初期化しました。" });
        },
        toggleFavorite: (mapId) => {
          setMeta((current) => ({
            ...current,
            mapMeta: {
              ...current.mapMeta,
              [mapId]: { ...current.mapMeta[mapId], favorite: !current.mapMeta[mapId]?.favorite },
            },
          }));
          return keptResult({ kind: "status", message: "更新しました。" });
        },
        assignFolder: (mapId, folderId) => {
          setMeta((current) => ({
            ...current,
            mapMeta: {
              ...current.mapMeta,
              [mapId]: {
                ...current.mapMeta[mapId],
                folderId: folderId ?? undefined,
              },
            },
          }));
          return keptResult({ kind: "status", message: "移動しました。" });
        },
      }), []);
      const state = useMapLibraryDialogState({
        library,
        maps: threeMaps,
        trashEntries: [],
        libraryMeta: meta,
        startupNotice: null,
      });
      return state.screen.kind === "closed" ? (
        <button type="button" onClick={state.openList}>一覧を開く</button>
      ) : (
        <MapLibraryDialog
          screen={state.screen}
          maps={threeMaps}
          currentMapId="a"
          trashEntries={[]}
          trashStatus="ok"
          libraryMeta={meta}
          libraryMetaStatus={metaStatus}
          listTab={state.listTab}
          folderFilter={state.folderFilter}
          onChangeListTab={state.setListTab}
          onChangeFolderFilter={state.setFolderFilter}
          onOpenFolders={state.openFolders}
          onOpenFolderRename={state.openFolderRename}
          onOpenFolderDelete={state.openFolderDelete}
          onToggleFavorite={state.toggleFavorite}
          onArchiveMap={state.archiveMap}
          onUnarchiveMap={state.unarchiveMap}
          onAssignFolder={state.assignFolder}
          onCreateFolder={state.submitCreateFolder}
          onSubmitRenameFolder={state.submitRenameFolder}
          onConfirmDeleteFolder={state.confirmDeleteFolder}
          onResetLibraryMeta={state.resetLibraryMeta}
          notices={state.notices}
          focusTarget={state.focusTarget}
          onFocusTargetApplied={state.consumeFocusTarget}
          onEscape={state.back}
          onClose={state.close}
          onOpenCreate={state.openCreateFromList}
          onOpenRename={state.openRename}
          onOpenDelete={state.openDelete}
          onOpenTrash={state.openTrash}
          onOpenBrokenLinks={() => {}}
          onSwitch={state.switchTo}
          onCancel={state.back}
          onSubmitCreate={state.submitCreate}
          onSubmitRename={state.submitRename}
          onConfirmDelete={state.confirmDelete}
          onConfirmPermanentDeleteActive={state.confirmPermanentDeleteActive}
          onRestoreTrash={state.restoreTrash}
          onOpenTrashPermanentDelete={state.openTrashPermanentDelete}
          onConfirmTrashPermanentDelete={state.confirmTrashPermanentDelete}
          onOpenEmptyTrash={state.openEmptyTrash}
          onConfirmEmptyTrash={state.confirmEmptyTrash}
          onPrepareBackup={state.prepareBackup}
          onDownloadBackup={state.downloadBackup}
          onSelectRestoreFile={state.selectRestoreFile}
          onConfirmRestore={state.confirmRestore}
          storageMode="persistent"
          onMouseClick={() => {}}
        />
      );
    }

    render(<MetaFocusHarness />);
    await user.click(screen.getByRole("button", { name: "一覧を開く" }));

    // 1. 破損バナーの「メタデータを初期化」押下後 → 「フォルダー管理」ボタンにフォーカス復帰
    await user.click(screen.getByRole("button", { name: "メタデータを初期化" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "フォルダー管理" })).toHaveFocus(),
    );

    // 2. お気に入りタブ（A, C）で A のお気に入りを解除 → C の「開く」にフォーカス復帰
    await user.click(screen.getByRole("button", { name: "お気に入り" }));
    await user.click(screen.getByRole("button", { name: "お気に入り: A" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^C/ })).toHaveFocus());

    // 3. すべてタブ + フォルダー f1（A, C）絞り込み中に A を未分類へ移す → C の「開く」にフォーカス復帰
    await user.click(screen.getByRole("button", { name: "すべて" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "フォルダーで絞り込み" }), "folder:f1");
    await user.selectOptions(screen.getByRole("combobox", { name: "Aのフォルダー" }), "");
    await waitFor(() => expect(screen.getByRole("button", { name: /^C/ })).toHaveFocus());
  });
});
