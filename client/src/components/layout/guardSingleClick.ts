import type { MouseEvent } from "react";

// ダブルクリックの 2 回目（detail > 1）では実行しない
export function guardSingleClick(handler: (() => void) | undefined) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail > 1) return;
    handler?.();
  };
}
