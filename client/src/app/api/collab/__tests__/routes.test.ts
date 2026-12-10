/** @jest-environment node */
import { POST as postCreateCollabSession } from "../sessions/route";
import { GET as getGetCollabSession } from "../sessions/[id]/route";
import { POST as postReissueCollabTicket } from "../sessions/[id]/ticket/route";
import { POST as postLeaveCollabSession } from "../sessions/[id]/leave/route";
import { POST as postEndCollabSession } from "../sessions/[id]/end/route";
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
  CF_COLLAB_TICKET_SECRET: "test-ticket-secret",
  CF_COLLAB_WS_ORIGIN: "https://collab.example.test",
  CF_COLLAB_SERVICE_SECRET: "test-service-secret",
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
  it("returns a non-cacheable 503 when required configuration is absent", async () => {
    jest.replaceProperty(process, "env", { NODE_ENV: "test" });
    const request = new Request(new URL(path, "https://maps.example.test"), { method });

    const response = await route(request, context);

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: false, reason: "not-configured" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes the request, route parameters and configuration to the handler", async () => {
    jest.replaceProperty(process, "env", configuredEnv);
    const request = new Request(new URL(path, "https://maps.example.test"), { method });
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

it("終了 update のルートはリクエストを専用ハンドラへ渡す", async () => {
  jest.replaceProperty(process, "env", configuredEnv);
  const { POST } = await import("../sessions/[id]/end-with-update/route");
  const request = new Request("https://maps.example.test/api/collab/sessions/map-1/end-with-update", {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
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
