import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MAP_LEARN_MESSAGES } from "@/domain/map/mapLearnGuards";
import { LEARN_LABEL_PLACEHOLDER } from "@/domain/map/mapLearnMode";
import userEvent from "@testing-library/user-event";
import type { RefObject } from "react";
import { MapEditor } from "@/components/map/MapEditor";
import {
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { createTestStorageSession, type TestStorageSession } from "@/testing/createTestStorageSession";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";

jest.mock("pixi.js", () => {
  const runtime = jest.requireActual<typeof import("@/components/map/testing/mapStageTestRuntime")>(
    "@/components/map/testing/mapStageTestRuntime",
  );
  return runtime.createMockPixiModule();
});

jest.mock("@/services/illustration/illustrationGeneration", () => {
  const actual = jest.requireActual("@/services/illustration/illustrationGeneration");
  return { ...actual, generateIllustrationThumbnail: jest.fn() };
});

jest.mock("@/services/imageExport/mapTextMeasurement", () => ({
  createMapTextMeasurer: () => (text: string) => text.length * 8,
}));

const baseNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 100, y: 100, width: 100, height: 60 },
    { id: 2, parentId: 1, label: "子", importance: "low", x: 220, y: 100, width: 100, height: 60 },
  ],
});

const rootOnlyNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 100, y: 100, width: 100, height: 60 },
  ],
});

// 親子1組につき1枚なので、復習カードは2枚できる
const twoChildrenNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 100, y: 100, width: 100, height: 60 },
    { id: 2, parentId: 1, label: "子1", importance: "low", x: 220, y: 100, width: 100, height: 60 },
    { id: 3, parentId: 1, label: "子2", importance: "low", x: 220, y: 200, width: 100, height: 60 },
  ],
});

const threePromptsNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 8, parentId: null, label: "日本", importance: "high", x: 100, y: 100, width: 100, height: 60 },
    { id: 3, parentId: 8, label: "関東", importance: "low", x: 220, y: 100, width: 100, height: 60 },
    { id: 7, parentId: 3, label: "神奈川県", importance: "low", x: 340, y: 100, width: 100, height: 60 },
    { id: 5, parentId: 7, label: "横浜市", importance: "low", x: 460, y: 100, width: 100, height: 60 },
  ],
});

function jsonWithTour(offsets: number[]) {
  const base = JSON.parse(baseNodesJson) as Record<string, unknown>;
  return JSON.stringify({
    ...base,
    tour: {
      version: 1,
      title: "案内",
      steps: offsets.map((offsetX, index) => ({
        id: `step-${index + 1}`,
        snapshot: {
          viewport: { offsetX, offsetY: 0, scale: 1 },
          selectedNodeId: 1,
          selectedNodeIds: [1],
          focusRootId: null,
          collapsedNodeIds: [],
          resolutionMode: "auto",
          autoResolutionLevel: "all",
        },
      })),
    },
  });
}

type RenderEditorOptions = {
  storageMode?: "persistent" | "protected";
  storage?: TestStorageSession;
  dialogMouseClickedAtRef?: RefObject<number | null>;
};

async function renderEditor({
  storageMode = "persistent",
  storage = createTestStorageSession({ initialJson: baseNodesJson }),
  dialogMouseClickedAtRef = { current: null },
}: RenderEditorOptions = {}) {
  return renderReady(
    <MapEditor
      mapId={storage.session.mapId}
      exportButtonRef={{ current: null }}
      mapMoveTargets={[
        {
          id: storage.session.mapId,
          name: "テストのマップ",
          createdAt: "2026-10-31T00:00:00.000Z",
          updatedAt: "2026-10-31T00:00:00.000Z",
        },
      ]}
      libraryMeta={createEmptyMapLibraryMeta()}
      onMoveBranchToMap={() => ({ ok: false, notice: { kind: "error", message: "移動先がありません。" } })}
      onExtractBranchToNewMap={() => ({ ok: false, notice: { kind: "error", message: "切り出せません。" } })}
      mapName="テストのマップ"
      storageSession={storage.session}
      storageMode={storageMode}
      mapControls={null}
      shortcutsEnabled
      dialogMouseClickedAtRef={dialogMouseClickedAtRef}
      onSaveCurrentAsNewMap={undefined}
      pendingNavigation={null}
      onConsumePendingNavigation={() => {}}
      onSwitchToMapTarget={() => {}}
      brokenLinksDialogRequest={0}
      onBrokenLinksDialogClosed={() => {}}
      shareSession={null}
      shareSessionStatus="ready"
      shareDialogOpen={false}
      onShareDialogOpenChange={() => {}}
      onShareRequest={() => {}}
      onShareLogin={() => {}}
    />,
  );
}

function editorRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-map-id]")!;
}

function learnButton(): HTMLElement {
  return screen.getByRole("button", { name: "学習を開始" });
}

function presentationStartButton(): HTMLElement {
  return screen.getAllByRole("button", { name: "プレゼン開始" })[0]!;
}

beforeEach(() => {
  resetMapStageTestRuntime();
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("MapEditor learn mode", () => {
  it("学習開始後は根 inert なし・終了で戻る（inventory §0）", async () => {
    await renderEditor();
    const user = userEvent.setup();
    await user.click(learnButton());
    expect(screen.getByRole("button", { name: "学習を終了" })).toBeInTheDocument();
    expect(editorRoot()).not.toHaveAttribute("inert");
    await user.click(screen.getByRole("button", { name: "学習を終了" }));
    expect(learnButton()).toBeInTheDocument();
  });

  it("学習中はプレゼン開始不可、プレゼン中は学習開始不可（L1 相互排他）", async () => {
    const user = userEvent.setup();
    const storage = createTestStorageSession({ initialJson: jsonWithTour([0]) });
    await renderEditor({ storage });
    await user.click(learnButton());
    expect(presentationStartButton()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "学習を終了" }));
    await user.click(presentationStartButton());
    expect(learnButton()).toBeDisabled();
  });

  it("学習中は構造編集の代表ボタンが無効", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(learnButton());
    expect(screen.getByRole("button", { name: "枝の階層を下げる" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "選択中のノードだけ削除" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "元に戻す" })).toBeDisabled();
  });

  it("保護中は進捗リセット不可", async () => {
    const user = userEvent.setup();
    await renderEditor({ storageMode: "protected" });
    await user.click(learnButton());
    const reset = screen.getByRole("button", { name: "進捗をリセット" });
    expect(reset).toBeDisabled();
  });

  it("学習中アウトラインでダブルクリックしてもラベル編集を開かず Enter で開示する", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole("button", { name: "アウトライン" }));
    await user.click(learnButton());
    const childRow = screen.getByRole("button", { name: `階層2・${LEARN_LABEL_PLACEHOLDER}` });
    await user.click(childRow);
    fireEvent.doubleClick(childRow);
    expect(screen.queryByRole("textbox", { name: "ラベル編集" })).not.toBeInTheDocument();
    fireEvent.keyDown(childRow, { key: "Enter" });
    expect(screen.getByRole("button", { name: "階層2・子" })).toBeInTheDocument();
  });

  it("学習中にヘッダーの学習を終了へフォーカスして Enter すると終了する", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(learnButton());
    screen.getByRole("button", { name: "学習を終了" }).focus();
    await user.keyboard("{Enter}");
    expect(learnButton()).toBeInTheDocument();
  });

  it("復習カードパネル表示中はグローバル Enter で開示しない", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole("button", { name: "アウトライン" }));
    await user.click(learnButton());
    await user.click(screen.getByRole("button", { name: "復習カードを生成" }));
    await user.click(screen.getByRole("button", { name: "復習カード" }));
    const dialog = screen.getByRole("dialog", { name: "復習カード" });
    const childRow = screen.getByRole("button", { name: `階層2・${LEARN_LABEL_PLACEHOLDER}` });
    await user.click(childRow);
    const prompt = within(dialog).getByText(/の下にある項目は？/);
    await user.click(prompt);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByRole("button", { name: `階層2・${LEARN_LABEL_PLACEHOLDER}` })).toBeInTheDocument();
  });

  it.each([
    ["復習カード", "復習カード", "閉じる"],
    ["進捗をリセット", "学習の進捗をリセット", "キャンセル"],
    ["進捗をリセット", "学習の進捗をリセット", "リセット"],
  ])("「%s」で開いたダイアログを「%s」の「%s」で閉じると、開いたボタンへフォーカスが戻る", async (openerName, dialogName, closeName) => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(learnButton());
    const opener = screen.getByRole("button", { name: openerName });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: dialogName });
    await user.click(within(dialog).getByRole("button", { name: closeName }));
    expect(screen.queryByRole("dialog", { name: dialogName })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it.each([
    ["復習カード", "復習カード", "閉じる"],
    ["進捗をリセット", "学習の進捗をリセット", "キャンセル"],
  ])("「%s」で開いた「%s」の「%s」をマウスで押すと、クリックの時刻を記録する", async (openerName, dialogName, closeName) => {
    const user = userEvent.setup();
    const dialogMouseClickedAtRef: { current: number | null } = { current: null };
    await renderEditor({ dialogMouseClickedAtRef });
    await user.click(learnButton());
    await user.click(screen.getByRole("button", { name: openerName }));
    expect(dialogMouseClickedAtRef.current).toBeNull();
    const dialog = screen.getByRole("dialog", { name: dialogName });
    await user.click(within(dialog).getByRole("button", { name: closeName }));
    expect(dialogMouseClickedAtRef.current).toEqual(expect.any(Number));
  });

  it.each([
    ["復習カード", "復習カード", "閉じる"],
    ["進捗をリセット", "学習の進捗をリセット", "キャンセル"],
  ])("フォーカスが body のまま「%s」で開いた「%s」を「%s」で閉じると、学習ボタンへフォーカスを送る", async (openerName, dialogName, closeName) => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(learnButton());
    const learnEndButton = screen.getByRole("button", { name: "学習を終了" });
    learnEndButton.blur();
    expect(document.body).toHaveFocus();
    // fireEvent.click は、押したボタンへフォーカスを移さない
    fireEvent.click(screen.getByRole("button", { name: openerName }));
    const dialog = screen.getByRole("dialog", { name: dialogName });
    fireEvent.click(within(dialog).getByRole("button", { name: closeName }));
    expect(screen.queryByRole("dialog", { name: dialogName })).not.toBeInTheDocument();
    expect(learnEndButton).toHaveFocus();
  });

  it.each([
    ["復習カード", "復習カード", "閉じる"],
    ["進捗をリセット", "学習の進捗をリセット", "キャンセル"],
  ])("「%s」で開いた「%s」を表示している間だけ、根を inert にする", async (openerName, dialogName, closeName) => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(learnButton());
    expect(editorRoot()).not.toHaveAttribute("inert");
    await user.click(screen.getByRole("button", { name: openerName }));
    const dialog = screen.getByRole("dialog", { name: dialogName });
    expect(editorRoot()).toHaveAttribute("inert");
    expect(dialog.closest("[inert]")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: closeName }));
    expect(editorRoot()).not.toHaveAttribute("inert");
  });

  it.each(["復習カード", "進捗をリセット"])(
    "「%s」のボタンは、押し続けた Enter・Space だけを止める",
    async (openerName) => {
      const user = userEvent.setup();
      await renderEditor();
      await user.click(learnButton());
      const opener = screen.getByRole("button", { name: openerName });
      for (const key of ["Enter", " "]) {
        expect(fireEvent.keyDown(opener, { key, repeat: true })).toBe(false);
        expect(fireEvent.keyDown(opener, { key })).toBe(true);
      }
    },
  );

  async function openReviewCards(initialJson: string): Promise<{
    user: ReturnType<typeof userEvent.setup>;
    dialog: HTMLElement;
  }> {
    const user = userEvent.setup();
    await renderEditor({ storage: createTestStorageSession({ initialJson }) });
    const dock = screen.getByRole("toolbar", { name: "編集ドック" });
    const learnControl = (name: string) =>
      within(dock.querySelector<HTMLElement>('[data-slot-id="learnMode"]')!).getByRole("button", { name });
    await user.click(learnControl("学習を開始"));
    await user.click(learnControl("復習カードを生成"));
    await user.click(learnControl("復習カード"));
    return { user, dialog: screen.getByRole("dialog", { name: "復習カード" }) };
  }

  it("復習カードを開いた直後の → で次のカードへ進む", async () => {
    const { user, dialog } = await openReviewCards(twoChildrenNodesJson);
    expect(within(dialog).getByText("1 / 2")).toBeInTheDocument();
    await user.keyboard("{ArrowRight}");
    expect(within(dialog).getByText("2 / 2")).toBeInTheDocument();
  });

  it("復習カードの「次へ」「前へ」で番号と質問が順に切り替わる", async () => {
    const { user, dialog } = await openReviewCards(threePromptsNodesJson);
    const panel = within(dialog);
    const expectCard = (position: number, parent: string) => {
      expect(panel.getByText(`${position} / 3`)).toBeInTheDocument();
      expect(panel.getByText(`「${parent}」の下にある項目は？`)).toBeInTheDocument();
    };

    expectCard(1, "日本");
    expect(panel.getByRole("button", { name: "前へ" })).toBeDisabled();
    await user.click(panel.getByRole("button", { name: "次へ" }));
    expectCard(2, "関東");
    await user.click(panel.getByRole("button", { name: "次へ" }));
    expectCard(3, "神奈川県");
    expect(panel.getByRole("button", { name: "次へ" })).toBeDisabled();
    await user.click(panel.getByRole("button", { name: "前へ" }));
    expectCard(2, "関東");
    await user.click(panel.getByRole("button", { name: "前へ" }));
    expectCard(1, "日本");
  });

  it("復習カードを開いた直後の Space で表裏が1回だけ切り替わる", async () => {
    const { user, dialog } = await openReviewCards(twoChildrenNodesJson);
    expect(within(dialog).getByText("「ルート」の下にある項目は？")).toBeInTheDocument();
    // ボタンとフックの両方が切り替えると、問題の面に戻ってしまう
    await user.keyboard(" ");
    expect(within(dialog).getByText("子1")).toBeInTheDocument();
    await user.keyboard(" ");
    expect(within(dialog).getByText("「ルート」の下にある項目は？")).toBeInTheDocument();
  });

  it("復習カードの生成に失敗した文言を、inert の外のパネル内の status に出す", async () => {
    const user = userEvent.setup();
    await renderEditor({ storage: createTestStorageSession({ initialJson: rootOnlyNodesJson }) });
    await user.click(learnButton());
    await user.click(screen.getByRole("button", { name: "復習カード" }));
    const dialog = screen.getByRole("dialog", { name: "復習カード" });
    const status = within(dialog).getByRole("status");
    expect(status).toBeEmptyDOMElement();

    const generate = within(dialog).getByRole("button", { name: "復習カードを生成" });
    await user.click(generate);
    await waitFor(() => expect(status).toHaveTextContent(MAP_LEARN_MESSAGES.noReviewCards));
    expect(status.closest("[inert]")).toBeNull();

    // 続けて失敗しても読み上げられるよう、一度空にして入れ直す
    fireEvent.click(generate);
    expect(status).toBeEmptyDOMElement();
    await waitFor(() => expect(status).toHaveTextContent(MAP_LEARN_MESSAGES.noReviewCards));
  });

  it("復習カードを開く前の通知は、パネルに出さない", async () => {
    const user = userEvent.setup();
    await renderEditor({ storage: createTestStorageSession({ initialJson: rootOnlyNodesJson }) });
    await user.click(learnButton());
    await user.click(screen.getByRole("button", { name: "復習カードを生成" }));
    expect(screen.getByText(MAP_LEARN_MESSAGES.noReviewCards)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "復習カード" }));
    const dialog = screen.getByRole("dialog", { name: "復習カード" });
    // パネルの文言は次のフレームで入るので、1フレーム待ってから確かめる
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(within(dialog).getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByText(MAP_LEARN_MESSAGES.noReviewCards)).not.toBeInTheDocument();
  });
});
