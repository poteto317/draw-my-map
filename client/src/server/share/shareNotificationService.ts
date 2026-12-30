import { distinctCommentAuthorIds } from "@/domain/share/distinctCommentAuthorIds";
import { parseShareMentions } from "@/domain/share/parseShareMentions";
import type {
  ShareCommentParticipantsValue,
  ShareMentionParticipant,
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

type NotificationContext = {
  sharedMapId: string;
  threadId: string;
  actorUserId: string;
  actorName: string;
};

export type NotifyForCommentArgs = NotificationContext & {
  commentId: string;
  body: string;
};

export type NotifyForStatusArgs = NotificationContext & {
  didTransition: boolean;
};

type RecipientGroup = {
  kind: ShareNotificationKind;
  recipientUserIds: readonly string[];
};

export type NotifySuccess = {
  /** この呼び出しで INSERT した全種類の通知 id */
  notificationIds: string[];
};

export type ShareNotificationService = {
  /** 返信と本文中のメンションをまとめて保存する */
  notifyForReply(args: NotifyForCommentArgs): Promise<ShareResult<NotifySuccess>>;
  /** 新規スレッドでのメンションのみを保存する */
  notifyForMentions(
    args: NotifyForCommentArgs,
  ): Promise<ShareResult<NotifySuccess>>;
  notifyForResolve(
    args: NotifyForStatusArgs,
  ): Promise<ShareResult<NotifySuccess>>;
  notifyForReopen(
    args: NotifyForStatusArgs,
  ): Promise<ShareResult<NotifySuccess>>;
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
  { sharedMapId, threadId, actorUserId }: NotificationContext,
): Promise<string[]> {
  const comments = await commentStore.listCommentsByThread(
    sharedMapId,
    threadId,
  );
  return distinctCommentAuthorIds(comments, actorUserId);
}

function mentionRecipients(
  { body, actorUserId }: NotifyForCommentArgs,
  participants: readonly ShareMentionParticipant[],
): RecipientGroup {
  // 投稿者も含めて最長一致と同名の判定を済ませてから自分を除く。
  const mentioned = parseShareMentions(body, participants);
  return {
    kind: "mention",
    recipientUserIds: mentioned
      .filter((p) => p.userId !== actorUserId)
      .map((p) => p.userId),
  };
}

function distinctRecipientIds(groups: readonly RecipientGroup[]): string[] {
  return [...new Set(groups.flatMap((group) => group.recipientUserIds))];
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

  async function insertForRecipients(
    args: NotificationContext & { commentId: string | null; body?: string },
    groups: readonly RecipientGroup[],
  ): Promise<ShareResult<NotifySuccess>> {
    const candidates = distinctRecipientIds(groups);
    if (candidates.length === 0) return EMPTY_OK;
    const prefsOf = await resolvePrefsForDelivery(candidates);
    const enabled = groups
      .map(({ kind, recipientUserIds }) => ({
        kind,
        recipientUserIds: recipientUserIds.filter((userId) =>
          shouldDeliverInApp(prefsOf(userId), kind),
        ),
      }))
      .filter((group) => group.recipientUserIds.length > 0);
    if (enabled.length === 0) return EMPTY_OK;

    const createdAt = nowIso();
    const rows: ShareNotificationInsert[] = enabled.flatMap(
      ({ kind, recipientUserIds }) => {
        const summary = buildNotificationSummary(kind, args.actorName, args.body);
        return recipientUserIds.map((recipientUserId) => ({
          id: createId(),
          sharedMapId: args.sharedMapId,
          recipientUserId,
          actorUserId: args.actorUserId,
          actorName: args.actorName,
          kind,
          threadId: args.threadId,
          commentId: args.commentId,
          summary,
          createdAt,
        }));
      },
    );
    const notificationIds = rows.map((row) => row.id);
    try {
      await notificationStore.insertMany(rows);
      await notificationStore.trimRecipientsToLimit(
        args.sharedMapId,
        distinctRecipientIds(enabled),
      );
    } catch {
      try {
        // 時間切れでも D1 側で確定していることがあるため、用意した id をすべて消す
        await notificationStore.deleteByIds(notificationIds);
      } catch {
        // 補償失敗は握りつぶす
      }
      return STORAGE_ERROR;
    }

    // 保存・整理の両方が成功してから、種類ごとに設定と宛先を取り直す。
    for (const group of enabled) await sendEmailsBestEffort(group);
    return { ok: true, value: { notificationIds } };
  }

  async function notifyStatus(
    kind: "resolve" | "reopen",
    args: NotifyForStatusArgs,
  ): Promise<ShareResult<NotifySuccess>> {
    if (!args.didTransition) return EMPTY_OK;
    return guardStorage(async () => {
      const recipientUserIds = await distinctThreadAuthorIds(commentStore, args);
      return insertForRecipients({ ...args, commentId: null }, [
        { kind, recipientUserIds },
      ]);
    });
  }

  return {
    notifyForReply(args) {
      return guardStorage(async () => {
        if (!args.body.includes("@")) {
          const recipientUserIds = await distinctThreadAuthorIds(commentStore, args);
          return insertForRecipients(args, [{ kind: "reply", recipientUserIds }]);
        }
        const { threadAuthorIds, participants } =
          await commentStore.listReplyParticipants(args.sharedMapId, args.threadId);
        return insertForRecipients(args, [
          {
            kind: "reply",
            recipientUserIds: threadAuthorIds.filter((id) => id !== args.actorUserId),
          },
          mentionRecipients(args, participants),
        ]);
      });
    },

    notifyForMentions(args) {
      return guardStorage(async () => {
        const participants = await commentStore.listParticipants(
          args.sharedMapId,
        );
        return insertForRecipients(args, [mentionRecipients(args, participants)]);
      });
    },

    notifyForResolve(args) {
      return notifyStatus("resolve", args);
    },

    notifyForReopen(args) {
      return notifyStatus("reopen", args);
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
