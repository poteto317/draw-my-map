import { act, renderHook, waitFor } from "@testing-library/react";
import type { InsertForestResult } from "@/hooks/useNodes";
import { useMapEditorVoice } from "@/hooks/useMapEditorVoice";
import { nodesSelection } from "@/domain/map/mapCanvasSelectionGuards";
import { groupSelection, relationSelection } from "@/testing/mapCanvasSelections";
import { MAP_VOICE_MESSAGES } from "@/domain/map/mapVoiceGuards";
import {
  NODE_NOTE_MAX_LENGTH,
  planVoiceNoteAppend,
} from "@/domain/nodes/nodeNote";
import type { BrowserSpeechRecognition } from "@/domain/voice/speechRecognitionAdapter";
import { mockSttFetch } from "@/testing/mockSttFetch";
import type { Node } from "@/types/node";

jest.mock("@/domain/nodes/nodeNote", () => {
  const actual = jest.requireActual<typeof import("@/domain/nodes/nodeNote")>(
    "@/domain/nodes/nodeNote",
  );
  return {
    ...actual,
    planVoiceNoteAppend: jest.fn(actual.planVoiceNoteAppend),
  };
});

const planVoiceNoteAppendMock = planVoiceNoteAppend as jest.MockedFunction<
  typeof planVoiceNoteAppend
>;

function createRecognitionMock() {
  const handlers: {
    onresult: ((event: unknown) => void) | null;
    onend: (() => void) | null;
  } = {
    onresult: null,
    onend: null,
  };
  const recognition: BrowserSpeechRecognition & {
    emitFinal: (text: string) => void;
  } = {
    lang: "",
    continuous: false,
    interimResults: false,
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    get onresult() {
      return handlers.onresult;
    },
    set onresult(v) {
      handlers.onresult = v;
    },
    get onerror() {
      return null;
    },
    set onerror(_value) {},
    get onend() {
      return handlers.onend;
    },
    set onend(v) {
      handlers.onend = v;
    },
    emitFinal(text: string) {
      handlers.onresult?.({
        results: { length: 1, 0: { isFinal: true, 0: { transcript: text } } },
      });
    },
  };
  return recognition;
}

const baseStartGuard = {
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
  learningActive: false,
  playingPresentation: false,
  modalBlockingVoiceStart: false,
  canvasSelection: nodesSelection([]),
  relationPartnerOpen: false,
};

function sampleNode(id: number, overrides: Partial<Node> = {}): Node {
  return {
    id,
    parentId: null,
    x: 0,
    y: 0,
    width: 80,
    height: 40,
    label: `node-${id}`,
    importance: "medium",
    ...overrides,
  };
}

type MemoVoiceHarness = {
  mapId?: string;
  selectedNodeId?: number | null;
  selectedNodeIds?: readonly number[];
  nodes?: readonly Node[];
  noteEditorFocused?: boolean;
  previewNodeNote?: jest.Mock<boolean, [number, string]>;
  getCurrentState?: () => { nodes: readonly Node[] };
  voiceDestinationAfterStart?: "memo";
  startGuard?: Partial<typeof baseStartGuard>;
};

async function startMemoListening(harness: MemoVoiceHarness = {}) {
  const recognition = createRecognitionMock();
  const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({
    ok: true,
    rootId: 99,
    count: 1,
  }));
  const selectNode = jest.fn();
  const nodes = harness.nodes ?? [sampleNode(1, { note: "既存" })];
  const previewNodeNote = harness.previewNodeNote ?? jest.fn(() => true);
  const getCurrentState = harness.getCurrentState ?? (() => ({ nodes }));

  const { result, rerender } = renderHook(
    (props: MemoVoiceHarness) =>
      useMapEditorVoice({
        mapId: props.mapId ?? "map-1",
        documentRevision: 1,
        insertForest: insertForest as never,
        selectNode,
        selectedNodeId: props.selectedNodeId ?? 1,
        selectedNodeIds: props.selectedNodeIds ?? [1],
        getCurrentState: props.getCurrentState ?? getCurrentState,
        previewNodeNote: props.previewNodeNote ?? previewNodeNote,
        noteEditorFocused: props.noteEditorFocused ?? false,
        startGuard: { ...baseStartGuard, ...props.startGuard },
        exclusiveStopRequested: false,
        adapterOptions: { createInstance: () => recognition },
        fetchImpl: mockSttFetch(),
      }),
    {
      initialProps: {
        ...harness,
        mapId: harness.mapId ?? "map-1",
        selectedNodeId: harness.selectedNodeId ?? 1,
        selectedNodeIds: harness.selectedNodeIds ?? [1],
        noteEditorFocused: harness.noteEditorFocused ?? false,
        startGuard: harness.startGuard,
      },
    },
  );

  await act(async () => {
    await result.current.startVoiceFromPalette();
  });

  if (harness.voiceDestinationAfterStart === "memo") {
    act(() => {
      result.current.setVoiceDestination("memo");
    });
  }

  return {
    result,
    rerender,
    recognition,
    insertForest,
    selectNode,
    previewNodeNote,
    getCurrentState,
    nodes,
  };
}

describe("useMapEditorVoice", () => {
  beforeEach(() => {
    const actual = jest.requireActual<typeof import("@/domain/nodes/nodeNote")>(
      "@/domain/nodes/nodeNote",
    );
    planVoiceNoteAppendMock.mockImplementation(actual.planVoiceNoteAppend);
  });

  it("排他入室で stopForExclusive を呼び通知する", async () => {
    const recognition = createRecognitionMock();
    const { result, rerender } = renderHook(
      (exclusiveStopRequested: boolean) =>
        useMapEditorVoice({
          mapId: "map-1",
          documentRevision: 1,
          insertForest: jest.fn(() => ({
            ok: true,
            rootId: 1,
            count: 1,
          })) as never,
          selectNode: jest.fn(),
          selectedNodeId: null,
          selectedNodeIds: [],
          startGuard: baseStartGuard,
          exclusiveStopRequested,
          adapterOptions: { createInstance: () => recognition },
          fetchImpl: mockSttFetch(),
        }),
      { initialProps: false },
    );
    await act(async () => {
      await expect(result.current.startVoiceFromPalette()).resolves.toBe(true);
    });
    act(() => {
      rerender(true);
    });
    await waitFor(() => {
      expect(result.current.listening).toBe(false);
      expect(result.current.voiceNotice?.message).toBe(
        MAP_VOICE_MESSAGES.stoppedExclusive,
      );
    });
  });

  it("insert 失敗時は formatOutlineInsertFailure の文言を出す", async () => {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({
      ok: false,
      reason: "parent-missing",
    }));
    const { result } = renderHook(() =>
      useMapEditorVoice({
        mapId: "map-1",
        documentRevision: 1,
        insertForest: insertForest as never,
        selectNode: jest.fn(),
        selectedNodeId: 1,
        selectedNodeIds: [1],
        startGuard: baseStartGuard,
        exclusiveStopRequested: false,
        adapterOptions: { createInstance: () => recognition },
        fetchImpl: mockSttFetch(),
      }),
    );
    await act(async () => {
      await result.current.startVoiceFromPalette();
    });
    act(() => {
      recognition.emitFinal("子ノード");
    });
    expect(result.current.voiceNotice?.kind).toBe("error");
    expect(result.current.voiceNotice?.message).toContain("追加できません");
  });

  it("Web Speech が無く STT が利用可能なら開始ガードは通る", async () => {
    const fetchImpl = mockSttFetch(true);
    const { result } = renderHook(() =>
      useMapEditorVoice({
        mapId: "map-1",
        documentRevision: 1,
        insertForest: jest.fn(() => ({
          ok: true,
          rootId: 1,
          count: 1,
        })) as never,
        selectNode: jest.fn(),
        selectedNodeId: null,
        selectedNodeIds: [],
        startGuard: baseStartGuard,
        exclusiveStopRequested: false,
        adapterOptions: { createInstance: () => null },
        fetchImpl,
      }),
    );
    await waitFor(() => {
      expect(result.current.canVoiceInputStart).toBe(true);
      expect(result.current.voiceStartDisabledReason).toBeNull();
    });
  });

  it("STT 利用可でも開始に失敗したときは unsupported 通知を出さない", async () => {
    const fetchImpl = mockSttFetch(true);
    const { result } = renderHook(() =>
      useMapEditorVoice({
        mapId: "map-1",
        documentRevision: 1,
        insertForest: jest.fn(() => ({
          ok: true,
          rootId: 1,
          count: 1,
        })) as never,
        selectNode: jest.fn(),
        selectedNodeId: null,
        selectedNodeIds: [],
        startGuard: baseStartGuard,
        exclusiveStopRequested: false,
        adapterOptions: { createInstance: () => null },
        fetchImpl,
      }),
    );
    await waitFor(() => expect(result.current.canVoiceInputStart).toBe(true));
    await act(async () => {
      await expect(result.current.startVoiceFromPalette()).resolves.toBe(false);
    });
    expect(result.current.voiceNotice?.message).not.toBe(
      MAP_VOICE_MESSAGES.unsupported,
    );
  });

  it("mapId 変更で voiceDestination が node にリセットする", async () => {
    const recognition = createRecognitionMock();
    const { result, rerender } = renderHook(
      ({ mapId }: { mapId: string }) =>
        useMapEditorVoice({
          mapId,
          documentRevision: 1,
          insertForest: jest.fn(() => ({
            ok: true,
            rootId: 1,
            count: 1,
          })) as never,
          selectNode: jest.fn(),
          selectedNodeId: 1,
          selectedNodeIds: [1],
          getCurrentState: () => ({ nodes: [sampleNode(1)] }),
          previewNodeNote: jest.fn(() => true),
          noteEditorFocused: false,
          startGuard: baseStartGuard,
          exclusiveStopRequested: false,
          adapterOptions: { createInstance: () => recognition },
          fetchImpl: mockSttFetch(),
        }),
      { initialProps: { mapId: "map-a" } },
    );
    act(() => {
      result.current.setVoiceDestination("memo");
    });
    expect(result.current.voiceDestination).toBe("memo");
    rerender({ mapId: "map-b" });
    expect(result.current.voiceDestination).toBe("node");
  });

  it("memo + グループ選択中は notice を出し preview しない", async () => {
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const { result, recognition, rerender } = await startMemoListening({
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    rerender({
      mapId: "map-1",
      selectedNodeId: 1,
      selectedNodeIds: [1],
      noteEditorFocused: false,
      startGuard: { canvasSelection: groupSelection(10) },
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoNeedsSingleSelection,
    );
    expect(previewNodeNote).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo + 関連線選択中は notice を出し preview しない", async () => {
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const { result, recognition, rerender } = await startMemoListening({
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    rerender({
      mapId: "map-1",
      selectedNodeId: 1,
      selectedNodeIds: [1],
      noteEditorFocused: false,
      startGuard: { canvasSelection: relationSelection(5) },
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoNeedsSingleSelection,
    );
    expect(previewNodeNote).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo + 関連線作成中は notice を出し preview しない", async () => {
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const { result, recognition, rerender } = await startMemoListening({
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    rerender({
      mapId: "map-1",
      selectedNodeId: 1,
      selectedNodeIds: [1],
      noteEditorFocused: false,
      startGuard: { relationPartnerOpen: true },
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoNeedsSingleSelection,
    );
    expect(previewNodeNote).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo + 未選択では notice を出し insertForest と selectNode を呼ばない", async () => {
    const { result, recognition, insertForest, selectNode } =
      await startMemoListening({
        selectedNodeId: null,
        selectedNodeIds: [],
        voiceDestinationAfterStart: "memo",
      });
    act(() => {
      recognition.emitFinal("追記テキスト");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoNeedsSingleSelection,
    );
    expect(insertForest).not.toHaveBeenCalled();
    expect(selectNode).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo + 複数選択では notice を出す", async () => {
    const { result, recognition } = await startMemoListening({
      selectedNodeId: 1,
      selectedNodeIds: [1, 2],
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoNeedsSingleSelection,
    );
    expect(result.current.listening).toBe(true);
  });

  it("memo + 対象ノード消失では memoAppendFailed notice", async () => {
    const { result, recognition } = await startMemoListening({
      nodes: [],
      getCurrentState: () => ({ nodes: [] }),
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoAppendFailed,
    );
    expect(result.current.listening).toBe(true);
  });

  it("memo + noteEditorFocused では notice を出し追記しない", async () => {
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const { result, recognition } = await startMemoListening({
      noteEditorFocused: true,
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoEditorFocused,
    );
    expect(previewNodeNote).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo + note-too-long では notice を出し preview しない", async () => {
    const nearlyFull = "a".repeat(NODE_NOTE_MAX_LENGTH - 1);
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const { result, recognition } = await startMemoListening({
      nodes: [sampleNode(1, { note: nearlyFull })],
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("xx");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoTooLong,
    );
    expect(previewNodeNote).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo + unchanged では notice も preview もしない", async () => {
    planVoiceNoteAppendMock.mockReturnValue({ ok: false, reason: "unchanged" });
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const { result, recognition, selectNode } = await startMemoListening({
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("何か");
    });
    expect(result.current.voiceNotice).toBeNull();
    expect(previewNodeNote).not.toHaveBeenCalled();
    expect(selectNode).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);
  });

  it("memo 追記成功は preview を 1 回・選択維持・clearNotice", async () => {
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => true);
    const publishedNote = { draft: "下書きメモ" };
    const nodes = [sampleNode(1, { note: "保存済み" })];
    const getCurrentState = jest.fn(() => ({
      nodes: nodes.map((n) =>
        n.id === 1 ? { ...n, note: publishedNote.draft } : n,
      ),
    }));
    const { result, recognition, selectNode } = await startMemoListening({
      nodes,
      getCurrentState,
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("音声");
    });
    expect(previewNodeNote).toHaveBeenCalledTimes(1);
    expect(previewNodeNote).toHaveBeenCalledWith(1, "下書きメモ\n\n音声");
    expect(selectNode).not.toHaveBeenCalled();
    expect(result.current.voiceNotice).toBeNull();
    expect(result.current.listening).toBe(true);
  });

  it("memo + previewNodeNote 失敗では memoAppendFailed notice", async () => {
    const previewNodeNote = jest.fn<boolean, [number, string]>(() => false);
    const { result, recognition } = await startMemoListening({
      previewNodeNote,
      voiceDestinationAfterStart: "memo",
    });
    act(() => {
      recognition.emitFinal("追記");
    });
    expect(result.current.voiceNotice?.message).toBe(
      MAP_VOICE_MESSAGES.memoAppendFailed,
    );
    expect(result.current.listening).toBe(true);
  });
});
