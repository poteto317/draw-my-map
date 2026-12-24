import {
  renderEditor,
  selectCanvasNodeByLabel,
  stageContainer,
  viewNavigationJson,
} from "@/components/map/testing/mapEditorSetup";
import { fireEvent, screen } from "@testing-library/react";
import { MapEditor } from "@/components/map/MapEditor";
import { createTestStorageSession } from "@/testing/createTestStorageSession";

type RenderedEditor = Awaited<ReturnType<typeof renderEditor>>;

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function runPaletteCommand(query: string) {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const input = screen.getByRole("combobox", { name: "コマンドを検索" });
  fireEvent.change(input, { target: { value: query } });
  fireEvent.keyDown(input, { key: "Enter" });
}

// 枝の移動・分割・統合は app/__tests__、残りはそれぞれの機能のテストで確かめる
describe("ダイアログの中のマウスのクリックの記録", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    // AI 支援は開くと送信する。テストの後に応答が届いて状態が変わらないよう、待たせたままにする
    globalThis.fetch = jest.fn(() => new Promise<Response>(() => {}));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function selectBranch() {
    selectCanvasNodeByLabel("集中する枝");
  }

  function openBranchMenuItem(name: string) {
    selectBranch();
    fireEvent.contextMenu(stageContainer(), { clientX: 270, clientY: 180 });
    fireEvent.click(screen.getByRole("menuitem", { name }));
  }

  it.each<[string, (editor: RenderedEditor) => void]>([
    ["枝を別マップに切り出す", () => {
      openBranchMenuItem("枝を別マップに切り出す");
    }],
    ["一括置換", () => {
      fireEvent.click(button("一括置換"));
    }],
    ["重要度を提案", () => {
      selectBranch();
      fireEvent.click(button("重要度を提案…"));
    }],
    ["部品に登録", () => {
      selectBranch();
      runPaletteCommand("部品に登録");
    }],
    ["関連線の相手を選ぶ", () => {
      openBranchMenuItem("関連線を追加");
    }],
    ["OPML取り込み", () => {
      fireEvent.click(button("OPML取り込み"));
    }],
    ["ツアー", () => {
      fireEvent.click(button("ツアー"));
    }],
    ["全マップ検索", () => {
      runPaletteCommand("全マップ検索");
    }],
    ["リンク切れの確認", ({ rerender, props }) => {
      rerender(<MapEditor {...props} brokenLinksDialogRequest={1} />);
    }],
    ["PDF・印刷設定", () => {
      fireEvent.click(button("PDF・印刷設定"));
    }],
  ])("「%s」でクリックの時刻を記録する", async (dialogName, open) => {
    const dialogMouseClickedAtRef: { current: number | null } = { current: null };
    const editor = await renderEditor({
      storage: createTestStorageSession({ initialJson: viewNavigationJson }),
      dialogMouseClickedAtRef,
    });
    open(editor);
    const dialog = screen.getByRole("dialog", { name: dialogName });
    dialogMouseClickedAtRef.current = null;

    fireEvent.click(dialog, { detail: 1 });

    expect(dialogMouseClickedAtRef.current).toEqual(expect.any(Number));
  });
});
