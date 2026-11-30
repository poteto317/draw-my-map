"use client";

import { useEffect, useRef, type RefObject } from "react";
import {
  shouldApplyNoteFocusRequestToken,
  shouldSwitchNodeNoteToEditForFocus,
  type NodeNoteFocusViewMode,
} from "@/domain/nodes/noteFocusRequestToken";
import type { NodeNoteEditing } from "@/hooks/useNodeNoteEditing";

type UseNoteFocusRequestTokenOptions = {
  noteFocusRequestToken?: number;
  editing: NodeNoteEditing | null;
  activeMode: NodeNoteFocusViewMode;
  onModeChange?: (mode: NodeNoteFocusViewMode) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

/** ツールバー「詳細」等からの token 増分で編集タブへ切り替え、textarea にフォーカスする */
export function useNoteFocusRequestToken({
  noteFocusRequestToken,
  editing,
  activeMode,
  onModeChange,
  textareaRef,
}: UseNoteFocusRequestTokenOptions): void {
  const prevFocusRequestTokenRef = useRef(noteFocusRequestToken);
  const pendingFocusRef = useRef(false);

  useEffect(() => {
    const token = noteFocusRequestToken;
    const previous = prevFocusRequestTokenRef.current;
    if (token === previous) return;
    prevFocusRequestTokenRef.current = token;
    if (!shouldApplyNoteFocusRequestToken(previous, token)) return;

    pendingFocusRef.current = true;
    if (shouldSwitchNodeNoteToEditForFocus(editing !== null, activeMode)) {
      onModeChange?.("edit");
      return;
    }
    if (activeMode === "edit") {
      textareaRef.current?.focus();
      pendingFocusRef.current = false;
    }
  }, [activeMode, editing, noteFocusRequestToken, onModeChange, textareaRef]);

  useEffect(() => {
    if (activeMode !== "edit" || !pendingFocusRef.current) return;
    textareaRef.current?.focus();
    pendingFocusRef.current = false;
  }, [activeMode, textareaRef]);
}