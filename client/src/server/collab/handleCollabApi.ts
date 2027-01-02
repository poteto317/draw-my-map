import { COLLAB_MAX_DOC_BYTES, COLLAB_MAX_END_UPDATE_BYTES } from "@/domain/collab/collabRoomPolicy";
import { isRecord } from "@/domain/shared/unknownRecord";
import type { ShareResult } from "@/domain/share/shareResult";
import { requireOwner, type ShareSession } from "@/domain/share/shareSession";
import { logCleanupFailure } from "@/server/collab/collabCleanup";
import {
  collabRateKey,
  processCollabRateLimiter,
  type CollabRateLimiter,
} from "@/server/collab/collabRateLimit";
import { COLLAB_PRIVATE_NO_STORE, collabResultResponse } from "@/server/collab/collabResponses";
import {
  createUnimplementedCollabRoomClient,
  type CollabRoomClient,
} from "@/server/collab/collabRoomClient";
import { createCollabService, type CollabService } from "@/server/collab/collabService";
import { authorizeCollabServiceSecret } from "@/server/collab/collabServiceAuth";
import {
  createCloudflareCollabStore,
  type CollabShareReader,
  type CollabStore,
} from "@/server/collab/collabStore";
import { readBytesWithinLimit } from "@/server/common/requestBody";
import { readJsonBody, DEFAULT_MAX_JSON_BODY_BYTES } from "@/server/common/jsonBody";
import { createCloudflareShareStore } from "@/server/share/shareStore";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

export type CollabApiDeps = {
  getSession: () => Promise<ShareSession>;
  d1: D1Client;
  r2: R2Client;
  tokenSecret: string;
  ticketSecret: string;
  /** env 正本の WS origin（x-forwarded-host 禁止） */
  wsOrigin: string;
  store?: CollabStore;
  shareStore?: CollabShareReader;
  room?: CollabRoomClient;
  service?: CollabService;
  rateLimiter?: CollabRateLimiter;
  maxBodyBytes?: number;
  nowIso?: () => string;
  nowMs?: () => number;
  createId?: () => string;
  /** 応答を返した後に処理を実行する。未注入なら後始末をしない */
  runAfter?: (task: () => Promise<void>) => void;
};

function resolveService(deps: CollabApiDeps): CollabService {
  if (deps.service) return deps.service;
  const store = deps.store ?? createCloudflareCollabStore(deps.d1, deps.r2);
  const shareStore = deps.shareStore ?? createCloudflareShareStore(deps.d1, deps.r2);
  return createCollabService({
    store,
    shareStore,
    room: deps.room ?? createUnimplementedCollabRoomClient(),
    tokenSecret: deps.tokenSecret,
    ticketSecret: deps.ticketSecret,
    wsOrigin: deps.wsOrigin,
    nowIso: deps.nowIso,
    nowMs: deps.nowMs,
    createId: deps.createId,
  });
}

function rateLimiter(deps: CollabApiDeps): CollabRateLimiter {
  // 未注入時もプロセス共有シングルトンを使い、リクエストごとの窓リセットを防ぐ
  return deps.rateLimiter ?? processCollabRateLimiter;
}

async function withRateLimit(
  deps: CollabApiDeps,
  session: ShareSession,
  run: () => Promise<Response>,
): Promise<Response> {
  if (!rateLimiter(deps).take(collabRateKey(session))) {
    return collabResultResponse({ ok: false, reason: "rate-limited" });
  }
  return run();
}

/** 開始・終了の結果を応答にし、所有者の後始末を応答後へ回す。後始末の成否は結果に影響させない */
async function respondThenCleanUp<T>(
  deps: CollabApiDeps,
  session: ShareSession,
  run: (service: CollabService) => Promise<ShareResult<T>>,
): Promise<Response> {
  const service = resolveService(deps);
  const result = await run(service);
  if (session) {
    try {
      deps.runAfter?.(() => service.cleanUp(session));
    } catch {
      logCleanupFailure();
    }
  }
  return collabResultResponse(result);
}

async function readCollabJson(
  request: Request,
  deps: Pick<CollabApiDeps, "maxBodyBytes">,
): ReturnType<typeof readJsonBody> {
  const body = await readJsonBody(request, deps.maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES);
  // JSON 読取エラーの応答にも no-store を付与
  if (!body.ok) body.response.headers.set("Cache-Control", COLLAB_PRIVATE_NO_STORE);
  return body;
}

export async function handleCreateCollabSession(
  request: Request,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const body = await readCollabJson(request, deps);
    if (!body.ok) return body.response;
    const record = isRecord(body.value) ? body.value : null;
    if (!record) {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    const localMapId = record.localMapId;
    const documentJson = record.documentJson;
    const sharedMapId = record.sharedMapId;
    const seedFromArtifact = record.seedFromArtifact === true;
    if (typeof localMapId !== "string") {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    if (!seedFromArtifact && typeof documentJson !== "string") {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    if (sharedMapId !== undefined && typeof sharedMapId !== "string") {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    return respondThenCleanUp(deps, session, (service) => service.startSession(session, {
      localMapId,
      sharedMapId,
      documentJson: typeof documentJson === "string" ? documentJson : "",
      seedFromArtifact,
    }));
  });
}

export async function handleCollabJoin(
  request: Request,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const body = await readCollabJson(request, deps);
    if (!body.ok) return body.response;
    const record = isRecord(body.value) ? body.value : null;
    if (!record || typeof record.token !== "string") {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    // token 平文はログに出さない（ハンドラ内で console しない）
    const result = await resolveService(deps).joinSession(session, {
      token: record.token,
    });
    return collabResultResponse(result);
  });
}

export async function handleEndCollabSession(
  request: Request,
  sessionId: string,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const owner = requireOwner(session);
    if (!owner.ok) return collabResultResponse(owner);

    // 旧クライアントは終了 POST に本文・Content-Type を付けない。
    if (request.body !== null || request.headers.has("content-type")) {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    return respondThenCleanUp(deps, session, (service) => service.endSession(session, sessionId));
  });
}

export async function handleEndCollabSessionWithUpdate(
  request: Request,
  sessionId: string,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const owner = requireOwner(session);
    if (!owner.ok) return collabResultResponse(owner);

    if (request.headers.get("content-type") !== "application/octet-stream") {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    const body = await readBytesWithinLimit(request, deps.maxBodyBytes ?? COLLAB_MAX_END_UPDATE_BYTES);
    if (body.kind === "too-large") return collabResultResponse({ ok: false, reason: "too-large" });
    if (body.kind === "error" || body.bytes.byteLength === 0) {
      return collabResultResponse({ ok: false, reason: "invalid-request" });
    }
    return respondThenCleanUp(deps, session, (service) => service.endSession(session, sessionId, body.bytes));
  });
}

export async function handleLeaveCollabSession(
  _request: Request,
  sessionId: string,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const result = await resolveService(deps).leaveSession(session, sessionId);
    return collabResultResponse(result);
  });
}

/**
 * Worker TTL 退避。Authorization: Bearer CF_COLLAB_SERVICE_SECRET。
 * ユーザーセッション不要。空 body は拒否。
 */
export async function handleCollabEvacuate(
  request: Request,
  deps: CollabApiDeps & { serviceSecret: string },
): Promise<Response> {
  if (!authorizeCollabServiceSecret(request.headers.get("Authorization"), deps.serviceSecret)) {
    return collabResultResponse({ ok: false, reason: "unauthenticated" });
  }
  const sessionId = request.headers.get("x-collab-session-id") ?? "";
  const body = await readBytesWithinLimit(request, COLLAB_MAX_DOC_BYTES);
  if (body.kind === "too-large") return collabResultResponse({ ok: false, reason: "too-large" });
  if (body.kind === "error") return collabResultResponse({ ok: false, reason: "invalid-request" });
  const result = await resolveService(deps).ingestEvacuate(sessionId, body.bytes);
  return collabResultResponse(result);
}

/**
 * Worker grace 脱落 → D1 参加者削除。Authorization: Bearer CF_COLLAB_SERVICE_SECRET。
 * Headers: x-collab-session-id, x-collab-user-id。
 */
export async function handleCollabDropParticipant(
  request: Request,
  deps: CollabApiDeps & { serviceSecret: string },
): Promise<Response> {
  if (!authorizeCollabServiceSecret(request.headers.get("Authorization"), deps.serviceSecret)) {
    return collabResultResponse({ ok: false, reason: "unauthenticated" });
  }
  const sessionId = request.headers.get("x-collab-session-id") ?? "";
  const userId = request.headers.get("x-collab-user-id") ?? "";
  const result = await resolveService(deps).dropParticipant(sessionId, userId);
  return collabResultResponse(result);
}

export async function handleGetCollabSession(
  _request: Request,
  sessionId: string,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const result = await resolveService(deps).getSession(session, sessionId);
    return collabResultResponse(result);
  });
}

export async function handleReissueCollabTicket(
  request: Request,
  sessionId: string,
  deps: CollabApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withRateLimit(deps, session, async () => {
    const body = await readCollabJson(request, deps);
    if (!body.ok) return body.response;
    if (!isRecord(body.value) || (body.value.token !== undefined && typeof body.value.token !== "string")) {
      return collabResultResponse({ ok: false, reason: "not-found" });
    }
    const result = await resolveService(deps).reissueTicket(session, sessionId, body.value.token);
    return collabResultResponse(result);
  });
}
