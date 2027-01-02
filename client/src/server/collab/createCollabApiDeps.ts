import { after } from "next/server";
import {
  createCollabClientsFromConfig,
  readCollabEnvConfig,
} from "@/server/collab/collabConfig";
import type { CollabApiDeps } from "@/server/collab/handleCollabApi";
import { processCollabRateLimiter } from "@/server/collab/collabRateLimit";
import { COLLAB_PRIVATE_NO_STORE } from "@/server/collab/collabResponses";
import {
  createUnimplementedCollabRoomClient,
  type CollabRoomClient,
} from "@/server/collab/collabRoomClient";
import { createHttpCollabRoomClient } from "@/server/collab/httpCollabRoomClient";
import { sessionFromAuth } from "@/server/common/sessionFromAuth";

/** serviceSecret があるとき Worker HTTP、なければ未実装プレースホルダ */
export function createCollabRoomClientFromConfig(config: {
  wsOrigin: string;
  serviceSecret: string | null;
}): CollabRoomClient {
  if (!config.serviceSecret) {
    return createUnimplementedCollabRoomClient();
  }
  return createHttpCollabRoomClient({
    origin: config.wsOrigin,
    serviceSecret: config.serviceSecret,
  });
}

/** 本番ルート用。設定欠落時は null → 呼び出し側が 503 */
export function createCollabApiDepsFromEnv(
  env: Record<string, string | undefined> = process.env,
): CollabApiDeps | null {
  const config = readCollabEnvConfig(env);
  if (!config) return null;
  const { d1, r2 } = createCollabClientsFromConfig(config);

  return {
    getSession: sessionFromAuth,
    d1,
    r2,
    tokenSecret: config.share.tokenSecret,
    ticketSecret: config.ticketSecret,
    wsOrigin: config.wsOrigin,
    // プロセス共有リミッタ（リクエストごとに新規 create しない）
    rateLimiter: processCollabRateLimiter,
    room: createCollabRoomClientFromConfig(config),
    runAfter: after,
  };
}

export function notConfiguredResponse(): Response {
  const response = Response.json({ ok: false, reason: "not-configured" }, { status: 503 });
  response.headers.set("Cache-Control", COLLAB_PRIVATE_NO_STORE);
  return response;
}
