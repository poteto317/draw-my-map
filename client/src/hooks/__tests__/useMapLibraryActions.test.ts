import { RESTORE_RETRY } from "../mapLibraryActionContext";
import { act, renderHook } from "@testing-library/react";
import { createRecordingStorage, seedMapLibrary } from "@/testing/mapLibraryTestStorage";
import { encodeMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { MAP_LIBRARY_META_STORAGE_KEY } from "@/services/persistence/mapLibraryMetaStorage";
import type { MapStorageSession } from "@/types/mapStorageSession";
import { useMapLibrary, type MapLibraryOperationResult, type UseMapLibraryResult } from "../useMapLibrary";

const SEED_TIMESTAMP = "2026-01-01T00:00:00.000Z";
// 復元中でなければ META_OPERATIONS がすべて保存まで進むメタデータ
const META_JSON = encodeMapLibraryMeta({
  version: 1,
  folders: [{ id: "f-1", name: "仕事", createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP }],
  mapMeta: { b: { archivedAt: SEED_TIMESTAMP } },
});
const META_OPERATIONS: readonly ((actions: UseMapLibraryResult) => MapLibraryOperationResult)[] = [
  (actions) => actions.toggleFavorite("a"),
  (actions) => actions.archiveMap("a"),
  (actions) => actions.unarchiveMap("b"),
  (actions) => actions.assignFolder("a", "f-1"),
  (actions) => actions.createFolder("個人"),
  (actions) => actions.renameFolder("f-1", "業務"),
  (actions) => actions.deleteFolder("f-1"),
];
const LOCKED_BY_RESTORE = {
  ok: false,
  notice: {
    kind: "error",
    message: "マップ一覧が変わりました。バックアップからの復元を確認し直してください。",
  },
};

function setup(metaJson?: string) {
  const { storage, operations } = createRecordingStorage({
    initial: metaJson === undefined ? {} : { [MAP_LIBRARY_META_STORAGE_KEY]: metaJson },
  });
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
  const metaWriteCount = () =>
    operations.filter((operation) => operation.key === MAP_LIBRARY_META_STORAGE_KEY).length;
  return { ...hook, session: view.storageSession, metaWriteCount };
}

// 復元の確定を始め、途中の flush の中で run を 1 回だけ呼ぶ。復元は競合で失敗させる
async function runDuringRestore(
  actions: UseMapLibraryResult,
  session: MapStorageSession,
  run: () => void,
) {
  const backup = actions.prepareBackup();
  if (!backup.ok) throw new Error(backup.error);
  const preview = await actions.previewRestore({ text: async () => backup.value.json } as File);
  if (!preview.ok) throw new Error(preview.error);
  const flush = jest.fn(() => {
    if (flush.mock.calls.length === 1) run();
    return { status: "conflict" } as const;
  });
  session.registerFlush(flush);
  expect(actions.confirmRestore(preview.value).ok).toBe(false);
  expect(flush).toHaveBeenCalledTimes(1);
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
    "toggleFavorite", "archiveMap", "unarchiveMap", "assignFolder",
    "createFolder", "renameFolder", "deleteFolder", "resetLibraryMeta",
  ] as const) {
    expect(result.current[name]).toBe(initial[name]);
  }
  expect(initial.downloadBackup(preview.value).ok).toBe(false);
  expect(initial.extractBranchToNewMap(session, 1).ok).toBe(false);
  act(() => { expect(initial.deleteMap("a").ok).toBe(true); });
});

it("復元の保存処理中は削除・枝移動・バックアップ・メタデータの操作を拒否し、失敗後に解除する", async () => {
  const { result, session, metaWriteCount } = setup(META_JSON);
  const actions = result.current;
  const duringRestore = jest.fn();
  const metaResults: MapLibraryOperationResult[] = [];
  const writesBefore = metaWriteCount();
  await runDuringRestore(actions, session, () => {
    duringRestore(actions.deleteMap("b"), actions.moveBranchToMap(session, "b", 1), actions.prepareBackup());
    metaResults.push(...META_OPERATIONS.map((run) => run(actions)));
  });
  const locked = { ok: false, notice: { kind: "error", message: RESTORE_RETRY } };
  expect(duringRestore).toHaveBeenCalledWith(locked, locked, {
    ok: false,
    error: "マップ一覧を開き直して、バックアップを再試行してください。",
  });
  expect(metaResults).toEqual(META_OPERATIONS.map(() => LOCKED_BY_RESTORE));
  expect(metaWriteCount()).toBe(writesBefore);
  expect(actions.prepareBackup().ok).toBe(true);
  act(() => {
    for (const run of META_OPERATIONS) expect(run(actions).ok).toBe(true);
  });
  expect(metaWriteCount()).toBe(writesBefore + META_OPERATIONS.length);
});

it("復元の保存処理中は破損したメタデータの初期化を拒否し、失敗後に解除する", async () => {
  const { result, session, metaWriteCount } = setup("{corrupt");
  const actions = result.current;
  const duringRestore = jest.fn();
  await runDuringRestore(actions, session, () => duringRestore(actions.resetLibraryMeta()));
  expect(duringRestore).toHaveBeenCalledWith(LOCKED_BY_RESTORE);
  expect(metaWriteCount()).toBe(0);
  act(() => { expect(actions.resetLibraryMeta().ok).toBe(true); });
  expect(metaWriteCount()).toBe(1);
});
