"use client";

import {
  useId,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  filterMentionCandidates,
  findMentionQueryAtCursor,
  insertMentionAtQuery,
} from "@/domain/share/shareMentionAutocomplete";

export type UseShareMentionAutocompleteOptions = {
  value: string;
  onChange: (value: string) => void;
  /** undefined ならメンション UI を出さない */
  mentionDisplayNames: readonly string[] | undefined;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

export type ShareMentionAutocomplete = {
  enabled: boolean;
  open: boolean;
  options: readonly string[];
  activeOption: number;
  listboxId: string;
  hintId: string;
  /** textarea の cursor / 候補状態を同期する */
  syncCursor: (selectionStart: number) => void;
  onValueChange: (next: string, selectionStart: number) => void;
  applyMention: (displayName: string) => void;
  /**
   * メンション候補用のキーを処理したとき true。
   * false なら呼び出し側の送信ショートカットへ落とす。
   */
  handleKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
};

/**
 * @ メンション候補の開閉・フィルタ・挿入。コメント送信ロジックとは変更理由を分ける。
 */
export function useShareMentionAutocomplete({
  value,
  onChange,
  mentionDisplayNames,
  textareaRef,
}: UseShareMentionAutocompleteOptions): ShareMentionAutocomplete {
  const listboxId = useId();
  const hintId = useId();
  const [cursor, setCursor] = useState(0);
  const [activeOption, setActiveOption] = useState(0);
  /** Escape で閉じたクエリ開始位置。同じ @ 断片の間は候補を出さない */
  const [dismissedMentionStart, setDismissedMentionStart] = useState<number | null>(null);

  const enabled = mentionDisplayNames !== undefined;
  const mentionQuery = enabled ? findMentionQueryAtCursor(value, cursor) : null;
  const options =
    mentionQuery !== null
    && mentionDisplayNames !== undefined
    && mentionQuery.start !== dismissedMentionStart
      ? filterMentionCandidates(mentionDisplayNames, mentionQuery.query)
      : [];
  const open = options.length > 0;

  const applyMention = (displayName: string) => {
    if (mentionQuery === null) return;
    const next = insertMentionAtQuery(value, mentionQuery, cursor, displayName);
    onChange(next.text);
    setCursor(next.cursor);
    setActiveOption(0);
    setDismissedMentionStart(null);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (textarea === null) return;
      textarea.focus();
      textarea.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const syncCursor = (selectionStart: number) => {
    setCursor(selectionStart);
  };

  const onValueChange = (next: string, selectionStart: number) => {
    onChange(next);
    setCursor(selectionStart);
    setActiveOption(0);
    setDismissedMentionStart(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open) return false;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveOption((prev) => (prev + 1) % options.length);
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveOption((prev) => (prev - 1 + options.length) % options.length);
      return true;
    }
    // 素の Enter / Tab だけ候補確定。Ctrl/Cmd+Enter は送信へ落とす
    if (
      event.key === "Tab"
      || (event.key === "Enter" && !event.ctrlKey && !event.metaKey)
    ) {
      event.preventDefault();
      const chosen = options[activeOption] ?? options[0];
      if (chosen !== undefined) applyMention(chosen);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (mentionQuery !== null) setDismissedMentionStart(mentionQuery.start);
      return true;
    }
    return false;
  };

  return {
    enabled,
    open,
    options,
    activeOption,
    listboxId,
    hintId,
    syncCursor,
    onValueChange,
    applyMention,
    handleKeyDown,
  };
}
