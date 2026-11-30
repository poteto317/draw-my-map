import {
  parseShareNotificationPrefsPatch,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import { SHARE_COMMENT_MAX_BODY_BYTES } from "@/domain/share/shareCommentLimits";
import type { ShareResult } from "@/domain/share/shareResult";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import {
  createShareCommentServiceFromApiDeps,
  createShareNotificationServiceFromApiDeps,
} from "@/server/share/createShareApiDeps";
import { readJsonBody } from "@/server/share/shareBody";
import type {
  CommentAccess,
  ShareCommentService,
} from "@/server/share/shareCommentService";
import type { ShareNotificationService } from "@/server/share/shareNotificationService";
import { shareResultResponse } from "@/server/share/shareResponses";
import {
  isJsonContentType,
  respond,
  takeScopeRateLimit,
  withScopeHeaders,
} from "@/server/share/shareScopeHttp";

const RATE_LIMITED = { ok: false, reason: "rate-limited" } as const;
const INVALID_REQUEST = { ok: false, reason: "invalid-request" } as const;
const UNAUTHENTICATED = { ok: false, reason: "unauthenticated" } as const;

function resolveCommentService(deps: ShareApiDeps): ShareCommentService {
  return createShareCommentServiceFromApiDeps(deps);
}

function resolveNotificationService(
  deps: ShareApiDeps,
): ShareNotificationService {
  return createShareNotificationServiceFromApiDeps(deps);
}

/**
 * GET／PATCH notification-prefs 共通。
 * 読み取り枠のみ。requireActor でログイン必須。notifications と同型。
 * ストアはサービス経由（guardStorage）。HTTP 層で Store 直呼び・try/catch しない。
 */
async function handlePrefsRequest<T>(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
  run: (
    notificationService: ShareNotificationService,
    access: CommentAccess,
  ) => Promise<ShareResult<T> | Response>,
): Promise<Response> {
  if (!(await takeScopeRateLimit(request, scope, deps))) {
    return respond(scope, RATE_LIMITED);
  }
  // 先に通知サービスを解決し、コメント側へ同じインスタンスを渡す
  const notificationService = resolveNotificationService(deps);
  const commentService = resolveCommentService({
    ...deps,
    notificationService,
  });
  const access = await commentService.resolveAccess(scope, {
    requireActor: true,
  });
  if (!access.ok) return respond(scope, access);

  const outcome = await run(notificationService, access.value);
  return outcome instanceof Response
    ? withScopeHeaders(scope, outcome)
    : respond(scope, outcome);
}

async function readPrefsPatchBody(
  request: Request,
): Promise<
  | { ok: true; patch: Partial<ShareNotificationPrefs> }
  | { ok: false; response: Response }
> {
  if (!isJsonContentType(request)) {
    return { ok: false, response: shareResultResponse(INVALID_REQUEST) };
  }
  const body = await readJsonBody(request, SHARE_COMMENT_MAX_BODY_BYTES);
  if (!body.ok) return body;
  const parsed = parseShareNotificationPrefsPatch(body.value);
  if (!parsed.ok) {
    return { ok: false, response: shareResultResponse(INVALID_REQUEST) };
  }
  return { ok: true, patch: parsed.value };
}

/** GET notification-prefs — ログイン必須。行無しは DEFAULT */
export function handleGetShareNotificationPrefs(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handlePrefsRequest(request, scope, deps, async (notificationService, access) => {
    const actor = access.actor;
    if (actor === null) return UNAUTHENTICATED;
    return notificationService.getPrefs(actor.userId);
  });
}

/** PATCH notification-prefs — ログイン必須。セッション user のみ upsert */
export function handlePatchShareNotificationPrefs(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handlePrefsRequest(request, scope, deps, async (notificationService, access) => {
    const actor = access.actor;
    if (actor === null) return UNAUTHENTICATED;
    const body = await readPrefsPatchBody(request);
    if (!body.ok) return body.response;
    return notificationService.upsertPrefs(actor.userId, body.patch);
  });
}
