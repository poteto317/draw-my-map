import { useState } from "react";

/**
 * held の間は、held になる直前の値を返し続ける。終わると最新の値を返す。
 * 描画中に state を調整するので、value は変わらない限り同じ参照を渡す（毎回作ると描画が止まらない）。
 */
export function useHeldWhile<T>(value: T, held: boolean): T {
  const [latest, setLatest] = useState<{ readonly value: T }>({ value });
  if (held) return latest.value;
  // 関数の値が state の更新関数として呼ばれないよう、包んで持つ
  if (!Object.is(latest.value, value)) setLatest({ value });
  return value;
}
