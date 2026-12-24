import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { MapEditor } from "@/components/map/MapEditor";
import {
  mockNodePointerHandlers,
  mockStageBounds,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import type { CollabSessionUi } from "@/domain/collab/collabSessionUi";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { createTestStorageSession } from "@/testing/createTestStorageSession";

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

jest.mock("@/domain/voice/speechRecognitionAdapter", () => ({
  ...jest.requireActual("@/domain/voice/speechRecognitionAdapter"),
  createSpeechRecognitionAdapter: () => ({ start: jest.fn(), stop: jest.fn(), dispose: jest.fn() }),
  resolveSpeechRecognitionConstructor: () => function MockRecognition() {},
}));

// 終了処理が済んだ後と同じ idle にする（active だと学習を開始できない）
const mockIdleSession: CollabSessionUi = { status: "idle" };
let capturedOnAskPublishAfterEnd: (() => void) | undefined;

jest.mock("@/hooks/useMapEditorCollab", () => {
  const { createCollabPresenceStore } = jest.requireActual<
    typeof import("@/hooks/collabPresenceStore")
  >("@/hooks/collabPresenceStore");
  const presenceStore = createCollabPresenceStore();
  return {
    useMapEditorCollab: (options: { onAskPublishAfterEnd?: () => void }) => {
      capturedOnAskPublishAfterEnd = options.onAskPublishAfterEnd;
      return {
        collabSession: mockIdleSession,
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
      };
    },
  };
});

const baseNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 100, y: 100, width: 100, height: 60 },
  ],
});

const twoNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 100, y: 100, width: 100, height: 60 },
    { id: 2, parentId: 1, label: "子", importance: "low", x: 300, y: 100, width: 100, height: 60 },
  ],
});

const tourJson = JSON.stringify({
  ...(JSON.parse(baseNodesJson) as Record<string, unknown>),
  tour: {
    version: 1,
    title: "案内",
    steps: [
      {
        id: "step-1",
        snapshot: {
          viewport: { offsetX: 0, offsetY: 0, scale: 1 },
          selectedNodeId: 1,
          selectedNodeIds: [1],
          focusRootId: null,
          collapsedNodeIds: [],
          resolutionMode: "auto",
          autoResolutionLevel: "all",
        },
      },
    ],
  },
});

type EditorProps = ComponentProps<typeof MapEditor>;

function editorProps(): EditorProps {
  const storage = createTestStorageSession({ initialJson: baseNodesJson });
  return {
    mapId: storage.session.mapId,
    mapName: "テスト",
    storageSession: storage.session,
    storageMode: "persistent",
    mapControls: null,
    exportButtonRef: { current: null },
    mapMoveTargets: [],
    libraryMeta: createEmptyMapLibraryMeta(),
    onMoveBranchToMap: () => ({ ok: true, remounted: false, notice: null, saveRetryNotice: null }),
    onExtractBranchToNewMap: () => ({ ok: true, remounted: false, notice: null, saveRetryNotice: null }),
    shortcutsEnabled: true,
    dialogMouseClickedAtRef: { current: null },
    pendingNavigation: null,
    onConsumePendingNavigation: () => {},
    onSwitchToMapTarget: () => {},
    brokenLinksDialogRequest: 0,
    onBrokenLinksDialogClosed: () => {},
    shareSession: { userId: "u1", email: "a@example.com", displayName: null },
    shareSessionStatus: "ready",
    shareDialogOpen: false,
    onShareDialogOpenChange: () => {},
    onShareRequest: () => {},
    onShareLogin: () => {},
  };
}

beforeEach(() => {
  resetMapStageTestRuntime();
  capturedOnAskPublishAfterEnd = undefined;
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, value: [] }),
  })) as unknown as typeof fetch;
});

afterEach(() => {
  delete (globalThis as { fetch?: typeof fetch }).fetch;
});

async function renderEditor(overrides: Partial<EditorProps> = {}) {
  let props = { ...editorProps(), ...overrides };
  const view = await renderReady(<MapEditor {...props} />);
  const update = async (next: Partial<EditorProps>) => {
    props = { ...props, ...next };
    await act(async () => {
      view.rerender(<MapEditor {...props} />);
    });
  };
  return { update };
}

function askPublish() {
  act(() => {
    capturedOnAskPublishAfterEnd!();
  });
}

function editorRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-map-id]")!;
}

function queryConfirm(): HTMLElement | null {
  return screen.queryByRole("dialog", { name: COLLAB_MESSAGES.publishConfirmTitle });
}

function confirmButton(name: string): HTMLElement {
  return within(queryConfirm()!).getByRole("button", { name });
}

function expectConfirmShownWithFocus() {
  expect(queryConfirm()).toBeInTheDocument();
  expect(confirmButton(COLLAB_MESSAGES.publishConfirmNo)).toHaveFocus();
  expect(editorRoot()).toHaveAttribute("inert");
}

describe("MapEditor の共同編集終了後の公開確認", () => {
  it("表示中だけ根を inert にする", async () => {
    await renderEditor();
    expect(editorRoot()).not.toHaveAttribute("inert");

    askPublish();
    expectConfirmShownWithFocus();
    expect(queryConfirm()!.closest("[inert]")).toBeNull();

    fireEvent.click(confirmButton(COLLAB_MESSAGES.publishConfirmNo));
    expect(queryConfirm()).not.toBeInTheDocument();
    expect(editorRoot()).not.toHaveAttribute("inert");
  });

  it("表示中は「元に戻す」のショートカットが動かず、閉じると動く", async () => {
    await renderEditor();
    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(120, 130));
      mockStageHandlers.pointerup?.(pointer(120, 130));
    });
    const low = () => screen.getByRole("button", { name: "重要度 低" });
    fireEvent.click(low());
    expect(low()).toHaveAttribute("aria-pressed", "true");

    askPublish();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(low()).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(confirmButton(COLLAB_MESSAGES.publishConfirmNo));
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(low()).toHaveAttribute("aria-pressed", "false");
  });

  it("「公開を更新する」で確認を閉じ、共有ダイアログを開くよう伝える", async () => {
    const onShareDialogOpenChange = jest.fn();
    await renderEditor({ onShareDialogOpenChange });
    askPublish();

    fireEvent.click(confirmButton(COLLAB_MESSAGES.publishConfirmYes));

    expect(onShareDialogOpenChange).toHaveBeenCalledTimes(1);
    expect(onShareDialogOpenChange).toHaveBeenCalledWith(true);
    expect(queryConfirm()).not.toBeInTheDocument();
  });

  it.each<[string, Partial<EditorProps>, Partial<EditorProps>]>([
    ["共有ダイアログ", { shareDialogOpen: true }, { shareDialogOpen: false }],
    ["シェルのダイアログ", { shortcutsEnabled: false }, { shortcutsEnabled: true }],
  ])("%sが開いている間は出さず、閉じると「あとで」にフォーカスして出す", async (_name, opened, closed) => {
    const { update } = await renderEditor();
    await update(opened);
    askPublish();
    expect(queryConfirm()).not.toBeInTheDocument();

    await update(closed);
    expectConfirmShownWithFocus();
  });

  it("編集画面のダイアログが開いている間は出さず、閉じると「あとで」にフォーカスして出す", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole("button", { name: "箇条書きから追加" }));
    const outlineDialog = screen.getByRole("dialog");
    askPublish();
    expect(queryConfirm()).not.toBeInTheDocument();

    await user.click(within(outlineDialog).getByRole("button", { name: "キャンセル" }));
    expect(outlineDialog).not.toBeInTheDocument();
    expectConfirmShownWithFocus();
  });

  it("学習中は学習のダイアログを閉じても出さず、学習を終えると出す", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole("button", { name: "学習を開始" }));
    await user.click(screen.getByRole("button", { name: "復習カード" }));
    askPublish();
    expect(queryConfirm()).not.toBeInTheDocument();

    const cards = screen.getByRole("dialog", { name: "復習カード" });
    await user.click(within(cards).getByRole("button", { name: "閉じる" }));
    expect(queryConfirm()).not.toBeInTheDocument();
    expect(editorRoot()).not.toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "学習を終了" }));
    expectConfirmShownWithFocus();
  });

  it("音声入力中は出さず、音声入力を終えると「あとで」にフォーカスして出す", async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole("button", { name: "音声入力" }));
    const stopButton = screen.getByRole("button", { name: "音声入力を停止" });
    askPublish();
    expect(queryConfirm()).not.toBeInTheDocument();

    await user.click(stopButton);
    expect(stopButton).not.toHaveAccessibleName("音声入力を停止");
    expectConfirmShownWithFocus();
  });

  it("関連線の相手の選択中は出さず、選択をやめると「あとで」にフォーカスして出す", async () => {
    const user = userEvent.setup();
    const storage = createTestStorageSession({ initialJson: twoNodesJson });
    await renderEditor({ mapId: storage.session.mapId, storageSession: storage.session });
    act(() => {
      mockNodePointerHandlers[0]?.pointerdown?.(pointer(120, 130));
      mockStageHandlers.pointerup?.(pointer(120, 130));
    });
    const canvas = document.querySelector<HTMLElement>(".cursor-crosshair")!;
    mockStageBounds(canvas);
    fireEvent.contextMenu(canvas, { clientX: 120, clientY: 130 });
    await user.click(await screen.findByRole("menuitem", { name: "関連線を追加" }));
    const picker = await screen.findByRole("dialog", { name: "関連線の相手を選ぶ" });
    askPublish();
    expect(queryConfirm()).not.toBeInTheDocument();

    await user.click(within(picker).getByRole("button", { name: "キャンセル" }));
    expect(picker).not.toBeInTheDocument();
    expectConfirmShownWithFocus();
  });

  it("プレゼンの再生中は出さず、終えると「あとで」にフォーカスして出す", async () => {
    const user = userEvent.setup();
    const storage = createTestStorageSession({ initialJson: tourJson });
    await renderEditor({ mapId: storage.session.mapId, storageSession: storage.session });
    await user.click(screen.getAllByRole("button", { name: "プレゼン開始" })[0]!);
    const playback = screen.getByRole("region", { name: "プレゼン再生" });
    askPublish();
    expect(queryConfirm()).not.toBeInTheDocument();

    await user.click(within(playback).getByRole("button", { name: "終了" }));
    expect(playback).not.toBeInTheDocument();
    expectConfirmShownWithFocus();
  });

  it("フォーカスが body のまま出た確認を「あとで」で閉じると、「JSON書き出し」へフォーカスを送る", async () => {
    await renderEditor();
    expect(document.body).toHaveFocus();
    askPublish();
    expectConfirmShownWithFocus();

    fireEvent.click(confirmButton(COLLAB_MESSAGES.publishConfirmNo));
    expect(queryConfirm()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "JSON書き出し" })).toHaveFocus();
  });
});
