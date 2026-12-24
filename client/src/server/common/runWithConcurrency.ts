/**
 * items を最大 limit 件ずつ並列に処理する。
 * run が例外になったら新しい項目は始めず、実行中の分が終わってから最初の例外を投げる。
 */
export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let nextIndex = 0;
  let failed = false;
  let firstError: unknown;

  async function runSlot(): Promise<void> {
    while (!failed && nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      try {
        await run(item);
      } catch (error) {
        if (!failed) firstError = error;
        failed = true;
      }
    }
  }

  const slotCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: slotCount }, () => runSlot()));
  if (failed) throw firstError;
}
