/** @jest-environment node */
import { createShareApiDepsFromEnv } from "@/server/share/createShareApiDeps";
import { POST as postCreateCollabSession } from "../sessions/route";
import { GET as getGetCollabSession } from "../sessions/[id]/route";
import { POST as postReissueCollabTicket } from "../sessions/[id]/ticket/route";
import { POST as postLeaveCollabSession } from "../sessions/[id]/leave/route";
import { POST as postEndCollabSession } from "../sessions/[id]/end/route";
import { POST as postEndCollabSessionWithUpdate } from "../sessions/[id]/end-with-update/route";
import { POST as postCollabJoin } from "../join/route";
import { POST as postCollabEvacuate } from "../evacuate/route";
import { POST as postCollabDropParticipant } from "../drop-participant/route";
import {
  handleCollabDropParticipant,
  handleCollabEvacuate,
  handleCollabJoin,
  handleCreateCollabSession,
  handleEndCollabSession,
  handleEndCollabSessionWithUpdate,
  handleGetCollabSession,
  handleLeaveCollabSession,
  handleReissueCollabTicket,
} from "@/server/collab/handleCollabApi";
import { resetCollabSecretWarnings } from "@/server/collab/collabSecret";

jest.mock("@/auth", () => ({ auth: jest.fn() }));
jest.mock("@/server/collab/handleCollabApi", () => ({
  handleCollabDropParticipant: jest.fn(),
  handleCollabEvacuate: jest.fn(),
  handleCollabJoin: jest.fn(),
  handleCreateCollabSession: jest.fn(),
  handleEndCollabSession: jest.fn(),
  handleEndCollabSessionWithUpdate: jest.fn(),
  handleGetCollabSession: jest.fn(),
  handleLeaveCollabSession: jest.fn(),
  handleReissueCollabTicket: jest.fn(),
}));

const configuredEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CF_SHARE_TOKEN_SECRET: "test-token-secret",
  CF_SHARE_ACCOUNT_ID: "account",
  CF_SHARE_API_TOKEN: "test-api-token",
  CF_SHARE_D1_DATABASE_ID: "database",
  CF_SHARE_R2_ACCESS_KEY_ID: "test-access-key",
  CF_SHARE_R2_SECRET_ACCESS_KEY: "test-secret-key",
  CF_SHARE_R2_BUCKET: "bucket",
  CF_SHARE_R2_ENDPOINT: "https://r2.example.test",
  CF_COLLAB_TICKET_SECRET: "t".repeat(32),
  CF_COLLAB_WS_ORIGIN: "https://collab.example.test",
  CF_COLLAB_SERVICE_SECRET: "s".repeat(32),
};

const routes = [
  ["POST", "/api/collab/sessions", postCreateCollabSession, handleCreateCollabSession, [], false],
  ["GET", "/api/collab/sessions/map-1", getGetCollabSession, handleGetCollabSession, ["map-1"], false],
  ["POST", "/api/collab/sessions/map-1/ticket", postReissueCollabTicket, handleReissueCollabTicket, ["map-1"], false],
  ["POST", "/api/collab/sessions/map-1/leave", postLeaveCollabSession, handleLeaveCollabSession, ["map-1"], false],
  ["POST", "/api/collab/sessions/map-1/end", postEndCollabSession, handleEndCollabSession, ["map-1"], false],
  ["POST", "/api/collab/join", postCollabJoin, handleCollabJoin, [], false],
  ["POST", "/api/collab/evacuate", postCollabEvacuate, handleCollabEvacuate, [], true],
  ["POST", "/api/collab/drop-participant", postCollabDropParticipant, handleCollabDropParticipant, [], true],
] as const;

const context = { params: Promise.resolve({ id: "map-1" }) };

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

describe.each(routes)("%s %s", (method, path, route, handler, handlerParams, workerOnly) => {
  it("本番の外部 ws は未設定扱いにする", async () => {
    jest.replaceProperty(process, "env", {
      ...configuredEnv, NODE_ENV: "production", CF_COLLAB_WS_ORIGIN: "ws://room.test",
    });
    const request = new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" || workerOnly ? {} : { origin: "https://maps.example.test" } });
    expect((await route(request, context)).status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns a non-cacheable 503 when required configuration is absent", async () => {
    jest.replaceProperty(process, "env", { NODE_ENV: "test" });
    const request = new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" || workerOnly ? {} : { origin: "https://maps.example.test" } });

    const response = await route(request, context);

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: false, reason: "not-configured" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes the request, route parameters and configuration to the handler", async () => {
    jest.replaceProperty(process, "env", configuredEnv);
    const request = new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" || workerOnly ? {} : { origin: "https://maps.example.test" } });
    const expectedResponse = new Response("handler result", { status: 202 });
    jest.mocked(handler).mockResolvedValue(expectedResponse);

    await expect(route(request, context)).resolves.toBe(expectedResponse);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(request, ...handlerParams, expect.objectContaining({
      ticketSecret: configuredEnv.CF_COLLAB_TICKET_SECRET,
      wsOrigin: configuredEnv.CF_COLLAB_WS_ORIGIN,
      ...(workerOnly ? { serviceSecret: configuredEnv.CF_COLLAB_SERVICE_SECRET } : {}),
    }));
  });
});

it.each([
  [postCollabEvacuate, handleCollabEvacuate],
  [postCollabDropParticipant, handleCollabDropParticipant],
])("requires a service secret for Worker callbacks", async (route, handler) => {
  jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "" });
  const request = new Request("https://maps.example.test/api/collab/callback", { method: "POST" });

  expect((await route(request)).status).toBe(503);
  expect(handler).not.toHaveBeenCalled();
});

describe("共同編集の秘密の最小長", () => {
  // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
  beforeEach(() => {
    resetCollabSecretWarnings();
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  describe.each(routes)("%s %s", (method, path, route, handler, handlerParams, workerOnly) => {
    it("CF_COLLAB_TICKET_SECRET が 31 文字なら 503 で、ハンドラを呼ばない（32 文字なら呼ぶ）", async () => {
      jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_TICKET_SECRET: "a".repeat(31) });
      const shortResponse = await route(new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" || workerOnly ? {} : { origin: "https://maps.example.test" } }), context);
      expect(shortResponse.status).toBe(503);
      expect(shortResponse.headers.get("Cache-Control")).toBe("private, no-store");
      const shortBody = await shortResponse.text();
      expect(JSON.parse(shortBody)).toEqual({ ok: false, reason: "not-configured" });
      expect(shortBody.toLowerCase()).not.toContain("short");
      expect(handler).not.toHaveBeenCalled();

      jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_TICKET_SECRET: "a".repeat(32) });
      const request = new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" || workerOnly ? {} : { origin: "https://maps.example.test" } });
      const expectedResponse = new Response("handler result", { status: 202 });
      jest.mocked(handler).mockResolvedValue(expectedResponse);
      await expect(route(request, context)).resolves.toBe(expectedResponse);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(request, ...handlerParams, expect.objectContaining({
        ticketSecret: "a".repeat(32),
      }));
    });
  });

  it.each([
    [postCollabEvacuate, handleCollabEvacuate],
    [postCollabDropParticipant, handleCollabDropParticipant],
  ])("CF_COLLAB_SERVICE_SECRET が 31 文字なら 503 でハンドラを呼ばない（32 文字なら呼ぶ）", async (route, handler) => {
    jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "a".repeat(31) });
    const shortResponse = await route(new Request("https://maps.example.test/api/collab/callback", { method: "POST" }));
    expect(shortResponse.status).toBe(503);
    const shortBody = await shortResponse.text();
    expect(JSON.parse(shortBody)).toEqual({ ok: false, reason: "not-configured" });
    expect(shortBody.toLowerCase()).not.toContain("short");
    expect(handler).not.toHaveBeenCalled();

    jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "a".repeat(32) });
    const request = new Request("https://maps.example.test/api/collab/callback", { method: "POST" });
    const expectedResponse = new Response(null, { status: 202 });
    jest.mocked(handler).mockResolvedValue(expectedResponse);
    await expect(route(request)).resolves.toBe(expectedResponse);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(request, expect.objectContaining({
      serviceSecret: "a".repeat(32),
    }));
  });

  it("CF_COLLAB_SERVICE_SECRET が 31 文字でも、サービス秘密を使わないルートは動く", async () => {
    jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "a".repeat(31) });
    const request = new Request(new URL("/api/collab/join", "https://maps.example.test"), { method: "POST", headers: { origin: "https://maps.example.test" } });
    const expectedResponse = new Response("handler result", { status: 202 });
    jest.mocked(handleCollabJoin).mockResolvedValue(expectedResponse);
    await expect(postCollabJoin(request)).resolves.toBe(expectedResponse);
  });
});

it("終了 update のルートはリクエストを専用ハンドラへ渡す", async () => {
  jest.replaceProperty(process, "env", configuredEnv);
  const { POST } = await import("../sessions/[id]/end-with-update/route");
  const request = new Request("https://maps.example.test/api/collab/sessions/map-1/end-with-update", {
    method: "POST",
    headers: { origin: "https://maps.example.test", "content-type": "application/octet-stream" },
    body: Uint8Array.of(0, 1),
  });
  const expectedResponse = new Response(null, { status: 200 });
  jest.mocked(handleEndCollabSessionWithUpdate).mockResolvedValue(expectedResponse);

  await expect(POST(request, context)).resolves.toBe(expectedResponse);
  expect(handleEndCollabSessionWithUpdate).toHaveBeenCalledWith(request, "map-1", expect.objectContaining({
    wsOrigin: configuredEnv.CF_COLLAB_WS_ORIGIN,
  }));
  expect(handleEndCollabSession).not.toHaveBeenCalled();
});

it("共有リンク切断も本番の送信先制限を適用する", async () => {
  const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
  const room = (origin: string) => createShareApiDepsFromEnv({
    ...configuredEnv, NODE_ENV: "production", CF_COLLAB_WS_ORIGIN: origin,
  })?.collab?.room;
  await expect(room("ws://room.test")?.revokeLink("s", "link")).resolves.toEqual({ ok: false, reason: "revoke-failed" });
  expect(post).not.toHaveBeenCalled();
  await room("wss://room.test/path")?.revokeLink("s", "link");
  expect(post).toHaveBeenCalledWith("https://room.test/rooms/s/revoke-link", expect.objectContaining({ redirect: "error" }));
});

describe("変更のルートが受け付ける形式", () => {
  it.each([
    ["sessions", postCreateCollabSession, handleCreateCollabSession, "application/octet-stream"],
    ["join", postCollabJoin, handleCollabJoin, "application/octet-stream"],
    ["end", postEndCollabSession, handleEndCollabSession, "application/octet-stream"],
    ["leave", postLeaveCollabSession, handleLeaveCollabSession, "application/octet-stream"],
    ["ticket", postReissueCollabTicket, handleReissueCollabTicket, "application/octet-stream"],
    ["end-with-update", postEndCollabSessionWithUpdate, handleEndCollabSessionWithUpdate, "application/json"],
  ] as const)("%s は形式違いを 415 で拒否する", async (_name, route, handler, contentType) => {
    jest.replaceProperty(process, "env", configuredEnv);
    const request = new Request("https://maps.example.test/api/collab", {
      method: "POST",
      headers: { origin: "https://maps.example.test", "content-type": contentType },
      body: "{}",
    });

    expect((await route(request, context)).status).toBe(415);
    expect(handler).not.toHaveBeenCalled();
  });
});
