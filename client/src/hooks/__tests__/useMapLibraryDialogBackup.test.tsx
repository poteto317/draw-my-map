import { act, renderHook } from "@testing-library/react";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { useMapLibraryDialogState } from "@/hooks/useMapLibraryDialogState";
import type { UseMapLibraryResult } from "@/hooks/useMapLibrary";
import { createProtectedStorageSession } from "@/services/persistence/protectedStorageSession";
import type { LibraryBackupPreview } from "@/services/persistence/libraryBackupExport";
import type { LibraryRestorePreview } from "@/hooks/mapLibraryState";
import type { MapLibraryOperationResult } from "@/hooks/useMapLibrary";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { MapLibraryDialogFocusTarget } from "@/types/mapLibraryDialog";

const maps = [{ id: "a", name: "A", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" }];
type Operations = Parameters<typeof useMapLibraryDialogState>[0]["library"];
const backup = { missingBodyNames: ["B"], orphanBodyCount: 1 } as unknown as Extract<ReturnType<UseMapLibraryResult["prepareBackup"]>, { ok: true }>["value"];
const restore = { backup: { maps: [{ name: "C" }] } } as unknown as LibraryRestorePreview;

const restoreFile = new File(["{}"], "backup.json", { type: "application/json" });
const session = createProtectedStorageSession("a", null);
const unchanged: MapLibraryOperationResult = { ok: true, remounted: false, notice: null, saveRetryNotice: null };

// 読み込みの結果を、呼び出しごとに好きな時点で返せるようにする
function holdPreviews(library: jest.Mocked<Operations>) {
  const completes: ((value: MapDocumentResult<LibraryRestorePreview>) => void)[] = [];
  library.previewRestore.mockImplementation(() => new Promise((resolve) => { completes.push(resolve); }));
  return completes;
}

function setup() {
  const library: jest.Mocked<Operations> = {
    createMap: jest.fn(), createMapFromTemplate: jest.fn(), switchMap: jest.fn(), renameMap: jest.fn(), deleteMap: jest.fn(), permanentlyDeleteMap: jest.fn(),
    refreshTrash: jest.fn(), restoreFromTrash: jest.fn(), permanentlyDeleteFromTrash: jest.fn(), emptyTrash: jest.fn(),
    moveBranchToMap: jest.fn(),
    extractBranchToNewMap: jest.fn(),
    prepareBackup: jest.fn(() => ({ ok: true, value: backup })),
    downloadBackup: jest.fn<MapLibraryOperationResult, [LibraryBackupPreview]>(() => ({ ok: true, remounted: false, notice: { kind: "status", message: "ダウンロードを開始しました。" }, saveRetryNotice: null })),
    previewRestore: jest.fn<Promise<MapDocumentResult<LibraryRestorePreview>>, [File]>(async () => ({ ok: true, value: restore })),
    confirmRestore: jest.fn<MapLibraryOperationResult, [LibraryRestorePreview]>(() => ({ ok: true, remounted: false, notice: { kind: "status", message: "追加しました。" }, saveRetryNotice: null })),
    toggleFavorite: jest.fn(), archiveMap: jest.fn(), unarchiveMap: jest.fn(), assignFolder: jest.fn(), createFolder: jest.fn(), renameFolder: jest.fn(), deleteFolder: jest.fn(), resetLibraryMeta: jest.fn(),
  };
  const hook = renderHook(() => useMapLibraryDialogState({ library, maps, trashEntries: [], libraryMeta: createEmptyMapLibraryMeta(), startupNotice: null }));
  act(() => hook.result.current.openList());
  return { ...hook, library };
}

it("バックアップ確認では空本体の名前を保持し、確定後は一覧に通知する", () => {
  const { result, library } = setup();
  act(() => result.current.prepareBackup());
  expect(result.current.screen).toEqual({ kind: "backupConfirm", preview: backup });
  act(() => result.current.downloadBackup());
  expect(library.downloadBackup).toHaveBeenCalledWith(backup);
  expect(result.current.screen).toEqual({ kind: "list" });
  expect(result.current.notices.status).toBe("ダウンロードを開始しました。");
});

it("ダウンロード失敗は一覧の alert に出し、同じ失敗でも再告知する", () => {
  const { result, library } = setup();
  library.downloadBackup.mockReturnValue({ ok: false, notice: { kind: "error", message: "ダウンロード失敗" } });
  act(() => result.current.prepareBackup());
  act(() => result.current.downloadBackup());
  expect(result.current.notices.alert).toBe("ダウンロード失敗");
  const first = result.current.notices.sequence;
  act(() => result.current.prepareBackup());
  act(() => result.current.downloadBackup());
  expect(library.prepareBackup).toHaveBeenCalledTimes(2);
  expect(result.current.notices.alert).toBe("ダウンロード失敗");
  expect(result.current.notices.sequence).toBeGreaterThan(first);
});

it.each<[string, (context: ReturnType<typeof setup>) => Promise<void>, string, MapLibraryDialogFocusTarget]>([
  ["バックアップのダウンロード", async ({ result, library }) => {
    library.downloadBackup.mockReturnValue({ ok: false, notice: { kind: "error", message: "ダウンロード失敗" } });
    act(() => result.current.prepareBackup());
    act(() => result.current.downloadBackup());
  }, "ダウンロード失敗", { kind: "backupButton" }],
  ["復元の読み込み", async ({ result, library }) => {
    library.previewRestore.mockResolvedValue({ ok: false, error: "読込失敗" });
    await act(async () => { await result.current.selectRestoreFile(restoreFile); });
  }, "読込失敗", { kind: "restoreButton" }],
  ["復元", async ({ result, library }) => {
    library.confirmRestore.mockReturnValue({ ok: false, notice: { kind: "error", message: "復元失敗" } });
    await act(async () => { await result.current.selectRestoreFile(restoreFile); });
    act(() => result.current.confirmRestore());
  }, "復元失敗", { kind: "restoreButton" }],
])("%sの失敗の後は、一覧へ戻る", async (_label, fail, alert, focusTarget) => {
  const context = setup();
  await fail(context);
  expect(context.result.current.screen).toEqual({ kind: "list" });
  expect(context.result.current.notices.alert).toBe(alert);
  expect(context.result.current.focusTarget).toEqual(focusTarget);
});

it("同じ読込中の連続選択を拒否し、閉じて再開した後の古い結果を捨てる", async () => {
  const { result, library } = setup();
  let complete!: (value: Awaited<ReturnType<UseMapLibraryResult["previewRestore"]>>) => void;
  library.previewRestore.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
  const file = new File(["{}"], "backup.json", { type: "application/json" });
  act(() => { void result.current.selectRestoreFile(file); void result.current.selectRestoreFile(file); });
  expect(library.previewRestore).toHaveBeenCalledTimes(1);
  expect(result.current.screen).toEqual({ kind: "restoreReading" });
  act(() => result.current.close());
  act(() => result.current.openList());
  await act(async () => complete({ ok: true, value: restore }));
  expect(result.current.screen).toEqual({ kind: "list" });
});

it("復元の読み込み中に別の画面を開くと、古い結果で画面を変えない", async () => {
  const { result, library } = setup();
  const completes = holdPreviews(library);
  act(() => { void result.current.selectRestoreFile(restoreFile); });
  expect(result.current.screen).toEqual({ kind: "restoreReading" });
  act(() => result.current.openTrash());
  await act(async () => completes[0]({ ok: true, value: restore }));
  expect(result.current.screen).toEqual({ kind: "trash" });
});

it("閉じて別のファイルを読み直すと、先の読み込みの結果を捨てる", async () => {
  const { result, library } = setup();
  const completes = holdPreviews(library);
  act(() => { void result.current.selectRestoreFile(restoreFile); });
  act(() => result.current.close());
  act(() => result.current.openList());
  act(() => { void result.current.selectRestoreFile(new File(["{}"], "second.json")); });
  expect(completes).toHaveLength(2);
  await act(async () => completes[0]({ ok: true, value: restore }));
  expect(result.current.screen).toEqual({ kind: "restoreReading" });
  const second = { backup: { maps: [{ name: "D" }] } } as unknown as LibraryRestorePreview;
  await act(async () => completes[1]({ ok: true, value: second }));
  expect(result.current.screen).toEqual({ kind: "restoreConfirm", preview: second });
});

it("読み込み中にお気に入りの保存が失敗しても、読み込みの結果で確認の画面へ進む", async () => {
  const { result, library } = setup();
  const completes = holdPreviews(library);
  library.toggleFavorite.mockReturnValue({ ok: false, notice: { kind: "error", message: "保存失敗" } });
  act(() => { void result.current.selectRestoreFile(restoreFile); });
  act(() => result.current.toggleFavorite("a"));
  expect(result.current.screen).toEqual({ kind: "restoreReading" });
  expect(result.current.notices.alert).toBe("保存失敗");
  await act(async () => completes[0]({ ok: true, value: restore }));
  expect(result.current.screen).toEqual({ kind: "restoreConfirm", preview: restore });
});

it.each<[keyof Operations, (dialog: ReturnType<typeof useMapLibraryDialogState>) => unknown]>([
  ["createMapFromTemplate", (dialog) => dialog.submitCreate("新規")],
  ["switchMap", (dialog) => dialog.switchTo("a")],
  ["renameMap", (dialog) => dialog.submitRename("a", "変更後")],
  ["deleteMap", (dialog) => dialog.confirmDelete("a")],
  ["permanentlyDeleteMap", (dialog) => dialog.confirmPermanentDeleteActive("a")],
  ["restoreFromTrash", (dialog) => dialog.restoreTrash("t1")],
  ["permanentlyDeleteFromTrash", (dialog) => dialog.confirmTrashPermanentDelete("t1")],
  ["emptyTrash", (dialog) => dialog.confirmEmptyTrash()],
  ["toggleFavorite", (dialog) => dialog.toggleFavorite("a")],
  ["archiveMap", (dialog) => dialog.archiveMap("a")],
  ["unarchiveMap", (dialog) => dialog.unarchiveMap("a")],
  ["assignFolder", (dialog) => dialog.assignFolder("a", "f1")],
  ["createFolder", (dialog) => dialog.submitCreateFolder("仕事")],
  ["renameFolder", (dialog) => dialog.submitRenameFolder("f1", "仕事")],
  ["deleteFolder", (dialog) => dialog.confirmDeleteFolder("f1")],
  ["resetLibraryMeta", (dialog) => dialog.resetLibraryMeta()],
  ["prepareBackup", (dialog) => dialog.prepareBackup()],
  ["confirmRestore", async (dialog) => {
    await dialog.selectRestoreFile(restoreFile);
    dialog.confirmRestore();
  }],
  ["moveBranchToMap", (dialog) => dialog.moveBranchToMap(session, "a", 1)],
  ["extractBranchToNewMap", (dialog) => dialog.extractBranchToNewMap(session, 1)],
])("マップの操作 %s は、1 回の実行で 1 回だけ呼ぶ", async (operation, run) => {
  const { result, library } = setup();
  (library[operation] as jest.Mock).mockReturnValue(unchanged);
  await act(async () => { await run(result.current); });
  expect(library[operation]).toHaveBeenCalledTimes(1);
});

it.each<[string, keyof Operations | null, (dialog: ReturnType<typeof useMapLibraryDialogState>) => unknown]>([
  ["close", null, (dialog) => dialog.close()],
  ["closeSilently", null, (dialog) => dialog.closeSilently()],
  ["submitCreate", "createMapFromTemplate", (dialog) => dialog.submitCreate("新規")],
  ["switchTo", "switchMap", (dialog) => dialog.switchTo("a")],
  ["restoreTrash", "restoreFromTrash", (dialog) => dialog.restoreTrash("t1")],
  ["archiveMap", "archiveMap", (dialog) => dialog.archiveMap("a")],
  ["submitCreateFolder", "createFolder", (dialog) => dialog.submitCreateFolder("仕事")],
  ["submitRenameFolder", "renameFolder", (dialog) => dialog.submitRenameFolder("f1", "仕事")],
  ["confirmDeleteFolder", "deleteFolder", (dialog) => dialog.confirmDeleteFolder("f1")],
  ["resetLibraryMeta", "resetLibraryMeta", (dialog) => dialog.resetLibraryMeta()],
  ["moveBranchToMap", "moveBranchToMap", (dialog) => dialog.moveBranchToMap(session, "a", 1)],
])("復元の読み込み中に %s で画面が変わると、古い結果を捨てる", async (_label, operation, run) => {
  const { result, library } = setup();
  const completes = holdPreviews(library);
  if (operation !== null) (library[operation] as jest.Mock).mockReturnValue(unchanged);
  act(() => { void result.current.selectRestoreFile(restoreFile); });
  act(() => { run(result.current); });
  const { screen } = result.current;
  expect(screen.kind).not.toBe("restoreReading");
  await act(async () => completes[0]({ ok: true, value: restore }));
  expect(result.current.screen).toBe(screen);
});

it("復元した後の一覧からバックアップ確認を開ける", async () => {
  const { result } = setup();
  await act(async () => { await result.current.selectRestoreFile(restoreFile); });
  act(() => result.current.confirmRestore());
  act(() => result.current.prepareBackup());
  expect(result.current.screen).toEqual({ kind: "backupConfirm", preview: backup });
});

it("一覧を閉じた後は、バックアップの準備を呼ばず閉じたままにする", () => {
  const { result, library } = setup();
  act(() => result.current.close());
  act(() => result.current.prepareBackup());
  expect(library.prepareBackup).not.toHaveBeenCalled();
  expect(result.current.screen).toEqual({ kind: "closed" });
});

it("復元の同じ失敗を二度告知し、成功時は一覧に戻す", async () => {
  const { result, library } = setup();
  const file = new File(["{}"], "backup.json");
  library.previewRestore.mockResolvedValue({ ok: false, error: "読込失敗" });
  await act(async () => { await result.current.selectRestoreFile(file); });
  const first = result.current.notices.sequence;
  await act(async () => { await result.current.selectRestoreFile(file); });
  expect(result.current.notices.alert).toBe("読込失敗");
  expect(result.current.notices.sequence).toBeGreaterThan(first);
  library.previewRestore.mockResolvedValue({ ok: true, value: restore });
  await act(async () => { await result.current.selectRestoreFile(file); });
  expect(result.current.screen).toEqual({ kind: "restoreConfirm", preview: restore });
  act(() => result.current.confirmRestore());
  expect(result.current.screen).toEqual({ kind: "list" });
  expect(result.current.notices.status).toBe("追加しました。");
});
