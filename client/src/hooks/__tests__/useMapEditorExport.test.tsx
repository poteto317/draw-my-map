import { act, renderHook } from "@testing-library/react";
import * as codec from "@/domain/persistence/mapDocumentCodec";
import { useMapEditorExport } from "@/hooks/useMapEditorExport";
import { downloadExchangeText } from "@/services/exchange/exchangeTextDownload";
import { downloadOutlineText } from "@/services/outlineExport/outlineTextDownload";
import { downloadMapJson } from "@/services/persistence/mapJsonDownload";
import { createTestNode } from "@/testing/createTestNode";

jest.mock("@/domain/persistence/mapDocumentCodec", () => {
  const actual = jest.requireActual<typeof import("@/domain/persistence/mapDocumentCodec")>(
    "@/domain/persistence/mapDocumentCodec",
  );
  return { ...actual, encodeMapDocumentJson: jest.fn(actual.encodeMapDocumentJson) };
});
jest.mock("@/services/exchange/exchangeTextDownload", () => ({ downloadExchangeText: jest.fn() }));
jest.mock("@/services/outlineExport/outlineTextDownload", () => ({ downloadOutlineText: jest.fn() }));
jest.mock("@/services/persistence/mapJsonDownload", () => ({ downloadMapJson: jest.fn() }));

type Input = Parameters<typeof useMapEditorExport>[0];

const parent = createTestNode({ id: 1, parentId: null, label: "親" });
const child = createTestNode({ id: 2, parentId: 1, label: "子" });

function renderExport(overrides: Partial<Input> = {}) {
  const input: Input = {
    nodes: [parent, child],
    visibleNodeIds: new Set([1, 2]),
    selectionTargetIds: [1],
    relations: undefined,
    groups: undefined,
    branchLayouts: undefined,
    layoutMode: "manual",
    treeDirection: "lr",
    layoutSpacing: undefined,
    layoutStyle: "orthogonal",
    mapName: "旅行",
    exportJsonAll: jest.fn(),
    ...overrides,
  };
  return { input, ...renderHook((props: Input) => useMapEditorExport(props), { initialProps: input }) };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("useMapEditorExport", () => {
  it("選択が無くなると、対象が全件に戻る", () => {
    const { input, result, rerender } = renderExport();
    act(() => result.current.setExportScope("selection"));
    expect(result.current.exportScope).toBe("selection");

    rerender({ ...input, selectionTargetIds: [] });

    expect(result.current.exportScope).toBe("all");
  });

  it("全件のときだけ、文書全体の JSON の書き出しを呼ぶ", () => {
    const { input, result } = renderExport();

    act(() => result.current.handleExportJson());
    expect(input.exportJsonAll).toHaveBeenCalledTimes(1);
    expect(downloadMapJson).not.toHaveBeenCalled();

    act(() => result.current.setExportScope("selection"));
    act(() => result.current.handleExportJson());
    expect(input.exportJsonAll).toHaveBeenCalledTimes(1);
    expect(downloadMapJson).toHaveBeenCalledTimes(1);
  });

  it("選んだ範囲の JSON は、書き出すまで作らない", () => {
    const { result } = renderExport();
    act(() => result.current.setExportScope("selection"));
    expect(codec.encodeMapDocumentJson).not.toHaveBeenCalled();

    act(() => result.current.handleExportJson());

    expect(codec.encodeMapDocumentJson).toHaveBeenCalledTimes(1);
  });

  it("読み込み中に対象と名前が変わっても、交換形式だけ祖先を加え、操作時の内容を保存する", async () => {
    const tags = ["a;b", "c"];
    const nodes = [parent, { ...child, tags }];
    const { result, rerender, input } = renderExport({ nodes, visibleNodeIds: new Set([2]) });
    act(() => result.current.setExportScope("visible"));

    await act(async () => {
      expect(result.current.exchangeExport.exportCsv()).toBeUndefined();
      expect(result.current.outlineExport.exportPlainText()).toBeUndefined();
      expect(downloadExchangeText).not.toHaveBeenCalled();
      expect(downloadOutlineText).not.toHaveBeenCalled();
      nodes[1].label = "編集後";
      tags[0] = "別タグ";
      rerender({ ...input, visibleNodeIds: new Set([1]), mapName: "別名" });
    });

    expect(downloadExchangeText).toHaveBeenCalledWith(
      "id,parentId,label,importance,note,tags\n1,,親,medium,,\n2,1,子,medium,,a\\;b;c", "旅行", "csv",
    );
    expect(downloadOutlineText).toHaveBeenCalledWith("・子\n", "旅行", "txt");
  });
});
