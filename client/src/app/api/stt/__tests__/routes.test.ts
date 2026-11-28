/** @jest-environment node */
import { GET as getStatus } from "@/app/api/stt/status/route";
import { POST as postTranscribe } from "@/app/api/stt/transcribe/route";

const mockTranscribe = jest.fn().mockResolvedValue("転写結果");
jest.mock("@/server/stt/openaiWhisperTranscriber", () => ({
  createOpenAIWhisperTranscriber: () => mockTranscribe,
}));

const KEYS = ["OPENAI_API_KEY", "STT_OPENAI_MODEL", "STT_ALLOWED_HOSTS"] as const;
const original = { ...process.env };

beforeEach(() => {
  for (const key of KEYS) delete process.env[key];
  mockTranscribe.mockReset();
  mockTranscribe.mockResolvedValue("転写結果");
});

afterEach(() => {
  process.env = { ...original };
});

describe("/api/stt/*", () => {
  it("鍵が無ければ status は available: false", async () => {
    const response = await getStatus(new Request("http://localhost/api/stt/status", { headers: { host: "localhost" } }));
    expect(await response.json()).toEqual({ available: false });
  });

  it("鍵があれば status は available: true", async () => {
    process.env.OPENAI_API_KEY = "k";
    const response = await getStatus(new Request("http://localhost/api/stt/status", { headers: { host: "localhost" } }));
    expect(await response.json()).toEqual({ available: true });
  });

  it("未設定時 transcribe は 503", async () => {
    const boundary = "----jest";
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.webm"\r\nContent-Type: audio/webm\r\n\r\nabc\r\n--${boundary}--\r\n`;
    const response = await postTranscribe(new Request("http://localhost/api/stt/transcribe", {
      method: "POST",
      headers: {
        host: "localhost",
        "content-type": `multipart/form-data; boundary=${boundary}`,
        "content-length": String(body.length),
      },
      body,
    }));
    expect(response.status).toBe(503);
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  it("設定済みなら transcribe は transcript を返す", async () => {
    process.env.OPENAI_API_KEY = "k";
    const boundary = "----jest";
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.webm"\r\nContent-Type: audio/webm\r\n\r\nabc\r\n--${boundary}--\r\n`;
    const response = await postTranscribe(new Request("http://localhost/api/stt/transcribe", {
      method: "POST",
      headers: {
        host: "localhost",
        "content-type": `multipart/form-data; boundary=${boundary}`,
        "content-length": String(body.length),
      },
      body,
    }));
    expect(await response.json()).toEqual({ transcript: "転写結果" });
    expect(mockTranscribe).toHaveBeenCalled();
  });
});