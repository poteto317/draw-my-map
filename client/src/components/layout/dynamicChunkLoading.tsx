import type { ReactNode } from "react";

export const DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE = "読み込みに失敗しました。";

// App Router では loader の reject を loading で捕捉できないため、
// loader 側で失敗表示用のコンポーネントを返す。
export function DynamicChunkFailure() {
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE}
    </p>
  );
}

export function dynamicChunkLoading(props?: { error?: Error | null }): ReactNode {
  return props?.error ? <DynamicChunkFailure /> : null;
}
