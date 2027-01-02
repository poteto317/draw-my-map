import { CollabRoom, type CollabEnv } from "./CollabRoom.js";
import { authorizeUpgrade } from "./handshake.js";
import { requireServiceAuth } from "./serviceAuth.js";
import { UUID_V4 } from "./ticket.js";

export { CollabRoom };

const adminMethods = new Map([
  ["GET", new Set(["export", "connections"])],
  ["POST", new Set(["seed", "export", "destroy", "revoke-link", "destroy-if-unchanged", "purge"])],
]);

export default {
  async fetch(request: Request, env: CollabEnv): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split("/");
    const [, route, sessionId, action] = parts;
    if (!sessionId || !UUID_V4.test(sessionId) || url.search) {
      return new Response(null, { status: 404 });
    }

    if (route === "rooms" && parts.length === 4 && action && adminMethods.get(request.method)?.has(action)) {
      if (!requireServiceAuth(request, env.SERVICE_SECRET)) return new Response(null, { status: 401 });
    } else if (route === "collab" && parts.length === 3 && request.method === "GET" &&
      request.headers.get("Upgrade") === "websocket") {
      if (!await authorizeUpgrade(request, sessionId, env.COLLAB_ALLOWED_ORIGINS, env.TICKET_SECRET)) {
        return new Response(null, { status: 403 });
      }
    } else {
      return new Response(null, { status: 404 });
    }

    const id = env.COLLAB_ROOM.idFromName(sessionId);
    return env.COLLAB_ROOM.get(id).fetch(request);
  },
};
