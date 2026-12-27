import type { ShareSession } from "@/domain/share/shareSession";
import { tokenHash } from "@/domain/share/tokenHash";
import {
  clientIpFromRequest,
  type TrustedClientIpConfig,
} from "@/server/clientIp/trustedClientIp";
import {
  createFixedWindowRateLimiter,
  type FixedWindowRateLimiter,
} from "@/server/common/fixedWindowRateLimit";

/** 所有者 API: ユーザーあたり 1 分 60 回 */
export const SHARE_OWNER_RATE_LIMIT = { limit: 60, windowMs: 60_000 } as const;

/** 閲覧 API: tokenHash / IP キーあたり 1 分 120 回 */
export const SHARE_VIEW_RATE_LIMIT = { limit: 120, windowMs: 60_000 } as const;

/** コメント書込み: ユーザー / IP キーあたり 1 分 20 回（経路の枠に追加で掛ける） */
export const SHARE_COMMENT_WRITE_RATE_LIMIT = { limit: 20, windowMs: 60_000 } as const;

/**
 * 閲覧枠のキー。IP（または unknown 共有窓）を先に取り、回転トークンでの制限迂回とキー増殖を抑える。
 * 平文トークンはキーに載せない（keyed hash の非可逆キー）。空トークンは共有キー
 */
export function shareViewRateKeys(
  ip: string,
  token: string,
  secret: string,
): readonly [string, string] {
  const rateKey = token.length > 0 ? tokenHash(token, secret) : "empty";
  return [`view:ip:${ip}`, `view:${rateKey}`];
}

/** 所有者枠のキー。未ログインは共有キー */
export function shareOwnerRateKey(session: ShareSession): string {
  return `owner:${session?.userId ?? "anonymous"}`;
}

/**
 * プロセス共有の既定リミッタ。
 * リクエストごとに create すると窓がリセットされるため、本番 deps はこれを注入する。
 */
export const processShareOwnerRateLimiter = createFixedWindowRateLimiter(SHARE_OWNER_RATE_LIMIT);
export const processShareViewRateLimiter = createFixedWindowRateLimiter(SHARE_VIEW_RATE_LIMIT);
export const processShareCommentWriteRateLimiter = createFixedWindowRateLimiter(SHARE_COMMENT_WRITE_RATE_LIMIT);

/** 閲覧の枠を IP → トークンの順で取る。IP の枠で拒んだら、トークンの枠は消費しない */
export function takeShareViewRateLimit(
  request: Request,
  token: string,
  deps: {
    viewRateLimiter?: FixedWindowRateLimiter;
    trustedClientIp: TrustedClientIpConfig;
    tokenSecret: string;
  },
): boolean {
  const limiter = deps.viewRateLimiter ?? processShareViewRateLimiter;
  const [ipKey, tokenKey] = shareViewRateKeys(
    clientIpFromRequest(request, deps.trustedClientIp),
    token,
    deps.tokenSecret,
  );
  return limiter.take(ipKey) && limiter.take(tokenKey);
}
