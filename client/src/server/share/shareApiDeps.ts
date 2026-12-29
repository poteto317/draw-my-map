import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import type { TrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
import type { CollabClosureDeps } from "@/server/collab/collabClosure";
import type { D1Client } from "@/server/common/d1Client";
import type { FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import type { R2Client } from "@/server/common/r2Client";
import type { EmailSender } from "@/server/share/emailSender";
import type { ShareCommentService } from "@/server/share/shareCommentService";
import {
  createCloudflareShareCommentStore,
  type ShareCommentStore,
} from "@/server/share/shareCommentStore";
import type { ShareNotificationPrefsStore } from "@/server/share/shareNotificationPrefsStore";
import type { ShareNotificationService } from "@/server/share/shareNotificationService";
import {
  createCloudflareShareNotificationStore,
  type ShareNotificationStore,
} from "@/server/share/shareNotificationStore";
import type { ShareService } from "@/server/share/shareService";
import {
  createCloudflareShareStore,
  type ShareStore,
} from "@/server/share/shareStore";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";

export type ShareApiDeps = {
  collab?: CollabClosureDeps;
  getSession: () => Promise<ShareSession>;
  /** コメント投稿者（Google sub と名前）。表示名はクライアントから受け取らない */
  getCommenter: () => Promise<ShareCommenter | null>;
  /** 必要なレート制限の通過後に、取得済みセッションの通知先を保存する。 */
  saveSessionEmail?: () => Promise<void>;
  d1: D1Client;
  r2: R2Client;
  tokenSecret: string;
  /**
   * 共有リンクの発行 URL 用（発行した本人への応答に入る）。
   */
  publicOrigin: string;
  /** レート制限のクライアント IP の取り出し方（TRUSTED_IP_HEADER）。渡し忘れを型で防ぐため必須（L-060） */
  trustedClientIp: TrustedClientIpConfig;
  /** テスト用。省略時は d1+r2 から生成 */
  store?: ShareStore;
  /** テスト用。省略時は d1 から生成 */
  commentStore?: ShareCommentStore;
  /** テスト用。省略時は d1 から生成 */
  notificationStore?: ShareNotificationStore;
  /** 通知 prefs。フル型（GET／PATCH は upsertPrefs も使う）。省略時はゲート no-op */
  prefsStore?: ShareNotificationPrefsStore;
  /** メール宛先。省略時は d1 から生成（通知サービス組み立て時） */
  emailStore?: ShareUserEmailStore;
  /** Resend 送信。省略・未設定時は送信 skip */
  emailSender?: EmailSender;
  service?: ShareService;
  /** テスト用。省略時は store・commentStore から生成 */
  commentService?: ShareCommentService;
  /** テスト用。省略時は commentStore・notificationStore から生成 */
  notificationService?: ShareNotificationService;
  ownerRateLimiter?: FixedWindowRateLimiter;
  viewRateLimiter?: FixedWindowRateLimiter;
  /** 省略時は processShareCommentWriteRateLimiter */
  commentWriteRateLimiter?: FixedWindowRateLimiter;
  maxBodyBytes?: number;
  nowIso?: () => string;
  createId?: () => string;
  createToken?: () => string;
};

export function resolveShareStore(
  deps: Pick<ShareApiDeps, "store" | "d1" | "r2">,
): ShareStore {
  return deps.store ?? createCloudflareShareStore(deps.d1, deps.r2);
}

export function resolveCommentStore(
  deps: Pick<ShareApiDeps, "commentStore" | "d1">,
): ShareCommentStore {
  return deps.commentStore ?? createCloudflareShareCommentStore(deps.d1);
}

export function resolveNotificationStore(
  deps: Pick<ShareApiDeps, "notificationStore" | "d1">,
): ShareNotificationStore {
  return (
    deps.notificationStore ?? createCloudflareShareNotificationStore(deps.d1)
  );
}
