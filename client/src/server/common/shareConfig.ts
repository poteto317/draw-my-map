import { nonEmpty } from "@/server/common/nonEmpty";
import { createD1Client, type D1Client } from "@/server/common/d1Client";
import { createR2Client, type R2Client } from "@/server/common/r2Client";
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

export function createShareClientsFromConfig(config: ShareEnvConfig): {
  d1: D1Client;
  r2: R2Client;
} {
  return {
    d1: createD1Client(config.d1),
    r2: createR2Client(config.r2),
  };
}
