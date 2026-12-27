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

  it("voiceDestination=memo のとき onAppendMemoTranscript のみで insertForest は呼ばない", async () => {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 9, count: 1 }));
    const onAppendMemoTranscript = jest.fn();
    const selectNode = jest.fn();
    const longMemo = `${"あ".repeat(81)}尾`;
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: 1,
      selectedNodeIds: [1],
      insertForest: insertForest as never,
      selectNode,
      voiceDestination: "memo",
      onAppendMemoTranscript,
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(),
    }));
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      recognition.emitFinal(`  ${longMemo}  `);
    });
    expect(insertForest).not.toHaveBeenCalled();
    expect(selectNode).not.toHaveBeenCalled();
    expect(onAppendMemoTranscript).toHaveBeenCalledTimes(1);
    expect(onAppendMemoTranscript).toHaveBeenCalledWith(longMemo);
    expect(result.current.suppressedAfterFailure).toBe(false);
  });

  it("voiceDestination=memo で空白のみの確定はコールバックを呼ばない", async () => {
    const recognition = createRecognitionMock();
    const onAppendMemoTranscript = jest.fn();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: 1,
      selectedNodeIds: [1],
      insertForest: jest.fn(() => ({ ok: true, rootId: 1, count: 1 })) as never,
      selectNode: jest.fn(),
      voiceDestination: "memo",
      onAppendMemoTranscript,
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(),
    }));
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      recognition.emitFinal("   ");
    });
    expect(onAppendMemoTranscript).not.toHaveBeenCalled();
  });

  it("listening 中の voiceDestination 切替が次の確定に反映される", async () => {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 5, count: 1 }));
    const onAppendMemoTranscript = jest.fn();
    const { result, rerender } = renderHook(
      (props: { voiceDestination: "node" | "memo" }) => useVoiceInput({
        selectedNodeId: null,
        selectedNodeIds: [],
        insertForest: insertForest as never,
        selectNode: jest.fn(),
        voiceDestination: props.voiceDestination,
        onAppendMemoTranscript,
        adapterOptions: { createInstance: () => recognition },
        fetchImpl: mockSttFetch(),
      }),
      { initialProps: { voiceDestination: "node" as "node" | "memo" } },
    );
    await act(async () => {
      await result.current.start();
    });
    rerender({ voiceDestination: "memo" });
    act(() => {
      recognition.emitFinal("メモ追記");
    });
    expect(insertForest).not.toHaveBeenCalled();
    expect(onAppendMemoTranscript).toHaveBeenCalledWith("メモ追記");
    rerender({ voiceDestination: "node" });
    act(() => {
      recognition.emitFinal("ノード");
    });
    expect(insertForest).toHaveBeenCalledWith(
      [{ label: "ノード", parentIndex: null }],
      { kind: "root" },
    );
  });

  it("voiceDestination=node は現行どおり child/root で insertForest する", async () => {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 7, count: 1 }));
    const onAppendMemoTranscript = jest.fn();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: 3,
      selectedNodeIds: [3],
      insertForest: insertForest as never,
      selectNode: jest.fn(),
      voiceDestination: "node",
      onAppendMemoTranscript,
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(),
    }));
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      recognition.emitFinal("子");
    });
    expect(insertForest).toHaveBeenCalledWith(
      [{ label: "子", parentIndex: null }],
      { kind: "child", parentId: 3 },
    );
    expect(onAppendMemoTranscript).not.toHaveBeenCalled();
  });

  it("サーバー STT 確定で voiceDestination=memo のとき onAppendMemoTranscript のみ", async () => {
    jest.useFakeTimers();
    const transcribe = jest.fn().mockResolvedValue({ ok: true, transcript: "サーバーメモ" });
    const { serverSttDeps, instances } = createServerSttMocks(transcribe);
    const insertForest = jest.fn<InsertForestResult, unknown[]>(() => ({ ok: true, rootId: 3, count: 1 }));
    const onAppendMemoTranscript = jest.fn();
    const { result } = renderHook(() => useVoiceInput({
      selectedNodeId: 1,
      selectedNodeIds: [1],
      insertForest: insertForest as never,
      selectNode: jest.fn(),
      voiceDestination: "memo",
      onAppendMemoTranscript,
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
    expect(insertForest).not.toHaveBeenCalled();
    expect(onAppendMemoTranscript).toHaveBeenCalledWith("サーバーメモ");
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
describe("useVoiceInput の開始・停止・復帰", () => {
  function setupSpeech(overrides: Partial<Parameters<typeof useVoiceInput>[0]> = {}) {
    const recognition = createRecognitionMock();
    const insertForest = jest.fn<InsertForestResult, Parameters<Parameters<typeof useVoiceInput>[0]["insertForest"]>>(
      () => ({ ok: true, rootId: 8, count: 1 }),
    );
    const selectNode = jest.fn();
    const onInsertSuccess = jest.fn();
    const onStoppedExclusive = jest.fn();
    const onRecognitionError = jest.fn();
    const options = {
      selectedNodeId: null,
      selectedNodeIds: [],
      insertForest,
      selectNode,
      onInsertSuccess,
      onStoppedExclusive,
      onRecognitionError,
      adapterOptions: { createInstance: () => recognition },
      fetchImpl: mockSttFetch(),
      ...overrides,
    };
    const hook = renderHook(() => useVoiceInput(options));
    return { ...hook, recognition, insertForest, selectNode, onInsertSuccess, onStoppedExclusive, onRecognitionError };
  }

  it("途中結果を表示して消せる。停止の種類ごとにコールバックを切り替える", async () => {
    const { result, recognition, onStoppedExclusive } = setupSpeech();
    act(() => result.current.stopForExclusive());
    expect(onStoppedExclusive).not.toHaveBeenCalled();
    await act(async () => result.current.toggle());
    expect(result.current.listening).toBe(true);
    act(() => recognition.onresult?.({
      results: [{ isFinal: false, 0: { transcript: "変換中" } }],
    }));
    expect(result.current.interimTranscript).toBe("変換中");
    act(() => result.current.clearInterim());
    expect(result.current.interimTranscript).toBe("");

    act(() => result.current.toggle());
    expect(result.current.listening).toBe(false);
    expect(recognition.stop).toHaveBeenCalledTimes(1);
    expect(onStoppedExclusive).not.toHaveBeenCalled();
    await act(async () => {
      expect(await result.current.start({ voiceInputAvailable: true })).toBe(true);
    });
    act(() => recognition.onresult?.({
      results: [{ isFinal: false, 0: { transcript: "停止で消える" } }],
    }));
    act(() => result.current.stopForExclusive());
    expect(onStoppedExclusive).toHaveBeenCalledTimes(1);
    expect(recognition.stop).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ listening: false, interimTranscript: "" });
    expect(recognition.onresult).toBeNull();
  });

  it("挿入拒否は自動再開を抑制し、リセット後は次の終了で認識を再開する", async () => {
    const { result, recognition, insertForest, selectNode, onInsertSuccess } = setupSpeech({
      selectedNodeId: 3,
      selectedNodeIds: [3, 4],
    });
    insertForest.mockReturnValueOnce({ ok: false, reason: "placement-failed" });
    await act(async () => { await result.current.start(); });
    act(() => recognition.emitFinal("置けない"));
    expect(insertForest).toHaveBeenCalledWith([{ label: "置けない", parentIndex: null }], { kind: "root" });
    expect(selectNode).not.toHaveBeenCalled();
    expect(onInsertSuccess).not.toHaveBeenCalled();
    expect(result.current.suppressedAfterFailure).toBe(true);
    act(() => recognition.emitEnd());
    expect(recognition.start).toHaveBeenCalledTimes(1);

    act(() => result.current.resetAfterFailure());
    expect(result.current.suppressedAfterFailure).toBe(false);
    act(() => recognition.emitEnd());
    expect(recognition.start).toHaveBeenCalledTimes(2);
    act(() => recognition.emitFinal("復帰"));
    expect(selectNode).toHaveBeenCalledWith(8);
    expect(onInsertSuccess).toHaveBeenCalledWith(8);
  });

  it("中断は途中結果を消し、認識エラーとして通知しない", async () => {
    const { result, recognition, onRecognitionError } = setupSpeech();
    await act(async () => { await result.current.start(); });
    act(() => recognition.onresult?.({
      results: [{ isFinal: false, 0: { transcript: "途中" } }],
    }));
    act(() => recognition.onerror?.({ error: "aborted" }));
    expect(result.current).toMatchObject({ listening: false, interimTranscript: "" });
    expect(recognition.onend).toBeNull();
    expect(onRecognitionError).not.toHaveBeenCalled();
  });

  it("STT が利用不可なら明示の可否と実際のバックエンド有無を確認する", async () => {
    const { result } = setupSpeech({ adapterOptions: { createInstance: () => null } });
    await act(async () => {
      expect(await result.current.refreshVoiceAvailability()).toBe(false);
      expect(await result.current.start()).toBe(false);
      expect(await result.current.start({ voiceInputAvailable: true })).toBe(false);
    });
    expect(result.current).toMatchObject({ speechSupported: false, listening: false });
  });

  it("ブラウザー音声の開始例外を audio-capture として通知する", async () => {
    const { result, recognition, onRecognitionError } = setupSpeech();
    jest.mocked(recognition.start).mockImplementationOnce(() => { throw new Error("start failed"); });
    await act(async () => {
      expect(await result.current.start()).toBe(false);
    });
    expect(onRecognitionError).toHaveBeenCalledWith("audio-capture");
    expect(result.current.listening).toBe(false);
  });

  it("可否検査後にブラウザー音声が利用できなくなれば開始を拒否する", async () => {
    const recognition = createRecognitionMock();
    const createInstance = jest.fn<BrowserSpeechRecognition | null, []>()
      .mockReturnValueOnce(recognition).mockReturnValue(null);
    const { result } = setupSpeech({ adapterOptions: { createInstance } });
    expect(result.current.webSpeechSupported).toBe(true);
    await act(async () => {
      expect(await result.current.start()).toBe(false);
    });
    expect(result.current.listening).toBe(false);
    expect(recognition.start).not.toHaveBeenCalled();
  });

  it("ブラウザー音声の network エラーで代替経路も無ければ元のエラーを通知する", async () => {
    const { result, recognition, onRecognitionError } = setupSpeech({
      fetchImpl: mockSttFetch(true),
    });
    await act(async () => { await result.current.start(); });
    await act(async () => recognition.onerror?.({ error: "network" }));
    expect(result.current.listening).toBe(false);
    expect(onRecognitionError).toHaveBeenCalledTimes(1);
    expect(onRecognitionError).toHaveBeenCalledWith("network");
  });

  it("サーバー STT が利用可能でもブラウザーに録音手段が無ければ開始を拒否する", async () => {
    const { result, onRecognitionError } = setupSpeech({
      adapterOptions: { createInstance: () => null },
      fetchImpl: mockSttFetch(true),
    });
    await waitFor(() => expect(result.current.speechSupported).toBe(true));
    await act(async () => {
      expect(await result.current.start()).toBe(false);
    });
    expect(result.current.listening).toBe(false);
    expect(onRecognitionError).not.toHaveBeenCalled();
  });

  it.each([
    [
      "可否検査後にブラウザー音声が利用できなくなっても、サーバー STT があれば聞き取り中になる",
      () => createServerSttMocks(jest.fn()).serverSttDeps,
      true,
    ],
    [
      "可否検査後にブラウザー音声が使えず、サーバー音声も始められなければ、聞き取り中にしない",
      () => undefined,
      false,
    ],
  ])("%s", async (_title, createServerSttDeps, expected) => {
    const createInstance = jest.fn<BrowserSpeechRecognition | null, []>()
      .mockReturnValueOnce(createRecognitionMock()).mockReturnValue(null);
    const { result, onRecognitionError } = setupSpeech({
      adapterOptions: { createInstance },
      fetchImpl: mockSttFetch(true),
      serverSttDeps: createServerSttDeps(),
    });
    expect(result.current.webSpeechSupported).toBe(true);
    await act(async () => { await result.current.refreshVoiceAvailability(); });
    await act(async () => {
      expect(await result.current.start()).toBe(expected);
    });
    expect(result.current.listening).toBe(expected);
    expect(onRecognitionError).not.toHaveBeenCalled();
  });

  it("ブラウザー音声の開始例外の後、サーバー STT へ切り替えられたら聞き取り中を保つ", async () => {
    const { serverSttDeps, instances } = createServerSttMocks(jest.fn());
    const { result, recognition, onRecognitionError } = setupSpeech({
      fetchImpl: mockSttFetch(true),
      serverSttDeps,
    });
    jest.mocked(recognition.start).mockImplementationOnce(() => { throw new Error("start failed"); });
    await act(async () => { await result.current.refreshVoiceAvailability(); });
    await act(async () => {
      expect(await result.current.start()).toBe(true);
    });
    expect(instances).toHaveLength(1);
    expect(result.current.listening).toBe(true);
    expect(onRecognitionError).not.toHaveBeenCalled();
  });

  it("サーバー音声の文字起こしに失敗したら、聞き取り中をやめて network を通知する", async () => {
    const transcribe = jest.fn().mockResolvedValue({ ok: false, error: "upstream" });
    const { serverSttDeps, instances } = createServerSttMocks(transcribe);
    const { result, onRecognitionError } = setupSpeech({
      adapterOptions: { createInstance: () => null },
      fetchImpl: mockSttFetch(true),
      serverSttDeps,
    });
    await waitFor(() => expect(result.current.speechSupported).toBe(true));
    await act(async () => {
      expect(await result.current.start()).toBe(true);
    });
    expect(result.current.listening).toBe(true);
    await act(async () => { instances[0].triggerStop(); });
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(result.current.listening).toBe(false);
    expect(onRecognitionError).toHaveBeenCalledTimes(1);
    expect(onRecognitionError).toHaveBeenCalledWith("network");
  });
});
