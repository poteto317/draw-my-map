import { parseCollabOrigin } from "./collabOrigin";
import { createUnimplementedCollabRoomClient } from "./collabRoomClient";
import type {
  CollabConnectionCountResult,
  CollabRoomClient,
  CollabRoomExportResult,
} from "@/server/collab/collabRoomClient";
import { COLLAB_ROOM_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";

export type HttpCollabRoomClientOptions = {
  /** CF_COLLAB_WS_ORIGIN と同じ origin（wss/https どちらでも可） */
  origin: string;
  /** Next → Worker 管理 API 用共有秘密（ticket ではない） */
  serviceSecret: string;
  fetchImpl?: typeof fetch;
};

function authHeaders(serviceSecret: string): Record<string, string> {
  return { Authorization: `Bearer ${serviceSecret}` };
}

/**
 * Durable Object Worker の管理 HTTP へ seed / export / connections を委譲する。
 * ticket 平文は送らない（service secret のみ）。
 * 各 fetch には呼び出しごとの `AbortSignal.timeout` を渡し、時間切れは各メソッドの既存の失敗理由になる
 * （fetch と本文の読み込みは同じ try の中。export-empty には倒さない）。
 */
export function createHttpCollabRoomClient(
  options: HttpCollabRoomClientOptions,
): CollabRoomClient {
  const url = parseCollabOrigin(options.origin, process.env.NODE_ENV);
  if (!url) return createUnimplementedCollabRoomClient();
  if (url.protocol === "wss:") url.protocol = "https:";
  if (url.protocol === "ws:") url.protocol = "http:";
  const base = url.origin;
  const fetchImpl = options.fetchImpl ?? fetch;

  async function postControl(sessionId: string, action: string, body: string | Uint8Array) {
    try {
      const response = await fetchImpl(`${base}/rooms/${encodeURIComponent(sessionId)}/${action}`, {
        method: "POST",
        headers: authHeaders(options.serviceSecret),
        body: typeof body === "string" ? body : Buffer.from(body),
        redirect: "error",
        signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
      });
      return response.status;
    } catch {
      return null;
    }
  }

  return {
    async revokeLink(sessionId, linkId) {
      const status = await postControl(sessionId, "revoke-link", linkId);
      return status === 204 ? { ok: true } : { ok: false, reason: "revoke-failed" };
    },

    async destroyIfUnchanged(sessionId, update) {
      const status = await postControl(sessionId, "destroy-if-unchanged", update);
      if (status === 204) return { ok: true };
      return { ok: false, reason: status === 409 ? "room-changed" : "destroy-failed" };
    },

    async seed(sessionId, yjsUpdate) {
      try {
        const response = await fetchImpl(`${base}/rooms/${encodeURIComponent(sessionId)}/seed`, {
          method: "POST",
          headers: {
            ...authHeaders(options.serviceSecret),
            "content-type": "application/octet-stream",
          },
          body: Buffer.from(yjsUpdate),
          redirect: "error",
          signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
        });
        if (!response.ok) return { ok: false, reason: "seed-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "seed-failed" };
      }
    },

    async exportYjsUpdate(sessionId, update): Promise<CollabRoomExportResult> {
      try {
        const response = await fetchImpl(
          `${base}/rooms/${encodeURIComponent(sessionId)}/export`,
          update === undefined
            ? {
                method: "GET",
                headers: authHeaders(options.serviceSecret),
                redirect: "error",
                signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
              }
            : {
                method: "POST",
                headers: {
                  ...authHeaders(options.serviceSecret),
                  "content-type": "application/octet-stream",
                },
                body: Buffer.from(update),
                redirect: "error",
                signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
              },
        );
        if (response.status === 404 && update === undefined) {
          return { ok: false, reason: "export-empty" };
        }
        if (!response.ok) {
          return { ok: false, reason: "export-failed" };
        }
        const buffer = new Uint8Array(await response.arrayBuffer());
        if (buffer.byteLength === 0) {
          return { ok: false, reason: "export-empty" };
        }
        return { ok: true, value: buffer };
      } catch {
        return { ok: false, reason: "export-failed" };
      }
    },

    async getConnectionCount(sessionId): Promise<CollabConnectionCountResult> {
      try {
        const response = await fetchImpl(
          `${base}/rooms/${encodeURIComponent(sessionId)}/connections`,
          {
            method: "GET",
            headers: authHeaders(options.serviceSecret),
            redirect: "error",
            signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
          },
        );
        if (!response.ok) {
          return { ok: false, reason: "connection-count-failed" };
        }
        const body: unknown = await response.json().catch(() => null);
        if (
          typeof body === "object" &&
          body !== null &&
          typeof (body as { count?: unknown }).count === "number" &&
          Number.isFinite((body as { count: number }).count)
        ) {
          return { ok: true, value: (body as { count: number }).count };
        }
        return { ok: false, reason: "connection-count-failed" };
      } catch {
        return { ok: false, reason: "connection-count-failed" };
      }
    },

    async destroy(sessionId) {
      try {
        const response = await fetchImpl(
          `${base}/rooms/${encodeURIComponent(sessionId)}/destroy`,
          {
            method: "POST",
            headers: authHeaders(options.serviceSecret),
            redirect: "error",
            signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
          },
        );
        if (!response.ok) return { ok: false, reason: "destroy-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "destroy-failed" };
      }
    },
  };
}
