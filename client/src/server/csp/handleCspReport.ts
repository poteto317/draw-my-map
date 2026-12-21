import { clientIpFromRequest, readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
import { redactCspReport } from "@/server/csp/redactCspReport";
import { readBytesWithinLimit } from "@/server/common/requestBody";
import { createFixedWindowRateLimiter, type FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";

export const CSP_REPORT_MAX_BODY_BYTES = 16 * 1024;
export const CSP_REPORT_IP_RATE_LIMIT = { limit: 60, windowMs: 60_000 } as const;
/** IP を変えた大量送信でログがあふれないようにする全体の枠 */
export const CSP_REPORT_TOTAL_RATE_LIMIT = { limit: 300, windowMs: 60_000 } as const;

/** プロセス共有の既定リミッタ（リクエストごとに作ると窓がリセットされる。L-1230） */
export const processCspReportIpLimiter = createFixedWindowRateLimiter(CSP_REPORT_IP_RATE_LIMIT);
export const processCspReportTotalLimiter = createFixedWindowRateLimiter(CSP_REPORT_TOTAL_RATE_LIMIT);

export type CspReportDeps = {
  env: Record<string, string | undefined>;
  ipLimiter: FixedWindowRateLimiter;
  totalLimiter: FixedWindowRateLimiter;
};

function emptyResponse(status: number): Response {
  return new Response(null, { status });
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    // 例外の文言には本文が混ざるので、記録しない
    return undefined;
  }
}

/** 認証なしの CSP 違反の受信。応答に本文は返さず、ログには伏せ字にした項目だけを出す */
export async function handleCspReport(request: Request, deps: CspReportDeps): Promise<Response> {
  const ip = clientIpFromRequest(request, readTrustedClientIpConfig(deps.env));
  // IP ごとの判定で拒否したら、全体の枠は消費しない
  if (!deps.ipLimiter.take(ip) || !deps.totalLimiter.take("total")) return emptyResponse(429);

  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/csp-report") return emptyResponse(415);

  const read = await readBytesWithinLimit(request, CSP_REPORT_MAX_BODY_BYTES);
  if (read.kind === "too-large") return emptyResponse(413);
  if (read.kind === "error") return emptyResponse(400);

  const report = redactCspReport(parseJson(read.bytes));
  if (report === null) return emptyResponse(400);

  console.warn(`[csp-report] ${JSON.stringify(report)}`);
  return emptyResponse(204);
}
