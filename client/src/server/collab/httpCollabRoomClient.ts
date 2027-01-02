import { parseCollabOrigin } from "./collabOrigin";
import { createUnimplementedCollabRoomClient } from "./collabRoomClient";
import type {
  CollabConnectionCountResult,
  CollabRoomClient,
  CollabRoomExportResult,
} from "@/server/collab/collabRoomClient";
import { COLLAB_ROOM_FETCH_TIMEOUT_MS } from "@/server/common/externalFetchTimeouts";

export type HttpCollabRoomClientOptions = {
  /** CF_COLLAB_WS_ORIGIN と同じ origin（wss/https どちらでも可） */
  origin: string;
  /** Next → Worker 管理 API 用共有秘密（ticket ではない） */
  serviceSecret: string;
  fetchImpl?: typeof fetch;
};

const BINARY_HEADERS = { "content-type": "application/octet-stream" };

/**
 * Durable Object Worker の管理 HTTP へ seed / export / connections / revoke-link / destroy-if-unchanged / purge を委譲する。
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

  /** fetch の Promise をそのまま返す。同期の例外も失敗の理由にするため、各メソッドの try の中で呼ぶ */
  function requestRoom(
    sessionId: string,
    action: string,
    init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: BodyInit },
  ): Promise<Response> {
    return fetchImpl(`${base}/rooms/${encodeURIComponent(sessionId)}/${action}`, {
      ...init,
      headers: { Authorization: `Bearer ${options.serviceSecret}`, ...init.headers },
      redirect: "error",
      signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
    });
  }

  return {
    async revokeLink(sessionId, linkId) {
      try {
        const response = await requestRoom(sessionId, "revoke-link", {
          method: "POST",
          body: linkId,
        });
        // 想定外の 2xx を切断できたとみなすと、文書とリンクを消す処理へ進むため、204 だけを成功とする
        if (response.status !== 204) return { ok: false, reason: "revoke-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "revoke-failed" };
      }
    },

    async destroyIfUnchanged(sessionId, update) {
      try {
        const response = await requestRoom(sessionId, "destroy-if-unchanged", {
          method: "POST",
          body: Buffer.from(update),
        });
        // revokeLink と同じ理由で、204 だけを成功とする
        if (response.status === 204) return { ok: true };
        return { ok: false, reason: response.status === 409 ? "room-changed" : "destroy-failed" };
      } catch {
        return { ok: false, reason: "destroy-failed" };
      }
    },

    async purge(sessionId) {
      try {
        const response = await requestRoom(sessionId, "purge", { method: "POST" });
        // 想定外の 2xx を削除できたとみなすと、文書が残ったまま再試行されなくなるため、204 だけを成功とする
        if (response.status !== 204) return { ok: false, reason: "purge-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "purge-failed" };
      }
    },

    async seed(sessionId, yjsUpdate) {
      try {
        const response = await requestRoom(sessionId, "seed", {
          method: "POST",
          headers: BINARY_HEADERS,
          body: Buffer.from(yjsUpdate),
        });
        if (!response.ok) return { ok: false, reason: "seed-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "seed-failed" };
      }
    },

    async exportYjsUpdate(sessionId, update): Promise<CollabRoomExportResult> {
      try {
        const response = await requestRoom(
          sessionId,
          "export",
          update === undefined
            ? { method: "GET" }
            : { method: "POST", headers: BINARY_HEADERS, body: Buffer.from(update) },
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
        const response = await requestRoom(sessionId, "connections", { method: "GET" });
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
  };
}
