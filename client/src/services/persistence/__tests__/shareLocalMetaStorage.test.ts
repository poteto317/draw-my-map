import { encodeShareLocalMetaStore } from "@/domain/share/shareLocalMeta";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";
import {
  SHARE_LOCAL_META_STORAGE_KEY,
  clearShareLocalMetaForMap,
  readShareLocalMeta,
  writeShareLocalMetaForMap,
} from "@/services/persistence/shareLocalMetaStorage";

const SAMPLE = {
  sharedMapId: "sm-1",
  lastPublishedAt: "2026-11-26T00:00:00.000Z" as string | null,
  linkActive: true,
};

describe("shareLocalMetaStorage", () => {
  it("キー定数が設計どおり", () => {
    expect(SHARE_LOCAL_META_STORAGE_KEY).toBe("draw-my-map.share-local-meta.v1");
  });

  it("未作成キーは missing（未共有）で書き込まない", () => {
    const { storage, operations } = createRecordingStorage();
    expect(readShareLocalMeta(storage, "map-1")).toEqual({ status: "missing" });
    expect(operations).toEqual([]);
  });

  it("書き込み後に present で読める", () => {
    const { storage } = createRecordingStorage();
    expect(writeShareLocalMetaForMap(storage, "map-1", SAMPLE)).toEqual({ status: "ok" });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "present",
      value: SAMPLE,
    });
  });

  it("破損ストアは read-error で、write は上書きしない（L-002）", () => {
    const { storage, operations } = createRecordingStorage({
      initial: { [SHARE_LOCAL_META_STORAGE_KEY]: "{broken" },
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "read-error",
      error: "corrupt",
    });
    expect(writeShareLocalMetaForMap(storage, "map-1", SAMPLE)).toEqual({
      status: "skipped-read-error",
      error: "corrupt",
    });
    expect(storage.getItem(SHARE_LOCAL_META_STORAGE_KEY)).toBe("{broken");
    expect(operations.filter((op) => op.type === "setItem")).toEqual([]);
  });

  it("getItem 例外は read-error（未共有に倒さない）", () => {
    const { storage } = createRecordingStorage();
    jest.spyOn(storage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "read-error",
      error: "blocked",
    });
  });

  it("listState error 相当: 既存メタを clear しようとしても読取失敗なら残す", () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": SAMPLE },
        }),
      },
    });
    jest.spyOn(storage, "getItem").mockImplementation(() => {
      throw new Error("offline");
    });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({
      status: "skipped-read-error",
      error: "offline",
    });
  });
});

describe("clearShareLocalMetaForMap", () => {
  const key = SHARE_LOCAL_META_STORAGE_KEY;
  const other = { sharedMapId: "sm-2", lastPublishedAt: null, linkActive: false };
  const empty = encodeShareLocalMetaStore({ version: 1, byMapId: {} });
  const single = encodeShareLocalMetaStore({ version: 1, byMapId: { "map-1": SAMPLE } });
  const remaining = encodeShareLocalMetaStore({ version: 1, byMapId: { "map-2": other } });
  const both = encodeShareLocalMetaStore({
    version: 1,
    byMapId: { "map-1": SAMPLE, "map-2": other },
  });

  it.each([
    ["対象だけを削除し、別マップの共有情報を保持する", both],
    ["対象がなくても別マップの共有情報を保持する", remaining],
  ])("%s", (_, raw) => {
    const { storage, entries } = createRecordingStorage({ initial: { [key]: raw } });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({ status: "ok" });
    expect(entries()).toEqual({ [key]: remaining });
  });

  it.each([
    ["最後の1件", single],
    ["保存済みの空ストア", empty],
  ])("%s はキーごと削除する", (_, raw) => {
    const { storage, operations, entries } = createRecordingStorage({ initial: { [key]: raw } });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({ status: "ok" });
    expect(operations).toEqual([{ type: "removeItem", key }]);
    expect(entries()).toEqual({});
  });

  it("未作成なら書き込みも削除もしない", () => {
    const { storage, operations } = createRecordingStorage();
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({ status: "ok" });
    expect(operations).toEqual([]);
  });

  it("破損ストアは変更しない", () => {
    const initial = { [key]: "{broken" };
    const { storage, operations, entries } = createRecordingStorage({ initial });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({
      status: "skipped-read-error",
      error: "corrupt",
    });
    expect(operations).toEqual([]);
    expect(entries()).toEqual(initial);
  });

  it("空ストアのキーを再確認できなければ write-error で元の値を保つ", () => {
    const initial = { [key]: empty };
    const { storage, operations, entries } = createRecordingStorage({ initial });
    jest.spyOn(storage, "getItem").mockReturnValueOnce(empty).mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({
      status: "write-error",
      error: "blocked",
    });
    expect(operations).toEqual([]);
    expect(entries()).toEqual(initial);
  });

  it("最後の1件の削除失敗は write-error で元の値を保つ", () => {
    const initial = { [key]: single };
    const { storage, entries } = createRecordingStorage({
      initial,
      failRemoveItem: (k) => k === key,
    });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual({
      status: "write-error",
      error: "blocked",
    });
    expect(entries()).toEqual(initial);
  });

  it.each([
    { name: "SecurityError", expected: { status: "write-error", error: "failed" } },
    { name: "QuotaExceededError", expected: { status: "quota-exceeded" } },
  ])("書き戻しの $name を区別し、両マップの元の値を保つ", ({ name, expected }) => {
    const initial = { [key]: both };
    const { storage, entries } = createRecordingStorage({
      initial,
      failSetItem: (k) => k === key,
      failSetItemError: name,
    });
    expect(clearShareLocalMetaForMap(storage, "map-1")).toEqual(expected);
    expect(entries()).toEqual(initial);
  });
});
