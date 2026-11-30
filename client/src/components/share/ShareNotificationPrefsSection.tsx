"use client";

import { useId } from "react";
import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";

export type ShareNotificationPrefsSectionProps = {
  prefs: ShareNotificationPrefs | null;
  prefsLoading: boolean;
  onChangePrefs: (patch: Partial<ShareNotificationPrefs>) => void | Promise<void>;
};

const prefsLabelClassName =
  "flex items-center justify-between gap-2 text-sm text-zinc-700 dark:text-zinc-200";

const PREFS_TOGGLES: readonly {
  key: keyof ShareNotificationPrefs;
  label: string;
}[] = [
  { key: "mutedAll", label: SHARE_NOTIFICATION_MESSAGES.prefsMuteAll },
  { key: "replyEnabled", label: SHARE_NOTIFICATION_MESSAGES.prefsReply },
  { key: "resolveEnabled", label: SHARE_NOTIFICATION_MESSAGES.prefsResolve },
  { key: "reopenEnabled", label: SHARE_NOTIFICATION_MESSAGES.prefsReopen },
  { key: "mentionEnabled", label: SHARE_NOTIFICATION_MESSAGES.prefsMention },
  { key: "emailEnabled", label: SHARE_NOTIFICATION_MESSAGES.prefsEmail },
];

/**
 * 通知パネル内の配信設定節（一覧・既読 UI とは別責務）。
 * prefs がある間は再読込中もトグルを残す（disabled）。未取得かつ非 loading は節ごと出さない
 * （失敗表示は親の notice 枠。L-166）。
 */
export function ShareNotificationPrefsSection({
  prefs,
  prefsLoading,
  onChangePrefs,
}: ShareNotificationPrefsSectionProps) {
  const prefsHeadingId = useId();

  if (prefs === null && !prefsLoading) {
    return null;
  }

  return (
    <section
      data-testid="share-notifications-prefs"
      aria-labelledby={prefsHeadingId}
      className="mt-2 flex flex-col gap-2 border-t border-zinc-200 pt-2 dark:border-zinc-600"
    >
      <h3
        id={prefsHeadingId}
        className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
      >
        {SHARE_NOTIFICATION_MESSAGES.prefsSectionTitle}
      </h3>
      {prefs === null ? (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
          {SHARE_NOTIFICATION_MESSAGES.prefsLoading}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {PREFS_TOGGLES.map(({ key, label }) => (
            <li key={key}>
              <label className={prefsLabelClassName}>
                <span>{label}</span>
                <input
                  type="checkbox"
                  aria-label={label}
                  checked={prefs[key]}
                  disabled={prefsLoading}
                  onChange={(event) => {
                    void onChangePrefs({ [key]: event.target.checked });
                  }}
                />
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
