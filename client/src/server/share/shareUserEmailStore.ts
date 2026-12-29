import type { D1Client } from "@/server/common/d1Client";

export type ShareUserEmailUpsert = {
  userId: string;
  email: string;
  updatedAt: string;
};

/** 永続行（テストのメモリ実装が公開する形） */
export type ShareUserEmailRecord = ShareUserEmailUpsert;

export type ShareUserEmailStore = {
  /** 同じ利用者のメールアドレスが完全一致する場合は更新日時も変えない */
  upsert(row: ShareUserEmailUpsert): Promise<void>;
  /** 行が無い・値が壊れている利用者は含めない */
  getEmails(userIds: readonly string[]): Promise<Map<string, string>>;
};

type EmailRow = {
  user_id: string;
  email: unknown;
};

/** D1 REST の share_user_emails 永続化（1 リクエスト 1 文。L-862） */
export function createCloudflareShareUserEmailStore(
  d1: D1Client,
): ShareUserEmailStore {
  return {
    async upsert(row) {
      await d1.exec(
        `INSERT INTO share_user_emails (user_id, email, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           email = excluded.email, updated_at = excluded.updated_at
         WHERE share_user_emails.email <> excluded.email`,
        [row.userId, row.email, row.updatedAt],
      );
    },

    async getEmails(userIds) {
      const emails = new Map<string, string>();
      if (userIds.length === 0) return emails;
      const result = await d1.exec(
        "SELECT user_id, email FROM share_user_emails WHERE user_id IN (SELECT value FROM json_each(?))",
        [JSON.stringify(userIds)],
      );
      for (const row of result.results as EmailRow[]) {
        if (typeof row.email === "string") emails.set(row.user_id, row.email);
      }
      return emails;
    },
  };
}
