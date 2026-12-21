/** @jest-environment node */
import { COLLAB_RECONNECT_GRACE_MS } from "@/domain/collab/collabConnectionTypes";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_EMPTY_ROOM_TTL_MS,
} from "@/domain/collab/collabRoomPolicy";
import * as collab from "@/services/collab";
import { createBrowserCollabWsTransport } from "@/services/collab/browserCollabWsTransport";
import { createCollabWsSession } from "@/services/collab/collabWsSession";

const SESSION = {
  sessionId: "map/1 #",
  ticket: "ticket",
  wsUrl: "wss://example.com/collab",
};

it("共同編集の公開 API が接続ポリシーと WebSocket ファクトリーを再公開する", () => {
  expect(collab.COLLAB_RECONNECT_GRACE_MS).toBe(COLLAB_RECONNECT_GRACE_MS);
  expect(collab.COLLAB_AWARENESS_UPDATE_LIMIT).toBe(COLLAB_AWARENESS_UPDATE_LIMIT);
  expect(collab.COLLAB_DOC_UPDATE_LIMIT).toBe(COLLAB_DOC_UPDATE_LIMIT);
  expect(collab.COLLAB_EMPTY_ROOM_TTL_MS).toBe(COLLAB_EMPTY_ROOM_TTL_MS);
  expect(collab.createBrowserCollabWsTransport).toBe(createBrowserCollabWsTransport);
  expect(collab.createCollabWsSession).toBe(createCollabWsSession);
});

describe("createCollabApiClient", () => {
  it.each([
    ["startSession", "/api/collab/sessions", { localMapId: "map-1", sharedMapId: "share-1", seedFromArtifact: true }],
    ["joinSession", "/api/collab/join", { token: "招待 / token" }],
  ] as const)("%s は JSON で送信し接続チケットを返す", async (action, url, body) => {
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValue(Response.json({ ok: true, value: SESSION }));
    const api = collab.createCollabApiClient(fetchImpl);

    const result = await (action === "startSession" ? api.startSession(body) : api.joinSession(body));

    expect(fetchImpl).toHaveBeenCalledWith(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(result).toEqual({ ok: true, value: SESSION });
  });

  it.each([
    ["endSession", "/end", "POST", { documentJson: "{}" }],
    ["leaveSession", "/leave", "POST", undefined],
    ["getSession", "", "GET", {
      id: SESSION.sessionId, localMapId: "map-1", sharedMapId: null, status: "active",
      createdAt: "2026-12-03T00:00:00.000Z", endedAt: null, hasArtifact: false,
    }],
    ["reissueTicket", "/ticket", "POST", SESSION],
  ] as const)("%s はセッション ID をパスの 1 セグメントとしてエンコードする", async (action, suffix, method, value) => {
    const responseBody = value === undefined ? { ok: true } : { ok: true, value };
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValue(Response.json(responseBody));

    const result = await collab.createCollabApiClient(fetchImpl)[action](SESSION.sessionId);

    expect(fetchImpl).toHaveBeenCalledWith(`/api/collab/sessions/map%2F1%20%23${suffix}`, { method });
    expect(result).toEqual(responseBody);
  });

  it("終了 update はバイナリ本文で送る", async () => {
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(Response.json({ ok: true, value: { documentJson: "{}" } }));
    const bytes = Uint8Array.of(0, 255, 128);
    const api = collab.createCollabApiClient(fetchImpl);

    await expect(api.endSession(SESSION.sessionId, bytes))
      .resolves.toEqual({ ok: true, value: { documentJson: "{}" } });
    expect(fetchImpl.mock.calls[0][1]?.body).not.toBe(bytes);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/collab/sessions/map%2F1%20%23/end-with-update");
    const request = new Request(new URL(String(url), "https://example.test"), init);
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("application/octet-stream");
    expect(new Uint8Array(await request.arrayBuffer())).toEqual(bytes);
  });

  it("終了 update 用ルートが 404 でも旧ルートで終了しない", async () => {
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(new Response("Not Found", { status: 404 }));
    const api = collab.createCollabApiClient(fetchImpl);

    await expect(api.endSession(SESSION.sessionId, Uint8Array.of(0, 1)))
      .resolves.toEqual({ ok: false, reason: "invalid-response" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/collab/sessions/map%2F1%20%23/end-with-update",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("API の拒否理由と JSON 以外の応答を呼び出し側に返す", async () => {
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(Response.json({ ok: false, reason: "room-full", detail: "private" }, { status: 409 }))
      .mockResolvedValueOnce(new Response("Gateway unavailable", { status: 502 }));
    const api = collab.createCollabApiClient(fetchImpl);

    await expect(api.joinSession({ token: "token" })).resolves.toEqual({ ok: false, reason: "room-full" });
    await expect(api.getSession(SESSION.sessionId)).resolves.toEqual({ ok: false, reason: "invalid-response" });
  });
});

it("再発行の参加トークンは POST 本文だけに含める", async () => {
  const fetchImpl = jest.fn().mockResolvedValue(Response.json({ ok: true, value: SESSION }));
  await expect(collab.createCollabApiClient(fetchImpl).reissueTicket("s1", "invite"))
    .resolves.toEqual({ ok: true, value: SESSION });
  expect(fetchImpl).toHaveBeenCalledWith("/api/collab/sessions/s1/ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "invite" }),
  });
});

it("全件不正なら正の除外件数だけを失敗理由とともに返す", async () => {
  const failure = { ok: false, reason: "invalid-document", omittedNodeCount: 4 };
  const api = collab.createCollabApiClient(async () => Response.json({ ...failure, nodes: [] }));
  await expect(api.endSession("s1")).resolves.toEqual(failure);
});

type Client = ReturnType<typeof collab.createCollabApiClient>;

it.each<[string, (api: Client) => Promise<unknown>]>([
  ["startSession", api => api.startSession({ localMapId: "map" })],
  ["joinSession", api => api.joinSession({ token: "invite" })],
  ["endSession", api => api.endSession("s1")],
  ["endSession（更新付き）", api => api.endSession("s1", Uint8Array.of(1))],
  ["leaveSession", api => api.leaveSession("s1")],
  ["getSession", api => api.getSession("s1")],
  ["reissueTicket", api => api.reissueTicket("s1")],
  ["reissueTicket（トークン付き）", api => api.reissueTicket("s1", "invite")],
])("%s は通信例外を network-error として返し再送しない", async (_, run) => {
  const fetchImpl = jest.fn().mockRejectedValue(new TypeError("offline"));
  await expect(run(collab.createCollabApiClient(fetchImpl)))
    .resolves.toEqual({ ok: false, reason: "network-error" });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});
