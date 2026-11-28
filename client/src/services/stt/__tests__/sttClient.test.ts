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