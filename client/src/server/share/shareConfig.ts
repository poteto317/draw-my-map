import { createD1Client, type D1Client } from "@/services/share/d1Client";
import { createR2Client, type R2Client } from "@/services/share/r2Client";
import { readDedicatedSecret } from "@/server/secrets/dedicatedSecret";

export type ShareEnvConfig = {
  tokenSecret: string;
  d1: {
    accountId: string;
    apiToken: string;
    databaseId: string;
  };
  r2: {
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
    endpoint: string;
  };
};

/**
 * メール通知（Resend）用 env。欠落しても共有 API 自体は有効のまま。
 * 配線の主ゲートは isShareEmailDeliveryEnabled（未設定時は emailSender 未注入）。
 * createResendEmailSender の no-op は単体利用時のフォールバック。
 */
export type ShareEmailEnvConfig = {
  apiKey: string;
  from: string;
  enabled?: boolean;
};

/** 空文字だけを未設定にする（空白だけの扱いは readDedicatedSecret と異なる。専用の秘密以外は今は変えない） */
function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value;
}

/**
 * 共有用 env。欠落時は null（ルートは 503）。
 * 閲覧トークンの秘密は CF_SHARE_TOKEN_SECRET（未設定で AUTH_SECRET へ倒すのは開発とテストだけ）。
 */
export function readShareEnvConfig(
  env: Record<string, string | undefined>,
): ShareEnvConfig | null {
  const tokenSecret = readDedicatedSecret(env, "CF_SHARE_TOKEN_SECRET");
  const accountId = nonEmpty(env.CF_SHARE_ACCOUNT_ID);
  const apiToken = nonEmpty(env.CF_SHARE_API_TOKEN);
  const databaseId = nonEmpty(env.CF_SHARE_D1_DATABASE_ID);
  const accessKeyId = nonEmpty(env.CF_SHARE_R2_ACCESS_KEY_ID);
  const secretAccessKey = nonEmpty(env.CF_SHARE_R2_SECRET_ACCESS_KEY);
  const bucket = nonEmpty(env.CF_SHARE_R2_BUCKET);
  const endpoint = nonEmpty(env.CF_SHARE_R2_ENDPOINT);

  if (
    !tokenSecret ||
    !accountId ||
    !apiToken ||
    !databaseId ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucket ||
    !endpoint
  ) {
    return null;
  }

  return {
    tokenSecret,
    d1: { accountId, apiToken, databaseId },
    r2: { accessKeyId, secretAccessKey, bucket, endpoint },
  };
}

/** 本番配線で emailSender を注入するかを決める（未設定時は未注入→getEmail ループごと skip） */
export function isShareEmailDeliveryEnabled(
  config: ShareEmailEnvConfig,
): boolean {
  if (config.enabled === false) return false;
  return config.apiKey.trim().length > 0 && config.from.trim().length > 0;
}

export function createShareClientsFromConfig(config: ShareEnvConfig): {
  d1: D1Client;
  r2: R2Client;
} {
  return {
    d1: createD1Client(config.d1),
    r2: createR2Client(config.r2),
  };
}

/** Resend 用。共有必須 env とは独立（欠落でも null にしない） */
export function readShareEmailEnvConfig(
  env: Record<string, string | undefined>,
): ShareEmailEnvConfig {
  const apiKey =
    typeof env.EMAIL_RESEND_API_KEY === "string" ? env.EMAIL_RESEND_API_KEY : "";
  const from = typeof env.EMAIL_FROM === "string" ? env.EMAIL_FROM : "";
  const rawEnabled = env.EMAIL_ENABLED;
  if (rawEnabled === "true") {
    return { apiKey, from, enabled: true };
  }
  if (rawEnabled === "false") {
    return { apiKey, from, enabled: false };
  }
  return { apiKey, from };
}

const PUBLIC_ORIGIN_PROTOCOLS: readonly string[] = ["http:", "https:"];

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
 * env だけで決める共有の公開 origin（メールなど第三者へ届く URL 用）。
 * 優先: CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL。
 * 無い、または最初に見つかった値が http/https の URL として読めなければ null
 * （リクエストの origin・後ろの env へ倒さない）。
 */
export function readSharePublicOriginFromEnv(
  env: Record<string, string | undefined>,
): string | null {
  const fromEnv = firstPublicOriginEnvValue(env);
  if (!fromEnv) return null;
  let url: URL;
  try {
    url = new URL(fromEnv);
  } catch {
    return null;
  }
  if (!PUBLIC_ORIGIN_PROTOCOLS.includes(url.protocol)) return null;
  return url.origin;
}

/**
 * 共有リンク URL の origin（発行した本人への応答用）。
 * 優先: CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL。
 * フォールバック: request.url の origin（x-forwarded-* は検証なしのため使わない）。
 * リクエストも無ければ http://localhost:3000。
 * リクエストの Host に倒れうるので、メールなど第三者へ届く URL には使わない（readSharePublicOriginFromEnv を使う）。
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
