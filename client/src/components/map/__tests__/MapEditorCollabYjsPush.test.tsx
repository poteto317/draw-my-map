import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps, RefObject } from "react";
import { MapEditor } from "@/components/map/MapEditor";
import {
  mockNodePointerHandlers,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { encodeMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
import type { MapDocumentV3 } from "@/types/mapDocument";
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

jest.mock("@/domain/persistence/mapDocumentCodec", () => {
  const actual = jest.requireActual<typeof import("@/domain/persistence/mapDocumentCodec")>(
    "@/domain/persistence/mapDocumentCodec",
  );
  return {
    ...actual,
    encodeMapDocumentJson: jest.fn(actual.encodeMapDocumentJson),
  };
});

const mockDownloadMapJson = jest.fn();
jest.mock("@/services/persistence/mapJsonDownload", () => ({
  downloadMapJson: (json: string, mapName: string) => mockDownloadMapJson(json, mapName),
}));

const mockPushLocalDocumentJson = jest.fn((_documentJson: string) => true);
let capturedOnYjsDocument: ((document: MapDocumentV3) => void) | undefined;

jest.mock("@/hooks/useMapEditorCollab", () => {
  const { createCollabPresenceStore } = jest.requireActual<
    typeof import("@/hooks/collabPresenceStore")
  >("@/hooks/collabPresenceStore");
  const presenceStore = createCollabPresenceStore();
  return {
    useMapEditorCollab: (options: {
      onYjsDocument?: (document: MapDocumentV3) => void;
    }) => {
      capturedOnYjsDocument = options.onYjsDocument;
      return {
        collabSession: { status: "active" as const, sessionId: "s1", role: "owner" as const },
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

type EditorProps = ComponentProps<typeof MapEditor>;

function editorProps(
  dialogMouseClickedAtRef: RefObject<number | null> = { current: null },
): EditorProps {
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
    onMoveBranchToMap: () => ({
      ok: true,
      remounted: false,
      notice: null,
      saveRetryNotice: null,
    }),
    onExtractBranchToNewMap: () => ({
      ok: true,
      remounted: false,
      notice: null,
      saveRetryNotice: null,
    }),
    shortcutsEnabled: true,
    dialogMouseClickedAtRef,
    pendingNavigation: null,
    onConsumePendingNavigation: () => {},
    onSwitchToMapTarget: () => {},
    brokenLinksDialogRequest: 0,
    onBrokenLinksDialogClosed: () => {},
    shareSession: { userId: "u1", email: "a@example.com" , displayName: null },
    shareSessionStatus: "ready",
    shareDialogOpen: false,
    onShareDialogOpenChange: () => {},
    onShareRequest: () => {},
    onShareLogin: () => {},
  };
}

beforeEach(() => {
  resetMapStageTestRuntime();
  mockPushLocalDocumentJson.mockClear();
  mockDownloadMapJson.mockClear();
  (encodeMapDocumentJson as jest.Mock).mockClear();
  capturedOnYjsDocument = undefined;
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, value: [] }),
  })) as unknown as typeof fetch;
});

afterEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as { fetch?: typeof fetch }).fetch;
});

describe("MapEditor Yjs 投影 → local push 抑止", () => {
  const projected: MapDocumentV3 = {
    version: 3,
    layoutMode: "manual",
    nodes: [
      {
        id: 1,
        parentId: null,
        label: "リモート更新",
        importance: "high",
        x: 120,
        y: 140,
        width: 100,
        height: 60,
      },
    ],
  };

  it("リモート／Undo 投影では pushLocalDocumentJson しない（COLLAB_LOCAL_ORIGIN 再書込防止）", async () => {
    await renderReady(<MapEditor {...editorProps()} />);
    await waitFor(() => {
      expect(screen.getByTestId("collab-control")).toBeInTheDocument();
    });
    expect(typeof capturedOnYjsDocument).toBe("function");
    mockPushLocalDocumentJson.mockClear();

    act(() => {
      capturedOnYjsDocument?.(projected);
    });

    // 投影は reset であり onContentCommitted を呼ばない。世代が違っても押し戻さない
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockPushLocalDocumentJson).not.toHaveBeenCalled();
  });

  it("投影後に再レンダーしても push しない（文字列一致ではなく適用世代）", async () => {
    const { rerender } = await renderReady(<MapEditor {...editorProps()} />);
    await waitFor(() => {
      expect(screen.getByTestId("collab-control")).toBeInTheDocument();
    });
    mockPushLocalDocumentJson.mockClear();

    act(() => {
      capturedOnYjsDocument?.(projected);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockPushLocalDocumentJson).not.toHaveBeenCalled();

    // 再レンダーしても開始時 push は繰り返さない。投影世代の文字列比較もしない
    await act(async () => {
      rerender(<MapEditor {...editorProps()} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockPushLocalDocumentJson).not.toHaveBeenCalled();
  });
});

describe("MapEditor 遅延シリアライズ（collab push・scoped）", () => {
  async function renderActiveEditor() {
    await renderReady(<MapEditor {...editorProps()} />);
    await waitFor(() => {
      expect(screen.getByTestId("collab-control")).toBeInTheDocument();
    });
  }

  it("開始時は getDocumentSnapshot を1回だけ push する", async () => {
    await renderActiveEditor();

    expect(mockPushLocalDocumentJson).toHaveBeenCalledTimes(1);
    expect(mockPushLocalDocumentJson.mock.calls[0]?.[0]).toEqual(expect.stringContaining("ルート"));
  });

  it("preview 中は push も serialize もせず、finish 後に確定内容を push する", async () => {
    await renderActiveEditor();
    mockPushLocalDocumentJson.mockClear();
    (encodeMapDocumentJson as jest.Mock).mockClear();

    act(() => {
      mockNodePointerHandlers[0]?.pointerdown?.(pointer(120, 130));
      mockStageHandlers.pointermove?.(pointer(200, 210));
      mockStageHandlers.pointermove?.(pointer(240, 250));
    });

    expect(mockPushLocalDocumentJson).not.toHaveBeenCalled();
    expect(encodeMapDocumentJson).not.toHaveBeenCalled();

    act(() => {
      mockStageHandlers.pointerup?.(pointer(240, 250));
    });

    expect(mockPushLocalDocumentJson).toHaveBeenCalledTimes(1);
    const pushed = JSON.parse(mockPushLocalDocumentJson.mock.calls[0][0]) as {
      nodes: Array<{ label: string; x: number }>;
    };
    expect(pushed.nodes[0]?.label).toBe("ルート");
    expect(pushed.nodes[0]?.x).not.toBe(100);
  });

  it("投影後の確定編集は getDocumentSnapshot の最新を push する（配線が無いと落ちる）", async () => {
    await renderActiveEditor();
    mockPushLocalDocumentJson.mockClear();

    const projected: MapDocumentV3 = {
      version: 3,
      layoutMode: "manual",
      nodes: [
        {
          id: 1,
          parentId: null,
          label: "リモート更新",
          importance: "high",
          x: 120,
          y: 140,
          width: 100,
          height: 60,
        },
      ],
    };
    act(() => {
      capturedOnYjsDocument?.(projected);
    });
    expect(mockPushLocalDocumentJson).not.toHaveBeenCalled();

    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(140, 160));
      mockStageHandlers.pointerup?.(pointer(140, 160));
    });
    fireEvent.click(screen.getByRole("button", { name: "枝を複製" }));

    expect(mockPushLocalDocumentJson).toHaveBeenCalledTimes(1);
    expect(mockPushLocalDocumentJson.mock.calls[0]?.[0]).toEqual(expect.stringContaining("リモート更新"));
  });

  it("scoped の JSON は書き出しクリック時だけ serialize する", async () => {
    await renderActiveEditor();
    (encodeMapDocumentJson as jest.Mock).mockClear();

    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(140, 160));
      mockStageHandlers.pointerup?.(pointer(140, 160));
    });
    fireEvent.click(within(screen.getByRole("group", { name: "書き出し対象" })).getByRole("button", { name: "選択" }));

    expect(encodeMapDocumentJson).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "JSON書き出し" }));

    expect(encodeMapDocumentJson).toHaveBeenCalledTimes(1);
    expect(mockDownloadMapJson).toHaveBeenCalledTimes(1);
    expect(mockDownloadMapJson.mock.calls[0]?.[0]).toEqual(expect.stringContaining("ルート"));
  });
});
