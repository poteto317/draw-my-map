/** @jest-environment node */
import OpenAI from "openai";
import { OPENAI_BASE_URL } from "@/server/common/openaiClientOptions";
import { createOpenAIWhisperTranscriber } from "@/server/stt/openaiWhisperTranscriber";
import { SttError } from "@/server/stt/sttErrors";

const CONFIG = { apiKey: "sk-openai-test", model: "whisper-1" } as const;
const AUDIO = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" });

function fakeClient(create: jest.Mock) {
  const createClient = jest.fn(() => ({ audio: { transcriptions: { create } } }));
  return { createClient, transcribe: createOpenAIWhisperTranscriber(CONFIG, createClient) };
}

let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe("createOpenAIWhisperTranscriber", () => {
  it("language ja・明示のモデルで Whisper を呼ぶ", async () => {
    const create = jest.fn().mockResolvedValue({ text: " こんにちは " });
    const { createClient, transcribe } = fakeClient(create);
    expect(createClient).toHaveBeenCalledWith({
      apiKey: CONFIG.apiKey,
      organization: null,
      project: null,
      baseURL: OPENAI_BASE_URL,
      timeout: 120_000,
      maxRetries: 0,
      logLevel: "off",
    });
    const signal = new AbortController().signal;
    await transcribe({ audio: AUDIO, fileName: "clip.webm", mimeType: "audio/webm", signal });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: "whisper-1", language: "ja" }),
      { signal },
    );
    const fileArg = create.mock.calls[0][0].file;
    expect(fileArg).toBeInstanceOf(File);
    expect(fileArg.name).toBe("clip.webm");
    expect(fileArg.type).toBe("audio/webm");
  });

  it("成功時は transcript 文字列を返す", async () => {
    const { transcribe } = fakeClient(jest.fn().mockResolvedValue({ text: "テスト" }));
    await expect(
      transcribe({ audio: AUDIO, fileName: "a.webm", mimeType: "audio/webm", signal: new AbortController().signal }),
    ).resolves.toBe("テスト");
  });

  it("SDK 失敗は SttError upstream（キーはログに出さない）", async () => {
    const secret = "sk-openai-test";
    const create = jest.fn().mockRejectedValue(
      OpenAI.APIError.generate(500, { error: { message: secret } }, secret, new Headers()),
    );
    const { transcribe } = fakeClient(create);
    const error = await transcribe({
      audio: AUDIO,
      fileName: "a.webm",
      mimeType: "audio/webm",
      signal: new AbortController().signal,
    }).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(SttError);
    expect((error as SttError).kind).toBe("upstream");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
  });

  it.each<[string, Error, string]>([
    ["HTTP 500", OpenAI.APIError.generate(500, undefined, "失敗", new Headers()), "500"],
    ["中断", new OpenAI.APIUserAbortError(), "-"],
    ["時間切れ", new OpenAI.APIConnectionTimeoutError(), "-"],
    ["接続の失敗", new OpenAI.APIConnectionError({ message: "失敗" }), "-"],
    ["SDK 以外の例外", new Error("失敗"), "-"],
  ])("%s は upstream として 1 回だけ記録する", async (_name, cause, status) => {
    const { transcribe } = fakeClient(jest.fn().mockRejectedValue(cause));
    const error = await transcribe({
      audio: AUDIO,
      fileName: "a.webm",
      mimeType: "audio/webm",
      signal: new AbortController().signal,
    }).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(SttError);
    expect((error as SttError).kind).toBe("upstream");
    expect(warn.mock.calls).toEqual([[`[stt] kind=upstream status=${status}`]]);
  });
});