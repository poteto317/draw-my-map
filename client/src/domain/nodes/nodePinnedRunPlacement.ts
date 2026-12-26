import { checkedAdd, checkedSubtract } from "@/domain/nodes/nodeLayoutArithmetic";

export type PinnedRunStart =
  | { kind: "start"; value: number }
  | { kind: "unanchored" }
  | { kind: "failed" };

const FAILED: PinnedRunStart = { kind: "failed" };

// ピン留めの兄弟の間に、固定していない兄弟の並び（大きさ size）を置く開始位置。端は、その側にピンが無ければ null。
// 桁落ちの判定が演算の順で変わるため、間隔と大きさは先に足さず 1 つずつ計算する
export function resolvePinnedRunStart({ prevEnd, nextStart, size, gap }: {
  prevEnd: number | null;
  nextStart: number | null;
  size: number;
  gap: number;
}): PinnedRunStart {
  if (prevEnd !== null) {
    const afterPrev = checkedAdd(prevEnd, gap);
    if (afterPrev === null) return FAILED;
    if (nextStart !== null) {
      // 両側ピン: [prevEnd+gap, nextStart-gap] に収まること
      const beforeNext = checkedSubtract(nextStart, gap);
      if (beforeNext === null) return FAILED;
      const available = checkedSubtract(beforeNext, afterPrev);
      if (available === null || available < size) return FAILED;
    }
    return { kind: "start", value: afterPrev };
  }
  if (nextStart === null) return { kind: "unanchored" };
  const beforeNext = checkedSubtract(nextStart, gap);
  if (beforeNext === null) return FAILED;
  const value = checkedSubtract(beforeNext, size);
  return value === null ? FAILED : { kind: "start", value };
}
