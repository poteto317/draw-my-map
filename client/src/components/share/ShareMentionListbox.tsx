"use client";

import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";

export type ShareMentionListboxProps = {
  listboxId: string;
  options: readonly string[];
  activeOption: number;
  onSelect: (displayName: string) => void;
};

const optionClassName = (active: boolean) =>
  `w-full px-2 py-1 text-left text-sm ${active ? "bg-blue-100 text-zinc-900 dark:bg-blue-900 dark:text-zinc-100" : "text-zinc-800 dark:text-zinc-100"}`;

/**
 * メンション候補の listbox。Composer の送信 UI とは別コンポーネントに閉じる。
 */
export function ShareMentionListbox({
  listboxId,
  options,
  activeOption,
  onSelect,
}: ShareMentionListboxProps) {
  return (
    <ul
      id={listboxId}
      role="listbox"
      aria-label={SHARE_NOTIFICATION_MESSAGES.mentionListLabel}
      className="absolute z-20 max-h-40 w-full overflow-y-auto rounded border border-zinc-300 bg-white shadow dark:border-zinc-600 dark:bg-zinc-900"
      style={{ top: "100%" }}
    >
      {options.map((name, index) => (
        <li key={`${name}-${index}`} role="presentation">
          <button
            type="button"
            role="option"
            aria-selected={index === activeOption}
            className={optionClassName(index === activeOption)}
            onMouseDown={(event) => {
              // blur で候補が消える前に挿入する
              event.preventDefault();
              onSelect(name);
            }}
          >
            {name}
          </button>
        </li>
      ))}
    </ul>
  );
}
