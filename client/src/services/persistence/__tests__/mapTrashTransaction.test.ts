import { encodeMapIndex } from "@/domain/mapLibrary/mapIndex";
import { encodeMapTrashIndex } from "@/domain/mapLibrary/mapTrash";
import {
  trashCorruptClearedNotice,
  trashCorruptClearFailedNotice,
  trashCorruptNotice,
  trashEmptiedNotice,
  trashEmptyFailedNotice,
  trashEmptyPartialWarningNotice,
  trashEntryNotFoundNotice,
  trashEntryPermanentlyDeletedBodyWarningNotice,
  trashEntryPermanentlyDeletedNotice,
  trashPermanentDeleteFailedNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import { BRANCH_MOVE_JOURNAL_KEY } from "@/services/persistence/branchMoveJournal";
import { LIBRARY_RESTORE_JOURNAL_KEY } from "@/services/persistence/libraryRestoreJournal";
import {
  MAP_INDEX_STORAGE_KEY,
  type MapLibraryStorage,
} from "@/services/persistence/mapLibraryStorage";
import {
  MAP_TRASH_INDEX_KEY,
  mapTrashBodyKey,
} from "@/services/persistence/mapTrashStorage";
import {
  emptyTrashStorage,
  permanentlyDeleteTrashEntry,
  refreshTrashState,
} from "@/services/persistence/mapTrashTransaction";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import {
  EMPTY_V3,
  NOW,
  singleMapIndex,
  TRASH_BOOKMARKS_RAW,
  trashBookmarkKey,
  trashEntry,
} from "@/testing/mapTrashFixtures";

describe("mapTrashTransaction", () => {
  describe("permanentlyDeleteTrashEntry", () => {
    it("インデックス更新 → 本体削除の順で削除し、本体削除失敗時は warning を返す", () => {
      const item1 = trashEntry({ id: "t-1", name: "対象1" });
      const item2 = trashEntry({ id: "t-2", name: "対象2" });
      const s1 = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item1] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
      });
      const r1 = permanentlyDeleteTrashEntry({ storage: s1.storage, trashId: "t-1", now: NOW });
      expect(r1).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEntryPermanentlyDeletedNotice("対象1"),
      });
      expect(s1.operations.map((op) => [op.type, op.key])).toEqual([
        ["removeItem", MAP_TRASH_INDEX_KEY],
        ["removeItem", mapTrashBodyKey("t-1")],
      ]);

      const s2 = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item1, item2] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [mapTrashBodyKey("t-2")]: EMPTY_V3,
        },
        failRemoveItem: (key) => key === mapTrashBodyKey("t-1"),
      });
      const r2 = permanentlyDeleteTrashEntry({ storage: s2.storage, trashId: "t-1", now: NOW });
      expect(r2).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [item2] },
        notice: trashEntryPermanentlyDeletedBodyWarningNotice("対象1"),
      });

      const noBody = trashEntry({ id: "t-nobody", name: "本体なし", hasBody: false });
      const s3 = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [noBody] }),
        },
      });
      const r3 = permanentlyDeleteTrashEntry({ storage: s3.storage, trashId: "t-nobody", now: NOW });
      expect(r3).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEntryPermanentlyDeletedNotice("本体なし"),
      });
      expect(s3.operations.map((op) => [op.type, op.key])).toEqual([
        ["removeItem", MAP_TRASH_INDEX_KEY],
      ]);
    });

    it("インデックス更新失敗・不在・破損・進行中ジャーナル時は安全に失敗する", () => {
      const item = trashEntry({ id: "t-1" });
      const item2 = trashEntry({ id: "t-2" });
      const failIndex = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item, item2] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failSetItem: (key) => key === MAP_TRASH_INDEX_KEY,
      });
      expect(
        permanentlyDeleteTrashEntry({ storage: failIndex.storage, trashId: "t-1", now: NOW }),
      ).toMatchObject({ ok: false, notice: trashPermanentDeleteFailedNotice() });
      expect(failIndex.entries()[mapTrashBodyKey("t-1")]).toBe(EMPTY_V3);

      expect(
        permanentlyDeleteTrashEntry({
          storage: failIndex.storage,
          trashId: "missing",
          now: NOW,
        }),
      ).toMatchObject({ ok: false, notice: trashEntryNotFoundNotice() });

      const corrupt = createRecordingStorage({
        initial: { [MAP_TRASH_INDEX_KEY]: "{broken" },
      });
      expect(
        permanentlyDeleteTrashEntry({ storage: corrupt.storage, trashId: "t-1", now: NOW }),
      ).toEqual({
        ok: false,
        notice: trashCorruptNotice(),
        nextTrash: { status: "corrupt" },
      });

      const withJournal = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [LIBRARY_RESTORE_JOURNAL_KEY]: "{}",
        },
      });
      expect(
        permanentlyDeleteTrashEntry({ storage: withJournal.storage, trashId: "t-1", now: NOW }),
      ).toEqual({ ok: false, notice: trashPermanentDeleteFailedNotice() });
    });
  });

  describe("emptyTrashStorage", () => {
    it("通常時は登録済み本体・孤立本体・インデックスをすべて削除する", () => {
      const item = trashEntry({ id: "t-1", hasBody: true });
      const itemNoBody = trashEntry({ id: "t-2", hasBody: false });
      const { storage, entries } = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item, itemNoBody] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [mapTrashBodyKey("orphan")]: EMPTY_V3,
        },
      });

      const result = emptyTrashStorage(storage, "ok");

      expect(result).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEmptiedNotice(),
      });
      expect(entries()).toEqual({});

      const alreadyEmpty = createRecordingStorage();
      expect(emptyTrashStorage(alreadyEmpty.storage, "ok")).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEmptiedNotice(),
      });
    });

    it("進行中ジャーナル時は書き込まずに失敗を返す", () => {
      const sJournal = createRecordingStorage({
        initial: { [BRANCH_MOVE_JOURNAL_KEY]: "{}" },
      });
      expect(emptyTrashStorage(sJournal.storage, "ok")).toEqual({
        ok: false,
        notice: trashEmptyFailedNotice(),
      });
    });

    it("登録本体の削除失敗や孤立本体の削除失敗時は残余状態を正確に返す", () => {
      const item1 = trashEntry({ id: "t-1", hasBody: true });
      const item2 = trashEntry({ id: "t-2", hasBody: true });
      const partialFail = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item1, item2] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [mapTrashBodyKey("t-2")]: EMPTY_V3,
        },
        failRemoveItem: (key) => key === mapTrashBodyKey("t-2"),
      });
      expect(emptyTrashStorage(partialFail.storage, "ok")).toEqual({
        ok: false,
        nextTrash: { status: "ok", entries: [item2] },
        notice: trashEmptyPartialWarningNotice(),
      });

      const allBodyFail = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item1] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failRemoveItem: (key) => key === mapTrashBodyKey("t-1"),
      });
      expect(emptyTrashStorage(allBodyFail.storage, "ok")).toEqual({
        ok: false,
        nextTrash: { status: "ok", entries: [item1] },
        notice: trashEmptyFailedNotice(),
      });

      const orphanFail = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item1] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [mapTrashBodyKey("orphan")]: EMPTY_V3,
        },
        failRemoveItem: (key) => key === mapTrashBodyKey("orphan"),
      });
      expect(emptyTrashStorage(orphanFail.storage, "ok")).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEmptyPartialWarningNotice(),
      });
    });

    it("collectTrashBodyKeys が例外で null を返した場合は孤立本体削除の完了と誤認せず安全に失敗する", () => {
      const baseEmpty = createRecordingStorage({
        initial: {
          [mapTrashBodyKey("orphan")]: EMPTY_V3,
        },
      });
      const failingKeyEmpty: MapLibraryStorage = {
        get length() {
          return baseEmpty.storage.length;
        },
        key() {
          throw new DOMException("blocked", "SecurityError");
        },
        getItem: (k) => baseEmpty.storage.getItem(k),
        setItem: (k, v) => baseEmpty.storage.setItem(k, v),
        removeItem: (k) => baseEmpty.storage.removeItem(k),
      };
      expect(emptyTrashStorage(failingKeyEmpty, "ok")).toEqual({
        ok: false,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEmptyFailedNotice(),
      });

      const item = trashEntry({ id: "t-1", hasBody: true });
      const baseWithItem = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [mapTrashBodyKey("orphan")]: EMPTY_V3,
        },
      });
      const failingKeyWithItem: MapLibraryStorage = {
        get length() {
          return baseWithItem.storage.length;
        },
        key() {
          throw new DOMException("blocked", "SecurityError");
        },
        getItem: (k) => baseWithItem.storage.getItem(k),
        setItem: (k, v) => baseWithItem.storage.setItem(k, v),
        removeItem: (k) => baseWithItem.storage.removeItem(k),
      };
      expect(emptyTrashStorage(failingKeyWithItem, "ok")).toEqual({
        ok: false,
        nextTrash: { status: "ok", entries: [] },
        notice: trashEmptyPartialWarningNotice(),
      });
    });

    it("破損初期化は corrupt 状態の時だけ強制削除し、ok から破損に変わっていた場合は初期化せず corrupt 通知を返す", () => {
      const sCorrupt = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: "{broken",
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
      });
      expect(emptyTrashStorage(sCorrupt.storage, "ok")).toEqual({
        ok: false,
        nextTrash: { status: "corrupt" },
        notice: trashCorruptNotice(),
      });
      expect(sCorrupt.entries()[MAP_TRASH_INDEX_KEY]).toBe("{broken");

      expect(emptyTrashStorage(sCorrupt.storage, "corrupt")).toEqual({
        ok: true,
        nextTrash: { status: "ok", entries: [] },
        notice: trashCorruptClearedNotice(),
      });
      expect(sCorrupt.entries()).toEqual({});

      const sFailClear = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: "{broken",
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failRemoveItem: () => true,
      });
      expect(emptyTrashStorage(sFailClear.storage, "corrupt")).toEqual({
        ok: false,
        nextTrash: { status: "corrupt" },
        notice: trashCorruptClearFailedNotice(),
      });
    });
  });

  describe("refreshTrashState", () => {
    it("通常時は期限切れを清掃して返し、進行中ジャーナル時は書き込まずに現在状態だけを返す", () => {
      const valid = trashEntry({
        id: "t-valid",
        deletedAt: "2026-11-12T00:00:00.000Z",
        expiresAt: "2026-12-01T00:00:00.000Z",
      });
      const expired = trashEntry({
        id: "t-expired",
        deletedAt: "2026-11-01T00:00:00.000Z",
        expiresAt: "2026-11-01T00:00:00.000Z",
      });
      const sJournal = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [valid, expired] }),
          [BRANCH_MOVE_JOURNAL_KEY]: "{}",
        },
      });
      expect(refreshTrashState(sJournal.storage, NOW)).toEqual({
        status: "ok",
        entries: [valid, expired],
      });
      expect(sJournal.operations).toEqual([]);

      const sNormal = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [valid, expired] }),
        },
      });
      expect(refreshTrashState(sNormal.storage, NOW)).toEqual({
        status: "ok",
        entries: [valid],
      });

      const sCorrupt = createRecordingStorage({
        initial: { [MAP_TRASH_INDEX_KEY]: "{broken" },
      });
      expect(refreshTrashState(sCorrupt.storage, NOW)).toEqual({ status: "corrupt" });
    });
  });
});

describe("ゴミ箱と表示ブックマーク", () => {
  it.each(["individual", "empty", "expired", "expired-index-failure", "corrupt"])(
    "削除が確定した既知のブックマークだけ片付ける (%s)", (mode) => {
      const item = trashEntry({ id: "deleted", hasBody: false, expiresAt: "2026-11-12T00:00:00.000Z" });
      const key = trashBookmarkKey(item.originalMapId);
      const unrelated = trashBookmarkKey("unrelated");
      const { storage } = createRecordingStorage({
        initial: {
          [MAP_TRASH_INDEX_KEY]: mode === "corrupt" ? "broken" : encodeMapTrashIndex({ version: 1, items: [item] }),
          [key]: TRASH_BOOKMARKS_RAW,
          [unrelated]: TRASH_BOOKMARKS_RAW,
        },
        failRemoveItem: (candidate) => mode === "expired-index-failure" && candidate === MAP_TRASH_INDEX_KEY,
      });
      if (mode === "individual") {
        expect(permanentlyDeleteTrashEntry({ storage, trashId: item.id, now: new Date("2026-11-11") }).ok).toBe(true);
      } else if (mode === "empty" || mode === "corrupt") {
        expect(emptyTrashStorage(storage, mode === "corrupt" ? "corrupt" : "ok").ok).toBe(true);
      } else {
        refreshTrashState(storage, NOW);
      }
      expect(storage.getItem(key)).toBe(mode === "expired-index-failure" || mode === "corrupt" ? TRASH_BOOKMARKS_RAW : null);
      expect(storage.getItem(unrelated)).toBe(TRASH_BOOKMARKS_RAW);
    },
  );
});

it("期限切れの残存一覧を書けないときや、アクティブな同じマップがあるときはブックマークを保持する", () => {
  const item = trashEntry({ id: "expired", originalMapId: "only", hasBody: false, expiresAt: "2026-11-12T00:00:00.000Z" });
  const active = trashEntry({ id: "later", hasBody: false });
  const key = `draw-my-map:view-bookmarks:only:${item.createdAt}`;
  const initial = {
    [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item, active] }),
    [key]: "bookmark data",
  };
  const prevented = createRecordingStorage({ initial, failSetItem: (candidate) => candidate === MAP_TRASH_INDEX_KEY });
  const restored = createRecordingStorage({ initial: {
    ...initial, [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(singleMapIndex()),
  } });
  refreshTrashState(prevented.storage, NOW);
  refreshTrashState(restored.storage, NOW);
  expect(prevented.storage.getItem(MAP_TRASH_INDEX_KEY)).toBe(initial[MAP_TRASH_INDEX_KEY]);
  expect(restored.storage.getItem(MAP_TRASH_INDEX_KEY)).toBe(encodeMapTrashIndex({ version: 1, items: [active] }));
  expect(prevented.storage.getItem(key)).toBe("bookmark data");
  expect(restored.storage.getItem(key)).toBe("bookmark data");
});
