import { act, renderHook } from "@testing-library/react";

it("CSV・TSV のデコーダーをプレビュー時に初めて読み込み、親子関係を表示する", async () => {
  let evaluations = 0;
  // 間接参照や副作用だけの import も含め、デコーダーの評価を記録して実装をそのまま使う。
  jest.doMock("@/domain/exchange/csvTsvCodec", () => {
    evaluations += 1;
    return jest.requireActual("@/domain/exchange/csvTsvCodec");
  });

  const { useExchangeImport } = await import("@/hooks/useExchangeImport");
  expect(evaluations).toBe(0);
  const { result } = renderHook(() => useExchangeImport({
    selectedNodeId: null,
    documentRevision: 0,
    insertForest: jest.fn(),
    expandNodes: jest.fn(),
  }));
  act(() => result.current.open("csv-tsv"));
  expect(result.current.screen).toBe("input");
  expect(evaluations).toBe(0);

  const tsv = [
    "id\tparentId\tlabel\timportance\tnote\ttags",
    "1\t\t旅行\tmedium\t\t",
    "2\t1\t持ち物\tmedium\t\t",
  ].join("\n");
  await act(async () => result.current.setFile("旅行.TsV", tsv));
  expect(result.current.delimiter).toBe("\t");
  expect(evaluations).toBe(0);

  await act(async () => result.current.requestPreview());
  expect(evaluations).toBe(1);
  expect(result.current.screen).toBe("preview");
  expect(result.current.preview?.roots).toMatchObject([
    { label: "旅行", children: [{ label: "持ち物", children: [] }] },
  ]);

  // export * で区切り判定が再公開されても検出する。評価回数を確かめてから参照する。
  const codec = await import("@/domain/exchange/csvTsvCodec");
  const parser = await import("@/domain/exchange/parseExchangeContent");
  expect(codec).not.toHaveProperty("defaultDelimiterFromFileName");
  expect(parser).not.toHaveProperty("defaultDelimiterFromFileName");
});
