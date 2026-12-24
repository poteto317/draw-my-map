import { act } from "@testing-library/react";
import {
  createFlushFailedNotice,
  indexWriteFailedNotice,
  mapCreatedNotice,
} from "@/domain/mapLibrary/mapLibraryMessages";
import type { UseMapLibraryResult } from "@/hooks/useMapLibrary";
import { MAP_INDEX_STORAGE_KEY, mapBodyKey } from "@/services/persistence/mapLibraryStorage";
import type { MapFlushResult } from "@/types/mapStorageSession";
import {
  EMPTY_V3,
  NOW,
  readyView,
  setup,
  storedIndex,
  twoMapsInitial,
} from "../testing/useMapLibrarySetup";

type Create = (library: UseMapLibraryResult, name: string) => ReturnType<UseMapLibraryResult["createMap"]>;

const createMap: Create = (library, name) => library.createMap(name);
const createFromTemplate: Create = (library, name) =>
  library.createMapFromTemplate({ name, templateId: "meeting-minutes" });
const saveAsNew: Create = (library, name) => library.saveCurrentAsNewMap(name, EMPTY_V3);

function run(target: ReturnType<typeof setup>, create: Create, name = "新しい地図") {
  let outcome: ReturnType<Create> | undefined;
  act(() => {
    outcome = create(target.result.current, name);
  });
  return outcome;
}

function setupWithFlush(status: "conflict" | "failed") {
  const target = setup({ initial: twoMapsInitial(), ids: ["new-1"] });
  const flush = jest.fn((): MapFlushResult =>
    status === "failed" ? { status, error: "保存できない" } : { status });
  readyView(target.result.current.view).storageSession.registerFlush(flush);
  return { target, flush };
}

describe("useMapLibrary の新しいマップの作成", () => {
  it.each([
    ["createMap", createMap],
    ["createMapFromTemplate", createFromTemplate],
    ["saveCurrentAsNewMap", saveAsNew],
  ])("%s はインデックスの書き込みに失敗したら、保存データと view を変えない", (_name, create) => {
    const target = setup({ initial: twoMapsInitial(), ids: ["new-1"] });
    const viewBefore = target.result.current.view;
    const entriesBefore = target.entries();
    target.setFailIndexWrite(true);

    expect(run(target, create)).toEqual({
      ok: false,
      notice: indexWriteFailedNotice("マップを作成"),
    });
    expect(target.entries()).toEqual(entriesBefore);
    expect(target.result.current.view).toBe(viewBefore);
  });

  it("saveCurrentAsNewMap は本体の書き込みに失敗したら、保存データと view を変えない", () => {
    const target = setup({
      initial: twoMapsInitial(),
      ids: ["new-1"],
      failSetItem: (key) => key === mapBodyKey("new-1"),
    });
    const viewBefore = target.result.current.view;
    const entriesBefore = target.entries();

    expect(run(target, saveAsNew)).toEqual({
      ok: false,
      notice: indexWriteFailedNotice("マップを作成"),
    });
    expect(target.entries()).toEqual(entriesBefore);
    expect(target.result.current.view).toBe(viewBefore);
  });

  it("createMapFromTemplate は flush が failed なら中止し、何も書かない", () => {
    const { target } = setupWithFlush("failed");
    const viewBefore = target.result.current.view;
    const before = target.operations.length;

    expect(run(target, createFromTemplate)).toEqual({
      ok: false,
      notice: createFlushFailedNotice(),
    });
    expect(target.operations.slice(before)).toEqual([]);
    expect(target.result.current.view).toBe(viewBefore);
  });

  it.each([
    ["createMap", createMap],
    ["createMapFromTemplate", createFromTemplate],
  ])("%s は flush が conflict でも作成を続ける", (_name, create) => {
    const { target, flush } = setupWithFlush("conflict");

    expect(run(target, create)).toMatchObject({
      ok: true,
      notice: mapCreatedNotice("新しい地図"),
    });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(readyView(target.result.current.view).currentMap.id).toBe("new-1");
    expect(storedIndex(target.entries()).currentMapId).toBe("new-1");
  });

  it("createMapFromTemplate は flush で保存した後のインデックスを基準にし、元のマップの更新日時を巻き戻さない", () => {
    const target = setup({ initial: twoMapsInitial(), ids: ["new-1"] });
    const session = readyView(target.result.current.view).storageSession;
    session.registerFlush(() => {
      const written = session.writeBody("edited-1");
      return written.status === "saved"
        ? { status: "saved" }
        : { status: "failed", error: "保存できない" };
    });
    const before = target.operations.length;

    expect(run(target, createFromTemplate)?.ok).toBe(true);
    expect(target.operations.slice(before, before + 4).map(({ key }) => key)).toEqual([
      mapBodyKey("map-1"),
      MAP_INDEX_STORAGE_KEY,
      mapBodyKey("new-1"),
      MAP_INDEX_STORAGE_KEY,
    ]);
    const index = storedIndex(target.entries());
    expect(index.maps.find(({ id }) => id === "map-1")?.updatedAt).toBe(NOW);
    const view = readyView(target.result.current.view);
    expect(view.maps.find(({ id }) => id === "map-1")?.updatedAt).toBe(NOW);
  });

  it.each([
    ["createMap", createMap],
    ["createMapFromTemplate", createFromTemplate],
  ])("%s は名前が不正なら flush を呼ばない", (_name, create) => {
    const { target, flush } = setupWithFlush("conflict");

    expect(run(target, create, "あ".repeat(51))?.ok).toBe(false);
    expect(flush).not.toHaveBeenCalled();
  });
});
