import { act, renderHook } from "@testing-library/react";
import { useMapHtmlExport } from "@/hooks/useMapHtmlExport";
import type { Node } from "@/types/node";
import { createTestNode } from "@/testing/createTestNode";

const nodes: readonly Node[] = Object.freeze([
  Object.freeze(createTestNode({
    id: 1, parentId: null, x: 10, y: 20,
    width: 120, height: 48, label: "中心ノード",
  })),
]);
const htmlExport = { html: "<!DOCTYPE html><html lang=\"ja\"></html>" };

describe("useMapHtmlExport", () => {
  it("空マップではダウンロードせず警告を発行する", () => {
    const publishNotice = jest.fn();
    const downloadHtml = jest.fn();
    const { result } = renderHook(() => useMapHtmlExport({
      nodes: [], mapName: "旅行", publishNotice, downloadHtml,
    }));

    act(() => result.current());

    expect(publishNotice).toHaveBeenCalledWith({
      kind: "warning", message: "書き出すノードがありません。",
    });
    expect(downloadHtml).not.toHaveBeenCalled();
  });

  it("createHtmlExport(nodes, mapName) で HTML Blob を .html 名でダウンロードし成功を発行する", async () => {
    const publishNotice = jest.fn();
    const createHtmlExport = jest.fn(() => htmlExport);
    const downloadHtml = jest.fn();
    const { result } = renderHook(() => useMapHtmlExport({
      nodes, mapName: "旅行", publishNotice, createHtmlExport, downloadHtml,
    }));

    act(() => result.current());

    expect(createHtmlExport).toHaveBeenCalledWith(nodes, "旅行");
    expect(downloadHtml).toHaveBeenCalledTimes(1);
    const [blob, fileName] = downloadHtml.mock.calls[0] as [Blob, string];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("text/html;charset=utf-8");
    expect(fileName).toMatch(/^旅行-\d{8}-\d{6}\.html$/);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text).toBe(htmlExport.html);
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "status", message: "HTMLファイルを書き出しました。",
    });
  });

  it.each(["create", "download"])("%sの同期例外をHTMLエラー通知へ変換する", (failure) => {
    const publishNotice = jest.fn();
    const { result } = renderHook(() => useMapHtmlExport({
      nodes,
      mapName: "旅行",
      publishNotice,
      createHtmlExport: () => {
        if (failure === "create") throw new Error("create failed");
        return htmlExport;
      },
      downloadHtml: () => { throw new Error("download failed"); },
    }));

    act(() => result.current());

    expect(publishNotice).toHaveBeenCalledWith({
      kind: "error", message: "HTMLファイルを書き出せませんでした。",
    });
  });
});