import { COLLAB_MAX_TICKET_MESSAGE_BYTES } from "./constants.js";
import { verifyCollabTicket } from "./ticket.js";

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const PROTOCOL = "dmm-v1";

export function handshakeTicket(request: Request): string | undefined {
  const header = request.headers.get("Sec-WebSocket-Protocol");
  if (!header || header.length > COLLAB_MAX_TICKET_MESSAGE_BYTES + 32) return;
  const [protocol, credential, extra] = header.split(",");
  if (extra !== undefined || protocol?.trim() !== PROTOCOL) return;
  const ticket = /^ticket\.([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(credential?.trim() ?? "")?.[1];
  if (ticket && ticket.length + "ticket:".length <= COLLAB_MAX_TICKET_MESSAGE_BYTES) return ticket;
}

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !value.includes("*") && url.origin === value;
  } catch {
    return false;
  }
}

export async function authorizeUpgrade(request: Request, sessionId: string, allowed: string | undefined, secret: string | undefined) {
  const origin = request.headers.get("Origin");
  const origins = allowed?.split(",").map(value => value.trim());
  if (!origin || !origins?.every(isOrigin) || !origins.includes(origin)) return false;
  const ticket = handshakeTicket(request);
  if (!ticket) return false;
  const claims = await verifyCollabTicket(ticket, secret);
  return claims?.sessionId === sessionId && (claims.linkId === null || UUID_V4.test(claims.linkId));
}
