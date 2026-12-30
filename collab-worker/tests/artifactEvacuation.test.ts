import { expectCallbackTimeout } from "./expectCallbackTimeout";
import { postArtifactEvacuation, resolveEvacuateTarget } from "../src/artifactEvacuation";

const EVACUATE_URL = "https://app.example/api/collab/evacuate";
const SERVICE_SECRET = "s".repeat(32);

describe("resolveEvacuateTarget", () => {
  it("URL と秘密が使えれば、前後の空白を除いた URL を返す", () => {
    expect(resolveEvacuateTarget({ url: ` ${EVACUATE_URL} `, serviceSecret: SERVICE_SECRET }))
      .toEqual({ ok: true, url: EVACUATE_URL, serviceSecret: SERVICE_SECRET });
  });

  it.each([undefined, "", "http://app.example/evacuate", "https://user@app.example", "invalid"])(
    "URL が %p なら、ログに出す理由は無い",
    (url) => {
      expect(resolveEvacuateTarget({ url, serviceSecret: SERVICE_SECRET }))
        .toEqual({ ok: false, logReason: null });
    },
  );

  it.each([
    [undefined, "service-secret-missing"],
    ["s".repeat(31), "service-secret-too-short"],
  ])("秘密が %p なら、ログに出す理由は %s", (serviceSecret, logReason) => {
    expect(resolveEvacuateTarget({ url: EVACUATE_URL, serviceSecret })).toEqual({ ok: false, logReason });
  });

  it.each([undefined, "invalid"])("URL が %p で秘密も使えなければ、ログに出す理由は無い", (url) => {
    expect(resolveEvacuateTarget({ url, serviceSecret: undefined }))
      .toEqual({ ok: false, logReason: null });
  });
});

describe("postArtifactEvacuation", () => {
  const update = Uint8Array.of(1, 2, 3);

  function post(fetchImpl: typeof fetch, sessionId = "s1") {
    return postArtifactEvacuation({ url: EVACUATE_URL, serviceSecret: SERVICE_SECRET, sessionId, update, fetchImpl });
  }

  it.each(["s1", ""])("sessionId が %p でも、秘密・種類・sessionId の見出しと成果物を POST する", async (sessionId) => {
    const calls: Array<[unknown, RequestInit | undefined]> = [];
    const sent = await post(async (input, init) => {
      calls.push([input, init]);
      return new Response(null, { status: 204 });
    }, sessionId);

    expect(sent).toBe(true);
    expect(calls).toEqual([[EVACUATE_URL, {
      signal: expect.any(AbortSignal),
      redirect: "error",
      method: "POST",
      headers: {
        Authorization: `Bearer ${SERVICE_SECRET}`,
        "content-type": "application/octet-stream",
        "x-collab-session-id": sessionId,
      },
      body: update,
    }]]);
  });

  it("送信ごとに 45 秒の期限を設け、応答前に中止されたら false", async () => {
    await expectCallbackTimeout(post, 45_000);
  });

  it("非 2xx と例外は false", async () => {
    expect(await post(async () => new Response(null, { status: 500 }))).toBe(false);
    expect(await post(async () => { throw new Error("network"); })).toBe(false);
  });
});
