"use client";

import { useEffect } from "react";

type UseLearnReviewCardsKeyboardOptions = {
  enabled: boolean;
  onFlip: () => void;
  onPrevious: () => void;
  onNext: () => void;
};

export function useLearnReviewCardsKeyboard({
  enabled,
  onFlip,
  onPrevious,
  onNext,
}: UseLearnReviewCardsKeyboardOptions) {
  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === " " || event.code === "Space") {
        // 有効なボタン上の Space は、そのボタンを押す操作（「閉じる」など）として任せる。
        // 端のカードで無効になった「次へ」「前へ」は、フォーカスが残っていても反応しないため任せない
        if (target instanceof HTMLElement && target.closest("button:not(:disabled)")) return;
        event.preventDefault();
        onFlip();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onPrevious();
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onFlip, onNext, onPrevious]);
}