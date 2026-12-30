import { act, renderHook } from "@testing-library/react";
import { createTestNode } from "@/testing/createTestNode";

it("初期表示では書き出し処理を評価せず、操作した形式の処理だけを読み込む", async () => {
  const outline = "@/domain/outline/outlineExport";
  const exchange = "@/domain/exchange/encodeExchangeExport";
  const csv = "@/domain/exchange/csvTsvEncoder";
  const evaluated = new Set<string>();
  // フックからの間接参照も含め、モジュールの最初の評価を記録する。整形には実装を使う。
  for (const codec of [outline, exchange, csv, "@/domain/exchange/opmlCodec"]) {
    jest.doMock(codec, () => {
      evaluated.add(codec);
      return jest.requireActual(codec);
    });
  }

  await import("@/hooks/useMapEditorExport");
  await import("@/hooks/useExchangeImport");
  const csvTsvCodec = await import("@/domain/exchange/csvTsvCodec");
  expect(csvTsvCodec.defaultDelimiterFromFileName("旅行.TSV")).toBe("\t");
  expect(csvTsvCodec).not.toHaveProperty("encodeCsv");

  const { useExchangeExport } = await import("@/hooks/useExchangeExport");
  const { useOutlineExport } = await import("@/hooks/useOutlineExport");
  const nodes = [createTestNode({ label: "根" })];
  const options = { mapName: "旅行", downloadText: jest.fn() };
  const { result } = renderHook(() => ({
    outline: useOutlineExport({ ...options, nodes }),
    exchange: useExchangeExport({ ...options, closedNodes: nodes }),
  }));
  expect(evaluated.size).toBe(0);

  await act(async () => result.current.outline.exportMarkdown());
  expect(evaluated).toEqual(new Set([outline]));
  expect(options.downloadText).toHaveBeenCalledWith("- 根\n", "旅行", "md");

  await act(async () => result.current.exchange.exportCsv());
  expect(evaluated).toContain(exchange);
  expect(evaluated).toContain(csv);
  expect(options.downloadText).toHaveBeenCalledWith(expect.stringContaining("1,,根,medium,,"), "旅行", "csv");
});
