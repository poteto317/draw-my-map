import { parseCollabOrigin } from "./collabOrigin";
import {
  createShareClientsFromConfig,
  readShareEnvConfig,
  type ShareEnvConfig,
} from "@/server/share/shareConfig";
import {
  isSecretConfigured,
  readDedicatedSecret,
} from "@/server/secrets/dedicatedSecret";
import { readCollabSecret } from "@/server/collab/collabSecret";
import type { D1Client } from "@/services/share/d1Client";
import type { R2Client } from "@/services/share/r2Client";

export type CollabEnvConfig = {
  share: ShareEnvConfig;
  ticketSecret: string;
  /** wsUrl の origin 正本（x-forwarded-* は使わない） */
  wsOrigin: string;
  /**
   * Next → collab-worker 管理 API（seed/export/connections）用。
   * 無ければ room client は未実装のまま（Task 3 前と同様）。
   */
  serviceSecret: string | null;
};

/**
 * チケット秘密を読む。`readDedicatedSecret` が返した値（CF_COLLAB_TICKET_SECRET、
 * または development・test の AUTH_SECRET フォールバック）に、最小長を課す。
 * 短い CF_COLLAB_TICKET_SECRET の後に AUTH_SECRET へは倒れない（readDedicatedSecret は設定済みの専用の値を先に返す）。
 * 警告の名前は、専用変数が設定済みか（readDedicatedSecret と同じ判定 isSecretConfigured を共有）で決める。
 * 設定済みなら CF_COLLAB_TICKET_SECRET、未設定・空・空白だけで倒れたなら AUTH_SECRET（値の一致では判定しない）。
 */
function readTicketSecret(
  env: Record<string, string | undefined>,
): string | null {
  const resolved = readDedicatedSecret(env, "CF_COLLAB_TICKET_SECRET");
  if (resolved === null) return null;
  const name = isSecretConfigured(env.CF_COLLAB_TICKET_SECRET)
    ? "CF_COLLAB_TICKET_SECRET"
    : "AUTH_SECRET";
  return readCollabSecret(resolved, name);
}

/**
 * 共同編集用 env。
 * D1/R2 は共有（CF_SHARE_*）を再利用。チケット秘密と WS origin は Collab 専用。
 * チケット秘密は CF_COLLAB_TICKET_SECRET（未設定で AUTH_SECRET へ倒すのは開発とテストだけ）。
 */
export function readCollabEnvConfig(
  env: Record<string, string | undefined>,
): CollabEnvConfig | null {
  const share = readShareEnvConfig(env);
  const ticketSecret = readTicketSecret(env);
  const wsOrigin = parseCollabOrigin(env.CF_COLLAB_WS_ORIGIN, env.NODE_ENV)?.origin;
  if (!share || !ticketSecret || !wsOrigin) return null;

  const serviceSecret = readCollabSecret(
    env.CF_COLLAB_SERVICE_SECRET,
    "CF_COLLAB_SERVICE_SECRET",
  );
  return { share, ticketSecret, wsOrigin, serviceSecret };
}

export function createCollabClientsFromConfig(config: CollabEnvConfig): {
  d1: D1Client;
  r2: R2Client;
} {
  return createShareClientsFromConfig(config.share);
}

/**
 * wsUrl 用 origin。env のみ（L-1231）。request / x-forwarded-host は見ない。
 */
export function resolveCollabWsOrigin(
  env: Record<string, string | undefined>,
): string | null {
  const config = readCollabEnvConfig(env);
  return config?.wsOrigin ?? null;
}
