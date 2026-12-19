import { jest } from "@jest/globals";
import { issueCollabTicket } from "../src/ticket";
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

const sessionId = "abcdefab-1234-4123-8123-abcdefabcdef";
const origin = "https://app.example";
const path = `/collab/${sessionId}`;
const seed = `/rooms/${sessionId}/seed`;
const claims = { sessionId, userId: "u", linkId: null };

async function check(options: {
  route?: string; method?: string; source?: string; allowed?: string;
  protocol?: string; secret?: string; upgrade?: string; ok?: boolean;
}) {
  const { env, id, idFromName, get, fetch } = createNamespace();
  env.COLLAB_ALLOWED_ORIGINS = options.allowed ?? `https://other.example, ${origin}`;
  const headers = new Headers({ Authorization: `Bearer ${options.secret ?? SERVICE_SECRET}` });
  if (!options.route?.startsWith("/rooms")) {
    headers.set("Upgrade", options.upgrade ?? "websocket");
    if (options.source !== "") headers.set("Origin", options.source ?? origin);
    if (options.protocol !== "") headers.set("Sec-WebSocket-Protocol", options.protocol ??
      `dmm-v1, ticket.${await issueCollabTicket(claims, TICKET_SECRET)}`);
  }
  const request = new Request(`https://worker.example${options.route ?? path}`, { headers, method: options.method });
  const response = await worker.fetch(request, env);
  if (options.ok) {
    expect(response.status).toBe(418);
    expect(idFromName).toHaveBeenCalledWith(sessionId);
    expect(get).toHaveBeenCalledWith(id);
    expect(fetch).toHaveBeenCalledWith(request);
  } else {
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(idFromName).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  }
}

it.each([
  { source: "" }, { source: "null" }, { source: origin + ".evil" }, { source: origin + "/" },
  { allowed: "" }, { allowed: "*" }, { allowed: origin + ",*" }, { allowed: origin + "/" },
  { route: "/" }, { route: path + "/" }, { route: path + "/bad" }, { method: "POST" },
  { upgrade: "other" }, { protocol: "" }, { protocol: "dmm-v1" }, { protocol: "a".repeat(5000) },
  { route: seed }, { route: seed.replace(sessionId, sessionId.toUpperCase()), method: "POST" },
  { route: seed + "x", method: "POST" }, { route: seed, method: "POST", secret: "wrong" },
])("入口で拒否する %j", check);

it("署名・期限・部屋・リンク形式を検証する", async () => {
  for (const ticket of [
    await issueCollabTicket(claims, SERVICE_SECRET),
    await issueCollabTicket({ ...claims, exp: 1 }, TICKET_SECRET),
    await issueCollabTicket({ ...claims, sessionId: crypto.randomUUID() }, TICKET_SECRET),
    await issueCollabTicket({ ...claims, linkId: sessionId.toUpperCase() }, TICKET_SECRET),
  ]) await check({ protocol: `dmm-v1, ticket.${ticket}` });
});

it("認証後だけ同じリクエストを転送する", async () => {
  await check({ ok: true });
  const ticket = await issueCollabTicket({ ...claims, linkId: crypto.randomUUID() }, TICKET_SECRET);
  await check({ protocol: `dmm-v1, ticket.${ticket}`, ok: true });
  await check({ protocol: `dmm-v1, ticket.${ticket}, other` });
  await check({ route: seed, method: "POST", ok: true });
});
