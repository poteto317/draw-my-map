import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";

/** createdAt が有効な ISO 等ならその時刻、非有限なら fallbackMs を基準に 24 時間前を返す（純粋関数） */
export function computeWindowStartIso(
  createdAt: string,
  fallbackMs: number,
): string {
  const parsed = Date.parse(createdAt);
  const baseMs = Number.isFinite(parsed) ? parsed : fallbackMs;
  return new Date(baseMs - COLLAB_LIMITS.sessionWindowMs).toISOString();
}
