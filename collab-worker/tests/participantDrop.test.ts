import { jest } from "@jest/globals";
import { expectCallbackTimeout } from "./expectCallbackTimeout";
import {
  postParticipantDrop,
  resolveParticipantDropTarget,
} from "../src/participantDrop";

describe("resolveParticipantDropTarget", () => {
  it("URL と sessionId があれば ok", () => {
    expect(
      resolveParticipantDropTarget({
        url: "https://app.example/api/collab/drop-participant",
        sessionId: "s1",
      }),
    ).toEqual({
      ok: true,
      url: "https://app.example/api/collab/drop-participant",
      sessionId: "s1",
    });
  });

  it("URL 欠落は participant-drop-misconfigured", () => {
    expect(
      resolveParticipantDropTarget({
        url: undefined,
        sessionId: "s1",
      }),
    ).toEqual({ ok: false, reason: "participant-drop-misconfigured" });
    expect(
      resolveParticipantDropTarget({
        url: "",
        sessionId: "s1",
      }),
    ).toEqual({ ok: false, reason: "participant-drop-misconfigured" });
  });

  it("sessionId 欠落も participant-drop-misconfigured", () => {
    expect(
      resolveParticipantDropTarget({
        url: "https://app.example/drop",
        sessionId: null,
      }),
    ).toEqual({ ok: false, reason: "participant-drop-misconfigured" });
  });
});

describe("postParticipantDrop", () => {
  function post(fetchImpl: typeof fetch, url = "https://app.example/drop") {
    return postParticipantDrop({
      url,
      serviceSecret: "svc",
      sessionId: "s1",
      userId: "u1",
      fetchImpl,
    });
  }

  it.each([
    "http://app.example/drop",
    "https://user@app.example/drop",
    "https://:password@app.example/drop",
  ])("送信先が %s なら通信せず false を返す", async (url) => {
    const fetchImpl = jest.fn<typeof fetch>().mockResolvedValue(new Response());
    const sent = await post(fetchImpl, url);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sent).toBe(false);
  });

  it("service secret と session/user ヘッダで POST する", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(null, { status: 200 });
    };
    expect(
      await postParticipantDrop({
        url: "https://app.example/api/collab/drop-participant",
        serviceSecret: "svc",
        sessionId: "s1",
        userId: "u1",
        fetchImpl,
      }),
    ).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://app.example/api/collab/drop-participant");
    expect(calls[0]?.init).toMatchObject({ method: "POST", redirect: "error" });
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer svc");
    expect(headers["x-collab-session-id"]).toBe("s1");
    expect(headers["x-collab-user-id"]).toBe("u1");
  });

  it("送信ごとに 20 秒の期限を設け、応答前に中止されたら false", async () => {
    await expectCallbackTimeout(post, 20_000);
  });

  it("非 2xx と例外は false", async () => {
    expect(await post(async () => new Response(null, { status: 500 }))).toBe(false);
    expect(await post(async () => { throw new Error("network"); })).toBe(false);
  });
});
