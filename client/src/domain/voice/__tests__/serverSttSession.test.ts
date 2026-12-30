import {
  SERVER_STT_MAX_RECORDING_MS,
  createServerSttSession,
  resolveServerSttMimeType,
} from "@/domain/voice/serverSttSession";
import type { SttClientErrorKind } from "@/services/stt/sttClient";
import { deferred } from "@/testing/deferred";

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

function createMediaRecorderMock(startRecording?: () => void) {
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
      state: RecordingState;
    },
    _stream: unknown,
    options?: { mimeType?: string },
  ) {
    const handlers: RecorderHandlers = { onstop: null, ondataavailable: null };
    this.state = "inactive";
    this.start = jest.fn(() => {
      startRecording?.();
      this.state = "recording";
    });
    this.stop = jest.fn(() => {
      this.state = "inactive";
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
  return { MediaRecorder, instances };
}

function createSessionFixture() {
  const tracks = [{ stop: jest.fn() }, { stop: jest.fn() }];
  const stream = { getTracks: () => tracks };
  const getUserMedia = jest.fn().mockResolvedValue(stream);
  const startRecording = jest.fn();
  const { MediaRecorder, instances } = createMediaRecorderMock(startRecording);
  const isTypeSupported = jest.fn((mime: string) => mime === "audio/mp4");
  const transcribe = jest.fn();
  const fetchImpl = mockFetchStt();
  const onTranscript = jest.fn();
  const onFailure = jest.fn();
  const session = createServerSttSession(
    { onTranscript, onFailure },
    { getUserMedia, MediaRecorder, isTypeSupported, transcribe, fetchImpl },
  );
  return {
    session, tracks, stream, getUserMedia, startRecording, MediaRecorder, instances,
    isTypeSupported, transcribe, fetchImpl, onTranscript, onFailure,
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

  it("録音できる形式がなければマイクにアクセスせず false を返す", async () => {
    const fixture = createSessionFixture();
    fixture.isTypeSupported.mockReturnValue(false);

    try {
      await expect(fixture.session.start()).resolves.toBe(false);
      expect(fixture.isTypeSupported).toHaveBeenCalledWith("audio/mp4");
      expect(fixture.getUserMedia).not.toHaveBeenCalled();
      expect(fixture.MediaRecorder).not.toHaveBeenCalled();
      expect(fixture.transcribe).not.toHaveBeenCalled();
      expect(fixture.onFailure).not.toHaveBeenCalled();
      expect(fixture.onTranscript).not.toHaveBeenCalled();
    } finally {
      fixture.session.dispose();
    }
  });

  it("録音開始の例外で全トラックを解放し、失敗を一度だけ通知して送信しない", async () => {
    const fixture = createSessionFixture();
    fixture.startRecording.mockImplementation(() => {
      throw new DOMException("録音を開始できません", "NotSupportedError");
    });

    try {
      await expect(fixture.session.start()).resolves.toBe(false);
      expect(fixture.getUserMedia.mock.calls).toEqual([[{ audio: true }]]);
      expect(fixture.MediaRecorder).toHaveBeenCalledTimes(1);
      expect(fixture.MediaRecorder.mock.calls[0][0]).toBe(fixture.stream);
      expect(fixture.MediaRecorder.mock.calls[0][1]).toEqual({ mimeType: "audio/mp4" });
      expect(fixture.startRecording).toHaveBeenCalledTimes(1);
      for (const track of fixture.tracks) expect(track.stop).toHaveBeenCalledTimes(1);
      expect(fixture.onFailure).toHaveBeenCalledTimes(1);
      expect(fixture.transcribe).not.toHaveBeenCalled();
      expect(fixture.fetchImpl).not.toHaveBeenCalled();
      expect(fixture.onTranscript).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      fixture.session.dispose();
    }
  });

  it("録音中に再度 start してもマイクの取得や録音を重ねず、停止時に全トラックを解放する", async () => {
    const fixture = createSessionFixture();

    try {
      await expect(fixture.session.start()).resolves.toBe(true);
      expect(fixture.startRecording).toHaveBeenCalledTimes(1);
      const recorder = fixture.instances[0];

      await expect(fixture.session.start()).resolves.toBe(true);
      expect(fixture.getUserMedia).toHaveBeenCalledTimes(1);
      expect(fixture.MediaRecorder).toHaveBeenCalledTimes(1);
      expect(fixture.startRecording).toHaveBeenCalledTimes(1);
      expect(recorder.stop).not.toHaveBeenCalled();
      for (const track of fixture.tracks) expect(track.stop).not.toHaveBeenCalled();

      fixture.session.stop();
      expect(recorder.stop).toHaveBeenCalledTimes(1);
      for (const track of fixture.tracks) expect(track.stop).toHaveBeenCalledTimes(1);
      expect(fixture.transcribe).not.toHaveBeenCalled();
      expect(fixture.onFailure).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      fixture.session.dispose();
    }
  });

  it("文字起こしの応答前に停止すると、遅れて成功しても文字を挿入せず録音を再開しない", async () => {
    const fixture = createSessionFixture();
    const success = { ok: true as const, transcript: "停止後の音声" };
    const response = deferred<typeof success>();
    fixture.transcribe.mockReturnValue(response.promise);

    try {
      await expect(fixture.session.start()).resolves.toBe(true);
      expect(fixture.instances).toHaveLength(1);
      const recorder = fixture.instances[0];
      const chunk = new Blob(["sample"], { type: "audio/mp4" });
      recorder.triggerData(chunk);
      await jest.advanceTimersByTimeAsync(SERVER_STT_MAX_RECORDING_MS);
      expect(recorder.stop).toHaveBeenCalledTimes(1);
      expect(fixture.transcribe).toHaveBeenCalledTimes(1);
      const [blob, mime, options] = fixture.transcribe.mock.calls[0];
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.size).toBe(chunk.size);
      expect(blob.type).toBe("audio/mp4");
      expect(mime).toBe("audio/mp4");
      expect(options).toEqual({ fetchImpl: fixture.fetchImpl });

      fixture.session.stop();
      for (const track of fixture.tracks) expect(track.stop).toHaveBeenCalledTimes(1);
      response.resolve(success);
      await jest.advanceTimersByTimeAsync(0);

      expect(fixture.onTranscript).not.toHaveBeenCalled();
      expect(fixture.onFailure).not.toHaveBeenCalled();
      expect(fixture.getUserMedia).toHaveBeenCalledTimes(1);
      expect(fixture.MediaRecorder).toHaveBeenCalledTimes(1);
      expect(fixture.startRecording).toHaveBeenCalledTimes(1);
      expect(fixture.transcribe).toHaveBeenCalledTimes(1);
      for (const track of fixture.tracks) expect(track.stop).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      fixture.session.dispose();
      response.resolve(success);
    }
  });

  it("15 秒で stop し transcribe に POST する", async () => {
    const transcribe = jest.fn().mockResolvedValue({ ok: true as const, transcript: "ノード" });
    const isTypeSupported = jest.fn().mockReturnValue(true);
    const { MediaRecorder, instances } = createMediaRecorderMock();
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
    const { MediaRecorder, instances } = createMediaRecorderMock();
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
    const { MediaRecorder, instances } = createMediaRecorderMock();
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
