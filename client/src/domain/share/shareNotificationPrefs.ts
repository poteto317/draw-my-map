import type { ShareNotificationKind } from "@/domain/share/shareNotification";
import type { ShareResult } from "@/domain/share/shareResult";
import { hasOnlyKeys, hasOwn, isRecord } from "@/domain/shared/unknownRecord";

/** ユーザー単位のコメント通知配信設定（API 入出力は boolean） */
export type ShareNotificationPrefs = {
  mutedAll: boolean;
  emailEnabled: boolean;
  replyEnabled: boolean;
  resolveEnabled: boolean;
  reopenEnabled: boolean;
  mentionEnabled: boolean;
};

/** 行無し／読取 null 相当。すべて配信する */
export const DEFAULT_SHARE_NOTIFICATION_PREFS: ShareNotificationPrefs = {
  mutedAll: false,
  emailEnabled: true,
  replyEnabled: true,
  resolveEnabled: true,
  reopenEnabled: true,
  mentionEnabled: true,
};

const PREFS_PATCH_KEYS = new Set<keyof ShareNotificationPrefs>([
  "mutedAll",
  "emailEnabled",
  "replyEnabled",
  "resolveEnabled",
  "reopenEnabled",
  "mentionEnabled",
]);

const PREFS_PATCH_KEY_SET: ReadonlySet<string> = PREFS_PATCH_KEYS;

const KIND_ENABLED_KEY: Record<ShareNotificationKind, keyof ShareNotificationPrefs> = {
  reply: "replyEnabled",
  resolve: "resolveEnabled",
  reopen: "reopenEnabled",
  mention: "mentionEnabled",
};

/** PATCH 本文から許可キーだけ。未知キーや非 boolean は失敗 */
export function parseShareNotificationPrefsPatch(
  body: unknown,
): ShareResult<Partial<ShareNotificationPrefs>> {
  if (!isRecord(body) || !hasOnlyKeys(body, PREFS_PATCH_KEY_SET)) {
    return { ok: false, reason: "invalid-request" };
  }

  const value: Partial<ShareNotificationPrefs> = {};
  for (const key of PREFS_PATCH_KEYS) {
    if (!hasOwn(body, key)) continue;
    const field: unknown = body[key];
    if (typeof field !== "boolean") {
      return { ok: false, reason: "invalid-request" };
    }
    value[key] = field;
  }
  return { ok: true, value };
}

/** GET／PATCH 応答の value 形（欠け・型違いは invalid-response 扱い） */
export function isShareNotificationPrefs(
  value: unknown,
): value is ShareNotificationPrefs {
  if (!isRecord(value) || !hasOnlyKeys(value, PREFS_PATCH_KEY_SET)) return false;
  for (const key of PREFS_PATCH_KEYS) {
    if (!hasOwn(value, key) || typeof value[key] !== "boolean") return false;
  }
  return true;
}

export function kindEnabled(
  prefs: ShareNotificationPrefs,
  kind: ShareNotificationKind,
): boolean {
  return prefs[KIND_ENABLED_KEY[kind]];
}

/** !mutedAll && kindEnabled(kind) */
export function shouldDeliverInApp(
  prefs: ShareNotificationPrefs,
  kind: ShareNotificationKind,
): boolean {
  return !prefs.mutedAll && kindEnabled(prefs, kind);
}

/** shouldDeliverInApp && emailEnabled（muted／kind off なら email も false） */
export function shouldDeliverEmail(
  prefs: ShareNotificationPrefs,
  kind: ShareNotificationKind,
): boolean {
  return shouldDeliverInApp(prefs, kind) && prefs.emailEnabled;
}

/** 既存（null なら DEFAULT）に patch を重ねる。D1 COALESCE／メモリ upsert と同意味 */
export function mergeShareNotificationPrefs(
  existing: ShareNotificationPrefs | null,
  patch: Partial<ShareNotificationPrefs>,
): ShareNotificationPrefs {
  return {
    ...(existing ?? DEFAULT_SHARE_NOTIFICATION_PREFS),
    ...patch,
  };
}
