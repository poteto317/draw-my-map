import type { KeyboardEvent } from "react";
import { isImeKeyEvent } from "@/components/layout/imeKeyboard";

export function suppressRepeatedOrImeActivationKey(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (event.repeat || isImeKeyEvent(event)) {
    event.preventDefault();
  }
}
