import type { ReactNode } from "react";

export const DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE = "読み込みに失敗しました。";

/**
 * next/dynamic は loader の reject を描画例外にせず、loading の error に渡す。
 * 失敗文言はこの枠だけに出し、エディターの木へは上げない。待ちのあいだは何も出さない。
 */
export function dynamicChunkLoading(props?: { error?: Error | null }): ReactNode {
  if (!props?.error) return null;
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE}
    </p>
  );
}
