/** @jest-environment node */
import { createFixedWindowRateLimiter, type FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import { handleSttStatusRequest, handleSttTranscribeRequest } from "@/server/stt/handleSttRequest";
import { STT_MAX_AUDIO_BYTES, STT_RATE_LIMIT } from "@/server/stt/sttConfig";
import { SttError } from "@/server/stt/sttErrors";
import type { WhisperTranscriber } from "@/server/stt/openaiWhisperTranscriber";

const ENV = { OPENAI_API_KEY: "sk-test" };

function multipart(audio: Blob | null, headers: Record<string, string> = {}): Request {
  const form = new FormData();
  if (audio !== null) form.append("audio", audio, "clip.webm");
  return new Request("http://localhost:3000/api/stt/transcribe", {
    method: "POST",
    headers: { host: "localhost:3000", ...headers },
    body: form,
  });
}

function deps(transcriber: jest.MockedFunction<WhisperTranscriber> = jest.fn().mockResolvedValue("認識結果")) {
  return {
    env: ENV,
    rateLimiter: createFixedWindowRateLimiter(STT_RATE_LIMIT),
    transcriber,
  };
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: code });
}

describe("handleSttStatusRequest", () => {
  function get(headers: Record<string, string> = {}): Request {
    return new Request("http://localhost:3000/api/stt/status", { headers: { host: "localhost:3000", ...headers } });
  }

  it("設定があれば available: true", () => {
    const response = handleSttStatusRequest(get(), { env: ENV });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    return expect(response.json()).resolves.toEqual({ available: true });
  });

  it("設定が無ければ available: false", async () => {
    expect(await handleSttStatusRequest(get(), { env: {} }).json()).toEqual({ available: false });
  });

  it("別 Origin は 403 forbidden", async () => {
    await expectError(handleSttStatusRequest(get({ origin: "https://evil.example" }), { env: ENV }), 403, "forbidden");
  });
});

describe("handleSttTranscribeRequest の送信元（L-1034）", () => {
  it.each<[string, Record<string, string>]>([
    ["Content-Type が application/json", { "content-type": "application/json" }],
    ["別の Origin", { origin: "https://evil.example" }],
    ["Sec-Fetch-Site: cross-site", { "sec-fetch-site": "cross-site" }],
  ])("%s は 403 forbidden", async (_name, headers) => {
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const d = deps();
    const request = multipart(audio, headers);
    await expectError(await handleSttTranscribeRequest(request, d), 403, "forbidden");
    expect(d.transcriber).not.toHaveBeenCalled();
  });

  it("Origin あり・same-origin の multipart は通す", async () => {
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const d = deps();
    const response = await handleSttTranscribeRequest(
      multipart(audio, { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }),
      d,
    );
    expect(response.status).toBe(200);
  });
});

describe("handleSttTranscribeRequest", () => {
  it("成功: { transcript } を返す", async () => {
    const transcribe = jest.fn().mockResolvedValue(" 発話 ");
    const audio = new Blob([new Uint8Array([1, 2])], { type: "audio/webm" });
    const response = await handleSttTranscribeRequest(multipart(audio), deps(transcribe));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ transcript: "発話" });
    expect(transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: "audio/webm", fileName: "clip.webm" }),
    );
  });

  it("25 MiB を超える Content-Length は本文を読まず 413", async () => {
    const transcribe = jest.fn();
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const request = multipart(audio, { "content-length": String(STT_MAX_AUDIO_BYTES + 1) });
    await expectError(await handleSttTranscribeRequest(request, deps(transcribe)), 413, "too-large");
    expect(request.bodyUsed).toBe(false);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("25 MiB 超の本文は 413 too-large", async () => {
    const transcribe = jest.fn();
    const boundary = "----jest-stt-boundary";
    const head = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="x.webm"\r\nContent-Type: audio/webm\r\n\r\n`;
    const tail = `\r\n--${boundary}--\r\n`;
    const headBytes = new TextEncoder().encode(head).byteLength;
    const tailBytes = new TextEncoder().encode(tail).byteLength;
    const payloadBytes = STT_MAX_AUDIO_BYTES + 1 - headBytes - tailBytes;
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled === 0) {
          pulled += 1;
          controller.enqueue(new TextEncoder().encode(head));
          return;
        }
        if (pulled === 1) {
          pulled += 1;
          controller.enqueue(new Uint8Array(payloadBytes).fill(1));
          return;
        }
        if (pulled === 2) {
          pulled += 1;
          controller.enqueue(new TextEncoder().encode(tail));
          controller.close();
        }
      },
    });
    const request = new Request("http://localhost:3000/api/stt/transcribe", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    await expectError(await handleSttTranscribeRequest(request, deps(transcribe)), 413, "too-large");
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("レート制限超過は 429 rate-limited", async () => {
    const limiter = createFixedWindowRateLimiter({ ...STT_RATE_LIMIT, limit: 1 });
    const transcribe = jest.fn().mockResolvedValue("ok");
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const base = deps(transcribe);
    expect((await handleSttTranscribeRequest(multipart(audio), { ...base, rateLimiter: limiter })).status).toBe(200);
    await expectError(
      await handleSttTranscribeRequest(multipart(audio), { ...base, rateLimiter: limiter }),
      429,
      "rate-limited",
    );
  });

  it("設定が無ければ 503 not-configured", async () => {
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    await expectError(await handleSttTranscribeRequest(multipart(audio), { ...deps(), env: {} }), 503, "not-configured");
  });

  it("audio フィールドが無ければ 400 invalid-request", async () => {
    const form = new FormData();
    form.append("other", "x");
    const request = new Request("http://localhost:3000/api/stt/transcribe", {
      method: "POST",
      headers: { host: "localhost:3000" },
      body: form,
    });
    await expectError(await handleSttTranscribeRequest(request, deps()), 400, "invalid-request");
  });

  it("application/json 本文は 403（multipart ではない）", async () => {
    const request = new Request("http://localhost:3000/api/stt/transcribe", {
      method: "POST",
      headers: { host: "localhost:3000", "content-type": "application/json" },
      body: "{}",
    });
    await expectError(await handleSttTranscribeRequest(request, deps()), 403, "forbidden");
  });

  it("transcriber の失敗は 502 upstream", async () => {
    const transcribe = jest.fn().mockRejectedValue(new SttError("upstream"));
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    await expectError(await handleSttTranscribeRequest(multipart(audio), deps(transcribe)), 502, "upstream");
  });

  it("空 transcript は 400 invalid-request", async () => {
    const transcribe = jest.fn().mockResolvedValue("   ");
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    await expectError(await handleSttTranscribeRequest(multipart(audio), deps(transcribe)), 400, "invalid-request");
  });
});

describe("Host の許可リスト", () => {
  it("許可外 Host は status 403", async () => {
    await expectError(
      handleSttStatusRequest(
        new Request("http://evil.test:3000/api/stt/status", {
          headers: { host: "evil.test:3000", origin: "http://evil.test:3000", "sec-fetch-site": "same-origin" },
        }),
        { env: ENV },
      ),
      403,
      "forbidden",
    );
  });

  it("STT_ALLOWED_HOSTS で足したホストは通る", async () => {
    const env = { ...ENV, STT_ALLOWED_HOSTS: "192.168.1.10" };
    const host = "192.168.1.10:3000";
    const status = handleSttStatusRequest(new Request("http://x/api/stt/status", { headers: { host } }), { env });
    expect(status.status).toBe(200);
  });
});
describe("handleSttTranscribeRequest のレート制限のキー（#104）", () => {
  /** take に渡ったキーを記録し、常に許可する */
  function recordingLimiter(): FixedWindowRateLimiter & { keys: string[] } {
    const keys: string[] = [];
    return {
      keys,
      take(key) {
        keys.push(key);
        return true;
      },
      size: () => 0,
    };
  }

  it("TRUSTED_IP_HEADER が無ければ x-forwarded-for・cf-connecting-ip を付けてもキーは stt:ip:unknown", async () => {
    const limiter = recordingLimiter();
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const response = await handleSttTranscribeRequest(
      multipart(audio, { "x-forwarded-for": "198.51.100.9, 203.0.113.5", "cf-connecting-ip": "198.51.100.1" }),
      { ...deps(), rateLimiter: limiter },
    );
    expect(response.status).toBe(200);
    expect(limiter.keys).toEqual(["stt:ip:unknown"]);
  });

  it("TRUSTED_IP_HEADER: x-forwarded-for なら先頭を偽装しても末尾の値がキーになる", async () => {
    const limiter = recordingLimiter();
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const response = await handleSttTranscribeRequest(
      multipart(audio, { "x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.5", "cf-connecting-ip": "198.51.100.1" }),
      { ...deps(), env: { ...ENV, TRUSTED_IP_HEADER: "x-forwarded-for" }, rateLimiter: limiter },
    );
    expect(response.status).toBe(200);
    expect(limiter.keys).toEqual(["stt:ip:203.0.113.5"]);
  });
});

describe("handleSttTranscribeRequest の本文の上限と確認の順序", () => {
  // Content-Length の無い、上限を超える本文。何個読まれたかを記録する
  function oversizedPost() {
    const record = { pulled: 0 };
    const chunk = new Uint8Array(1024 * 1024);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (record.pulled * chunk.byteLength > STT_MAX_AUDIO_BYTES) {
          controller.close();
          return;
        }
        record.pulled += 1;
        controller.enqueue(chunk);
      },
    }, { highWaterMark: 0 });
    const request = new Request("http://localhost:3000/api/stt/transcribe", {
      method: "POST",
      headers: { host: "localhost:3000", "content-type": "multipart/form-data; boundary=x" },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    expect(request.headers.get("content-length")).toBeNull();
    return { request, record };
  }

  it("大きすぎる Content-Length は、レート制限を消費せずに 413", async () => {
    const take = jest.fn().mockReturnValue(true);
    const request = multipart(new Blob([new Uint8Array([1])], { type: "audio/webm" }), {
      "content-length": String(STT_MAX_AUDIO_BYTES + 1),
    });
    const response = await handleSttTranscribeRequest(request, { ...deps(), rateLimiter: { take, size: () => 0 } });
    await expectError(response, 413, "too-large");
    expect(take).not.toHaveBeenCalled();
  });

  it("レート制限を超えていれば、上限を超える本文でも読まずに 429", async () => {
    const { request, record } = oversizedPost();
    const rateLimiter = { take: () => false, size: () => 0 };
    await expectError(await handleSttTranscribeRequest(request, { ...deps(), rateLimiter }), 429, "rate-limited");
    expect(record.pulled).toBe(0);
  });

  it("設定が無ければ、上限を超える本文でも読まずに 503", async () => {
    const { request, record } = oversizedPost();
    await expectError(await handleSttTranscribeRequest(request, { ...deps(), env: {} }), 503, "not-configured");
    expect(record.pulled).toBe(0);
  });
});
