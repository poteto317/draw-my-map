"use client";

import type { ReactNode, Ref } from "react";
import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import { SHARE_COMMENT_MESSAGES } from "@/domain/share/shareCommentMessages";

type CommentsControlProps = {
  expanded: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onOpen: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /**
   * コメントボタンの隣（通知入口など）。view 経路や未共有では渡さない。
   */
  trailing?: ReactNode;
};

const buttonClassName =
  "rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200";

/** ヘッダーのコメント入口（ShareControl と同じ形。C3・L-060） */
export function CommentsControl({
  expanded,
  disabled = false,
  disabledReason,
  onOpen,
  buttonRef,
  trailing,
}: CommentsControlProps) {
  const label = labelWithDisabledReason(
    SHARE_COMMENT_MESSAGES.title,
    disabled ? disabledReason : undefined,
  );

  return (
    <div className="flex items-center gap-1" data-testid="comments-control">
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-label={label}
        title={disabled ? disabledReason : undefined}
        disabled={disabled}
        onClick={onOpen}
        onKeyDown={preventRepeatedActivationClick}
      >
        {SHARE_COMMENT_MESSAGES.title}
      </button>
      {trailing}
    </div>
  );
}
