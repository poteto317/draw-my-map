import { createHash } from "node:crypto";
import type { D1Client } from "@/services/share/d1Client";

// 判定と時刻の繰り下げを1文で行い、別インスタンスとの同時予約でも上限を守る。
const RESERVE_SQL = `
  INSERT INTO share_email_limits (recipient_hash, latest_ms)
  VALUES (?, CAST(round(unixepoch('now', 'subsec') * 1000) AS INTEGER))
  ON CONFLICT(recipient_hash) DO UPDATE SET
    third_ms = previous_ms,
    previous_ms = latest_ms,
    latest_ms = excluded.latest_ms
  WHERE third_ms IS NULL OR third_ms <= excluded.latest_ms - 600000
  RETURNING 1 AS reserved
`;

export function createEmailReservation(d1: D1Client) {
  return async (address: string): Promise<boolean> => {
    const normalized = address.trim().toLowerCase();
    if (!normalized) return false;
    const hash = createHash("sha256").update(normalized).digest("hex");
    const { results } = await d1.exec(RESERVE_SQL, [hash]);
    return results.length === 1;
  };
}
