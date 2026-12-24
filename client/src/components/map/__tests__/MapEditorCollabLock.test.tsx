import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MapEditor } from "@/components/map/MapEditor";
import {
  mockNodePointerHandlers,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import type { CollabSessionUi } from "@/domain/collab/collabSessionUi";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { createTestStorageSession } from "@/testing/createTestStorageSession";
import type { MapDocumentV3 } from "@/types/mapDocument";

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

const active: CollabSessionUi = { status: "active", sessionId: "s1", role: "owner" };
const connecting: CollabSessionUi = { status: "connecting" };
const reconnecting: CollabSessionUi = { status: "reconnecting", sessionId: "s1", since: 1 };

let mockCollabSession: CollabSessionUi = active;
const mockPushLocalDocumentJson = jest.fn<boolean, [string]>(() => true);
const mockOnLeaveCollab = jest.fn(async () => ({ ok: true as const, value: undefined }));
let capturedOnYjsDocument: ((document: MapDocumentV3) => void) | undefined;

jest.mock("@/hooks/useMapEditorCollab", () => {
  const { createCollabPresenceStore } = jest.requireActual<
    typeof import("@/hooks/collabPresenceStore")
  >("@/hooks/collabPresenceStore");
  const presenceStore = createCollabPresenceStore();
  return {
    useMapEditorCollab: (options: { onYjsDocument?: (document: MapDocumentV3) => void }) => {
      capturedOnYjsDocument = options.onYjsDocument;
      return {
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
        pushLocalDocumentJson: mockPushLocalDocumentJson,
        onStartCollab: async () => ({ ok: true as const, value: { sessionId: "s1" } }),
        onLeaveCollab: mockOnLeaveCollab,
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

function editorProps(): ComponentProps<typeof MapEditor> {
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
  mockCollabSession = active;
  mockPushLocalDocumentJson.mockClear();
  mockOnLeaveCollab.mockClear();
  capturedOnYjsDocument = undefined;
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, value: [] }),
  })) as unknown as typeof fetch;
});

afterEach(() => {
  delete (globalThis as { fetch?: typeof fetch }).fetch;
});

async function renderEditor() {
  const props = editorProps();
  const view = await renderReady(<MapEditor {...props} />);
  await waitFor(() => expect(mockPushLocalDocumentJson).toHaveBeenCalled());
  const switchTo = async (session: CollabSessionUi) => {
    mockCollabSession = session;
    await act(async () => {
      view.rerender(<MapEditor {...props} />);
    });
  };
  return { switchTo };
}

/** active に戻るたびの開始時 push から、今の文書を読む */
function pushedDocument(): MapDocumentV3 {
  return JSON.parse(mockPushLocalDocumentJson.mock.calls.at(-1)![0]) as MapDocumentV3;
}

function startDrag() {
  act(() => {
    mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(120, 130));
    mockStageHandlers.pointermove?.(pointer(240, 250));
  });
}

function endDrag() {
  act(() => {
    mockStageHandlers.pointerup?.(pointer(240, 250));
  });
}

describe("MapEditor の接続中の編集ロック", () => {
  it.each([
    ["connecting", connecting, COLLAB_MESSAGES.lockedWhileConnecting],
    ["reconnecting", reconnecting, COLLAB_MESSAGES.lockedWhileReconnecting],
  ])("%s は inert の外に状態を出し、ドラッグで文書が変わらない", async (_name, session, message) => {
    const { switchTo } = await renderEditor();
    await switchTo(session);

    const status = screen.getByTestId("collab-lock-status");
    expect(status.querySelector('[role="status"]')).toHaveTextContent(message);
    expect(status.closest("[inert]")).toBeNull();
    const leave = screen.queryByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked });
    if (session.status === "reconnecting") {
      fireEvent.click(leave!);
      expect(mockOnLeaveCollab).toHaveBeenCalledTimes(1);
    } else {
      expect(leave).toBeNull();
    }

    startDrag();
    endDrag();
    await switchTo(active);

    expect(screen.getByTestId("collab-lock-status").querySelector('[role="status"]')).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked })).toBeNull();
    expect(pushedDocument().nodes[0]?.x).toBe(100);
  });

  it("ドラッグ中に切断すると位置が戻り、再接続の投影が反映される", async () => {
    const { switchTo } = await renderEditor();
    startDrag();
    await switchTo(reconnecting);
    endDrag();
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.x).toBe(100);

    await switchTo(reconnecting);
    act(() => {
      capturedOnYjsDocument?.({
        version: 3,
        layoutMode: "manual",
        nodes: [
          { id: 1, parentId: null, label: "リモート更新", importance: "high", x: 120, y: 140, width: 100, height: 60 },
        ],
      });
    });
    await switchTo(active);
    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(140, 160));
      mockStageHandlers.pointerup?.(pointer(140, 160));
    });
    fireEvent.click(screen.getByRole("button", { name: "枝を複製" }));
    expect(pushedDocument().nodes[0]?.label).toBe("リモート更新");
  });

  it("切断中のツールバーの Undo は文書を変えない", async () => {
    const { switchTo } = await renderEditor();
    startDrag();
    endDrag();
    await switchTo(reconnecting);
    for (const button of screen.getAllByRole("button", { name: /元に戻す/ })) {
      fireEvent.click(button);
    }
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.x).not.toBe(100);
  });

  it("error は inert の外から退出でき、編集ロックは解ける", async () => {
    const { switchTo } = await renderEditor();
    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(120, 130));
      mockStageHandlers.pointerup?.(pointer(120, 130));
    });
    await switchTo(reconnecting);
    await switchTo({ status: "error", error: "connection-error" });
    const status = screen.getByTestId("collab-lock-status");
    expect(status).toHaveTextContent(COLLAB_MESSAGES.lockedAfterError);
    const leave = screen.getByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked });
    expect(leave.closest("[inert]")).toBeNull();
    fireEvent.click(leave);
    expect(mockOnLeaveCollab).toHaveBeenCalledTimes(1);
    // error はドラッグが始まらない（structureEditEnabled が false）ので、押せる重要度ボタンで確かめる
    fireEvent.click(screen.getByRole("button", { name: "重要度 低" }));
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.importance).toBe("low");
  });

  it("状態の live region は常に置いたままで、文言だけを差し替える", async () => {
    const { switchTo } = await renderEditor();
    const region = screen.getByTestId("collab-lock-status").querySelector('[role="status"]');
    expect(region).toBeEmptyDOMElement();
    expect(region?.closest("[inert]")).toBeNull();

    await switchTo(connecting);
    expect(screen.getByTestId("collab-lock-status").querySelector('[role="status"]')).toBe(region);
    expect(region).toHaveTextContent(COLLAB_MESSAGES.lockedWhileConnecting);

    await switchTo(active);
    expect(screen.getByTestId("collab-lock-status").querySelector('[role="status"]')).toBe(region);
    expect(region).toBeEmptyDOMElement();
  });

  it.each([
    ["reconnecting", reconnecting],
    ["error", { status: "error", error: "connection-error" } satisfies CollabSessionUi],
  ])("%s の退出が成功してボタンが消えたら、フォーカスを編集画面へ戻す", async (_name, session) => {
    const { switchTo } = await renderEditor();
    await switchTo(session);
    const leave = screen.getByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked });
    leave.focus();
    await act(async () => {
      fireEvent.click(leave);
    });
    await switchTo({ status: "idle" });

    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.closest("[data-map-id]")).not.toBeNull();
  });

  it("退出に失敗したら、フォーカスを動かさない", async () => {
    mockOnLeaveCollab.mockResolvedValueOnce({ ok: false, reason: "connection-error" } as never);
    const { switchTo } = await renderEditor();
    await switchTo(reconnecting);
    const leave = screen.getByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked });
    leave.focus();
    await act(async () => {
      fireEvent.click(leave);
    });
    expect(document.activeElement).toBe(leave);
  });

  it("接続エラー中に読み終えた JSON は取り込まない", async () => {
    const { switchTo } = await renderEditor();
    const input = document.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]')!;
    await switchTo({ status: "error", error: "connection-error" });
    const json = JSON.stringify({ version: 3, layoutMode: "manual", nodes: [] });
    const file = new File([json], "map.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => json });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    expect(await screen.findByText(`${COLLAB_MESSAGES.blockedByCollab}現在のマップは変更されていません。`)).toBeInTheDocument();
    await switchTo(active);
    expect(pushedDocument().nodes).toHaveLength(1);
  });

  it("詳細メモの入力中に切断すると下書きは捨て、確定済みの内容は残る", async () => {
    const { switchTo } = await renderEditor();
    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(120, 130));
      mockStageHandlers.pointerup?.(pointer(120, 130));
    });
    const note = () => screen.getByRole("textbox", { name: "詳細メモ" });
    fireEvent.focus(note());
    fireEvent.change(note(), { target: { value: "確定" } });
    fireEvent.blur(note());

    fireEvent.focus(note());
    fireEvent.change(note(), { target: { value: "確定と下書き" } });
    await switchTo(reconnecting);
    // 受け取った文書が手元と同じなら投影は省かれ、欄は作り直されない
    await switchTo(active);
    fireEvent.blur(note());

    expect(note()).toHaveValue("確定");
    await switchTo(reconnecting);
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.note).toBe("確定");
  });
});
