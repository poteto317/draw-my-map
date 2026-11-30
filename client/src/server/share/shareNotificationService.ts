import { distinctCommentAuthorIds } from "@/domain/share/distinctCommentAuthorIds";
import { parseShareMentions } from "@/domain/share/parseShareMentions";
import type {
  ShareCommentParticipantsValue,
  ShareNotificationKind,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import { buildNotificationSummary } from "@/domain/share/shareNotificationSummary";
import type { ShareResult } from "@/domain/share/shareResult";
import type { EmailSender } from "@/server/share/emailSender";
import type { ShareCommentStore } from "@/server/share/shareCommentStore";
import type { ShareNotificationStore } from "@/server/share/shareNotificationStore";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";

const EMAIL_SUBJECT = "Draw My Map: コメント通知";

export type NotifyForCommentArgs = {
  sharedMapId: string;
  threadId: string;
  commentId: string;
  actorUserId: string;
  actorName: string;
  body: string;
  /** 絶対 URL。無ければメールのリンク行を省略 */
  shareUrl?: string | null;
};

export type NotifyForStatusArgs = {
  sharedMapId: string;
  threadId: string;
  actorUserId: string;
  actorName: string;
  didTransition: boolean;
  /** 絶対 URL。無ければメールのリンク行を省略 */
  shareUrl?: string | null;
};

export type NotifySuccess = {
  /** この呼び出しで INSERT した通知 id（補償用） */
  notificationIds: string[];
};

export type ShareNotificationService = {
  notifyForReply(args: NotifyForCommentArgs): Promise<ShareResult<NotifySuccess>>;
  notifyForMentions(
    args: NotifyForCommentArgs,
  ): Promise<ShareResult<NotifySuccess>>;
  notifyForResolve(
    args: NotifyForStatusArgs,
  ): Promise<ShareResult<NotifySuccess>>;
  notifyForReopen(
    args: NotifyForStatusArgs,
  ): Promise<ShareResult<NotifySuccess>>;
  /** リクエスト横断の補償用（reply→mention の片側失敗など） */
  deleteByIds(ids: readonly string[]): Promise<void>;
  /** GET comment-participants。表示名のみ（userId は出さない） */
  listParticipants(
    sharedMapId: string,
  ): Promise<ShareResult<ShareCommentParticipantsValue>>;
  /** GET notifications */
  listNotifications(
    sharedMapId: string,
    recipientUserId: string,
  ): Promise<ShareResult<ShareNotificationsListValue>>;
  /** POST notifications/read。ids 省略/空 = 全既読 */
  markRead(args: {
    sharedMapId: string;
    recipientUserId: string;
    ids?: readonly string[];
  }): Promise<ShareResult<ShareNotificationsReadValue>>;
};

export type ShareNotificationServiceDeps = {
  commentStore: ShareCommentStore;
  notificationStore: ShareNotificationStore;
  nowIso?: () => string;
  createId?: () => string;
  emailDirectory?: Pick<ShareUserEmailStore, "getEmail">;
  emailSender?: EmailSender;
};

const STORAGE_ERROR = { ok: false, reason: "storage-error" } as const;
const EMPTY_OK = {
  ok: true,
  value: { notificationIds: [] as string[] },
} as const;

/** ストアの例外を storage-error に揃える（生メッセージは外へ出さない） */
async function guardStorage<T>(
  run: () => Promise<ShareResult<T>>,
): Promise<ShareResult<T>> {
  try {
    return await run();
  } catch {
    return STORAGE_ERROR;
  }
}

/** ストア読取＋純関数。著者集合の計算は domain に閉じる */
async function distinctThreadAuthorIds(
  commentStore: ShareCommentStore,
  sharedMapId: string,
  threadId: string,
  actorUserId: string,
): Promise<string[]> {
  const comments = await commentStore.listCommentsByThread(
    sharedMapId,
    threadId,
  );
  return distinctCommentAuthorIds(comments, actorUserId);
}

function buildEmailText(summary: string, shareUrl?: string | null): string {
  if (typeof shareUrl === "string" && shareUrl.length > 0) {
    return `${summary}\n\n${shareUrl}`;
  }
  return summary;
}

export function createShareNotificationService(
  deps: ShareNotificationServiceDeps,
): ShareNotificationService {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const createId = deps.createId ?? (() => crypto.randomUUID());
  const { commentStore, notificationStore, emailDirectory, emailSender } =
    deps;

  async function sendEmailsBestEffort(args: {
    recipientUserIds: readonly string[];
    summary: string;
    shareUrl?: string | null;
  }): Promise<void> {
    if (!emailDirectory || !emailSender) return;
    const text = buildEmailText(args.summary, args.shareUrl);
    for (const recipientUserId of args.recipientUserIds) {
      try {
        const to = await emailDirectory.getEmail(recipientUserId);
        if (to === null) continue;
        await emailSender.send({
          to,
          subject: EMAIL_SUBJECT,
          text,
        });
      } catch {
        // メール失敗は握りつぶす（L-001）
      }
    }
  }

  async function insertForRecipients(args: {
    sharedMapId: string;
    threadId: string;
    commentId: string | null;
    actorUserId: string;
    actorName: string;
    kind: ShareNotificationKind;
    bodyExcerpt?: string;
    recipientUserIds: readonly string[];
    shareUrl?: string | null;
  }): Promise<ShareResult<NotifySuccess>> {
    const writtenIds: string[] = [];
    const createdAt = nowIso();
    const summary = buildNotificationSummary(
      args.kind,
      args.actorName,
      args.bodyExcerpt,
    );
    try {
      for (const recipientUserId of args.recipientUserIds) {
        const id = createId();
        await notificationStore.insert({
          id,
          sharedMapId: args.sharedMapId,
          recipientUserId,
          actorUserId: args.actorUserId,
          actorName: args.actorName,
          kind: args.kind,
          threadId: args.threadId,
          commentId: args.commentId,
          summary,
          createdAt,
        });
        writtenIds.push(id);
      }
      for (const recipientUserId of args.recipientUserIds) {
        await notificationStore.trimToLimit(
          args.sharedMapId,
          recipientUserId,
        );
      }
    } catch {
      try {
        await notificationStore.deleteByIds(writtenIds);
      } catch {
        // 補償失敗は握りつぶす
      }
      return STORAGE_ERROR;
    }

    await sendEmailsBestEffort({
      recipientUserIds: args.recipientUserIds,
      summary,
      shareUrl: args.shareUrl,
    });
    return { ok: true, value: { notificationIds: writtenIds } };
  }

  async function notifyStatus(
    kind: "resolve" | "reopen",
    args: NotifyForStatusArgs,
  ): Promise<ShareResult<NotifySuccess>> {
    if (!args.didTransition) return EMPTY_OK;
    try {
      const recipients = await distinctThreadAuthorIds(
        commentStore,
        args.sharedMapId,
        args.threadId,
        args.actorUserId,
      );
      return insertForRecipients({
        sharedMapId: args.sharedMapId,
        threadId: args.threadId,
        commentId: null,
        actorUserId: args.actorUserId,
        actorName: args.actorName,
        kind,
        recipientUserIds: recipients,
        shareUrl: args.shareUrl,
      });
    } catch {
      return STORAGE_ERROR;
    }
  }

  return {
    async notifyForReply(args) {
      try {
        const recipients = await distinctThreadAuthorIds(
          commentStore,
          args.sharedMapId,
          args.threadId,
          args.actorUserId,
        );
        return insertForRecipients({
          sharedMapId: args.sharedMapId,
          threadId: args.threadId,
          commentId: args.commentId,
          actorUserId: args.actorUserId,
          actorName: args.actorName,
          kind: "reply",
          bodyExcerpt: args.body,
          recipientUserIds: recipients,
          shareUrl: args.shareUrl,
        });
      } catch {
        return STORAGE_ERROR;
      }
    },

    async notifyForMentions(args) {
      try {
        const participants = await commentStore.listParticipants(
          args.sharedMapId,
        );
        const mentioned = parseShareMentions(args.body, participants).filter(
          (p) => p.userId !== args.actorUserId,
        );
        return insertForRecipients({
          sharedMapId: args.sharedMapId,
          threadId: args.threadId,
          commentId: args.commentId,
          actorUserId: args.actorUserId,
          actorName: args.actorName,
          kind: "mention",
          bodyExcerpt: args.body,
          recipientUserIds: mentioned.map((p) => p.userId),
          shareUrl: args.shareUrl,
        });
      } catch {
        return STORAGE_ERROR;
      }
    },

    notifyForResolve(args) {
      return notifyStatus("resolve", args);
    },

    notifyForReopen(args) {
      return notifyStatus("reopen", args);
    },

    async deleteByIds(ids) {
      if (ids.length === 0) return;
      try {
        await notificationStore.deleteByIds(ids);
      } catch {
        // 補償失敗は握りつぶす
      }
    },

    listParticipants(sharedMapId) {
      return guardStorage(async () => {
        const rows = await commentStore.listParticipants(sharedMapId);
        return {
          ok: true,
          value: {
            participants: rows.map((row) => ({ displayName: row.displayName })),
          },
        };
      });
    },

    listNotifications(sharedMapId, recipientUserId) {
      return guardStorage(async () => {
        const [notifications, unreadCount] = await Promise.all([
          notificationStore.listForRecipient(sharedMapId, recipientUserId),
          notificationStore.countUnread(sharedMapId, recipientUserId),
        ]);
        return {
          ok: true,
          value: { notifications, unreadCount },
        };
      });
    },

    markRead({ sharedMapId, recipientUserId, ids }) {
      return guardStorage(async () => {
        const result = await notificationStore.markRead({
          sharedMapId,
          recipientUserId,
          readAt: nowIso(),
          ids,
        });
        return { ok: true, value: result };
      });
    },
  };
}
