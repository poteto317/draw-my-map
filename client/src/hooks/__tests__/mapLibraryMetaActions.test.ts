import type { MapLibraryMetaV1 } from "@/domain/mapLibrary/mapLibraryMeta";
import { encodeMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import {
  runArchiveMap,
  runAssignFolder,
  runCreateFolder,
  runDeleteFolder,
  runRenameFolder,
  runToggleFavorite,
  runUnarchiveMap,
  type LibraryMetaActionOutcome,
} from "@/hooks/mapLibraryMetaActions";
import type { PersistentLibraryState } from "@/hooks/mapLibraryState";
import { MAP_LIBRARY_META_STORAGE_KEY } from "@/services/persistence/mapLibraryMetaStorage";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import { entry, NOW, SEED_TIMESTAMP, storedLibraryMeta } from "../testing/useMapLibrarySetup";

const FOLDER = { id: "f-1", name: "仕事", createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP };

// map-1 は f-1 に所属、map-2 はアーカイブ済み
const META: MapLibraryMetaV1 = {
  version: 1,
  folders: [FOLDER],
  mapMeta: { "map-1": { folderId: "f-1" }, "map-2": { archivedAt: SEED_TIMESTAMP } },
};

function createLibrary(
  options: {
    meta?: MapLibraryMetaV1;
    rawMeta?: string;
    status?: PersistentLibraryState["libraryMetaStatus"];
    writeError?: string;
    failGetItem?: boolean;
  } = {},
) {
  const recording = createRecordingStorage({
    initial: {
      [MAP_LIBRARY_META_STORAGE_KEY]: options.rawMeta ?? encodeMapLibraryMeta(options.meta ?? META),
    },
    failSetItem: () => options.writeError !== undefined,
    failSetItemError: options.writeError,
    failGetItem: options.failGetItem,
  });
  const current: PersistentLibraryState = {
    mode: "persistent",
    storage: recording.storage,
    index: {
      version: 1,
      currentMapId: "map-1",
      maps: [entry("map-1", "マップ 1"), entry("map-2", "マップ 2")],
      legacyCleanupPending: false,
    },
    session: {
      mapId: "map-1",
      sessionNumber: 1,
      storage: recording.storage,
      readBody: () => ({ ok: true, value: null }),
      writeBody: () => ({ status: "saved" }),
      registerFlush: () => () => {},
      registerBackupSnapshot: () => () => {},
      readBackupSnapshot: () => null,
    },
    startupNotice: null,
    trash: { status: "ok", entries: [] },
    libraryMeta: META,
    libraryMetaStatus: options.status ?? "ready",
  };
  return { ...recording, current };
}

type Run = (current: PersistentLibraryState) => LibraryMetaActionOutcome;

// 書き込みまで進む入力と、その成功の通知・保存される内容
const SUCCESS_CASES: readonly [string, Run, string, MapLibraryMetaV1, { folderId?: string }][] = [
  [
    "runArchiveMap",
    (current) => runArchiveMap(current, "map-1", NOW),
    "「マップ 1」をアーカイブしました。",
    { ...META, mapMeta: { ...META.mapMeta, "map-1": { folderId: "f-1", archivedAt: NOW } } },
    {},
  ],
  [
    "runUnarchiveMap",
    (current) => runUnarchiveMap(current, "map-2"),
    "「マップ 2」のアーカイブを解除しました。",
    { ...META, mapMeta: { "map-1": { folderId: "f-1" } } },
    {},
  ],
  [
    "runToggleFavorite",
    (current) => runToggleFavorite(current, "map-1"),
    "「マップ 1」をお気に入りに追加しました。",
    { ...META, mapMeta: { ...META.mapMeta, "map-1": { favorite: true, folderId: "f-1" } } },
    {},
  ],
  [
    "runAssignFolder",
    (current) => runAssignFolder(current, "map-2", "f-1"),
    "「マップ 2」をフォルダー「仕事」に移動しました。",
    { ...META, mapMeta: { ...META.mapMeta, "map-2": { folderId: "f-1", archivedAt: SEED_TIMESTAMP } } },
    {},
  ],
  [
    "runCreateFolder",
    (current) => runCreateFolder(current, " 個人 ", NOW, () => "f-2"),
    "フォルダー「個人」を作成しました。",
    { ...META, folders: [FOLDER, { id: "f-2", name: "個人", createdAt: NOW, updatedAt: NOW }] },
    { folderId: "f-2" },
  ],
  [
    "runRenameFolder",
    (current) => runRenameFolder(current, "f-1", "業務", NOW),
    "フォルダー名を「業務」に変更しました。",
    { ...META, folders: [{ ...FOLDER, name: "業務", updatedAt: NOW }] },
    {},
  ],
  [
    "runDeleteFolder",
    (current) => runDeleteFolder(current, "f-1"),
    "フォルダー「仕事」を削除しました。",
    { ...META, folders: [], mapMeta: { "map-2": { archivedAt: SEED_TIMESTAMP } } },
    {},
  ],
];

const MISSING_MAP_CASES: readonly [string, Run][] = [
  ["runArchiveMap", (current) => runArchiveMap(current, "missing", NOW)],
  ["runUnarchiveMap", (current) => runUnarchiveMap(current, "missing")],
  ["runToggleFavorite", (current) => runToggleFavorite(current, "missing")],
  // フォルダーも無い入力にして、マップを先に確かめることも見る
  ["runAssignFolder", (current) => runAssignFolder(current, "missing", "missing-folder")],
];

const FOLDER_MISSING_MESSAGE = "指定されたフォルダーが見つかりません。";

describe("mapLibraryMetaActions の 7 つの操作", () => {
  it.each(SUCCESS_CASES)("%s は最新のメタデータを 1 回だけ書き、次の状態と通知を返す", (_name, run, message, nextMeta, extra) => {
    const { current, operations, entries } = createLibrary();

    expect(run(current)).toEqual({
      nextState: { libraryMeta: nextMeta, libraryMetaStatus: "ready" },
      result: {
        ok: true,
        remounted: false,
        notice: { kind: "status", message },
        saveRetryNotice: null,
        ...extra,
      },
    });
    expect(operations.map(({ type, key }) => [type, key])).toEqual([["setItem", MAP_LIBRARY_META_STORAGE_KEY]]);
    expect(storedLibraryMeta(entries())).toEqual(nextMeta);
  });

  it.each(SUCCESS_CASES)("%s は書き込めなければ、理由の通知だけを返し次の状態を返さない", (_name, run) => {
    const quota = createLibrary({ writeError: "QuotaExceededError" });
    expect(run(quota.current)).toEqual({
      result: {
        ok: false,
        notice: {
          kind: "error",
          message: "保存領域の空きが足りず、お気に入り・フォルダー・アーカイブ情報を保存できませんでした。不要なデータを減らして再試行してください。",
        },
      },
    });
    expect(quota.operations).toHaveLength(1);
    expect(storedLibraryMeta(quota.entries())).toEqual(META);

    const blocked = createLibrary({ writeError: "SecurityError" });
    expect(run(blocked.current)).toEqual({
      result: {
        ok: false,
        notice: {
          kind: "error",
          message: "お気に入り・フォルダー・アーカイブ情報を保存できませんでした。再試行してください。",
        },
      },
    });
  });

  it.each(MISSING_MAP_CASES)("%s は対象のマップが無ければ、書き込まずに失敗を返す", (_name, run) => {
    const { current, operations } = createLibrary();

    expect(run(current)).toEqual({
      result: { ok: false, notice: { kind: "error", message: "対象のマップが見つかりませんでした。" } },
    });
    expect(operations).toEqual([]);
  });

  it.each([...SUCCESS_CASES.map(([name, run]) => [name, run] as const), ...MISSING_MAP_CASES])(
    "%s は対象を探す前に、メタデータを使えるかを確かめる（L-669）",
    (_name, run) => {
      const blocked = createLibrary({ status: "corrupt" });
      const corruptMessage = "お気に入り・フォルダー・アーカイブ情報が破損しているため操作できません。メタデータを初期化してから再試行してください。";
      expect(run(blocked.current)).toEqual({
        result: { ok: false, notice: { kind: "error", message: corruptMessage } },
      });

      const latestCorrupt = createLibrary({ rawMeta: "{broken" });
      expect(run(latestCorrupt.current)).toEqual({
        nextState: { libraryMeta: META, libraryMetaStatus: "corrupt" },
        result: { ok: false, notice: { kind: "error", message: corruptMessage } },
      });

      const unreadable = createLibrary({ failGetItem: true });
      expect(run(unreadable.current)).toEqual({
        nextState: { libraryMeta: META, libraryMetaStatus: "unavailable" },
        result: {
          ok: false,
          notice: { kind: "error", message: "お気に入り・フォルダー・アーカイブ情報を読み込めなかったため操作できません。" },
        },
      });
      expect([...blocked.operations, ...latestCorrupt.operations, ...unreadable.operations]).toEqual([]);
    },
  );

  it.each<[string, Run]>([
    ["runArchiveMap", (current) => runArchiveMap(current, "map-2", NOW)],
    ["runUnarchiveMap", (current) => runUnarchiveMap(current, "map-1")],
    ["runAssignFolder", (current) => runAssignFolder(current, "map-1", "f-1")],
    ["runAssignFolder（未分類のまま）", (current) => runAssignFolder(current, "map-2", null)],
    ["runRenameFolder", (current) => runRenameFolder(current, "f-1", " 仕事 ", NOW)],
  ])("%s は変わらなければ、書き込まずに成功を返す", (_name, run) => {
    const { current, operations } = createLibrary({ writeError: "QuotaExceededError" });

    expect(run(current)).toEqual({
      result: { ok: true, remounted: false, notice: null, saveRetryNotice: null },
    });
    expect(operations).toEqual([]);
  });

  it.each<[string, string, Run]>([
    ["runAssignFolder", FOLDER_MISSING_MESSAGE, (current) => runAssignFolder(current, "map-1", "missing")],
    ["runRenameFolder", FOLDER_MISSING_MESSAGE, (current) => runRenameFolder(current, "missing", "業務", NOW)],
    ["runDeleteFolder", FOLDER_MISSING_MESSAGE, (current) => runDeleteFolder(current, "missing")],
    [
      "runCreateFolder",
      "新しいフォルダー ID を確保できませんでした。再試行してください。",
      (current) => runCreateFolder(current, "個人", NOW, () => "f-1"),
    ],
  ])("%s は内容が不正なら、書き込まずに「%s」を返す", (_name, message, run) => {
    const { current, operations } = createLibrary();

    expect(run(current)).toEqual({ result: { ok: false, notice: { kind: "error", message } } });
    expect(operations).toEqual([]);
  });

  it("お気に入りから外したときと、未分類へ戻したときの通知を返す", () => {
    const { current } = createLibrary({
      meta: { ...META, mapMeta: { "map-1": { favorite: true, folderId: "f-1" } } },
    });

    expect(runToggleFavorite(current, "map-1").result.notice?.message).toBe("「マップ 1」をお気に入りから外しました。");
    expect(runAssignFolder(current, "map-1", null).result.notice?.message).toBe("「マップ 1」を未分類に変更しました。");
  });
});
