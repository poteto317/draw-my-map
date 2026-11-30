import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RefObject } from "react";
import { MapEditor } from "@/components/map/MapEditor";
import {
  mockNodePointerHandlers,
  mockStageBounds,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { createTestStorageSession, type TestStorageSession } from "@/testing/createTestStorageSession";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { pointerCoarseMediaQuery } from "@/domain/view/pointerCoarse";
import { narrowViewportMediaQuery } from "@/domain/view/narrowViewport";
import type { BrowserSpeechRecognition } from "@/domain/voice/speechRecognitionAdapter";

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

jest.mock("@/domain/voice/speechRecognitionAdapter", () => {
  const actual = jest.requireActual("@/domain/voice/speechRecognitionAdapter");
  const recognitionRef: { current: (BrowserSpeechRecognition & { emitFinal: (t: string) => void }) | null } = { current: null };
  return {
    ...actual,
    __recognitionRef: recognitionRef,
    createSpeechRecognitionAdapter: (callbacks: {
      onFinal: (text: string) => void;
    }) => {
      const handlers: { onresult: ((event: unknown) => void) | null; onend: (() => void) | null } = {
        onresult: null,
        onend: null,
      };
      const recognition = {
        lang: "",
        continuous: false,
        interimResults: false,
        start: jest.fn(() => {
          handlers.onend?.();
        }),
        stop: jest.fn(),
        abort: jest.fn(),
        get onresult() { return handlers.onresult; },
        set onresult(v) { handlers.onresult = v; },
        get onerror() { return null; },
        set onerror(_value) {},
        get onend() { return handlers.onend; },
        set onend(v) { handlers.onend = v; },
        emitFinal(text: string) {
          callbacks.onFinal(text);
        },
      };
      recognitionRef.current = recognition as typeof recognitionRef.current;
      handlers.onresult = (event: unknown) => {
        void event;
      };
      return {
        start: () => recognition.start(),
        stop: () => recognition.stop(),
        dispose: () => recognition.abort(),
      };
    },
    resolveSpeechRecognitionConstructor: () => function MockRecognition(this: BrowserSpeechRecognition) {
      return {} as BrowserSpeechRecognition;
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
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 50, y: 30, width: 100, height: 60 },
    { id: 2, parentId: 1, label: "子", importance: "low", x: 200, y: 30, width: 100, height: 60 },
  ],
});

type RenderEditorOptions = {
  storage?: TestStorageSession;
  dialogMouseClickedAtRef?: RefObject<number | null>;
};

async function renderEditor({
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
      storageMode="persistent"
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

function selectSingleRootNode() {
  act(() => {
    mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(300, 200));
    mockStageHandlers.pointerup?.(pointer(300, 200));
  });
}

function installMapEditorTouchToolbarMatchMedia(pointerCoarse: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: jest.fn((query: string) => ({
      matches:
        query === pointerCoarseMediaQuery()
          ? pointerCoarse
          : query === narrowViewportMediaQuery()
            ? false
            : false,
      media: query,
      onchange: null,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
      dispatchEvent: jest.fn(() => true),
    })),
  });
}

beforeEach(() => {
  resetMapStageTestRuntime();
  installMapEditorTouchToolbarMatchMedia(false);
});

describe("MapEditor touch floating toolbar", () => {
  it("coarse かつルートノード1件選択でタッチ簡易ツールバーを出す", async () => {
    installMapEditorTouchToolbarMatchMedia(true);
    await renderEditor();
    selectSingleRootNode();
    expect(screen.getByTestId("touch-floating-toolbar")).toBeInTheDocument();
  });

  it("fine ポインタではタッチ簡易ツールバーを出さない", async () => {
    installMapEditorTouchToolbarMatchMedia(false);
    await renderEditor();
    selectSingleRootNode();
    expect(screen.queryByTestId("touch-floating-toolbar")).not.toBeInTheDocument();
  });

  it("listening 中もツールバーは残し構造操作（子を追加・削除・その他）を無効", async () => {
    installMapEditorTouchToolbarMatchMedia(true);
    const user = userEvent.setup();
    await renderEditor();
    selectSingleRootNode();
    await user.click(screen.getByRole("button", { name: "音声入力" }));
    const toolbar = screen.getByTestId("touch-floating-toolbar");
    expect(toolbar).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "子を追加" })).toBeDisabled();
    expect(within(toolbar).getByRole("button", { name: "削除" })).toBeDisabled();
    expect(within(toolbar).getByRole("button", { name: "その他" })).toBeDisabled();
  });

  it("コンテキストメニュー表示中はタッチ簡易ツールバーを出さない", async () => {
    installMapEditorTouchToolbarMatchMedia(true);
    const contextMenuNodesJson = JSON.stringify({
      version: 3,
      layoutMode: "manual",
      nodes: [
        { id: 1, parentId: null, label: "ルート", importance: "high", x: 50, y: 30, width: 100, height: 60 },
      ],
    });
    await renderEditor({ storage: createTestStorageSession({ initialJson: contextMenuNodesJson }) });
    selectSingleRootNode();
    expect(screen.getByTestId("touch-floating-toolbar")).toBeInTheDocument();

    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });

    await waitFor(() => {
      expect(screen.getByRole("menu")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("touch-floating-toolbar")).not.toBeInTheDocument();
  });

  it("listening 中にツールバーの停止で listening を終了する（ヘッダー音声入力で開始）", async () => {
    installMapEditorTouchToolbarMatchMedia(true);
    const user = userEvent.setup();
    await renderEditor();
    selectSingleRootNode();
    await user.click(screen.getByRole("button", { name: "音声入力" }));
    expect(screen.getByRole("button", { name: "音声入力を停止" })).toBeInTheDocument();

    const toolbar = screen.getByTestId("touch-floating-toolbar");
    expect(toolbar.closest("[inert]")).toBeNull();
    await user.click(within(toolbar).getByRole("button", { name: "停止" }));

    expect(screen.getByRole("button", { name: "音声入力" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "音声入力を停止" })).not.toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "音声" })).toBeInTheDocument();
  });

  it("詳細を押すと詳細メモの編集タブへ切り替えて textarea にフォーカスする", async () => {
    installMapEditorTouchToolbarMatchMedia(true);
    const user = userEvent.setup();
    await renderEditor();
    selectSingleRootNode();

    const toolbar = screen.getByTestId("touch-floating-toolbar");
    await user.click(within(toolbar).getByRole("button", { name: "詳細" }));

    expect(screen.getByRole("tab", { name: "編集" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "詳細メモ" })).toHaveFocus();
  });

  it("関連線の相手選択中もツールバーを出し構造操作を無効にする", async () => {
    installMapEditorTouchToolbarMatchMedia(true);
    const user = userEvent.setup();
    await renderEditor({ storage: createTestStorageSession({ initialJson: twoNodesJson }) });
    selectSingleRootNode();
    expect(screen.getByTestId("touch-floating-toolbar")).toBeInTheDocument();

    const container = document.querySelector(".cursor-crosshair") as HTMLElement;
    mockStageBounds(container);
    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
    await waitFor(() => {
      expect(screen.getByRole("menu")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("menuitem", { name: "関連線を追加" }));

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "関連線の相手を選ぶ" })).toBeInTheDocument();
    });
    const toolbar = screen.getByTestId("touch-floating-toolbar");
    expect(toolbar).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "子を追加" })).toBeDisabled();
    expect(within(toolbar).getByRole("button", { name: "削除" })).toBeDisabled();
    expect(within(toolbar).getByRole("button", { name: "その他" })).toBeDisabled();
  });
});