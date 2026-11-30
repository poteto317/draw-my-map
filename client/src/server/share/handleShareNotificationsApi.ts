import { hasOnlyKeys, isRecord } from "@/domain/shared/unknownRecord";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import { SHARE_COMMENT_MAX_BODY_BYTES } from "@/domain/share/shareCommentLimits";
import type {
  ShareCommentParticipantsValue,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import type { ShareResult } from "@/domain/share/shareResult";
import {
  clientIpFromRequest,
  type ShareApiDeps,
} from "@/server/share/handleShareApi";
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
import {
  processShareOwnerRateLimiter,
  processShareViewRateLimiter,
  shareOwnerRateKey,
  shareViewRateKeys,
} from "@/server/share/shareRateLimit";
import {
  SHARE_PRIVATE_NO_STORE,
  shareResultResponse,
  withViewResponseHeaders,
} from "@/server/share/shareResponses";

/** 既読 body で許すキー（ids のみ。表示名系は受け取らない） */
const MARK_READ_KEYS: ReadonlySet<string> = new Set(["ids"]);

const RATE_LIMITED = { ok: false, reason: "rate-limited" } as const;
const INVALID_REQUEST = { ok: false, reason: "invalid-request" } as const;
const UNAUTHENTICATED = { ok: false, reason: "unauthenticated" } as const;

export type { ShareNotificationsListValue, ShareNotificationsReadValue };

function resolveCommentService(deps: ShareApiDeps): ShareCommentService {
  return createShareCommentServiceFromApiDeps(deps);
}

function resolveNotificationService(
  deps: ShareApiDeps,
): ShareNotificationService {
  return createShareNotificationServiceFromApiDeps(deps);
}

function withScopeHeaders(
  scope: ShareCommentsScope,
  response: Response,
): Response {
  if (scope.kind === "token") return withViewResponseHeaders(response);
  response.headers.set("Cache-Control", SHARE_PRIVATE_NO_STORE);
  return response;
}

function respond<T>(
  scope: ShareCommentsScope,
  result: ShareResult<T>,
): Response {
  return withScopeHeaders(scope, shareResultResponse(result));
}

/** 一覧と同じ読み取り枠（書込み枠は取らない） */
async function takeScopeRateLimit(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<boolean> {
  if (scope.kind === "token") {
    const limiter = deps.viewRateLimiter ?? processShareViewRateLimiter;
    const [ipKey, tokenKey] = shareViewRateKeys(
      clientIpFromRequest(request),
      scope.token,
      deps.tokenSecret,
    );
    return limiter.take(ipKey) && limiter.take(tokenKey);
  }
  const session = await deps.getSession();
  const limiter = deps.ownerRateLimiter ?? processShareOwnerRateLimiter;
  return limiter.take(shareOwnerRateKey(session));
}

/**
 * participants / notifications / read 共通。
 * 読み取り枠のみ。requireActor でログイン必須を切り替える。
 * ストアはサービス経由（guardStorage）。HTTP 層で Store 直呼び・try/catch しない。
 */
async function handleNotificationRequest<T>(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
  options: { requireActor: boolean },
  run: (
    notificationService: ShareNotificationService,
    access: CommentAccess,
  ) => Promise<ShareResult<T> | Response>,
): Promise<Response> {
  if (!(await takeScopeRateLimit(request, scope, deps))) {
    return respond(scope, RATE_LIMITED);
  }
  // 先に通知サービスを解決し、コメント側へ同じインスタンスを渡す（ストアも deps 経由で共有）
  const notificationService = resolveNotificationService(deps);
  const commentService = resolveCommentService({
    ...deps,
    notificationService,
  });
  const access = await commentService.resolveAccess(scope, {
    requireActor: options.requireActor,
  });
  if (!access.ok) return respond(scope, access);
  const outcome = await run(notificationService, access.value);
  return outcome instanceof Response
    ? withScopeHeaders(scope, outcome)
    : respond(scope, outcome);
}

function isJsonContentType(request: Request): boolean {
  const mediaType = (request.headers.get("content-type") ?? "").split(";")[0];
  return mediaType.trim().toLowerCase() === "application/json";
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/** Content-Type → サイズ（413）→ JSON オブジェクト・許すキー（400）。comments の readCommentBody と同型 */
async function readMarkReadBody(
  request: Request,
  allowedKeys: ReadonlySet<string>,
): Promise<
  | { ok: true; record: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  if (!isJsonContentType(request)) {
    return { ok: false, response: shareResultResponse(INVALID_REQUEST) };
  }
  const body = await readJsonBody(request, SHARE_COMMENT_MAX_BODY_BYTES);
  if (!body.ok) return body;
  const record = body.value;
  if (!isRecord(record) || !hasOnlyKeys(record, allowedKeys)) {
    return { ok: false, response: shareResultResponse(INVALID_REQUEST) };
  }
  return { ok: true, record };
}

/** GET comment-participants — 未ログイン（actor null）は空配列。表示名のみ */
export function handleListCommentParticipants(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handleNotificationRequest(
    request,
    scope,
    deps,
    { requireActor: false },
    async (notificationService, access) => {
      if (access.actor === null) {
        return {
          ok: true,
          value: { participants: [] } satisfies ShareCommentParticipantsValue,
        };
      }
      return notificationService.listParticipants(access.map.id);
    },
  );
}

/** GET notifications — ログイン必須 */
export function handleListShareNotifications(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handleNotificationRequest(
    request,
    scope,
    deps,
    { requireActor: true },
    async (notificationService, access) => {
      const actor = access.actor;
      if (actor === null) return UNAUTHENTICATED;
      return notificationService.listNotifications(
        access.map.id,
        actor.userId,
      );
    },
  );
}

/** POST notifications/read — ログイン必須。読み取り枠のみ。ids 省略/空 = 全既読 */
export function handleMarkShareNotificationsRead(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handleNotificationRequest(
    request,
    scope,
    deps,
    { requireActor: true },
    async (notificationService, access) => {
      const actor = access.actor;
      if (actor === null) return UNAUTHENTICATED;
      const body = await readMarkReadBody(request, MARK_READ_KEYS);
      if (!body.ok) return body.response;
      let ids: readonly string[] | undefined;
      if ("ids" in body.record) {
        if (!isStringArray(body.record.ids)) {
          return INVALID_REQUEST;
        }
        ids = body.record.ids;
      }
      return notificationService.markRead({
        sharedMapId: access.map.id,
        recipientUserId: actor.userId,
        ids,
      });
    },
  );
}
