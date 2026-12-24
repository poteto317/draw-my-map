import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import { hasOwn } from "@/domain/shared/unknownRecord";
import { D1QueryError, type D1Client } from "@/server/common/d1Client";

export type ShareNotificationPrefsStore = {
  getPrefs(userId: string): Promise<ShareNotificationPrefs | null>;
  /** 行が無い・値が壊れている利用者は含めない */
  getPrefsForUsers(
    userIds: readonly string[],
  ): Promise<Map<string, ShareNotificationPrefs>>;
  upsertPrefs(
    userId: string,
    patch: Partial<ShareNotificationPrefs>,
    updatedAt: string,
  ): Promise<ShareNotificationPrefs>;
};

/** 永続行（テストのメモリ実装が公開する形） */
export type ShareNotificationPrefsRecord = {
  userId: string;
  prefs: ShareNotificationPrefs;
  updatedAt: string;
};

type PrefsRow = {
  muted_all: unknown;
  email_enabled: unknown;
  reply_enabled: unknown;
  resolve_enabled: unknown;
  reopen_enabled: unknown;
  mention_enabled: unknown;
};

const SELECT_PREFS_SQL =
  "SELECT muted_all, email_enabled, reply_enabled, resolve_enabled, reopen_enabled, mention_enabled FROM share_notification_prefs WHERE user_id = ?";

const SELECT_PREFS_FOR_USERS_SQL =
  "SELECT user_id, muted_all, email_enabled, reply_enabled, resolve_enabled, reopen_enabled, mention_enabled FROM share_notification_prefs WHERE user_id IN (SELECT value FROM json_each(?))";

const UPSERT_PREFS_SQL =
  "INSERT INTO share_notification_prefs (user_id, muted_all, email_enabled, reply_enabled, resolve_enabled, reopen_enabled, mention_enabled, updated_at) VALUES (?, COALESCE(?, 0), COALESCE(?, 1), COALESCE(?, 1), COALESCE(?, 1), COALESCE(?, 1), COALESCE(?, 1), ?) ON CONFLICT(user_id) DO UPDATE SET muted_all = COALESCE(?, share_notification_prefs.muted_all), email_enabled = COALESCE(?, share_notification_prefs.email_enabled), reply_enabled = COALESCE(?, share_notification_prefs.reply_enabled), resolve_enabled = COALESCE(?, share_notification_prefs.resolve_enabled), reopen_enabled = COALESCE(?, share_notification_prefs.reopen_enabled), mention_enabled = COALESCE(?, share_notification_prefs.mention_enabled), updated_at = excluded.updated_at";

function flagToSql(
  patch: Partial<ShareNotificationPrefs>,
  key: keyof ShareNotificationPrefs,
): number | null {
  if (!hasOwn(patch, key)) return null;
  return patch[key] ? 1 : 0;
}

function readFlag(value: unknown): boolean {
  if (value !== 0 && value !== 1) {
    throw new D1QueryError("failed");
  }
  return value === 1;
}

function prefsFromRow(row: PrefsRow): ShareNotificationPrefs {
  return {
    mutedAll: readFlag(row.muted_all),
    emailEnabled: readFlag(row.email_enabled),
    replyEnabled: readFlag(row.reply_enabled),
    resolveEnabled: readFlag(row.resolve_enabled),
    reopenEnabled: readFlag(row.reopen_enabled),
    mentionEnabled: readFlag(row.mention_enabled),
  };
}

function upsertParams(
  userId: string,
  patch: Partial<ShareNotificationPrefs>,
  updatedAt: string,
): unknown[] {
  const flags = [
    flagToSql(patch, "mutedAll"),
    flagToSql(patch, "emailEnabled"),
    flagToSql(patch, "replyEnabled"),
    flagToSql(patch, "resolveEnabled"),
    flagToSql(patch, "reopenEnabled"),
    flagToSql(patch, "mentionEnabled"),
  ];
  return [userId, ...flags, updatedAt, ...flags];
}

async function selectPrefs(
  d1: D1Client,
  userId: string,
): Promise<ShareNotificationPrefs | null> {
  const result = await d1.exec(SELECT_PREFS_SQL, [userId]);
  const first = result.results[0] as PrefsRow | undefined;
  if (!first) return null;
  return prefsFromRow(first);
}

/** D1 REST の share_notification_prefs 永続化（upsert は 1 文。L-862） */
export function createCloudflareShareNotificationPrefsStore(
  d1: D1Client,
): ShareNotificationPrefsStore {
  return {
    async getPrefs(userId) {
      return selectPrefs(d1, userId);
    },

    async getPrefsForUsers(userIds) {
      const prefsByUser = new Map<string, ShareNotificationPrefs>();
      if (userIds.length === 0) return prefsByUser;
      const result = await d1.exec(SELECT_PREFS_FOR_USERS_SQL, [
        JSON.stringify(userIds),
      ]);
      for (const row of result.results as Array<
        PrefsRow & { user_id: string }
      >) {
        try {
          prefsByUser.set(row.user_id, prefsFromRow(row));
        } catch {
          // 1 人の壊れた値で、ほかの人の設定まで失わない
        }
      }
      return prefsByUser;
    },

    async upsertPrefs(userId, patch, updatedAt) {
      await d1.exec(UPSERT_PREFS_SQL, upsertParams(userId, patch, updatedAt));
      const prefs = await selectPrefs(d1, userId);
      if (!prefs) {
        // INSERT 直後に読めないのはストレージ異常
        throw new D1QueryError("failed");
      }
      return prefs;
    },
  };
}
