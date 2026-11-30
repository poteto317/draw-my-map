import { D1QueryError } from "@/services/share/d1Client";

/**
 * D1 REST 応答の meta.changes を読む。安全な非負整数でなければ失敗とする
 * （形が想定と違うのを「0 件」として扱わない。L-044 / L-470）
 */
export function readD1Changes(meta: unknown): number {
  if (typeof meta !== "object" || meta === null)
    throw new D1QueryError("failed");
  const changes = (meta as { changes?: unknown }).changes;
  if (
    typeof changes !== "number" ||
    !Number.isSafeInteger(changes) ||
    changes < 0
  ) {
    throw new D1QueryError("failed");
  }
  return changes;
}
