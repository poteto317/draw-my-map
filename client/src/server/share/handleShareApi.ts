import { isRecord } from "@/domain/shared/unknownRecord";
import type { ShareSession } from "@/domain/share/shareSession";
import { readJsonBody, DEFAULT_MAX_JSON_BODY_BYTES } from "@/server/common/jsonBody";
import {
  resolveCommentStore,
  resolveNotificationStore,
  resolveShareStore,
  type ShareApiDeps,
} from "@/server/share/shareApiDeps";
import { type FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import {
  processShareOwnerRateLimiter,
  shareOwnerRateKey,
  takeShareViewRateLimit,
} from "@/server/share/shareRatePolicy";
import {
  shareResultResponse,
  withViewResponseHeaders,
} from "@/server/share/shareResponses";
import { createShareService, type ShareService } from "@/server/share/shareService";

function resolveService(deps: ShareApiDeps): ShareService {
  if (deps.service) return deps.service;
  return createShareService({
    collab: deps.collab,
    store: resolveShareStore(deps),
    commentStore: resolveCommentStore(deps),
    notificationStore: resolveNotificationStore(deps),
    tokenSecret: deps.tokenSecret,
    publicOrigin: deps.publicOrigin,
    nowIso: deps.nowIso,
    createId: deps.createId,
    createToken: deps.createToken,
  });
}

function ownerLimiter(deps: ShareApiDeps): FixedWindowRateLimiter {
  // 未注入時もプロセス共有シングルトンを使い、リクエストごとの窓リセットを防ぐ
  return deps.ownerRateLimiter ?? processShareOwnerRateLimiter;
}

async function withOwnerRateLimit(
  deps: ShareApiDeps,
  session: ShareSession,
  run: () => Promise<Response>,
): Promise<Response> {
  if (!ownerLimiter(deps).take(shareOwnerRateKey(session))) {
    return shareResultResponse({ ok: false, reason: "rate-limited" });
  }
  await deps.saveSessionEmail?.();
  return run();
}

export async function handleListShareMaps(
  _request: Request,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const result = await resolveService(deps).listMaps(session);
    return shareResultResponse(result);
  });
}

export async function handleCreateShareMap(
  request: Request,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const body = await readJsonBody(request, deps.maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES);
    if (!body.ok) return body.response;
    const record = isRecord(body.value) ? body.value : null;
    if (!record) {
      return shareResultResponse({ ok: false, reason: "invalid-request" });
    }
    // expires_at は Phase 37 で設定不可
    if ("expiresAt" in record || "expires_at" in record) {
      return shareResultResponse({ ok: false, reason: "invalid-request" });
    }
    const localMapId = record.localMapId;
    const title = record.title;
    const documentJson = record.documentJson;
    if (
      typeof localMapId !== "string" ||
      typeof title !== "string" ||
      typeof documentJson !== "string"
    ) {
      return shareResultResponse({ ok: false, reason: "invalid-request" });
    }
    const result = await resolveService(deps).createShare(session, {
      localMapId,
      title,
      documentJson,
    });
    return shareResultResponse(result);
  });
}

export async function handlePublishShareMap(
  request: Request,
  mapId: string,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const body = await readJsonBody(request, deps.maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES);
    if (!body.ok) return body.response;
    const record = isRecord(body.value) ? body.value : null;
    if (!record || typeof record.documentJson !== "string") {
      return shareResultResponse({ ok: false, reason: "invalid-request" });
    }
    const result = await resolveService(deps).publish(session, mapId, {
      documentJson: record.documentJson,
    });
    return shareResultResponse(result);
  });
}

export async function handleCreateShareLink(
  request: Request,
  mapId: string,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const body = await readJsonBody(request, deps.maxBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES);
    if (!body.ok) return body.response;
    const record = isRecord(body.value) ? body.value : {};
    if ("expiresAt" in record || "expires_at" in record) {
      return shareResultResponse({ ok: false, reason: "invalid-request" });
    }
    const permission = record.permission;
    // 省略時は view 既定。文字列以外（配列・数値・null など）は変換せず拒否する
    if (permission !== undefined && typeof permission !== "string") {
      return shareResultResponse({ ok: false, reason: "invalid-permission" });
    }
    const result = await resolveService(deps).createLink(session, mapId, { permission });
    return shareResultResponse(result);
  });
}

export async function handleRevokeShareLink(
  _request: Request,
  linkId: string,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const result = await resolveService(deps).revokeLink(session, linkId);
    return shareResultResponse(result);
  });
}

export async function handleReissueShareLink(
  _request: Request,
  linkId: string,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const result = await resolveService(deps).reissueLink(session, linkId);
    return shareResultResponse(result);
  });
}

export async function handleDeleteShareMap(
  _request: Request,
  mapId: string,
  deps: ShareApiDeps,
): Promise<Response> {
  const session = await deps.getSession();
  return withOwnerRateLimit(deps, session, async () => {
    const result = await resolveService(deps).deleteShare(session, mapId);
    return shareResultResponse(result);
  });
}

export async function handleViewShare(
  request: Request,
  token: string,
  deps: ShareApiDeps,
): Promise<Response> {
  if (!takeShareViewRateLimit(request, token, deps)) {
    return withViewResponseHeaders(
      shareResultResponse({ ok: false, reason: "rate-limited" }),
    );
  }
  const result = await resolveService(deps).viewByToken(token);
  return withViewResponseHeaders(shareResultResponse(result));
}
