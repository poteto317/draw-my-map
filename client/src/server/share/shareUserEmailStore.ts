import { D1QueryError, type D1Client } from "@/services/share/d1Client";

export type ShareUserEmailUpsert = {
  userId: string;
  email: string;
  updatedAt: string;
};

/** 永続行（テストのメモリ実装が公開する形） */
export type ShareUserEmailRecord = ShareUserEmailUpsert;

export type ShareUserEmailStore = {
  upsert(row: ShareUserEmailUpsert): Promise<void>;
  getEmail(userId: string): Promise<string | null>;
};

type EmailRow = {
  email: string;
};

/** D1 REST の share_user_emails 永続化（1 リクエスト 1 文。L-862） */
export function createCloudflareShareUserEmailStore(
  d1: D1Client,
): ShareUserEmailStore {
  return {
    async upsert(row) {
      await d1.exec(
        "INSERT INTO share_user_emails (user_id, email, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at",
        [row.userId, row.email, row.updatedAt],
      );
    },

    async getEmail(userId) {
      const result = await d1.exec(
        "SELECT email FROM share_user_emails WHERE user_id = ?",
        [userId],
      );
      const first = result.results[0] as EmailRow | undefined;
      if (!first) return null;
      if (typeof first.email !== "string") {
        throw new D1QueryError("failed");
      }
      return first.email;
    },
  };
}
