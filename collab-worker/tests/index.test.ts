import { jest } from "@jest/globals";
import worker from "../src/index";
import type { CollabEnv } from "../src/CollabRoom";

const TICKET_SECRET = "t".repeat(32);
const SERVICE_SECRET = "s".repeat(32);

function createNamespace() {
  const id = {} as DurableObjectId;
  const fetch = jest.fn<(request: Request) => Promise<Response>>()
    .mockResolvedValue(new Response("room response", { status: 418 }));
  const idFromName = jest.fn((_name: string) => id);
  const get = jest.fn((_id: DurableObjectId) => ({ fetch }));
  const env: CollabEnv = {
    COLLAB_ROOM: { idFromName, get } as unknown as DurableObjectNamespace,
    SERVICE_SECRET,
    TICKET_SECRET,
  };
  return { env, id, idFromName, get, fetch };
}

describe("Worker のルーティング", () => {
  it.each([
    ["/collab/session-ws?token=demo", "session-ws", "GET"],
    ["/rooms/session-admin/seed", "session-admin", "POST"],
  ])("%s を同じ Request のまま対応する Durable Object に転送する", async (path, sessionId, method) => {
    const { env, id, idFromName, get, fetch } = createNamespace();
    const request = new Request(`https://worker.example.test${path}`, { method });
    const response = await worker.fetch(request, env);

    expect(response.status).toBe(418);
    await expect(response.text()).resolves.toBe("room response");
    expect(idFromName).toHaveBeenCalledWith(sessionId);
    expect(get).toHaveBeenCalledWith(id);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(request);
  });

  it.each(["/", "/collab", "/rooms", "/unknown/session"])("%s は転送せず 404 を返す", async (path) => {
    const { env, idFromName, get, fetch } = createNamespace();
    const response = await worker.fetch(new Request(`https://worker.example.test${path}`), env);
    expect(response.status).toBe(404);
    expect(idFromName).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
