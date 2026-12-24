import {
  addNodeAt,
  renderEditor,
} from "@/components/map/testing/mapEditorSetup";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { MapEditor } from "@/components/map/MapEditor";
import type { CollabSessionUi } from "@/domain/collab/collabSessionUi";
import { seedUiPrefsDockAllVisible } from "@/testing/seedUiPrefsDockSlots";

const idle: CollabSessionUi = { status: "idle" };
const active: CollabSessionUi = { status: "active", sessionId: "s1", role: "owner" };
let mockCollabSession: CollabSessionUi = idle;

jest.mock("@/hooks/useMapEditorCollab", () => {
  const { createCollabPresenceStore } = jest.requireActual<
    typeof import("@/hooks/collabPresenceStore")
  >("@/hooks/collabPresenceStore");
  const presenceStore = createCollabPresenceStore();
  return {
    useMapEditorCollab: () => ({
      collabSession: mockCollabSession,
      participants: [],
      participantsState: "ready" as const,
      presenceStore,
      notice: null,
      noticeSequence: 0,
      startDisabledReason: null,
      canYjsUndo: false,
      canYjsRedo: false,
      yjsUndo: () => false,
      yjsRedo: () => false,
      pushLocalDocumentJson: () => true,
      onStartCollab: async () => ({ ok: true as const, value: { sessionId: "s1" } }),
      onLeaveCollab: async () => ({ ok: true as const, value: undefined }),
      onEndCollab: async () => ({ ok: true as const, value: undefined }),
      onRetryCollab: async () => ({ ok: true as const, value: { sessionId: "s1" } }),
      clearNotice: jest.fn(),
    }),
  };
});

beforeEach(() => {
  mockCollabSession = idle;
});

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function cancelDialog(name: string) {
  fireEvent.click(within(screen.getByRole("dialog", { name })).getByRole("button", { name: "キャンセル" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
}

function runPaletteCommand(query: string) {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const input = screen.getByRole("combobox", { name: "コマンドを検索" });
  fireEvent.change(input, { target: { value: query } });
  fireEvent.keyDown(input, { key: "Enter" });
}

describe("ダイアログを閉じた後のフォーカス", () => {
  // 枝の移動は pageBranchMove.test.tsx で確かめる
  it.each([
    ["一括置換", "一括置換"],
    ["箇条書きから追加", "箇条書きから追加"],
    ["OPML取り込み", "OPML取り込み"],
  ])("「%s」のボタンが無効になっていたら、「JSON書き出し」へ移す", async (openerName, dialogName) => {
    const { rerender, props } = await renderEditor();
    addNodeAt(300, 200);
    fireEvent.click(button(openerName));
    // 開いている間に共同編集が始まると、閉じた後もボタンは無効のまま
    mockCollabSession = active;
    await act(async () => rerender(<MapEditor {...props} />));

    cancelDialog(dialogName);

    expect(button(openerName)).toBeDisabled();
    expect(button("JSON書き出し")).toHaveFocus();
  });

  it("コマンドパレットから開いた一括置換は、ボタンが無ければ「JSON書き出し」へ移す", async () => {
    seedUiPrefsDockAllVisible(window.localStorage, ["exportJson"]);
    await renderEditor();
    addNodeAt(300, 200);
    runPaletteCommand("一括置換");

    cancelDialog("一括置換");

    expect(screen.queryByRole("button", { name: "一括置換" })).not.toBeInTheDocument();
    expect(button("JSON書き出し")).toHaveFocus();
  });

  it.each(["OPML取り込み", "CSV/TSV取り込み", "XMind取り込み", "FreeMind取り込み"])(
    "「%s」で開いたダイアログは、同じ形式のボタンへ戻す",
    async (name) => {
      await renderEditor();
      fireEvent.click(button(name));

      cancelDialog(name);

      expect(button(name)).toHaveFocus();
    },
  );
});
