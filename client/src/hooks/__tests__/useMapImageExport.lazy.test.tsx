import fs from "node:fs";
import path from "node:path";
import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { mapImageExportImporters } from "@/hooks/mapImageExportImporters";
import { useMapHtmlExport } from "@/hooks/useMapHtmlExport";
import { useMapImageExport } from "@/hooks/useMapImageExport";
import { useMapPngExport } from "@/hooks/useMapPngExport";
import { useMapSvgExport } from "@/hooks/useMapSvgExport";
import { createTestNode } from "@/testing/createTestNode";
import { hasRuntimeImport } from "@/testing/hasRuntimeImport";
import { readBlobText } from "@/testing/readBlobText";
import type { CreateSvgExport, RasterizePng } from "@/types/mapImageExport";

jest.mock("@/services/imageExport/mapTextMeasurement", () => ({
  createMapTextMeasurer: () => () => 42,
}));

const mockRasterizeMapSvgToPng = jest.fn<Promise<Blob>, Parameters<RasterizePng>>(async () => new Blob(["png"]));
jest.mock("@/services/imageExport/mapPngRasterizer", () => ({
  rasterizeMapSvgToPng: (...args: Parameters<RasterizePng>) => mockRasterizeMapSvgToPng(...args),
}));

afterEach(() => jest.restoreAllMocks());

it.each(["useMapImageExport", "useMapSvgExport", "useMapHtmlExport", "useMapPngExport", "mapImageExportImporters"])(
  "%s は画像生成・PNG 寸法計算・変換を静的に読み込まない",
  (hook) => {
    const source = fs.readFileSync(path.join(__dirname, `../${hook}.ts`), "utf8");
    const codecs = ["createMapSvgExport", "createStandaloneHtmlExport", "mapPngDimensions", "mapPngRasterizer"];
    expect(codecs.filter((name) => hasRuntimeImport(source, `@/services/imageExport/${name}`))).toEqual([]);
  },
);

it("空マップではどの形式も読み込まず、警告を出す", async () => {
  const svg = jest.spyOn(mapImageExportImporters, "svg");
  const html = jest.spyOn(mapImageExportImporters, "html");
  const png = jest.spyOn(mapImageExportImporters, "png");
  const { result } = renderHook(() => useMapImageExport({ nodes: [], mapName: "旅行" }));
  await act(async () => {
    result.current.exportSvg();
    result.current.exportHtml();
    await result.current.exportPng();
  });
  expect(svg).not.toHaveBeenCalled();
  expect(html).not.toHaveBeenCalled();
  expect(png).not.toHaveBeenCalled();
  expect(result.current.notice).toEqual({ kind: "warning", message: "書き出すノードがありません。" });
});

describe.each([
  ["svg", useMapSvgExport],
  ["html", useMapHtmlExport],
] as const)("%s の遅延読み込み", (format, useExport) => {
  function setup() {
    const nodes = [createTestNode({ label: "編集前" })];
    const download = jest.fn();
    const publishNotice = jest.fn();
    const hook = renderHook((mapName) => useExport({
      nodes, mapName, publishNotice, downloadSvg: download, downloadHtml: download,
    }), { initialProps: "旅行", wrapper: StrictMode });
    return { ...hook, nodes, download, publishNotice };
  }

  it("読み込み中に名前やノードが変わっても、操作時の内容を保存してから成功を通知する", async () => {
    const load = jest.spyOn(mapImageExportImporters, format);
    const { result, rerender, nodes, download, publishNotice } = setup();
    expect(load).not.toHaveBeenCalled();
    await act(async () => {
      expect(result.current()).toBeUndefined();
      expect(load).toHaveBeenCalledTimes(1);
      expect(download).not.toHaveBeenCalled();
      expect(publishNotice).not.toHaveBeenCalled();
      nodes[0].label = "編集後";
      rerender("別名");
    });

    expect(download).toHaveBeenCalledTimes(1);
    const [blob, name] = download.mock.calls[0] as [Blob, string];
    expect(name).toMatch(new RegExp(`^旅行-.*\\.${format}$`));
    const text = await readBlobText(blob);
    expect(text).toContain("編集前");
    expect(text).not.toContain("編集後");
    if (format === "html") expect(text).toContain("<title>旅行</title>");
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "status", message: `${format.toUpperCase()}ファイルを書き出しました。`,
    });
    expect(download.mock.invocationCallOrder[0]).toBeLessThan(publishNotice.mock.invocationCallOrder[0]);
  });

  it.each(["成功", "失敗"])("アンマウント後に読み込みが%sしても保存も通知もしない", async (outcome) => {
    const load = jest.spyOn(mapImageExportImporters, format);
    if (outcome === "失敗") load.mockRejectedValueOnce(new Error("load failed"));
    const { result, unmount, download, publishNotice } = setup();
    await act(async () => {
      result.current();
      unmount();
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();
    expect(publishNotice).not.toHaveBeenCalled();
  });

  it("読み込み失敗を通知し、再試行で保存できる", async () => {
    jest.spyOn(mapImageExportImporters, format).mockRejectedValueOnce(new Error("load failed"));
    const { result, download, publishNotice } = setup();
    await act(async () => result.current());
    expect(download).not.toHaveBeenCalled();
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "error", message: `${format.toUpperCase()}ファイルを書き出せませんでした。`,
    });
    await act(async () => result.current());
    expect(download).toHaveBeenCalledTimes(1);
    expect(publishNotice).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "status" }));
  });
});

describe("PNG の遅延読み込み", () => {
  function setup(createSvgExport?: CreateSvgExport) {
    const nodes = [createTestNode({ label: "編集前" })];
    const downloadPng = jest.fn();
    const publishNotice = jest.fn();
    mockRasterizeMapSvgToPng.mockClear();
    const svg = jest.spyOn(mapImageExportImporters, "svg");
    const png = jest.spyOn(mapImageExportImporters, "png");
    const hook = renderHook((mapName) => useMapPngExport({
      nodes, mapName, publishNotice, downloadPng, createSvgExport,
    }), { initialProps: "旅行", wrapper: StrictMode });
    return { ...hook, nodes, downloadPng, publishNotice, svg, png };
  }

  it("初回操作から SVG の読み込み中も連打を抑え、開始時のノードと名前で保存する", async () => {
    const { result, rerender, nodes, downloadPng, svg, png } = setup();
    expect(svg).not.toHaveBeenCalled();
    expect(png).not.toHaveBeenCalled();
    let exporting!: Promise<void>;
    act(() => {
      exporting = result.current.exportPng();
      void result.current.exportPng();
    });
    expect(result.current.isExportingPng).toBe(true);
    expect(svg).toHaveBeenCalledTimes(1);
    expect(png).not.toHaveBeenCalled();
    nodes[0].label = "編集後";
    rerender("別名");
    await act(async () => exporting);
    expect(png).toHaveBeenCalledTimes(1);
    expect(mockRasterizeMapSvgToPng).toHaveBeenCalledWith(
      expect.stringContaining("編集前"), expect.any(Number), expect.any(Number),
    );
    expect(downloadPng).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/^旅行-.*\.png$/));
    expect(result.current.isExportingPng).toBe(false);
  });

  it.each(["svg", "png"] as const)("%s の読み込み失敗を通知し、再試行できる", async (format) => {
    const { result, downloadPng, publishNotice, svg, png } = setup();
    const loader = format === "svg" ? svg : png;
    loader.mockRejectedValueOnce(new Error("load failed"));
    await act(async () => result.current.exportPng());
    if (format === "svg") expect(png).not.toHaveBeenCalled();
    expect(downloadPng).not.toHaveBeenCalled();
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "error", message: "PNGファイルを書き出せませんでした。",
    });
    expect(result.current.isExportingPng).toBe(false);
    await act(async () => result.current.exportPng());
    expect(downloadPng).toHaveBeenCalledTimes(1);
    expect(result.current.isExportingPng).toBe(false);
  });

  it.each(["svg", "png"])("%s の読み込み中に破棄したら、変換も保存も通知もしない", async (format) => {
    const createSvg = () => ({ svg: "<svg />", width: 100, height: 80 });
    const { result, unmount, svg, png, downloadPng, publishNotice } = setup(format === "png" ? createSvg : undefined);
    let exporting!: Promise<void>;
    act(() => { exporting = result.current.exportPng(); });
    unmount();
    await exporting;
    expect(svg).toHaveBeenCalledTimes(format === "svg" ? 1 : 0);
    expect(png).toHaveBeenCalledTimes(format === "png" ? 1 : 0);
    expect(mockRasterizeMapSvgToPng).not.toHaveBeenCalled();
    expect(downloadPng).not.toHaveBeenCalled();
    expect(publishNotice).not.toHaveBeenCalled();
  });
});
