import type { KeyboardEvent } from "react";

// IME の変換中か。isComposing が立たないブラウザでも、変換中の keydown は keyCode が 229 になる（L-474）
export function isImeKeyEvent(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

// 入力欄とフォームで、IME 変換中や押し続け（repeat）の Enter では送信しない（L-408・L-474）
export function suppressFormInputEnterKey(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "Enter") return;
  if (isImeKeyEvent(event) || event.repeat) event.preventDefault();
}
