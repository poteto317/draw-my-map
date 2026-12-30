import {
  mockDownloadMapJson,
  mockDownloadMapImage,
  mockCreateMapSvgExport,
  mockDownloadOutlineText,
  mockStartMapPrint,
  type ExportedMap,
  renderEditor,
  editorRoot,
  addNodeAt,
  renderViewNavigationEditor,
  navigateBySearch,
  viewNavigationJson,
} from "@/components/map/testing/mapEditorSetup";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockNodePointerHandlers, mockStage, mockStageHandlers, pointer } from "@/components/map/testing/mapStageTestRuntime";
import { createTestStorageSession } from "@/testing/createTestStorageSession";
import type { MapPrintOptions, MapPrintResult } from "@/types/mapPrintExport";

describe("MapEditor", () => {
  it("mapName を JSON 書き出しと SVG のファイル名へ渡す", async () => {
    const user = userEvent.setup();
    await renderEditor({ mapName: "旅行" });
    addNodeAt(300, 200);

    fireEvent.click(screen.getByRole("button", { name: "JSON書き出し" }));
    expect(mockDownloadMapJson).toHaveBeenLastCalledWith(expect.any(String), "旅行");

    await user.click(screen.getByRole("button", { name: "SVG書き出し" }));
    const [, fileName] = mockDownloadMapImage.mock.lastCall! as [Blob, string];
    expect(fileName.startsWith("旅行-")).toBe(true);
  });

  it("HTML書き出しを押すと HTML Blob をダウンロードし成功を通知する", async () => {
    const user = userEvent.setup();
    await renderEditor({ mapName: "旅行" });
    addNodeAt(300, 200);

    await user.click(screen.getByRole("button", { name: "HTML書き出し" }));

    expect(mockDownloadMapImage).toHaveBeenCalledTimes(1);
    const [blob, fileName] = mockDownloadMapImage.mock.lastCall! as [Blob, string];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("text/html;charset=utf-8");
    expect(fileName).toMatch(/^旅行-\d{8}-\d{6}\.html$/);
    expect(screen.getByTestId("operation-notices")).toHaveTextContent("HTMLファイルを書き出しました。");
  });
});

describe("書き出し対象スコープの配線", () => {
  function exportScopeGroup() {
    return screen.getByRole("group", { name: "書き出し対象" });
  }

  async function selectExportScope(user: ReturnType<typeof userEvent.setup>, label: "全件" | "表示中" | "選択") {
    await user.click(within(exportScopeGroup()).getByRole("button", { name: label === "選択" ? /^選択/ : label }));
  }

  function selectionScopeButton() {
    return within(exportScopeGroup()).getByRole("button", { name: /^選択/ });
  }

  it("表示中スコープでは visibleNodeIds のノードだけが画像・Markdown に渡る", async () => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await user.click(screen.getByRole("button", { name: "枝に集中" }));

    await selectExportScope(user, "表示中");
    await user.click(screen.getByRole("button", { name: /SVG書き出し/ }));

    expect(mockCreateMapSvgExport).toHaveBeenCalled();
    const exportedIds = (mockCreateMapSvgExport.mock.lastCall![0] as Array<{ id: number; label: string }>)
      .map((node) => node.label)
      .sort();
    expect(exportedIds).toEqual(["内部ノード", "末端ノード", "集中する枝"]);

    await user.click(screen.getByRole("button", { name: /Markdown書き出し/ }));
    await waitFor(() => expect(mockDownloadOutlineText).toHaveBeenLastCalledWith(
      expect.stringContaining("集中する枝"),
      "テストのマップ",
      "md",
    ));
    expect(mockDownloadOutlineText.mock.lastCall![0]).not.toContain("親ルート");
    expect(mockDownloadOutlineText.mock.lastCall![0]).not.toContain("別のルート");
  });

  it("表示中のノードと現在のマップ名を印刷へ渡し、印刷の通知を操作通知バーに出す", async () => {
    let resolve!: (result: MapPrintResult) => void;
    const done = new Promise<MapPrintResult>((settle) => { resolve = settle; });
    mockStartMapPrint.mockReturnValue({ done, cancel: jest.fn(), finish: jest.fn() });
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await user.click(screen.getByRole("button", { name: "枝に集中" }));
    await selectExportScope(user, "表示中");

    const printButton = screen.getByRole("button", { name: "PDF・印刷設定" });
    await user.click(printButton);
    const dialog = screen.getByRole("dialog", { name: "PDF・印刷設定" });
    expect(editorRoot()).toHaveAttribute("inert");
    expect(editorRoot()).not.toContainElement(dialog);
    await user.click(within(dialog).getByRole("button", { name: "印刷画面を開く" }));
    // 未注入は printMapSvg の import() がマイクロタスクになる。
    await screen.findByText("印刷を準備しています。");
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockStartMapPrint).toHaveBeenCalledTimes(1);
    const options: MapPrintOptions = mockStartMapPrint.mock.calls[0][0];
    expect(options.mapName).toBe("テストのマップ");
    expect(options.nodes.map((node) => node.label).sort()).toEqual(["内部ノード", "末端ノード", "集中する枝"]);
    expect(options.nodes.find((node) => node.id === 2)?.parentId).toBe(1);
    act(() => options.onPrinting());
    await act(async () => resolve({ status: "dialog-closed" }));
    await user.keyboard("{Escape}");

    expect(editorRoot()).not.toHaveAttribute("inert");
    expect(printButton).toHaveFocus();
    expect(screen.getByTestId("operation-notices")).toHaveTextContent("印刷画面を開きました。PDF保存は印刷画面で選択してください。");
  });

  it("空の全件スコープでは印刷を始めず、空であることを通知する", async () => {
    const user = userEvent.setup();
    await renderEditor();

    await user.click(screen.getByRole("button", { name: "PDF・印刷設定" }));
    // 未注入でも import() が後から startMapPrint を呼ばないことをマイクロタスク後に見る。
    await screen.findByText("書き出すノードがありません。");
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockStartMapPrint).not.toHaveBeenCalled();
    expect(screen.getByTestId("operation-notices")).toHaveTextContent("書き出すノードがありません。");
  });

  it("空のマップへの警告後にノードを追加すると、新しい印刷設定に警告が残らない", async () => {
    const user = userEvent.setup();
    await renderEditor();
    const printButton = screen.getByRole("button", { name: "PDF・印刷設定" });
    await user.click(printButton);
    expect(screen.getByTestId("operation-notices")).toHaveTextContent("書き出すノードがありません。");

    addNodeAt(300, 200);
    await user.click(printButton);

    const dialog = within(screen.getByRole("dialog", { name: "PDF・印刷設定" }));
    expect(dialog.getByRole("status")).toHaveTextContent("1ページ（1列 × 1行）");
    expect(dialog.queryByText("書き出すノードがありません。")).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "印刷画面を開く" })).toBeEnabled();
  });

  it("選択0件・複数選択では選択スコープを選べず、map と outline の両方で無効になる", async () => {
    const user = await renderViewNavigationEditor();
    expect(selectionScopeButton()).toBeDisabled();

    await navigateBySearch(user, "親ルート");
    expect(selectionScopeButton()).toBeEnabled();

    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(300, 200, { ctrlKey: true }));
      mockStageHandlers.pointerup?.(pointer(300, 200, { ctrlKey: true }));
    });
    expect(screen.getByRole("group", { name: /重要度（2件選択中/ })).toBeInTheDocument();
    expect(selectionScopeButton()).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "アウトライン" }));
    expect(selectionScopeButton()).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "マップ" }));

    // 選択解除（背景クリック相当）
    act(() => {
      mockStageHandlers.pointerdown?.(pointer(10, 10));
      mockStageHandlers.pointerup?.(pointer(10, 10));
    });
    expect(selectionScopeButton()).toBeDisabled();
  });

  it("選択スコープ中に選択解除すると全件へ戻る", async () => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await selectExportScope(user, "選択");

    expect(selectionScopeButton()).toHaveAttribute("aria-pressed", "true");
    expect(within(exportScopeGroup()).getByRole("button", { name: "全件" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    act(() => {
      mockStageHandlers.pointerdown?.(pointer(10, 10, { target: mockStage }));
      mockStageHandlers.pointerup?.(pointer(10, 10, { target: mockStage }));
    });

    expect(selectionScopeButton()).toBeDisabled();
    expect(within(exportScopeGroup()).getByRole("button", { name: "全件" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("選択スコープでは SVG・HTML・箇条書きが無効で、表示中では JSON・箇条書きが無効", async () => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");

    await selectExportScope(user, "選択");
    expect(screen.getByRole("button", { name: /SVG書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /HTML書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /PDF・印刷設定.*この書き出し対象では使えません/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /箇条書き書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /PNG書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Markdown書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /JSON書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /OPML書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /CSV書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /TSV書き出し/ })).toBeEnabled();

    await selectExportScope(user, "表示中");
    expect(screen.getByRole("button", { name: /JSON書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /箇条書き書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /SVG書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /HTML書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "PDF・印刷設定" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Markdown書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /OPML書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /CSV書き出し/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /TSV書き出し/ })).toBeEnabled();
  });

  it("visibleNodeIds が空のとき表示中書き出しを無効化する", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await selectExportScope(user, "表示中");

    const png = screen.getByRole("button", { name: /PNG書き出し/ });
    expect(png).toBeDisabled();
    expect(screen.getByRole("button", { name: /SVG書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /HTML書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /PDF・印刷設定.*書き出すノードがありません/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Markdown書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /OPML書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /CSV書き出し/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /TSV書き出し/ })).toBeDisabled();
    expect(png).toHaveAccessibleName(/書き出すノードがありません|表示中/);
  });

  it("選択スコープの JSON は根の parentId を null に正規化する", async () => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await selectExportScope(user, "選択");

    fireEvent.click(screen.getByRole("button", { name: /JSON書き出し/ }));
    const exported = JSON.parse(mockDownloadMapJson.mock.lastCall![0] as string) as ExportedMap;
    expect(exported.nodes.map((node) => node.label).sort()).toEqual([
      "内部ノード",
      "末端ノード",
      "集中する枝",
    ]);
    expect(exported.nodes.find((node) => node.label === "集中する枝")?.parentId).toBeNull();
    expect(exported.nodes.find((node) => node.label === "内部ノード")?.parentId).not.toBeNull();
  });

  it("選択スコープの JSON は、閉じた関連線・グループ・枝の配置だけを決まった並びで書き出す", async () => {
    const user = userEvent.setup();
    const initialJson = JSON.stringify({
      ...JSON.parse(viewNavigationJson) as object,
      relations: [
        { id: 10, fromId: 2, toId: 3, kind: "related", directed: false },
        { id: 11, fromId: 2, toId: 5, kind: "related", directed: false },
      ],
      groups: [
        { id: 20, nodeIds: [2, 3], label: "閉じた" },
        { id: 21, nodeIds: [3, 4, 5], label: "またぐ" },
      ],
      branchLayouts: [
        { nodeId: 3, direction: "tb" },
        { nodeId: 5, direction: "rl" },
      ],
    });
    await renderEditor({ storage: createTestStorageSession({ initialJson }) });
    await navigateBySearch(user, "集中する枝");
    await selectExportScope(user, "選択");

    fireEvent.click(screen.getByRole("button", { name: /JSON書き出し/ }));

    expect(mockDownloadMapJson.mock.lastCall![0]).toBe(
      `{
  "version": 3,
  "layoutMode": "manual",
  "nodes": [
    {
      "id": 2,
      "parentId": null,
      "x": 220,
      "y": 150,
      "width": 100,
      "height": 60,
      "label": "集中する枝",
      "importance": "low",
      "mapLinks": [
        {
          "targetMapId": "test-map",
          "targetNodeId": 5
        }
      ]
    },
    {
      "id": 3,
      "parentId": 2,
      "x": 340,
      "y": 200,
      "width": 100,
      "height": 60,
      "label": "内部ノード",
      "importance": "low"
    },
    {
      "id": 4,
      "parentId": 3,
      "x": 460,
      "y": 250,
      "width": 100,
      "height": 60,
      "label": "末端ノード",
      "importance": "low"
    }
  ],
  "branchLayouts": [
    {
      "nodeId": 3,
      "direction": "tb"
    }
  ],
  "relations": [
    {
      "id": 10,
      "fromId": 2,
      "toId": 3,
      "kind": "related",
      "directed": false
    }
  ],
  "groups": [
    {
      "id": 20,
      "nodeIds": [
        2,
        3
      ],
      "label": "閉じた"
    }
  ]
}
`,
    );
  });

  it.each([
    ["JSON", /JSON書き出し/, "JSONファイルを書き出しました。"],
    ["Markdown", /Markdown書き出し/, "Markdownファイルを書き出しました。"],
  ])("選択スコープの %s を書き出すと、結果を操作通知バーに出す", async (_format, buttonName, message) => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await selectExportScope(user, "選択");

    await user.click(screen.getByRole("button", { name: buttonName }));

    await waitFor(() => expect(screen.getByTestId("operation-notices")).toHaveTextContent(message));
  });

  it("選択スコープの JSON に、文書の配置の設定と現在のマップ名を渡す", async () => {
    const user = userEvent.setup();
    const layout = {
      layoutMode: "auto",
      treeDirection: "tb",
      layoutSpacing: { childGap: 120, siblingGap: 60 },
      layoutStyle: "radial",
    };
    const initialJson = JSON.stringify({ ...JSON.parse(viewNavigationJson) as object, ...layout });
    await renderEditor({ mapName: "旅行", storage: createTestStorageSession({ initialJson }) });
    await navigateBySearch(user, "集中する枝");
    await selectExportScope(user, "選択");

    fireEvent.click(screen.getByRole("button", { name: /JSON書き出し/ }));

    const [json, mapName] = mockDownloadMapJson.mock.lastCall!;
    expect(JSON.parse(json as string)).toMatchObject(layout);
    expect(mapName).toBe("旅行");
  });
});
