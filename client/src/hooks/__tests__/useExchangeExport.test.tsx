import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { exchangeExportImporter, useExchangeExport } from "@/hooks/useExchangeExport";
import { createTestNode } from "@/testing/createTestNode";

const nodes = [
  createTestNode({ id: 1, parentId: null, label: "親" }),
  createTestNode({ id: 2, parentId: 1, label: "子" }),
];

describe("useExchangeExport", () => {
  afterEach(() => jest.restoreAllMocks());

  it("閉包ノードから OPML・CSV・TSV を download へ渡す", async () => {
    const downloadText = jest.fn();
    const { result } = renderHook(() => useExchangeExport({
      closedNodes: nodes,
      mapName: "旅行",
      downloadText,
    }), { wrapper: StrictMode });

    await act(async () => {
      expect(result.current.exportOpml()).toBeUndefined();
      expect(downloadText).not.toHaveBeenCalled();
      expect(result.current.notice).toBeNull();
    });
    expect(downloadText).toHaveBeenLastCalledWith(
      expect.stringContaining('<body><outline text="親"><outline text="子"/></outline></body>'), "旅行", "opml",
    );
    expect(result.current.notice).toEqual({ kind: "status", message: "OPMLファイルを書き出しました。" });

    await act(async () => result.current.exportCsv());
    expect(downloadText).toHaveBeenLastCalledWith(
      "id,parentId,label,importance,note,tags\n1,,親,medium,,\n2,1,子,medium,,", "旅行", "csv",
    );

    await act(async () => result.current.exportTsv());
    expect(downloadText).toHaveBeenLastCalledWith(
      "id\tparentId\tlabel\timportance\tnote\ttags\n1\t\t親\tmedium\t\t\n2\t1\t子\tmedium\t\t", "旅行", "tsv",
    );
  });

  it("空マップの全件書き出しは空の OPML と見出しだけの表を保存する", async () => {
    const downloadText = jest.fn();
    const { result } = renderHook(() => useExchangeExport({ closedNodes: [], mapName: "空", downloadText }));
    await act(async () => {
      result.current.exportOpml();
      result.current.exportCsv();
      result.current.exportTsv();
    });
    expect(downloadText).toHaveBeenCalledWith(expect.stringContaining("<body></body>"), "空", "opml");
    expect(downloadText).toHaveBeenCalledWith("id,parentId,label,importance,note,tags", "空", "csv");
    expect(downloadText).toHaveBeenCalledWith("id\tparentId\tlabel\timportance\tnote\ttags", "空", "tsv");
  });

  it("download 失敗時はエラー通知を返す", async () => {
    const downloadText = jest.fn(() => {
      throw new Error("fail");
    });
    const { result } = renderHook(() => useExchangeExport({
      closedNodes: nodes,
      mapName: "旅行",
      downloadText,
    }));

    await act(async () => result.current.exportOpml());
    expect(downloadText).toHaveBeenCalledTimes(1);
    expect(result.current.notice).toEqual({
      kind: "error",
      message: "OPMLファイルを書き出せませんでした。",
    });
  });

  it("エンコード例外は保存せず形式別のエラーを通知する", async () => {
    jest.spyOn(exchangeExportImporter, "load").mockResolvedValueOnce({
      encodeExchangeExport: () => { throw new Error("秘密のラベル"); },
    });
    const downloadText = jest.fn();
    const { result } = renderHook(() => useExchangeExport({ closedNodes: nodes, mapName: "旅行", downloadText }));
    await act(async () => result.current.exportCsv());
    expect(downloadText).not.toHaveBeenCalled();
    expect(result.current.notice).toEqual({ kind: "error", message: "CSVファイルを書き出せませんでした。" });
  });

  it("操作時に読み込み、失敗後の再試行で保存する", async () => {
    const load = jest.spyOn(exchangeExportImporter, "load").mockRejectedValueOnce(new Error("秘密"));
    const downloadText = jest.fn();
    const { result } = renderHook(() => useExchangeExport({ closedNodes: nodes, mapName: "旅行", downloadText }));
    expect(load).not.toHaveBeenCalled();
    await act(async () => result.current.exportTsv());
    expect(downloadText).not.toHaveBeenCalled();
    expect(result.current.notice).toEqual({ kind: "error", message: "TSVファイルを書き出せませんでした。" });
    await act(async () => result.current.exportTsv());
    expect(downloadText).toHaveBeenCalledTimes(1);
    expect(result.current.notice).toEqual({ kind: "status", message: "TSVファイルを書き出しました。" });
  });

  it.each(["成功", "失敗"])("破棄後に読み込みが%sしても保存しない", async (outcome) => {
    const load = jest.spyOn(exchangeExportImporter, "load");
    if (outcome === "失敗") load.mockRejectedValueOnce(new Error("秘密"));
    const downloadText = jest.fn();
    const { result, unmount } = renderHook(() => useExchangeExport({ closedNodes: nodes, mapName: "旅行", downloadText }));
    await act(async () => {
      result.current.exportCsv();
      unmount();
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(downloadText).not.toHaveBeenCalled();
  });
});
