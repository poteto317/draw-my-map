import type { ShareResult } from "@/domain/share/shareResult";

export const STORAGE_ERROR = { ok: false, reason: "storage-error" } as const;

/** ストアの例外を storage-error に揃える（生メッセージは外へ出さない） */
export async function guardStorage<T>(
  run: () => Promise<ShareResult<T>>,
): Promise<ShareResult<T>> {
  try {
    return await run();
  } catch {
    return STORAGE_ERROR;
  }
}
