import type { ShareResult } from "@/domain/share/shareResult";

/**
 * 書込みが ok のときだけ副作用（通知再取得など）を走らせる薄いラッパ。
 * パネル／ダイアログで同じパターンを重複させない。
 */
export function wrapShareWriteOnSuccess<Args extends unknown[], T>(
  write: (...args: Args) => Promise<ShareResult<T>>,
  onSuccess: (() => void) | undefined,
): (...args: Args) => Promise<ShareResult<T>> {
  return async (...args: Args) => {
    const result = await write(...args);
    if (result.ok) onSuccess?.();
    return result;
  };
}
