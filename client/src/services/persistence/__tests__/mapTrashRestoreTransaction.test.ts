import { encodeMapIndex, type MapIndexV1 } from "@/domain/mapLibrary/mapIndex";
import { encodeMapTrashIndex, type MapTrashEntry } from "@/domain/mapLibrary/mapTrash";
import {
  trashCorruptNotice,
  trashEntryNotFoundNotice,
  trashRestoreBodyCorruptNotice,
  trashRestoreBodyMissingNotice,
  trashRestoreBodyReadFailedNotice,
  trashRestoredBookmarkMigrationFailedNotice,
  trashRestoredCleanupFailedNotice,
  trashRestoredNotice,
  trashRestoreIndexChangedNotice,
  trashRestoreRollbackFailedNotice,
  trashRestoreWriteFailedNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import { BRANCH_MOVE_JOURNAL_KEY } from "@/services/persistence/branchMoveJournal";
import { LIBRARY_RESTORE_JOURNAL_KEY } from "@/services/persistence/libraryRestoreJournal";
import {
  MAP_INDEX_STORAGE_KEY,
  mapBodyKey,
  type MapLibraryStorage,
} from "@/services/persistence/mapLibraryStorage";
import {
  MAP_TRASH_INDEX_KEY,
  mapTrashBodyKey,
} from "@/services/persistence/mapTrashStorage";
import { restoreMapFromTrash } from "@/services/persistence/mapTrashRestoreTransaction";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import {
  EMPTY_V3,
  entry,
  idSequence,
  NOW,
  singleMapIndex,
  TRASH_BOOKMARKS_RAW,
  trashBookmarkKey,
  trashEntry,
} from "@/testing/mapTrashFixtures";

describe("mapTrashRestoreTransaction", () => {
  describe("restoreMapFromTrash", () => {
    it("元 ID が未使用なら同 ID で復元し、最後のゴミ箱項目ならゴミ箱インデックスを削除する", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "old-1", originalMapId: "old-1", name: "復旧" });
      const { storage, entries } = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("old-1")]: EMPTY_V3,
        },
      });

      const result = restoreMapFromTrash({
        storage,
        index,
        trashId: "old-1",
        now: NOW,
        generateId: idSequence(["unused"]),
      });

      expect(result).toEqual({
        ok: true,
        nextIndex: {
          ...index,
          maps: [
            ...index.maps,
            {
              id: "old-1",
              name: "復旧",
              createdAt: item.createdAt,
              updatedAt: item.updatedAt,
            },
          ],
        },
        nextTrash: { status: "ok", entries: [] },
        notice: trashRestoredNotice("復旧"),
      });
      expect(entries()[mapBodyKey("old-1")]).toBe(EMPTY_V3);
      expect(entries()[mapTrashBodyKey("old-1")]).toBeUndefined();
      expect(entries()[MAP_TRASH_INDEX_KEY]).toBeUndefined();
    });

    it("hasBody: false の項目は本体を書かずにインデックスへ復元する", () => {
      const index = singleMapIndex();
      const item = trashEntry({
        id: "empty-1",
        originalMapId: "empty-1",
        name: "空マップ",
        hasBody: false,
      });
      const { storage, entries } = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
        },
      });

      const result = restoreMapFromTrash({
        storage,
        index,
        trashId: "empty-1",
        now: NOW,
        generateId: idSequence(["unused"]),
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.nextIndex.maps.map((m) => m.id)).toEqual(["only", "empty-1"]);
        expect(result.notice).toEqual(trashRestoredNotice("空マップ"));
      }
      expect(entries()[mapBodyKey("empty-1")]).toBeUndefined();
    });

    it("元 ID がアクティブ一覧または孤立本体と衝突する場合は新しい ID を採番して復元する", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "t-1", originalMapId: "only", name: "衝突" });
      const { storage, entries } = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [mapBodyKey("orphan-id")]: EMPTY_V3,
        },
      });

      const result = restoreMapFromTrash({
        storage,
        index,
        trashId: "t-1",
        now: NOW,
        generateId: idSequence(["orphan-id", "fresh-id"]),
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.nextIndex.maps.map((m) => m.id)).toEqual(["only", "fresh-id"]);
      }
      expect(entries()[mapBodyKey("fresh-id")]).toBe(EMPTY_V3);
    });

    it("進行中ジャーナル・不在・破損・本体読取失敗/欠損/破損・readMatchingIndexRaw 不一致・ID採番不能を拒否する", () => {
      const index = singleMapIndex();
      const missingBody = trashEntry({ id: "missing" });
      const corruptBody = trashEntry({ id: "corrupt" });
      const validItem = trashEntry({ id: "valid", originalMapId: "valid" });
      const conflictItem = trashEntry({ id: "conflict", originalMapId: "only" });

      const withJournal = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [validItem] }),
          [LIBRARY_RESTORE_JOURNAL_KEY]: "{}",
        },
      });
      expect(
        restoreMapFromTrash({
          storage: withJournal.storage,
          index,
          trashId: "valid",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toEqual({ ok: false, notice: trashRestoreWriteFailedNotice() });

      const base = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({
            version: 1,
            items: [missingBody, corruptBody, validItem, conflictItem],
          }),
          [mapTrashBodyKey("corrupt")]: "{invalid",
          [mapTrashBodyKey("valid")]: EMPTY_V3,
          [mapTrashBodyKey("conflict")]: EMPTY_V3,
        },
      });

      expect(
        restoreMapFromTrash({
          storage: base.storage,
          index,
          trashId: "unknown",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashEntryNotFoundNotice() });

      expect(
        restoreMapFromTrash({
          storage: base.storage,
          index,
          trashId: "missing",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreBodyMissingNotice() });

      expect(
        restoreMapFromTrash({
          storage: base.storage,
          index,
          trashId: "corrupt",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreBodyCorruptNotice() });

      expect(
        restoreMapFromTrash({
          storage: base.storage,
          index,
          trashId: "conflict",
          now: NOW,
          generateId: () => "only",
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreWriteFailedNotice() });

      const readFailStorage: MapLibraryStorage = {
        get length() {
          return base.storage.length;
        },
        key: (i) => base.storage.key(i),
        getItem: (key) => {
          if (key === mapTrashBodyKey("valid")) throw new DOMException("fail", "SecurityError");
          return base.storage.getItem(key);
        },
        setItem: (k, v) => base.storage.setItem(k, v),
        removeItem: (k) => base.storage.removeItem(k),
      };
      expect(
        restoreMapFromTrash({
          storage: readFailStorage,
          index,
          trashId: "valid",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreBodyReadFailedNotice() });

      const staleIndex: MapIndexV1 = {
        ...index,
        maps: [entry("only", "別タブ変更")],
      };
      base.storage.setItem(MAP_INDEX_STORAGE_KEY, encodeMapIndex(staleIndex));
      expect(
        restoreMapFromTrash({
          storage: base.storage,
          index,
          trashId: "valid",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreIndexChangedNotice() });

      base.storage.setItem(MAP_TRASH_INDEX_KEY, "{broken");
      expect(
        restoreMapFromTrash({
          storage: base.storage,
          index,
          trashId: "valid",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toEqual({
        ok: false,
        notice: trashCorruptNotice(),
        nextTrash: { status: "corrupt" },
      });
    });

    it("本体書込失敗や一覧書込失敗時は安全に失敗・ロールバックし、ロールバックも失敗したら専用エラーを返す", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "t-1", originalMapId: "t-1" });

      const bodyWriteFail = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failSetItem: (key) => key === mapBodyKey("t-1"),
      });
      expect(
        restoreMapFromTrash({
          storage: bodyWriteFail.storage,
          index,
          trashId: "t-1",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreWriteFailedNotice() });

      const s1 = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
      });

      expect(
        restoreMapFromTrash({
          storage: s1.storage,
          index,
          trashId: "t-1",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreWriteFailedNotice() });
      expect(s1.entries()[mapBodyKey("t-1")]).toBeUndefined();

      const s2 = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
        failRemoveItem: (key) => key === mapBodyKey("t-1"),
      });

      expect(
        restoreMapFromTrash({
          storage: s2.storage,
          index,
          trashId: "t-1",
          now: NOW,
          generateId: idSequence([]),
        }),
      ).toMatchObject({ ok: false, notice: trashRestoreRollbackFailedNotice() });
    });

    it("ゴミ箱後始末だけ失敗した場合は復元済みとして warning を返す", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "t-1", originalMapId: "t-1", name: "復旧" });
      const { storage, entries } = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failRemoveItem: (key) => key === mapTrashBodyKey("t-1"),
      });

      const result = restoreMapFromTrash({
        storage,
        index,
        trashId: "t-1",
        now: NOW,
        generateId: idSequence([]),
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.notice).toEqual(trashRestoredCleanupFailedNotice("復旧"));
        expect(result.nextIndex.maps.map((m) => m.id)).toEqual(["only", "t-1"]);
      }
      expect(entries()[mapBodyKey("t-1")]).toBe(EMPTY_V3);
    });

    it("枝の移動のジャーナルが残る間は、何も書かずに拒否する", () => {
      const index = singleMapIndex();
      const { storage, operations } = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [trashEntry({ id: "t-1" })] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
          [BRANCH_MOVE_JOURNAL_KEY]: "{}",
        },
      });

      expect(
        restoreMapFromTrash({ storage, index, trashId: "t-1", now: NOW, generateId: idSequence([]) }),
      ).toEqual({ ok: false, notice: trashRestoreWriteFailedNotice() });
      expect(operations).toEqual([]);
    });

    it("ゴミ箱の一覧の後始末だけ失敗した場合は、残った一覧を読み直して warning を返す", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "t-1", name: "復旧" });
      const { storage, entries } = createRecordingStorage({
        initial: {
          [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
          [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
          [mapTrashBodyKey("t-1")]: EMPTY_V3,
        },
        failRemoveItem: (key) => key === MAP_TRASH_INDEX_KEY,
      });

      expect(
        restoreMapFromTrash({ storage, index, trashId: "t-1", now: NOW, generateId: idSequence([]) }),
      ).toMatchObject({
        ok: true,
        notice: trashRestoredCleanupFailedNotice("復旧"),
        nextTrash: { status: "ok", entries: [item] },
      });
      expect(entries()[mapBodyKey("t-1")]).toBe(EMPTY_V3);
      expect(entries()[mapTrashBodyKey("t-1")]).toBeUndefined();
    });

    it("本体 → 一覧 → ゴミ箱の一覧 → ゴミ箱の本体の順に書く", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "t-1" });
      const other = trashEntry({ id: "t-2" });
      const writesWith = (items: MapTrashEntry[]) => {
        const { storage, operations } = createRecordingStorage({
          initial: {
            [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
            [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items }),
            [mapTrashBodyKey("t-1")]: EMPTY_V3,
          },
        });
        const result = restoreMapFromTrash({ storage, index, trashId: "t-1", now: NOW, generateId: idSequence([]) });
        expect(result.ok).toBe(true);
        return operations.map((op) => [op.type, op.key]);
      };

      expect(writesWith([item])).toEqual([
        ["setItem", mapBodyKey("t-1")],
        ["setItem", MAP_INDEX_STORAGE_KEY],
        ["removeItem", MAP_TRASH_INDEX_KEY],
        ["removeItem", mapTrashBodyKey("t-1")],
      ]);
      expect(writesWith([item, other])).toEqual([
        ["setItem", mapBodyKey("t-1")],
        ["setItem", MAP_INDEX_STORAGE_KEY],
        ["setItem", MAP_TRASH_INDEX_KEY],
        ["removeItem", mapTrashBodyKey("t-1")],
      ]);
    });

    describe("失敗のときは、期限切れを清掃した後のゴミ箱を nextTrash で返す", () => {
      const index = singleMapIndex();
      const item = trashEntry({ id: "t-1" });
      const expired = trashEntry({ id: "expired", hasBody: false, expiresAt: "2026-11-12T00:00:00.000Z" });

      function restoreWith(
        initial: Record<string, string>,
        options: Parameters<typeof createRecordingStorage>[0] = {},
        target: MapTrashEntry = item,
      ) {
        const { storage } = createRecordingStorage({
          initial: {
            [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
            [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [target, expired] }),
            ...initial,
          },
          ...options,
        });
        return () => restoreMapFromTrash({ storage, index, trashId: "t-1", now: NOW, generateId: () => "only" });
      }

      const body = { [mapTrashBodyKey("t-1")]: EMPTY_V3 };
      const conflicting = trashEntry({ id: "t-1", originalMapId: "only" });

      it.each([
        ["本体の欠損", restoreWith({}), trashRestoreBodyMissingNotice(), item],
        ["本体の破損", restoreWith({ [mapTrashBodyKey("t-1")]: "{invalid" }), trashRestoreBodyCorruptNotice(), item],
        ["一覧の不一致", restoreWith({
          ...body, [MAP_INDEX_STORAGE_KEY]: encodeMapIndex({ ...index, legacyCleanupPending: true }),
        }), trashRestoreIndexChangedNotice(), item],
        ["ID の採番不能", restoreWith(body, {}, conflicting), trashRestoreWriteFailedNotice(), conflicting],
        ["本体の書き込みの失敗", restoreWith(body, {
          failSetItem: (key) => key === mapBodyKey("t-1"),
        }), trashRestoreWriteFailedNotice(), item],
        ["一覧の書き込みの失敗", restoreWith(body, {
          failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
        }), trashRestoreWriteFailedNotice(), item],
        ["巻き戻しの失敗", restoreWith(body, {
          failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
          failRemoveItem: (key) => key === mapBodyKey("t-1"),
        }), trashRestoreRollbackFailedNotice(), item],
      ])("%s", (_label, restore, notice, remaining) => {
        expect(restore()).toEqual({
          ok: false,
          notice,
          nextTrash: { status: "ok", entries: [remaining] },
        });
      });

      it("本体の読み取りの例外", () => {
        const { storage } = createRecordingStorage({
          initial: {
            [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
            [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item, expired] }),
          },
        });
        const get = storage.getItem;
        storage.getItem = (key) => {
          if (key === mapTrashBodyKey("t-1")) throw new DOMException("fail", "SecurityError");
          return get(key);
        };

        expect(
          restoreMapFromTrash({ storage, index, trashId: "t-1", now: NOW, generateId: idSequence([]) }),
        ).toEqual({
          ok: false,
          notice: trashRestoreBodyReadFailedNotice(),
          nextTrash: { status: "ok", entries: [item] },
        });
      });
    });
  });
});

describe("ゴミ箱と表示ブックマーク", () => {
  const occupiedRaw = TRASH_BOOKMARKS_RAW.replace("遠景", "別のマップの表示");

  it.each(["same", "different", "occupied", "write-failure"])("復元時に帰属を維持する (%s)", (mode) => {
    const originalId = mode === "same" ? "original" : "only";
    const item = trashEntry({ id: "deleted", originalMapId: originalId, hasBody: false });
    const index = singleMapIndex();
    index.maps[0].createdAt = "2026-01-01T00:00:00.000Z";
    const source = trashBookmarkKey(originalId);
    const target = trashBookmarkKey("restored");
    const { storage } = createRecordingStorage({
      initial: {
        [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
        [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
        [source]: TRASH_BOOKMARKS_RAW,
        ...(mode === "occupied" ? { [target]: occupiedRaw } : {}),
      },
      failSetItem: (key) => mode === "write-failure" && key === target,
    });
    const result = restoreMapFromTrash({
      storage, index, trashId: item.id, now: NOW, generateId: idSequence(["restored", "next-candidate"]),
    });
    expect(result.ok).toBe(true);
    expect(storage.getItem(source)).toBe(mode === "different" || mode === "occupied" ? null : TRASH_BOOKMARKS_RAW);
    expect(storage.getItem(target)).toBe(mode === "different" ? TRASH_BOOKMARKS_RAW : mode === "occupied" ? occupiedRaw : null);
    expect(result.notice.kind).toBe(mode === "write-failure" ? "warning" : "status");
    if (mode === "occupied" && result.ok) {
      expect(result.nextIndex.maps.map(({ id }) => id)).toEqual(["only", "next-candidate"]);
      expect(storage.getItem(trashBookmarkKey("next-candidate"))).toBe(TRASH_BOOKMARKS_RAW);
    }
  });

  it("同じ ID・作成日時のマップが一覧にあれば、そのマップのブックマークを移さず warning を返す", () => {
    const index = singleMapIndex();
    const item = trashEntry({ id: "deleted", originalMapId: "only", hasBody: false });
    expect(index.maps[0].createdAt).toBe(item.createdAt);
    const { storage, operations } = createRecordingStorage({
      initial: {
        [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(index),
        [MAP_TRASH_INDEX_KEY]: encodeMapTrashIndex({ version: 1, items: [item] }),
        [trashBookmarkKey("only")]: TRASH_BOOKMARKS_RAW,
      },
    });

    const result = restoreMapFromTrash({
      storage, index, trashId: item.id, now: NOW, generateId: idSequence(["restored"]),
    });

    expect(result).toMatchObject({ ok: true, notice: trashRestoredBookmarkMigrationFailedNotice(item.name) });
    expect(storage.getItem(trashBookmarkKey("only"))).toBe(TRASH_BOOKMARKS_RAW);
    expect(operations.map(({ key }) => key)).toEqual([MAP_INDEX_STORAGE_KEY, MAP_TRASH_INDEX_KEY]);
  });
});
