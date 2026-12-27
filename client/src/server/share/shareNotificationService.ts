import { distinctCommentAuthorIds } from "@/domain/share/distinctCommentAuthorIds";
import { parseShareMentions } from "@/domain/share/parseShareMentions";
import type {
  ShareCommentParticipantsValue,
  ShareNotificationKind,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  shouldDeliverInApp,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import { buildNotificationSummary } from "@/domain/share/shareNotificationSummary";
import type { ShareResult } from "@/domain/share/shareResult";
import type { EmailSender } from "@/server/share/emailSender";
import { guardStorage, STORAGE_ERROR } from "@/server/common/guardStorage";
import type { ShareCommentStore } from "@/server/share/shareCommentStore";
import { createShareNotificationEmailDelivery } from "@/server/share/shareNotificationEmailDelivery";
import type { ShareNotificationPrefsStore } from "@/server/share/shareNotificationPrefsStore";
import type {
  ShareNotificationInsert,
  ShareNotificationStore,
} from "@/server/share/shareNotificationStore";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";

export type NotifyForCommentArgs = {
  sharedMapId: string;
  threadId: string;
  commentId: string;
  actorUserId: string;
  actorName: string;
  body: string;
};

export type NotifyForStatusArgs = {
  sharedMapId: string;
  threadId: string;
  actorUserId: string;
  actorName: string;
  didTransition: boolean;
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
  /** GET notification-prefs。行無しは DEFAULT。userId は呼び出し側（セッション） */
  getPrefs(userId: string): Promise<ShareResult<ShareNotificationPrefs>>;
  /** PATCH notification-prefs。updatedAt は nowIso。userId は呼び出し側 */
  upsertPrefs(
    userId: string,
    patch: Partial<ShareNotificationPrefs>,
  ): Promise<ShareResult<ShareNotificationPrefs>>;
};

export type ShareNotificationServiceDeps = {
  commentStore: ShareCommentStore;
  notificationStore: ShareNotificationStore;
  nowIso?: () => string;
  createId?: () => string;
  emailDirectory?: Pick<ShareUserEmailStore, "getEmails">;
  emailSender?: EmailSender;
  reserveEmail?: (address: string) => Promise<boolean>;
  /**
   * 未注入 → ゲート no-op＝すべて配信（L-001）。
   * getPrefs／upsertPrefs API は upsertPrefs も必要（無いと storage-error）。
   * 配信のゲートは getPrefsForUsers のみ使う。
   */
  prefsStore?: Pick<
    ShareNotificationPrefsStore,
    "getPrefs" | "getPrefsForUsers"
  > &
    Partial<Pick<ShareNotificationPrefsStore, "upsertPrefs">>;
};

const EMPTY_OK = {
  ok: true,
  value: { notificationIds: [] as string[] },
} as const;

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

export function createShareNotificationService(
  deps: ShareNotificationServiceDeps,
): ShareNotificationService {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const createId = deps.createId ?? (() => crypto.randomUUID());
  const {
    commentStore,
    notificationStore,
    prefsStore,
  } = deps;

  /** 失敗・行無し・未注入は DEFAULT＝配信する（L-001）。INSERT 時の結果をメールに使い回さない */
  async function resolvePrefsForDelivery(
    userIds: readonly string[],
  ): Promise<(userId: string) => ShareNotificationPrefs> {
    let prefsByUser = new Map<string, ShareNotificationPrefs>();
    try {
      if (prefsStore) prefsByUser = await prefsStore.getPrefsForUsers(userIds);
    } catch {
      // 取得の失敗は全員 DEFAULT で配信する
    }
    return (userId) =>
      prefsByUser.get(userId) ?? DEFAULT_SHARE_NOTIFICATION_PREFS;
  }

  const sendEmailsBestEffort = createShareNotificationEmailDelivery({
    emailDirectory: deps.emailDirectory,
    emailSender: deps.emailSender,
    reserveEmail: deps.reserveEmail,
    resolvePrefsForDelivery,
  });

  async function insertForRecipients(args: {
    sharedMapId: string;
    threadId: string;
    commentId: string | null;
    actorUserId: string;
    actorName: string;
    kind: ShareNotificationKind;
    bodyExcerpt?: string;
    recipientUserIds: readonly string[];
  }): Promise<ShareResult<NotifySuccess>> {
    const rows: ShareNotificationInsert[] = [];
    const createdAt = nowIso();
    const summary = buildNotificationSummary(
      args.kind,
      args.actorName,
      args.bodyExcerpt,
    );
    try {
      const prefsOf = await resolvePrefsForDelivery(args.recipientUserIds);
      for (const recipientUserId of args.recipientUserIds) {
        if (!shouldDeliverInApp(prefsOf(recipientUserId), args.kind)) continue;
        rows.push({
          id: createId(),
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
      }
      if (rows.length === 0) return EMPTY_OK;
      await notificationStore.insertMany(rows);
      await notificationStore.trimRecipientsToLimit(
        args.sharedMapId,
        rows.map((row) => row.recipientUserId),
      );
    } catch {
      try {
        // 時間切れでも D1 側で確定していることがあるため、用意した id をすべて消す
        await notificationStore.deleteByIds(rows.map((row) => row.id));
      } catch {
        // 補償失敗は握りつぶす
      }
      return STORAGE_ERROR;
    }

    await sendEmailsBestEffort({
      recipientUserIds: rows.map((row) => row.recipientUserId),
      kind: args.kind,
    });
    return { ok: true, value: { notificationIds: rows.map((row) => row.id) } };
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

    getPrefs(userId) {
      return guardStorage(async () => {
        if (!prefsStore) return STORAGE_ERROR;
        const prefs = await prefsStore.getPrefs(userId);
        return {
          ok: true,
          value: prefs ?? DEFAULT_SHARE_NOTIFICATION_PREFS,
        };
      });
    },

    upsertPrefs(userId, patch) {
      return guardStorage(async () => {
        if (!prefsStore?.upsertPrefs) return STORAGE_ERROR;
        const prefs = await prefsStore.upsertPrefs(userId, patch, nowIso());
        return { ok: true, value: prefs };
      });
    },
  };
}
