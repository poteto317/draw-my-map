/** @jest-environment node */
import {
  fetchSttStatus,
  transcribeSttAudio,
  type SttClientErrorKind,
} from "@/services/stt/sttClient";

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("fetchSttStatus", () => {
  it("available: true を返す", async () => {
  const fetchImpl = jest.fn().mockResolvedValue(reply({ available: true }));
    await expect(fetchSttStatus({ fetchImpl: fetchImpl as typeof fetch })).resolves.toEqual({ available: true });
    expect(fetchImpl).toHaveBeenCalledWith("/api/stt/status", expect.objectContaining({ method: "GET" }));
  });

  it.each([
    ["403", reply({ error: "forbidden" }, 403)],
    ["ネットワーク失敗", Promise.reject(new TypeError("fail"))],
    ["available: false", reply({ available: false })],
  ])("%s は available:false（throw しない）", async (_name, response) => {
    const fetchImpl = jest.fn().mockImplementation(() => response);
    await expect(fetchSttStatus({ fetchImpl: fetchImpl as typeof fetch })).resolves.toEqual({ available: false });
  });
});

describe("transcribeSttAudio", () => {
  it("成功時は transcript を返す", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(reply({ transcript: " 認識 " }));
    const blob = new Blob(["audio"], { type: "audio/webm" });
    await expect(transcribeSttAudio(blob, "audio/webm", { fetchImpl: fetchImpl as typeof fetch }))
      .resolves.toEqual({ ok: true, transcript: "認識" });
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
  });

  it.each<[string, Response, SttClientErrorKind]>([
    ["not-configured", reply({ error: "not-configured" }, 503), "not-configured"],
    ["forbidden", reply({ error: "forbidden" }, 403), "forbidden"],
    ["rate-limited", reply({ error: "rate-limited" }, 429), "rate-limited"],
    ["too-large", reply({ error: "too-large" }, 413), "too-large"],
    ["invalid-request", reply({ error: "invalid-request" }, 400), "invalid-request"],
    ["upstream", reply({ error: "upstream" }, 502), "upstream"],
  ])("%s", async (_name, response, kind) => {
    const fetchImpl = jest.fn().mockResolvedValue(response);
    const result = await transcribeSttAudio(new Blob([]), "audio/webm", { fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ ok: false, error: kind });
  });

  it("通信失敗は network", async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError("fail"));
    const result = await transcribeSttAudio(new Blob([]), "audio/webm", { fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ ok: false, error: "network" });
  });
});
describe("transcribeSttAudio の通信契約", () => {
  it.each([
    ["audio/webm", "webm"],
    ["audio/mp4", "m4a"],
    ["audio/m4a", "m4a"],
    ["audio/mpeg", "mp3"],
    ["audio/mp3", "mp3"],
    ["audio/wav", "wav"],
    ["application/octet-stream", "dat"],
  ])("%s の録音を audio.%s として送る", async (mimeType, extension) => {
    const signal = new AbortController().signal;
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(reply({ transcript: "音声" }));

    await expect(transcribeSttAudio(new Blob(["data"], { type: mimeType }), mimeType, { fetchImpl, signal }))
      .resolves.toEqual({ ok: true, transcript: "音声" });

    const [[url, init]] = fetchImpl.mock.calls;
    expect(url).toBe("/api/stt/transcribe");
    expect(init).toMatchObject({ method: "POST", signal });
    const audio = (init?.body as FormData).get("audio") as File;
    expect(audio.name).toBe(`audio.${extension}`);
    expect(audio.type).toBe(mimeType);
    expect(await audio.text()).toBe("data");
  });

  it.each([
    [503, "not-configured"],
    [429, "rate-limited"],
    [403, "forbidden"],
    [413, "too-large"],
    [400, "invalid-request"],
    [502, "upstream"],
  ])("エラーコードを読めないときは HTTP %i から %s を返す", async (status, error) => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response("<html>error</html>", { status }));

    await expect(transcribeSttAudio(new Blob([]), "audio/webm", { fetchImpl }))
      .resolves.toEqual({ ok: false, error });
  });

  it.each([{ transcript: "  " }, { transcript: 42 }])("文字起こしが不正なら upstream を返す (%j)", async (body) => {
    const fetchImpl = jest.fn().mockResolvedValue(reply(body));

    await expect(transcribeSttAudio(new Blob([]), "audio/webm", { fetchImpl }))
      .resolves.toEqual({ ok: false, error: "upstream" });
  });
});
