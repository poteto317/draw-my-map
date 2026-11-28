import { act, renderHook, waitFor } from "@testing-library/react";
import type { InsertForestResult } from "@/hooks/useNodes";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import type { BrowserSpeechRecognition } from "@/domain/voice/speechRecognitionAdapter";
import { mockSttFetch } from "@/testing/mockSttFetch";

function createRecognitionMock() {
  const handlers: {
    onresult: ((event: unknown) => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onend: (() => void) | null;
  } = { onresult: null, onerror: null, onend: null };
  const recognition: BrowserSpeechRecognition & {
    emitFinal: (text: string) => void;
    emitEnd: () => void;
  } = {
    lang: "",
    continuous: false,
    interimResults: false,
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    get onresult() { return handlers.onresult; },
    set onresult(v) { handlers.onresult = v; },
    get onerror() { return handlers.onerror; },
    set onerror(v) { handlers.onerror = v; },
    get onend() { return handlers.onend; },
    set onend(v) { handlers.onend = v; },
    emitFinal(text: string) {
      handlers.onresult?.({
        results: { length: 1, 0: { isFinal: true, 0: { transcript: text } } },
      });
    },
    emitEnd() {
      handlers.onend?.();
    },
  };
  return recognition;
}

describe("useVoiceInput", () => {
  it("確定テキストで insertForest を呼び、空 final はスキップする", async () => {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 9, count: 1 }));
    const selectNode = jest.fn();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: null,
      selectedNodeIds: [],
      insertForest: insertForest as never,
      selectNode,
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(),
    }));
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      recognition.emitFinal("   ");
      recognition.emitFinal("子ノード");
    });
    expect(insertForest).toHaveBeenCalledTimes(1);
    expect(insertForest).toHaveBeenCalledWith(
      [{ label: "子ノード", parentIndex: null }],
      { kind: "root" },
    );
    expect(selectNode).toHaveBeenCalledWith(9);
  });

  it("listening 開始後の選択変更が insert 先へ反映される", async () => {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 2, count: 1 }));
    const selectNode = jest.fn();
    const { result, rerender } = renderHook(
      (props: { selectedNodeId: number | null; selectedNodeIds: readonly number[] }) => useVoiceInput({
        selectedNodeId: props.selectedNodeId,
        selectedNodeIds: props.selectedNodeIds,
        insertForest: insertForest as never,
        selectNode,
        adapterOptions: { createInstance: () => recognition },
        fetchImpl: mockSttFetch(),
      }),
      {
        initialProps: {
          selectedNodeId: null as number | null,
          selectedNodeIds: [] as readonly number[],
        },
      },
    );
    await act(async () => {
      await result.current.start();
    });
    rerender({ selectedNodeId: 1, selectedNodeIds: [1] });
    act(() => {
      recognition.emitFinal("子");
    });
    expect(insertForest).toHaveBeenCalledWith(
      [{ label: "子", parentIndex: null }],
      { kind: "child", parentId: 1 },
    );
  });

  it("listening 中の再 start は no-op", async () => {
    const recognition = createRecognitionMock();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: 1,
      selectedNodeIds: [1],
      insertForest: jest.fn(() => ({ ok: true, rootId: 2, count: 1 })) as never,
      selectNode: jest.fn(),
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(),
    }));
    await act(async () => {
      await expect(result.current.start()).resolves.toBe(true);
      await expect(result.current.start()).resolves.toBe(false);
    });
  });

  it("STT が利用可能なら speechSupported が真になる", async () => {
    const fetchImpl = mockSttFetch(true);
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: null,
      selectedNodeIds: [],
      insertForest: jest.fn(() => ({ ok: true, rootId: 1, count: 1 })) as never,
      selectNode: jest.fn(),
      adapterOptions: { createInstance: () => null },
      fetchImpl,
    }));
    await waitFor(() => {
      expect(result.current.speechSupported).toBe(true);
    });
  });

  function createServerSttMocks(transcribe: jest.Mock) {
    const isTypeSupported = jest.fn().mockReturnValue(true);
    const instances: Array<{
      stop: jest.Mock;
      triggerData: (blob: Blob) => void;
      triggerStop: () => void;
    }> = [];
    const MediaRecorder = jest.fn().mockImplementation(function MockMediaRecorder(
      this: {
        start: jest.Mock;
        stop: jest.Mock;
        onstop: (() => void) | null;
        ondataavailable: ((event: { data: Blob }) => void) | null;
      },
    ) {
      let onstop: (() => void) | null = null;
      let ondataavailable: ((event: { data: Blob }) => void) | null = null;
      this.start = jest.fn();
      this.stop = jest.fn(() => { onstop?.(); });
      Object.defineProperty(this, "onstop", {
        get: () => onstop,
        set: (v) => { onstop = v; },
      });
      Object.defineProperty(this, "ondataavailable", {
        get: () => ondataavailable,
        set: (v) => { ondataavailable = v; },
      });
      const entry = {
        stop: this.stop,
        triggerData: (blob: Blob) => ondataavailable?.({ data: blob }),
        triggerStop: () => this.stop(),
      };
      instances.push(entry);
      return this;
    });
    const getUserMedia = jest.fn().mockResolvedValue({ getTracks: () => [{ stop: jest.fn() }] });
    return {
      serverSttDeps: {
        getUserMedia,
        MediaRecorder: MediaRecorder as unknown as typeof MediaRecorder,
        isTypeSupported,
        transcribe,
      },
      instances,
    };
  }

  it("Web Speech 非対応で STT 利用可ならサーバー経路で開始する", async () => {
    jest.useFakeTimers();
    const transcribe = jest.fn().mockResolvedValue({ ok: true, transcript: "サーバー" });
    const { serverSttDeps, instances } = createServerSttMocks(transcribe);
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 3, count: 1 }));
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: null,
      selectedNodeIds: [],
      insertForest: insertForest as never,
      selectNode: jest.fn(),
      adapterOptions: { createInstance: () => null },
      fetchImpl: mockSttFetch(true),
      serverSttDeps,
    }));
    await waitFor(() => expect(result.current.speechSupported).toBe(true));
    await act(async () => {
      await expect(result.current.start()).resolves.toBe(true);
    });
    instances[0].triggerData(new Blob(["a"], { type: "audio/webm" }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
      await Promise.resolve();
    });
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(insertForest).toHaveBeenCalledWith(
      [{ label: "サーバー", parentIndex: null }],
      { kind: "root" },
    );
    jest.useRealTimers();
  });

  it("Web Speech の network エラーは一度だけサーバーへフォールバックする", async () => {
    jest.useFakeTimers();
    const recognition = createRecognitionMock();
    const transcribe = jest.fn().mockResolvedValue({ ok: true, transcript: "FB" });
    const { serverSttDeps, instances } = createServerSttMocks(transcribe);
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 4, count: 1 }));
    const onRecognitionError = jest.fn();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: null,
      selectedNodeIds: [],
      insertForest: insertForest as never,
      selectNode: jest.fn(),
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(true),
      serverSttDeps,
      onRecognitionError,
    }));
    await waitFor(() => expect(result.current.speechSupported).toBe(true));
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      recognition.onerror?.({ error: "network" });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(instances.length).toBeGreaterThan(0);
    instances[0].triggerData(new Blob(["a"]));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
      await Promise.resolve();
    });
    expect(onRecognitionError).not.toHaveBeenCalled();
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(insertForest).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it("not-allowed はサーバー STT にフォールバックしない", async () => {
    const recognition = createRecognitionMock();
    const transcribe = jest.fn();
    const { serverSttDeps } = createServerSttMocks(transcribe);
    const onRecognitionError = jest.fn();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: null,
      selectedNodeIds: [],
      insertForest: jest.fn(() => ({ ok: true, rootId: 1, count: 1 })) as never,
      selectNode: jest.fn(),
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(true),
      serverSttDeps,
      onRecognitionError,
    }));
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      recognition.onerror?.({ error: "not-allowed" });
    });
    expect(onRecognitionError).toHaveBeenCalledWith("not-allowed");
    expect(transcribe).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(false);
  });
});