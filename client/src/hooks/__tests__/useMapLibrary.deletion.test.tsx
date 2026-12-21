import { act, renderHook } from "@testing-library/react";
import {
  AUTO_SAVE_FAILURE_MESSAGE,
  bodyRemovalFailedNotice,
  currentBodyRemovalFailedNotice,
  currentMapDeletedNotice,
  indexWriteFailedNotice,
  lastBodyRemovalFailedNotice,
  lastMapDeletedNotice,
  mapDeletedNotice,
  mapIdUnavailableNotice,
} from "@/domain/mapLibrary/mapLibraryMessages";
import {
  trashEmptyFailedNotice,
  trashPermanentDeleteFailedNotice,
  trashRestoreWriteFailedNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import { useMapLibrary, type MapLibraryDeps } from "@/hooks/useMapLibrary";
import { MAP_INDEX_STORAGE_KEY, mapBodyKey } from "@/services/persistence/mapLibraryStorage";
import { MAP_LIBRARY_META_STORAGE_KEY } from "@/services/persistence/mapLibraryMetaStorage";
import { MAP_TRASH_INDEX_KEY, mapTrashBodyKey } from "@/services/persistence/mapTrashStorage";
import { MAP_STORAGE_KEY } from "@/services/persistence/mapStorage";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import type { MapStorageSession } from "@/types/mapStorageSession";
import {
  EMPTY_V3,
  NOW,
  SEED_TIMESTAMP,
  LEGACY_JSON,
  twoMapsInitial,
  threeMapsInitial,
  singleMapInitial,
  idSequence,
  setup,
  readyView,
  storedIndex,
  storedTrashIndex,
} from "../testing/useMapLibrarySetup";

describe("useMapLibrary", () => {
  describe("削除", () => {
    describe("開いていない別のマップ", () => {
      it("ゴミ箱へ保存 → アクティブ一覧 → 旧本体の順に更新し、現在のマップは開いたまま", () => {
        const { result, operations, entries } = setup({ initial: threeMapsInitial() });
        const sessionBefore = readyView(result.current.view).storageSession;
        const before = operations.length;

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-b");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: false,
          notice: mapDeletedNotice("B"),
          saveRetryNotice: null,
        });
        expect(
          operations.slice(before).map((operation) => [operation.type, operation.key]),
        ).toEqual([
          ["setItem", mapTrashBodyKey("map-b")],
          ["setItem", MAP_TRASH_INDEX_KEY],
          ["setItem", MAP_INDEX_STORAGE_KEY],
          ["removeItem", mapBodyKey("map-b")],
        ]);
        expect(entries()[mapBodyKey("map-b")]).toBeUndefined();
        expect(entries()[mapTrashBodyKey("map-b")]).toBe("body-b");
        expect(storedTrashIndex(entries()).items).toEqual([
          {
            id: "map-b",
            originalMapId: "map-b",
            name: "B",
            createdAt: SEED_TIMESTAMP,
            updatedAt: "2026-10-20T12:00:00.000Z",
            deletedAt: NOW,
            expiresAt: "2026-11-20T03:04:05.000Z",
            hasBody: true,
          },
        ]);
        expect(storedIndex(entries()).currentMapId).toBe("map-a");
        expect(storedIndex(entries()).maps.map((map) => map.id)).toEqual([
          "map-a",
          "map-c",
        ]);
        const view = readyView(result.current.view);
        expect(view.currentMap.id).toBe("map-a");
        expect(view.maps.map((map) => map.id)).toEqual(["map-c", "map-a"]);
        expect(view.trashStatus).toBe("ok");
        expect(view.trashEntries).toEqual(storedTrashIndex(entries()).items);
        expect(view.storageSession).toBe(sessionBefore);
      });

      it("本体の削除に失敗したら、一覧とゴミ箱は更新され、本体は残り、warning だけを返す", () => {
        const { result, entries } = setup({
          initial: threeMapsInitial(),
          failRemoveItem: (key) => key === mapBodyKey("map-b"),
        });

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-b");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: false,
          notice: bodyRemovalFailedNotice("B"),
          saveRetryNotice: null,
        });
        expect(entries()[mapBodyKey("map-b")]).toBe("body-b");
        expect(entries()[mapTrashBodyKey("map-b")]).toBe("body-b");
        expect(storedIndex(entries()).maps.map((map) => map.id)).toEqual([
          "map-a",
          "map-c",
        ]);
        expect(readyView(result.current.view).maps.map((map) => map.id)).toEqual([
          "map-c",
          "map-a",
        ]);
        expect(readyView(result.current.view).trashEntries.map((item) => item.id)).toEqual([
          "map-b",
        ]);
      });

      it("インデックスの書き込みが QuotaExceededError で失敗したらゴミ箱を逆順ロールバックし、canPermanentDelete: true を返す", () => {
        const { result, operations, entries, setFailIndexWrite } = setup({
          initial: threeMapsInitial(),
        });
        const viewBefore = result.current.view;
        const flush = jest.fn(() => ({ status: "saved" as const }));
        readyView(viewBefore).storageSession.registerFlush(flush);
        setFailIndexWrite(true);
        const before = operations.length;

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-b");
        });

        expect(deleted).toEqual({
          ok: false,
          notice: indexWriteFailedNotice("マップを削除"),
          canPermanentDelete: true,
        });
        expect(
          operations.slice(before).map((operation) => [operation.type, operation.key]),
        ).toEqual([
          ["setItem", mapTrashBodyKey("map-b")],
          ["setItem", MAP_TRASH_INDEX_KEY],
          ["setItem", MAP_INDEX_STORAGE_KEY],
          ["removeItem", mapTrashBodyKey("map-b")],
          ["removeItem", MAP_TRASH_INDEX_KEY],
        ]);
        expect(entries()[mapBodyKey("map-b")]).toBe("body-b");
        expect(entries()[mapTrashBodyKey("map-b")]).toBeUndefined();
        expect(entries()[MAP_TRASH_INDEX_KEY]).toBeUndefined();
        expect(flush).not.toHaveBeenCalled();
        expect(result.current.view).toBe(viewBefore);
      });

      it("インデックスの書き込みが非 QuotaExceededError で失敗したらゴミ箱を戻し、canPermanentDelete は付けない", () => {
        const { result, entries } = setup({
          initial: threeMapsInitial(),
          failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
          failSetItemError: "SecurityError",
        });
        const viewBefore = result.current.view;

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-b");
        });

        expect(deleted).toEqual({
          ok: false,
          notice: indexWriteFailedNotice("マップを削除"),
        });
        expect(entries()[mapBodyKey("map-b")]).toBe("body-b");
        expect(entries()[mapTrashBodyKey("map-b")]).toBeUndefined();
        expect(entries()[MAP_TRASH_INDEX_KEY]).toBeUndefined();
        expect(result.current.view).toBe(viewBefore);
      });

      it("削除の後に flush を再試行し、saved なら saveRetryNotice は null", () => {
        const { result, entries } = setup({ initial: threeMapsInitial() });
        const session = readyView(result.current.view).storageSession;
        const idsAtFlush: string[][] = [];
        const bodyBAtFlush: (string | undefined)[] = [];
        session.registerFlush(() => {
          idsAtFlush.push(storedIndex(entries()).maps.map((map) => map.id));
          bodyBAtFlush.push(entries()[mapBodyKey("map-b")]);
          const written = session.writeBody("edited-a");
          return written.status === "saved"
            ? { status: "saved" }
            : { status: "failed", error: "保存できない" };
        });

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-b");
        });

        expect(idsAtFlush).toEqual([["map-a", "map-c"]]);
        expect(bodyBAtFlush).toEqual([undefined]);
        expect(entries()[mapBodyKey("map-a")]).toBe("edited-a");
        expect(deleted).toEqual({
          ok: true,
          remounted: false,
          notice: mapDeletedNotice("B"),
          saveRetryNotice: null,
        });
        // 再試行の保存で更新日時が変わっても、削除した B は戻らない
        expect(storedIndex(entries()).maps.map((map) => map.id)).toEqual([
          "map-a",
          "map-c",
        ]);
        expect(readyView(result.current.view).maps.map((map) => map.id)).toEqual([
          "map-a",
          "map-c",
        ]);
      });

      it("再試行の flush が failed なら、自動保存の失敗と同じ error を saveRetryNotice に返す", () => {
        const { result } = setup({ initial: threeMapsInitial() });
        readyView(result.current.view).storageSession.registerFlush(() => ({
          status: "failed",
          error: "保存できない",
        }));

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-b");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: false,
          notice: mapDeletedNotice("B"),
          saveRetryNotice: { kind: "error", message: AUTO_SAVE_FAILURE_MESSAGE },
        });
        expect(readyView(result.current.view).maps.map((map) => map.id)).toEqual([
          "map-c",
          "map-a",
        ]);
      });
    });

    describe("開いているマップ", () => {
      it("最後に更新した別のマップを開き、旧セッションの保存待ちは本体を書き戻さない", () => {
        const holder: { session: MapStorageSession | null } = { session: null };
        const lateWrites: ReturnType<MapStorageSession["writeBody"]>[] = [];
        const { result, operations, entries } = setup({
          initial: threeMapsInitial(),
          beforeRemoveItem: (key) => {
            if (key === mapBodyKey("map-a") && holder.session !== null) {
              lateWrites.push(holder.session.writeBody("late"));
            }
          },
        });
        const oldSession = readyView(result.current.view).storageSession;
        holder.session = oldSession;
        const flush = jest.fn(() => ({ status: "saved" as const }));
        oldSession.registerFlush(flush);
        const before = operations.length;

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-a");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: true,
          notice: currentMapDeletedNotice("A", "B"),
          saveRetryNotice: null,
        });
        expect(lateWrites).toEqual([{ status: "inactive" }]);
        expect(flush).not.toHaveBeenCalled();
        expect(
          operations.slice(before).map((operation) => [operation.type, operation.key]),
        ).toEqual([
          ["setItem", mapTrashBodyKey("map-a")],
          ["setItem", MAP_TRASH_INDEX_KEY],
          ["setItem", MAP_INDEX_STORAGE_KEY],
          ["removeItem", mapBodyKey("map-a")],
          ["setItem", MAP_LIBRARY_META_STORAGE_KEY],
        ]);
        expect(entries()[mapBodyKey("map-a")]).toBeUndefined();
        expect(entries()[mapTrashBodyKey("map-a")]).toBe("body-a");
        expect(storedIndex(entries()).currentMapId).toBe("map-b");
        const view = readyView(result.current.view);
        expect(view.currentMap.id).toBe("map-b");
        expect(view.storageSession.mapId).toBe("map-b");
        expect(view.storageSession).not.toBe(oldSession);
        expect(view.maps.map((map) => map.id)).toEqual(["map-b", "map-c"]);
        expect(view.trashEntries.map((item) => item.id)).toEqual(["map-a"]);
      });

      it("削除した後、インデックスに無いマップの旧セッションの writeBody は inactive で何も書かない", () => {
        const { result, operations, entries } = setup({ initial: threeMapsInitial() });
        const oldSession = readyView(result.current.view).storageSession;

        act(() => {
          result.current.deleteMap("map-a");
        });
        const before = operations.length;

        let written: ReturnType<MapStorageSession["writeBody"]> | undefined;
        act(() => {
          written = oldSession.writeBody("late");
        });

        expect(written).toEqual({ status: "inactive" });
        expect(operations.slice(before)).toEqual([]);
        expect(entries()[mapBodyKey("map-a")]).toBeUndefined();
        expect(storedIndex(entries()).maps.map((map) => map.id)).toEqual([
          "map-c",
          "map-b",
        ]);
      });

      it("本体の削除に失敗したら、次のマップを開き、warning だけを返す", () => {
        const { result, entries } = setup({
          initial: threeMapsInitial(),
          failRemoveItem: (key) => key === mapBodyKey("map-a"),
        });

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-a");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: true,
          notice: currentBodyRemovalFailedNotice("A", "B"),
          saveRetryNotice: null,
        });
        expect(entries()[mapBodyKey("map-a")]).toBe("body-a");
        expect(readyView(result.current.view).currentMap.id).toBe("map-b");
      });

      it("インデックスの書き込みに失敗したら中止し、旧セッションはまだ保存できる", () => {
        const { result, entries, setFailIndexWrite } = setup({
          initial: threeMapsInitial(),
        });
        const viewBefore = result.current.view;
        const oldSession = readyView(viewBefore).storageSession;
        setFailIndexWrite(true);

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("map-a");
        });

        expect(deleted).toEqual({
          ok: false,
          notice: indexWriteFailedNotice("マップを削除"),
          canPermanentDelete: true,
        });
        expect(result.current.view).toBe(viewBefore);
        expect(entries()[mapBodyKey("map-a")]).toBe("body-a");
        expect(entries()[mapTrashBodyKey("map-a")]).toBeUndefined();

        setFailIndexWrite(false);
        let written: ReturnType<MapStorageSession["writeBody"]> | undefined;
        act(() => {
          written = oldSession.writeBody("edited-a");
        });
        expect(written).toEqual({ status: "saved" });
        expect(entries()[mapBodyKey("map-a")]).toBe("edited-a");
      });
    });

    describe("最後の1つ", () => {
      it("新しい「無題のマップ」を開き、その本体は書かない。孤立した本体と同じ id は作り直す", () => {
        const { result, operations, entries } = setup({
          initial: singleMapInitial({ [mapBodyKey("orphan")]: "old-body" }),
          ids: ["orphan", "only", "new-1"],
        });
        const oldSession = readyView(result.current.view).storageSession;
        const flush = jest.fn(() => ({ status: "saved" as const }));
        oldSession.registerFlush(flush);
        const before = operations.length;

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("only");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: true,
          notice: lastMapDeletedNotice("唯一"),
          saveRetryNotice: null,
        });
        expect(flush).not.toHaveBeenCalled();
        expect(
          operations.slice(before).map((operation) => [operation.type, operation.key]),
        ).toEqual([
          ["setItem", mapTrashBodyKey("only")],
          ["setItem", MAP_TRASH_INDEX_KEY],
          ["setItem", MAP_INDEX_STORAGE_KEY],
          ["removeItem", mapBodyKey("only")],
          ["setItem", MAP_LIBRARY_META_STORAGE_KEY],
        ]);
        const expected = {
          id: "new-1",
          name: "無題のマップ",
          createdAt: NOW,
          updatedAt: NOW,
        };
        expect(storedIndex(entries()).currentMapId).toBe("new-1");
        expect(storedIndex(entries()).maps).toEqual([expected]);
        expect(entries()[mapBodyKey("new-1")]).toBeUndefined();
        expect(entries()[mapBodyKey("orphan")]).toBe("old-body");
        expect(entries()[mapTrashBodyKey("only")]).toBe("body-only");
        const view = readyView(result.current.view);
        expect(view.currentMap).toEqual(expected);
        expect(view.maps).toEqual([expected]);
        expect(view.trashEntries.map((item) => item.id)).toEqual(["only"]);
        expect(view.storageSession.mapId).toBe("new-1");
        expect(oldSession.writeBody("late")).toEqual({ status: "inactive" });
        expect(entries()[mapBodyKey("only")]).toBeUndefined();
      });

      it("本体の削除に失敗したら、新しいマップを開き、warning だけを返す", () => {
        const { result, entries } = setup({
          initial: singleMapInitial(),
          ids: ["new-1"],
          failRemoveItem: (key) => key === mapBodyKey("only"),
        });

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("only");
        });

        expect(deleted).toEqual({
          ok: true,
          remounted: true,
          notice: lastBodyRemovalFailedNotice("唯一"),
          saveRetryNotice: null,
        });
        expect(entries()[mapBodyKey("only")]).toBe("body-only");
        expect(readyView(result.current.view).currentMap.id).toBe("new-1");
      });

      it("使える id を作れなければ ok: false で何も書かない", () => {
        const { result, operations } = setup({
          initial: singleMapInitial(),
          ids: Array.from({ length: 10 }, () => "only"),
        });
        const viewBefore = result.current.view;
        const before = operations.length;

        let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
        act(() => {
          deleted = result.current.deleteMap("only");
        });

        expect(deleted).toEqual({ ok: false, notice: mapIdUnavailableNotice() });
        expect(operations.slice(before)).toEqual([]);
        expect(result.current.view).toBe(viewBefore);
      });
    });

    it("存在しない id なら ok: false で何も書かない", () => {
      const { result, operations } = setup({ initial: threeMapsInitial() });
      const viewBefore = result.current.view;
      const before = operations.length;

      let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
      act(() => {
        deleted = result.current.deleteMap("missing");
      });

      expect(deleted).toEqual({
        ok: false,
        notice: indexWriteFailedNotice("マップを削除"),
      });
      expect(operations.slice(before)).toEqual([]);
      expect(result.current.view).toBe(viewBefore);
    });
  });

  describe("保護モード", () => {
    it("旧キーの移行に失敗したら、旧キーの生の文字列を readBody で返し、何も書かない", () => {
      const recording = createRecordingStorage({
        initial: { [MAP_STORAGE_KEY]: LEGACY_JSON },
        failSetItem: (key) => key === mapBodyKey("migrated"),
        failSetItemError: "SecurityError",
      });
      const deps: MapLibraryDeps = {
        getStorage: () => recording.storage,
        now: () => new Date(NOW),
        generateId: idSequence(["migrated", "memory"]),
      };
      const { result } = renderHook(() => useMapLibrary(deps));

      const view = readyView(result.current.view);
      expect(view.storageMode).toBe("protected");
      expect(view.currentMap.id).toBe("memory");
      expect(view.startupNotice).toEqual({
        kind: "error",
        message:
          "以前の保存データを新しい形式へ移行できませんでした。この画面での変更は保存されません。必要な場合はJSONで書き出してください。",
      });
      expect(view.storageSession.readBody()).toEqual({ ok: true, value: LEGACY_JSON });

      const before = recording.operations.length;
      expect(view.storageSession.writeBody("x")).toEqual({ status: "inactive" });
      act(() => {
        result.current.createMap("新しい地図");
        result.current.renameMap("memory", "新しい名前");
        result.current.deleteMap("memory");
      });
      expect(recording.operations.slice(before)).toEqual([]);
      expect(recording.entries()).toEqual({ [MAP_STORAGE_KEY]: LEGACY_JSON });
    });

    it("getStorage が null なら保護モードのセッションを渡し、操作は何もしない", () => {
      const deps: MapLibraryDeps = {
        getStorage: () => null,
        now: () => new Date(NOW),
        generateId: idSequence(["memory"]),
      };
      const { result } = renderHook(() => useMapLibrary(deps));

      const view = readyView(result.current.view);
      expect(view.storageMode).toBe("protected");
      expect(view.currentMap.id).toBe("memory");
      expect(view.currentMap.name).toBe("無題のマップ");
      expect(view.maps).toEqual([view.currentMap]);
      expect(view.startupNotice?.kind).toBe("warning");
      expect(view.storageSession.writeBody("x")).toEqual({ status: "inactive" });
      expect(view.storageSession.readBody()).toEqual({ ok: true, value: null });

      let created: ReturnType<typeof result.current.createMap> | undefined;
      act(() => {
        created = result.current.createMap("新しい地図");
      });
      expect(created).toEqual({
        ok: false,
        notice: indexWriteFailedNotice("マップを作成"),
      });
      expect(readyView(result.current.view).currentMap.id).toBe("memory");

      let switched: ReturnType<typeof result.current.switchMap> | undefined;
      act(() => {
        switched = result.current.switchMap("memory");
      });
      expect(switched).toEqual({
        ok: false,
        notice: indexWriteFailedNotice("マップを切り替え"),
      });

      let renamed: ReturnType<typeof result.current.renameMap> | undefined;
      act(() => {
        renamed = result.current.renameMap("memory", "新しい名前");
      });
      expect(renamed).toEqual({
        ok: false,
        notice: indexWriteFailedNotice("名前を変更"),
      });

      let deleted: ReturnType<typeof result.current.deleteMap> | undefined;
      act(() => {
        deleted = result.current.deleteMap("memory");
      });
      expect(deleted).toEqual({
        ok: false,
        notice: indexWriteFailedNotice("マップを削除"),
      });

      let permanentlyDeleted: ReturnType<typeof result.current.permanentlyDeleteMap> | undefined;
      let restored: ReturnType<typeof result.current.restoreFromTrash> | undefined;
      let trashDeleted: ReturnType<typeof result.current.permanentlyDeleteFromTrash> | undefined;
      let emptied: ReturnType<typeof result.current.emptyTrash> | undefined;
      act(() => {
        result.current.refreshTrash();
        permanentlyDeleted = result.current.permanentlyDeleteMap("memory");
        restored = result.current.restoreFromTrash("t-1");
        trashDeleted = result.current.permanentlyDeleteFromTrash("t-1");
        emptied = result.current.emptyTrash();
      });
      expect(permanentlyDeleted).toEqual({
        ok: false,
        notice: indexWriteFailedNotice("マップを削除"),
      });
      expect(restored).toEqual({
        ok: false,
        notice: trashRestoreWriteFailedNotice(),
      });
      expect(trashDeleted).toEqual({
        ok: false,
        notice: trashPermanentDeleteFailedNotice(),
      });
      expect(emptied).toEqual({
        ok: false,
        notice: trashEmptyFailedNotice(),
      });

      const viewAfter = readyView(result.current.view);
      expect(viewAfter.currentMap.id).toBe("memory");
      expect(viewAfter.currentMap.name).toBe("無題のマップ");
      expect(viewAfter.trashStatus).toBe("ok");
      expect(viewAfter.trashEntries).toEqual([]);
    });
  });
});

it("別名保存では元と孤立した他マップの表示ブックマークを引き継がない", () => {
  const originalKey = `draw-my-map:view-bookmarks:map-1:${SEED_TIMESTAMP}`;
  const orphanKey = `draw-my-map:view-bookmarks:orphan:${NOW}`;
  const { result, storage } = setup({
    initial: twoMapsInitial({ [originalKey]: "元のブックマーク", [orphanKey]: "別のブックマーク" }),
    ids: ["orphan", "copy"],
  });
  act(() => {
    expect(result.current.saveCurrentAsNewMap("コピー", EMPTY_V3).ok).toBe(true);
  });
  const { currentMap } = readyView(result.current.view);
  expect(currentMap.id).toBe("copy");
  expect(storage.getItem(`draw-my-map:view-bookmarks:copy:${currentMap.createdAt}`)).toBeNull();
  expect(storage.getItem(originalKey)).toBe("元のブックマーク");
  expect(storage.getItem(orphanKey)).toBe("別のブックマーク");
});
