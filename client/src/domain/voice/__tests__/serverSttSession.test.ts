import {
  SERVER_STT_MAX_RECORDING_MS,
  createServerSttSession,
  resolveServerSttMimeType,
} from "@/domain/voice/serverSttSession";
import type { SttClientErrorKind } from "@/services/stt/sttClient";

function mockFetchStt(available = true) {
  return jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ available }),
  }) as unknown as typeof fetch;
}

type RecorderHandlers = {
  onstop: (() => void) | null;
  ondataavailable: ((event: { data: Blob }) => void) | null;
};

function createMediaRecorderMock(
  isTypeSupported: (mime: string) => boolean,
  mimeType = "audio/webm;codecs=opus",
) {
  const instances: Array<{
    start: jest.Mock;
    stop: jest.Mock;
    handlers: RecorderHandlers;
    mimeType: string;
    triggerData: (blob: Blob) => void;
    triggerStop: () => void;
  }> = [];

  const MediaRecorder = jest.fn().mockImplementation(function MockMediaRecorder(
    this: {
      start: jest.Mock;
      stop: jest.Mock;
      onstop: (() => void) | null;
      ondataavailable: ((event: { data: Blob }) => void) | null;
      mimeType: string;
    },
    _stream: unknown,
    options?: { mimeType?: string },
  ) {
    const handlers: RecorderHandlers = { onstop: null, ondataavailable: null };
  this.start = jest.fn();
    this.stop = jest.fn(() => {
      handlers.onstop?.();
    });
    this.mimeType = options?.mimeType ?? "";
    Object.defineProperty(this, "onstop", {
      get: () => handlers.onstop,
      set: (v) => { handlers.onstop = v; },
    });
    Object.defineProperty(this, "ondataavailable", {
      get: () => handlers.ondataavailable,
      set: (v) => { handlers.ondataavailable = v; },
    });
    const entry = {
      start: this.start,
      stop: this.stop,
      handlers,
      mimeType: this.mimeType,
      triggerData: (blob: Blob) => handlers.ondataavailable?.({ data: blob }),
      triggerStop: () => this.stop(),
    };
    instances.push(entry);
    return this;
  });
  return {
    MediaRecorder: MediaRecorder as unknown as typeof MediaRecorder,
    instances,
    mimeType,
  };
}

describe("resolveServerSttMimeType", () => {
  it("優先順で最初にサポートされた MIME を選ぶ", () => {
    const supported = new Set(["audio/webm"]);
    expect(resolveServerSttMimeType((m) => supported.has(m))).toBe("audio/webm");
  });

  it("候補が無ければ null", () => {
    expect(resolveServerSttMimeType(() => false)).toBeNull();
  });
});

describe("createServerSttSession", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("15 秒で stop し transcribe に POST する", async () => {
    const transcribe = jest.fn().mockResolvedValue({ ok: true as const, transcript: "ノード" });
    const isTypeSupported = jest.fn().mockReturnValue(true);
    const { MediaRecorder, instances } = createMediaRecorderMock(isTypeSupported);
    const getUserMedia = jest.fn().mockResolvedValue({ getTracks: () => [{ stop: jest.fn() }] });

    const onTranscript = jest.fn();
    const session = createServerSttSession(
      { onTranscript, onFailure: jest.fn() },
      {
        getUserMedia,
        MediaRecorder,
        isTypeSupported,
        transcribe,
        fetchImpl: mockFetchStt(),
      },
    );

    await session.start();
    expect(instances).toHaveLength(1);
    instances[0].triggerData(new Blob(["x"], { type: "audio/webm;codecs=opus" }));

    await jest.advanceTimersByTimeAsync(SERVER_STT_MAX_RECORDING_MS);
    expect(instances[0].stop).toHaveBeenCalled();

    await Promise.resolve();
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(onTranscript).toHaveBeenCalledWith("ノード");
  });

  it("stop() はバッファを捨て POST しない", async () => {
    const transcribe = jest.fn();
    const isTypeSupported = jest.fn().mockReturnValue(true);
    const { MediaRecorder, instances } = createMediaRecorderMock(isTypeSupported);
    const getUserMedia = jest.fn().mockResolvedValue({ getTracks: () => [{ stop: jest.fn() }] });

    const session = createServerSttSession(
      { onTranscript: jest.fn(), onFailure: jest.fn() },
      {
        getUserMedia,
        MediaRecorder,
        isTypeSupported,
        transcribe,
        fetchImpl: mockFetchStt(),
      },
    );

    await session.start();
    session.stop();
    instances[0].triggerData(new Blob(["x"]));
    instances[0].triggerStop();

    await Promise.resolve();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("transcribe 失敗で onFailure を呼ぶ", async () => {
    const transcribe = jest.fn().mockResolvedValue({
      ok: false as const,
      error: "network" as SttClientErrorKind,
    });
    const isTypeSupported = jest.fn().mockReturnValue(true);
    const { MediaRecorder, instances } = createMediaRecorderMock(isTypeSupported);
    const getUserMedia = jest.fn().mockResolvedValue({ getTracks: () => [{ stop: jest.fn() }] });
    const onFailure = jest.fn();

    const session = createServerSttSession(
      { onTranscript: jest.fn(), onFailure },
      {
        getUserMedia,
        MediaRecorder,
        isTypeSupported,
        transcribe,
        fetchImpl: mockFetchStt(),
      },
    );

    await session.start();
    await jest.advanceTimersByTimeAsync(SERVER_STT_MAX_RECORDING_MS);
    await Promise.resolve();

    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(instances).toHaveLength(1);
  });
});