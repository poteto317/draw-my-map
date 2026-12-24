"use client";

import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { isRestorableFocusTarget } from "@/hooks/isRestorableFocusTarget";

// ダイアログを閉じた後、開く直前にフォーカスがあった要素へ戻す。
// 開閉にかかわらずマウントされている外側の部品で呼ぶ。閉じた描画の DOM がすべて反映された後に戻すので、
// 背後の inert は外れている（L-951）
export function useDialogReturnFocus(options: {
  open: boolean;
  fallbackRef: RefObject<HTMLElement | null>;
}): {
  /** 内側の部品が、初期フォーカスを当てる直前に呼ぶ。開いてから2回目以降の呼び出しは無視する */
  captureReturnFocus: () => void;
  /** 続けて別のダイアログを開くときに呼ぶ。次に閉じたときの1回だけ戻さない */
  skipReturnFocus: () => void;
} {
  const { open, fallbackRef } = options;
  const capturedRef = useRef(false);
  const returnTargetRef = useRef<HTMLElement | null>(null);
  const skipRef = useRef(false);

  // StrictMode では内側の layout effect が2回走り、2回目はダイアログ自身のボタンが activeElement になる
  const captureReturnFocus = useCallback(() => {
    if (capturedRef.current) return;
    capturedRef.current = true;
    returnTargetRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  const skipReturnFocus = useCallback(() => {
    skipRef.current = true;
  }, []);

  useLayoutEffect(() => {
    if (open || !capturedRef.current) return;
    const target = returnTargetRef.current;
    const skipped = skipRef.current;
    capturedRef.current = false;
    returnTargetRef.current = null;
    skipRef.current = false;
    if (skipped) return;
    // 代わりの要素も無効なら、focus() は何もしない
    // isRestorableFocusTarget は fieldset による無効と、select・textarea の disabled を見ない
    const restorable =
      target !== document.body &&
      isRestorableFocusTarget(target) &&
      !target.matches(":disabled");
    (restorable ? target : fallbackRef.current)?.focus();
  }, [open, fallbackRef]);

  return { captureReturnFocus, skipReturnFocus };
}
