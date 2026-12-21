import { nonEmpty } from "@/server/common/nonEmpty";

/** 公開 origin の env を優先順（CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL）で見て、最初の非空の値 */
function firstPublicOriginEnvValue(
  env: Record<string, string | undefined>,
): string | null {
  return (
    nonEmpty(env.CF_SHARE_PUBLIC_ORIGIN) ??
    nonEmpty(env.AUTH_URL) ??
    nonEmpty(env.NEXT_PUBLIC_APP_URL)
  );
}

/**
 * 共有リンク URL の origin（発行した本人への応答用）。
 * 優先: CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL。
 * フォールバック: request.url の origin（x-forwarded-* は検証なしのため使わない）。
 * リクエストも無ければ http://localhost:3000。
 */
export function resolveSharePublicOrigin(
  env: Record<string, string | undefined>,
  request?: Request,
): string {
  const fromEnv = firstPublicOriginEnvValue(env);
  if (fromEnv) {
    try {
      return new URL(fromEnv).origin;
    } catch {
      return fromEnv.replace(/\/$/, "");
    }
  }
  if (request) return new URL(request.url).origin;
  return "http://localhost:3000";
}
