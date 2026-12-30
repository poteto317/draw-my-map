import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import * as outlineExport from "@/domain/outline/outlineExport";
import { outlineExportImporter, useOutlineExport } from "@/hooks/useOutlineExport";
import { createTestNode } from "@/testing/createTestNode";

jest.mock("@/domain/outline/outlineExport", () => {
  const actual = jest.requireActual<typeof import("@/domain/outline/outlineExport")>("@/domain/outline/outlineExport");
  return { ...actual, formatOutlineRows: jest.fn(actual.formatOutlineRows) };
});

const nodes = [
  createTestNode({ id: 1, parentId: null, label: "親" }),
  createTestNode({ id: 2, parentId: 1, label: "子" }),
];

afterEach(() => {
  jest.restoreAllMocks();
  jest.mocked(outlineExport.formatOutlineRows).mockReset().mockImplementation(
    jest.requireActual<typeof import("@/domain/outline/outlineExport")>("@/domain/outline/outlineExport").formatOutlineRows,
  );
});

it("reportsStartOnlyAfterDownloadReturns", async () => {
  const downloadText = jest.fn();
  const snapshot = nodes.map((node) => ({ ...node }));
  const { result, rerender } = renderHook((mapName) => useOutlineExport({ nodes: snapshot, mapName, downloadText }), {
    initialProps: "旅行", wrapper: StrictMode,
  });
  expect(result.current.notice).toBeNull();
  await act(async () => {
    expect(result.current.exportMarkdown()).toBeUndefined();
    expect(downloadText).not.toHaveBeenCalled();
    snapshot[1].label = "編集後";
    rerender("別名");
  });
  expect(downloadText).toHaveBeenCalledWith("- 親\n  - 子\n", "旅行", "md");
  expect(result.current.notice).toEqual({ kind: "status", message: "Markdownファイルを書き出しました。" });
  await act(async () => result.current.exportPlainText());
  expect(downloadText).toHaveBeenCalledWith("・親\n  ・編集後\n", "別名", "txt");
  expect(result.current.notice).toEqual({ kind: "status", message: "箇条書きファイルを書き出しました。" });
});

it("reportsEmptyAndLimitWithoutDownload", async () => {
  const load = jest.spyOn(outlineExportImporter, "load");
  const downloadText = jest.fn();
  const empty = renderHook(() => useOutlineExport({ nodes: [], mapName: "空", downloadText }));
  act(() => empty.result.current.exportMarkdown());
  expect(empty.result.current.notice).toEqual({ kind: "warning", message: "書き出すノードがありません。" });
  expect(load).not.toHaveBeenCalled();
  const large = renderHook(() => useOutlineExport({
    nodes: [createTestNode({ id: 1, label: "x".repeat(1_000_000) })],
    mapName: "大", downloadText,
  }));
  await act(async () => large.result.current.exportPlainText());
  expect(large.result.current.notice).toEqual({ kind: "warning", message: "書き出すテキストが大きすぎます。JSONで書き出してください。" });
  expect(downloadText).not.toHaveBeenCalled();
});

it("reportsInvalidStructureAndGenerationFailure", async () => {
  const downloadText = jest.fn();
  const invalid = renderHook(() => useOutlineExport({
    nodes: [createTestNode({ id: 1, parentId: 99, label: "孤立" })],
    mapName: "不正", downloadText,
  }));
  await act(async () => invalid.result.current.exportMarkdown());
  expect(invalid.result.current.notice).toEqual({ kind: "error", message: "Markdownファイルを書き出せませんでした。" });
  jest.mocked(outlineExport.formatOutlineRows).mockImplementationOnce(() => { throw new Error("秘密のラベル"); });
  const thrown = renderHook(() => useOutlineExport({ nodes, mapName: "秘密のラベル", downloadText }));
  await act(async () => thrown.result.current.exportPlainText());
  expect(thrown.result.current.notice).toEqual({ kind: "error", message: "箇条書きファイルを書き出せませんでした。" });
  expect(downloadText).not.toHaveBeenCalled();
});

it("reportsFailureOnlyAfterDownloadException", async () => {
  const downloadText = jest.fn(() => { throw new Error("秘密のラベル"); });
  const { result } = renderHook(() => useOutlineExport({ nodes, mapName: "秘密のラベル", downloadText }));
  await act(async () => result.current.exportMarkdown());
  expect(downloadText).toHaveBeenCalledTimes(1);
  expect(result.current.notice).toEqual({ kind: "error", message: "Markdownファイルを書き出せませんでした。" });
});

it("操作時に読み込み、失敗後の再試行で保存する", async () => {
  const load = jest.spyOn(outlineExportImporter, "load").mockRejectedValueOnce(new Error("秘密"));
  const downloadText = jest.fn();
  const { result } = renderHook(() => useOutlineExport({ nodes, mapName: "旅行", downloadText }));
  expect(load).not.toHaveBeenCalled();
  await act(async () => result.current.exportPlainText());
  expect(downloadText).not.toHaveBeenCalled();
  expect(result.current.notice).toEqual({ kind: "error", message: "箇条書きファイルを書き出せませんでした。" });
  await act(async () => result.current.exportPlainText());
  expect(downloadText).toHaveBeenCalledTimes(1);
  expect(result.current.notice).toEqual({ kind: "status", message: "箇条書きファイルを書き出しました。" });
});

it.each(["成功", "失敗"])("破棄後に読み込みが%sしても整形も保存もしない", async (outcome) => {
  const load = jest.spyOn(outlineExportImporter, "load");
  if (outcome === "失敗") load.mockRejectedValueOnce(new Error("秘密"));
  const downloadText = jest.fn();
  const { result, unmount } = renderHook(() => useOutlineExport({ nodes, mapName: "旅行", downloadText }));
  await act(async () => {
    result.current.exportMarkdown();
    unmount();
  });
  expect(load).toHaveBeenCalledTimes(1);
  expect(outlineExport.formatOutlineRows).not.toHaveBeenCalled();
  expect(downloadText).not.toHaveBeenCalled();
});
