import type { ShareNotificationKind } from "@/domain/share/shareNotification";
import {
  shouldDeliverEmail,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import { runWithConcurrency } from "@/server/common/runWithConcurrency";
import type { EmailSender } from "@/server/share/emailSender";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";

const EMAIL_SUBJECT = "Draw My Map: コメント通知";

/** メール直前に設定と宛先をまとめて取り直す人数 */
const EMAIL_LOOKUP_GROUP_SIZE = 10;

/** Resend の毎秒 10 件の上限を超えにくいように抑える（超過分は再送せず失われる） */
const EMAIL_SEND_CONCURRENCY = 2;

const EMAIL_LABELS: Record<ShareNotificationKind, string> = {
  reply: "返信",
  mention: "メンション",
  resolve: "解決",
  reopen: "再開",
};

function buildEmailText(kind: ShareNotificationKind): string {
  return `${EMAIL_LABELS[kind]}\nアプリで確認`;
}

export type ShareNotificationEmailDeliveryDeps = {
  emailDirectory?: Pick<ShareUserEmailStore, "getEmails">;
  emailSender?: EmailSender;
  reserveEmail?: (address: string) => Promise<boolean>;
  /** 例外を投げず、取得できない人は既定の設定を返す */
  resolvePrefsForDelivery: (
    userIds: readonly string[],
  ) => Promise<(userId: string) => ShareNotificationPrefs>;
};

/** 通知メールの配信。失敗しても例外を投げない。依存が 1 つでも未注入なら何もしない */
export function createShareNotificationEmailDelivery({
  emailDirectory,
  emailSender,
  reserveEmail,
  resolvePrefsForDelivery,
}: ShareNotificationEmailDeliveryDeps) {
  return async function sendEmailsBestEffort(args: {
    recipientUserIds: readonly string[];
    kind: ShareNotificationKind;
  }): Promise<void> {
    if (!emailDirectory || !emailSender || !reserveEmail) return;
    const text = buildEmailText(args.kind);

    const sendOne = async (to: string): Promise<void> => {
      try {
        if (!(await reserveEmail(to))) return;
        await emailSender.send({ to, subject: EMAIL_SUBJECT, text });
      } catch {
        // メール失敗は握りつぶす（L-001）
      }
    };

    for (
      let start = 0;
      start < args.recipientUserIds.length;
      start += EMAIL_LOOKUP_GROUP_SIZE
    ) {
      const group = args.recipientUserIds.slice(
        start,
        start + EMAIL_LOOKUP_GROUP_SIZE,
      );
      try {
        // メール直前に prefs を再取得（設計 §5）
        const [prefsOf, emails] = await Promise.all([
          resolvePrefsForDelivery(group),
          emailDirectory.getEmails(group),
        ]);
        const addresses = group
          .filter((userId) => shouldDeliverEmail(prefsOf(userId), args.kind))
          .map((userId) => emails.get(userId))
          .filter((to) => to !== undefined);
        await runWithConcurrency(addresses, EMAIL_SEND_CONCURRENCY, sendOne);
      } catch {
        // 宛先を取得できない組には送らず、次の組へ進む
      }
    }
  };
}
