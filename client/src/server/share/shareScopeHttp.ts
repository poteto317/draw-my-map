import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type { ShareResult } from "@/domain/share/shareResult";
import { clientIpFromRequest } from "@/server/clientIp/trustedClientIp";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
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

export function isJsonContentType(request: Request): boolean {
  const mediaType = (request.headers.get("content-type") ?? "").split(";")[0];
  return mediaType.trim().toLowerCase() === "application/json";
}
