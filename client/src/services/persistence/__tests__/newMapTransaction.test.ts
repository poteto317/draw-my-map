import {
  createMapIndexEntry,
  encodeMapIndex,
  type MapIndexV1,
} from "@/domain/mapLibrary/mapIndex";
import { MAP_INDEX_STORAGE_KEY, mapBodyKey } from "@/services/persistence/mapLibraryStorage";
import { mapViewBookmarkKey } from "@/services/persistence/mapViewBookmarkStorage";
import { writeNewMap } from "@/services/persistence/newMapTransaction";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";

const NOW_ISO = "2026-12-24T01:02:03.000Z";
const BODY = '{"version":3,"layoutMode":"manual","nodes":[]}';
const INDEX: MapIndexV1 = {
  version: 1,
  currentMapId: "map-1",
  maps: [createMapIndexEntry("map-1", "マップ 1", "2026-01-01T00:00:00.000Z")],
  legacyCleanupPending: false,
};
const NEXT_INDEX: MapIndexV1 = {
  ...INDEX,
  currentMapId: "new-1",
  maps: [
    ...INDEX.maps,
    { id: "new-1", name: "新しい地図", createdAt: NOW_ISO, updatedAt: NOW_ISO },
  ],
};

function setup(
  options: {
    ids?: readonly string[];
    extra?: Record<string, string>;
    failSetItem?: (key: string) => boolean;
  } = {},
) {
  // map-1 の本体は置かない。インデックスだけを見て ID を避けることを確かめるため
  const initial = {
    [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(INDEX),
    ...options.extra,
  };
  const recording = createRecordingStorage({ initial, failSetItem: options.failSetItem });
  const ids = [...(options.ids ?? ["new-1"])];
  const run = (bodyJson: string | null) =>
    writeNewMap(recording.storage, {
      index: INDEX,
      name: "新しい地図",
      nowIso: NOW_ISO,
      // 尽きた後は使用済みの ID を返し続ける
      generateId: () => ids.shift() ?? "map-1",
      bodyJson,
    });
  return { ...recording, initial, run };
}

describe("writeNewMap", () => {
  it("本体ありでは本体 → インデックスの順に書き、追加したマップを開いているインデックスを返す", () => {
    const { run, operations } = setup();

    expect(run(BODY)).toEqual({ ok: true, id: "new-1", index: NEXT_INDEX });
    expect(operations).toEqual([
      { type: "setItem", key: mapBodyKey("new-1"), value: BODY },
      { type: "setItem", key: MAP_INDEX_STORAGE_KEY, value: encodeMapIndex(NEXT_INDEX) },
    ]);
  });

  it("本体なしではインデックスだけを書く", () => {
    const { run, operations } = setup();

    expect(run(null)).toEqual({ ok: true, id: "new-1", index: NEXT_INDEX });
    expect(operations).toEqual([
      { type: "setItem", key: MAP_INDEX_STORAGE_KEY, value: encodeMapIndex(NEXT_INDEX) },
    ]);
  });

  it("本体の書き込みに失敗したらインデックスを書かない", () => {
    const { run, operations, entries, initial } = setup({
      failSetItem: (key) => key === mapBodyKey("new-1"),
    });

    expect(run(BODY)).toEqual({ ok: false, reason: "write-failed" });
    expect(operations.map(({ key }) => key)).toEqual([mapBodyKey("new-1")]);
    expect(entries()).toEqual(initial);
  });

  it("インデックスの書き込みに失敗したら、書いた本体を残さない", () => {
    const { run, entries, initial } = setup({
      failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
    });

    expect(run(BODY)).toEqual({ ok: false, reason: "write-failed" });
    expect(entries()).toEqual(initial);
  });

  it("本体なしでインデックスの書き込みに失敗したら、何も消さない", () => {
    const { run, operations, entries, initial } = setup({
      failSetItem: (key) => key === MAP_INDEX_STORAGE_KEY,
    });

    expect(run(null)).toEqual({ ok: false, reason: "write-failed" });
    expect(operations.filter(({ type }) => type === "removeItem")).toEqual([]);
    expect(entries()).toEqual(initial);
  });

  it.each<[string, string, Record<string, string>]>([
    ["インデックスにある ID", "map-1", {}],
    ["本体が残っている ID", "orphan", { [mapBodyKey("orphan")]: "old-body" }],
    [
      "同じ作成日時の表示ブックマークが残っている ID",
      "marked",
      { [mapViewBookmarkKey({ id: "marked", createdAt: NOW_ISO })!]: "bookmarks" },
    ],
  ])("%s を避ける", (_label, usedId, extra) => {
    const { run, entries, initial } = setup({ ids: [usedId, "new-1"], extra });

    expect(run(BODY)).toEqual({ ok: true, id: "new-1", index: NEXT_INDEX });
    expect(entries()).toEqual({
      ...initial,
      [mapBodyKey("new-1")]: BODY,
      [MAP_INDEX_STORAGE_KEY]: encodeMapIndex(NEXT_INDEX),
    });
  });

  it("使える ID が無ければ何も書かない", () => {
    const { run, operations } = setup({ ids: [] });

    expect(run(BODY)).toEqual({ ok: false, reason: "id-unavailable" });
    expect(operations).toEqual([]);
  });
});
