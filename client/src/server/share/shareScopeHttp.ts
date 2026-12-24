import type { ShareCommentsScope } from "@/domain/share/shareComment";
import { SHARE_COMMENT_MAX_BODY_BYTES } from "@/domain/share/shareCommentLimits";
import type { ShareResult } from "@/domain/share/shareResult";
import { hasOnlyKeys, isRecord } from "@/domain/shared/unknownRecord";
import { clientIpFromRequest } from "@/server/clientIp/trustedClientIp";
import { readJsonBody } from "@/server/common/jsonBody";
import {
  createShareCommentServiceFromApiDeps,
  createShareNotificationServiceFromApiDeps,
} from "@/server/share/createShareApiDeps";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import type { CommentAccess } from "@/server/share/shareCommentService";
import type { ShareNotificationService } from "@/server/share/shareNotificationService";
import {
  processShareOwnerRateLimiter,
  processShareViewRateLimiter,
  shareOwnerRateKey,
  shareViewRateKeys,
} from "@/server/share/shareRatePolicy";
import {
  SHARE_PRIVATE_NO_STORE,
  shareResultResponse,
  withViewResponseHeaders,
} from "@/server/share/shareResponses";

export const RATE_LIMITED = { ok: false, reason: "rate-limited" } as const;
export const INVALID_REQUEST = { ok: false, reason: "invalid-request" } as const;
export const UNAUTHENTICATED = { ok: false, reason: "unauthenticated" } as const;

type BodyResult<T> =
  | { ok: true; value: T }
  | { ok: false; response: Response };

/** 応答ヘッダー: 成否とも他人のコメントを中間キャッシュに残さない。トークン経路は Referer も止める */
export function withScopeHeaders(
  scope: ShareCommentsScope,
  response: Response,
): Response {
  if (scope.kind === "token") return withViewResponseHeaders(response);
  response.headers.set("Cache-Control", SHARE_PRIVATE_NO_STORE);
  return response;
}

export function respond<T>(
  scope: ShareCommentsScope,
  result: ShareResult<T>,
): Response {
  return withScopeHeaders(scope, shareResultResponse(result));
}

/** 一覧と同じ読み取り枠（書込み枠は取らない） */
export async function takeScopeRateLimit(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<boolean> {
  if (scope.kind === "token") {
    const limiter = deps.viewRateLimiter ?? processShareViewRateLimiter;
    const [ipKey, tokenKey] = shareViewRateKeys(
      clientIpFromRequest(request, deps.trustedClientIp),
      scope.token,
      deps.tokenSecret,
    );
    return limiter.take(ipKey) && limiter.take(tokenKey);
  }
  const session = await deps.getSession();
  const limiter = deps.ownerRateLimiter ?? processShareOwnerRateLimiter;
  return limiter.take(shareOwnerRateKey(session));
}

function isJsonContentType(request: Request): boolean {
  const mediaType = (request.headers.get("content-type") ?? "").split(";")[0];
  return mediaType.trim().toLowerCase() === "application/json";
}

/** Content-Type（400）→ サイズ（413）→ JSON（400） */
export async function readScopeJson(
  request: Request,
): Promise<BodyResult<unknown>> {
  if (!isJsonContentType(request)) {
    return { ok: false, response: shareResultResponse(INVALID_REQUEST) };
  }
  return readJsonBody(request, SHARE_COMMENT_MAX_BODY_BYTES);
}

/** readScopeJson に続けて、JSON オブジェクトと許すキーだけであること（400）を確かめる */
export async function readScopeJsonRecord(
  request: Request,
  allowedKeys: ReadonlySet<string>,
): Promise<BodyResult<Record<string, unknown>>> {
  const body = await readScopeJson(request);
  if (!body.ok) return body;
  if (!isRecord(body.value) || !hasOnlyKeys(body.value, allowedKeys)) {
    return { ok: false, response: shareResultResponse(INVALID_REQUEST) };
  }
  return { ok: true, value: body.value };
}

/**
 * 通知・通知設定の共通手順。読み取り枠のみ取り、requireActor でログイン必須を切り替える。
 * run が Response を返すのは本文の読取で応答が確定したとき（413 / 400）。
 * ストアはサービス経由（guardStorage）。HTTP 層で Store 直呼び・try/catch しない。
 */
export async function handleNotificationScopeRequest<T>(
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
  const notificationService = createShareNotificationServiceFromApiDeps(deps);
  const commentService = createShareCommentServiceFromApiDeps({
    ...deps,
    notificationService,
  });
  const access = await commentService.resolveAccess(scope, options);
  if (!access.ok) return respond(scope, access);
  const outcome = await run(notificationService, access.value);
  return outcome instanceof Response
    ? withScopeHeaders(scope, outcome)
    : respond(scope, outcome);
}
