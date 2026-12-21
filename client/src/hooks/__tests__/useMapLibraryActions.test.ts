import { RESTORE_RETRY } from "../mapLibraryActionContext";
import { act, renderHook } from "@testing-library/react";
import { createRecordingStorage, seedMapLibrary } from "@/testing/mapLibraryTestStorage";
import { useMapLibrary } from "../useMapLibrary";

function setup() {
  const { storage } = createRecordingStorage();
  seedMapLibrary(storage, [{ id: "a", json: null }, { id: "b", json: null }]);
  const hook = renderHook(() => useMapLibrary({
    getStorage: () => storage,
    now: () => new Date("2026-12-21"),
    generateId: () => "new",
  }));
  const view = hook.result.current.view;
  if (view.status !== "ready") throw new Error("not ready");
  view.storageSession.registerBackupSnapshot(() => ({
    json: '{"version":3,"layoutMode":"manual","nodes":[]}',
    hydrated: true,
    restoreOrigin: "restored",
    hasSavedBodyThisMount: false,
  }));
  return { ...hook, session: view.storageSession };
}

it("各フックの操作は再描画後も同じ関数で最新セッションを判定する", () => {
  const { result, session, rerender } = setup();
  const initial = result.current;
  const preview = initial.prepareBackup();
  if (!preview.ok) throw new Error(preview.error);
  act(() => { expect(initial.switchMap("b").ok).toBe(true); });
  rerender();
  for (const name of [
    "deleteMap", "permanentlyDeleteMap", "refreshTrash", "restoreFromTrash",
    "permanentlyDeleteFromTrash", "emptyTrash", "moveBranchToMap", "extractBranchToNewMap",
    "prepareBackup", "downloadBackup", "previewRestore", "confirmRestore",
  ] as const) {
    expect(result.current[name]).toBe(initial[name]);
  }
  expect(initial.downloadBackup(preview.value).ok).toBe(false);
  expect(initial.extractBranchToNewMap(session, 1).ok).toBe(false);
  act(() => { expect(initial.deleteMap("a").ok).toBe(true); });
});

it("復元の保存処理中は削除・枝移動・バックアップを拒否し、失敗後に解除する", async () => {
  const { result, session } = setup();
  const actions = result.current;
  const backup = actions.prepareBackup();
  if (!backup.ok) throw new Error(backup.error);
  const preview = await actions.previewRestore({ text: async () => backup.value.json } as File);
  if (!preview.ok) throw new Error(preview.error);
  const duringRestore = jest.fn();
  const flush = jest.fn(() => {
    if (flush.mock.calls.length === 1) {
      duringRestore(actions.deleteMap("b"), actions.moveBranchToMap(session, "b", 1), actions.prepareBackup());
    }
    return { status: "conflict" } as const;
  });
  session.registerFlush(flush);
  expect(actions.confirmRestore(preview.value).ok).toBe(false);
  expect(flush).toHaveBeenCalledTimes(1);
  const locked = { ok: false, notice: { kind: "error", message: RESTORE_RETRY } };
  expect(duringRestore).toHaveBeenCalledWith(locked, locked, {
    ok: false,
    error: "マップ一覧を開き直して、バックアップを再試行してください。",
  });
  expect(actions.prepareBackup().ok).toBe(true);
});
