/**
 * 各送信時刻 t を起点に、半開区間 [t, t + windowMs) に入る送信数を数え、その最大を返す。
 * 半開区間なので、t からちょうど windowMs 後の送信は数えない（Worker の limiter と同じ定義）。
 * 入力の並びは問わない（昇順でなくてよい）。空配列は 0。
 */
export function maxSendsInWindow(
  times: readonly number[],
  windowMs: number,
): number {
  let max = 0;
  for (const start of times) {
    const count = times.filter(
      (t) => start <= t && t < start + windowMs,
    ).length;
    max = Math.max(max, count);
  }
  return max;
}
