import { createEmailReservation } from "@/server/share/emailLimit";
import { createCloudflareCollabStore } from "@/server/collab/collabStore";
import { readCollabEnvConfig } from "@/server/collab/collabConfig";
import { createUnimplementedCollabRoomClient } from "@/server/collab/collabRoomClient";
import { createCollabRoomClientFromConfig } from "@/server/collab/createCollabApiDeps";
import { auth } from "@/auth";
import {
  toShareCommenter,
  toShareSession,
  type ShareCommenter,
  type ShareSession,
} from "@/domain/share/shareSession";
import { readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import type { EmailSender } from "@/server/share/emailSender";
import { createResendEmailSender } from "@/server/share/resendEmailSender";
import {
  createShareCommentService,
  type ShareCommentService,
} from "@/server/share/shareCommentService";
import { createCloudflareShareCommentStore } from "@/server/share/shareCommentStore";
import {
  isShareEmailDeliveryEnabled,
  readShareEmailEnvConfig,
} from "@/server/share/shareEmailConfig";
import { resolveSharePublicOrigin } from "@/server/share/sharePublicOrigin";
import {
  createShareClientsFromConfig,
  readShareEnvConfig,
} from "@/server/common/shareConfig";
import {
  createShareNotificationService,
  type ShareNotificationService,
} from "@/server/share/shareNotificationService";
import { createCloudflareShareNotificationPrefsStore } from "@/server/share/shareNotificationPrefsStore";
import { createCloudflareShareNotificationStore } from "@/server/share/shareNotificationStore";
import {
  processShareCommentWriteRateLimiter,
  processShareOwnerRateLimiter,
  processShareViewRateLimiter,
} from "@/server/share/shareRatePolicy";
import { createCloudflareShareStore } from "@/server/share/shareStore";
import { createCloudflareShareUserEmailStore } from "@/server/share/shareUserEmailStore";
import { wrapShareProvidersWithEmailUpsert } from "@/server/share/shareEmailUpsertProviders";

export async function sessionFromAuth(): Promise<ShareSession> {
  const session = await auth();
  return toShareSession(session?.user);
}

/** コメント投稿者。email は使わない（toShareCommenter） */
export async function commenterFromAuth(): Promise<ShareCommenter | null> {
  const session = await auth();
  return toShareCommenter(session?.user);
}

/**
 * ShareApiDeps から通知サービスを組み立てる。
 * commentStore / notificationStore は deps 注入分を優先し、コメント側と同一インスタンスを共有する。
 */
export function createShareNotificationServiceFromApiDeps(
  deps: ShareApiDeps,
): ShareNotificationService {
  if (deps.notificationService) return deps.notificationService;
  const commentStore =
    deps.commentStore ?? createCloudflareShareCommentStore(deps.d1);
  const notificationStore =
    deps.notificationStore ?? createCloudflareShareNotificationStore(deps.d1);
  const emailStore =
    deps.emailStore ?? createCloudflareShareUserEmailStore(deps.d1);
  return createShareNotificationService({
    commentStore,
    notificationStore,
    nowIso: deps.nowIso,
    createId: deps.createId,
    emailDirectory: emailStore,
    emailSender: deps.emailSender,
    reserveEmail: createEmailReservation(deps.d1),
    // フル型（get+upsert）。ゲートは getPrefsForUsers のみ。無ければゲート no-op
    prefsStore: deps.prefsStore,
  });
}

/**
 * ShareApiDeps からコメント書込みサービスを組み立てる。
 * 通知は同じストア上の ShareNotificationService に委譲する（deps.notificationService があれば再利用）。
 */
export function createShareCommentServiceFromApiDeps(
  deps: ShareApiDeps,
): ShareCommentService {
  if (deps.commentService) return deps.commentService;
  const commentStore =
    deps.commentStore ?? createCloudflareShareCommentStore(deps.d1);
  const notificationStore =
    deps.notificationStore ?? createCloudflareShareNotificationStore(deps.d1);
  return createShareCommentService({
    store: deps.store ?? createCloudflareShareStore(deps.d1, deps.r2),
    commentStore,
    // 同じ commentStore / notificationStore を notification 側へ渡す
    notificationService: createShareNotificationServiceFromApiDeps({
      ...deps,
      commentStore,
      notificationStore,
    }),
    tokenSecret: deps.tokenSecret,
    getSession: deps.getSession,
    getCommenter: deps.getCommenter,
    nowIso: deps.nowIso,
    createId: deps.createId,
  });
}

/** 本番ルート用。設定欠落時は null → 呼び出し側が 503 */
export function createShareApiDepsFromEnv(
  env: Record<string, string | undefined> = process.env,
  request?: Request,
): ShareApiDeps | null {
  const config = readShareEnvConfig(env);
  if (!config) return null;
  const { d1, r2 } = createShareClientsFromConfig(config);
  const collab = readCollabEnvConfig(env);
  const emailConfig = readShareEmailEnvConfig(env);
  const emailStore = createCloudflareShareUserEmailStore(d1);
  const prefsStore = createCloudflareShareNotificationPrefsStore(d1);
  // 未設定時は emailSender を未注入にし、通知側は宛先の取得ごと skip（設計 §依存の欠落）
  const emailSender: EmailSender | undefined = isShareEmailDeliveryEnabled(
    emailConfig,
  )
    ? createResendEmailSender({
        apiKey: emailConfig.apiKey,
        from: emailConfig.from,
        enabled: emailConfig.enabled,
      })
    : undefined;
  const providers = wrapShareProvidersWithEmailUpsert({
    getSession: sessionFromAuth,
    getCommenter: commenterFromAuth,
    emailStore,
  });

  return {
    collab: {
      store: createCloudflareCollabStore(d1, r2),
      room: collab ? createCollabRoomClientFromConfig(collab) : createUnimplementedCollabRoomClient(),
    },
    getSession: providers.getSession,
    getCommenter: providers.getCommenter,
    d1,
    r2,
    tokenSecret: config.tokenSecret,
    publicOrigin: resolveSharePublicOrigin(env, request),
    trustedClientIp: readTrustedClientIpConfig(env),
    prefsStore,
    emailStore,
    emailSender,
    // プロセス共有リミッタ（リクエストごとに新規 create しない）
    ownerRateLimiter: processShareOwnerRateLimiter,
    viewRateLimiter: processShareViewRateLimiter,
    commentWriteRateLimiter: processShareCommentWriteRateLimiter,
  };
}

export function notConfiguredResponse(): Response {
  return Response.json({ ok: false, reason: "not-configured" }, { status: 503 });
}
