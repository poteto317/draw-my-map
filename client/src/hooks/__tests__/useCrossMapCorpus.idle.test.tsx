import { renderHook } from "@testing-library/react";
import * as corpus from "@/domain/mapLibrary/crossMapCorpus";
import * as meta from "@/domain/mapLibrary/mapLibraryMetaModel";
import { useCrossMapCorpus, type UseCrossMapCorpusOptions } from "@/hooks/useCrossMapCorpus";
import * as reader from "@/services/persistence/mapLibraryCorpusReader";
import { createTestNode } from "@/testing/createTestNode";
import { createRecordingStorage, seedMapLibrary } from "@/testing/mapLibraryTestStorage";

jest.mock("@/domain/mapLibrary/crossMapCorpus", () => {
  const actual = jest.requireActual<typeof corpus>("@/domain/mapLibrary/crossMapCorpus");
  return {
    ...actual,
    otherMapsCorpusKey: jest.fn(actual.otherMapsCorpusKey),
    composeCrossMapCorpus: jest.fn(actual.composeCrossMapCorpus),
  };
});

jest.mock("@/domain/mapLibrary/mapLibraryMetaModel", () => {
  const actual = jest.requireActual<typeof meta>("@/domain/mapLibrary/mapLibraryMetaModel");
  return { ...actual, getMapUserMeta: jest.fn(actual.getMapUserMeta) };
});

jest.mock("@/services/persistence/mapLibraryCorpusReader", () => {
  const actual = jest.requireActual<typeof reader>("@/services/persistence/mapLibraryCorpusReader");
  return { ...actual, readOtherMapsCorpus: jest.fn(actual.readOtherMapsCorpus) };
});

function observeCorpus() {
  const { storage } = createRecordingStorage();
  const { maps } = seedMapLibrary(storage, [
    { id: "map-a", json: null },
    { id: "map-b", json: null },
  ]);
  const initialProps: UseCrossMapCorpusOptions = {
    enabled: true,
    corpusRefreshKey: 0,
    maps,
    currentMapId: "map-a",
    currentMapName: maps[0].name,
    currentNodes: [],
    storage,
    storageMode: "persistent",
    libraryMeta: meta.createEmptyMapLibraryMeta(),
  };
  const getItem = jest.spyOn(storage, "getItem");
  const stringify = jest.spyOn(JSON, "stringify");
  function calls() {
    // この一覧の [ID, アーカイブ状態] の配列だけを対象にする。
    const archiveKeys = stringify.mock.calls.filter(([value]) =>
      Array.isArray(value) && value.length === maps.length &&
      value.every((row, i) =>
        Array.isArray(row) && row.length === 2 && row[0] === maps[i].id && typeof row[1] === "boolean",
      ),
    );
    return {
      keys: jest.mocked(corpus.otherMapsCorpusKey).mock.calls.length,
      archiveKeys: archiveKeys.length,
      metaIds: new Set(jest.mocked(meta.getMapUserMeta).mock.calls.map(([, id]) => id)),
      reads: jest.mocked(reader.readOtherMapsCorpus).mock.calls.length,
      getItem: getItem.mock.calls.length,
      compositions: jest.mocked(corpus.composeCrossMapCorpus).mock.calls.length,
    };
  }
  return { initialProps, calls };
}

describe("他マップに関する処理", () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("有効な通常モードでは一覧キー・アーカイブの直列化・取得・合成を検出できる", () => {
    const { initialProps, calls } = observeCorpus();
    renderHook(useCrossMapCorpus, { initialProps });
    expect(calls()).toEqual({
      keys: 1, archiveKeys: 1, metaIds: new Set(["map-a", "map-b"]), reads: 1, getItem: 1, compositions: 1,
    });
  });

  it.each([
    { storageMode: "persistent", enabled: false },
    { storageMode: "protected", enabled: false },
    { storageMode: "protected", enabled: true },
  ] as const)("$storageMode / enabled=$enabled では初回・再描画・通常モードからの切替時に省略する", (mode) => {
    const { initialProps, calls } = observeCorpus();
    const props: UseCrossMapCorpusOptions = { ...initialProps, ...mode };
    const { rerender } = renderHook(useCrossMapCorpus, { initialProps: props });
    const mount = calls();
    jest.clearAllMocks();
    rerender({
      ...props,
      maps: [...props.maps],
      currentNodes: [createTestNode({ label: "編集後" })],
      libraryMeta: { ...props.libraryMeta, mapMeta: { "map-b": { favorite: true } } },
    });
    const update = calls();
    rerender(initialProps);
    jest.clearAllMocks();
    rerender(props);
    const switched = calls();
    const expected = {
      keys: 0, archiveKeys: 0, metaIds: new Set(mode.enabled ? ["map-a"] : []), reads: 0, getItem: 0, compositions: 0,
    };
    expect({ mount, update, switched }).toEqual({ mount: expected, update: expected, switched: expected });
  });
});
