import { hasForbiddenNameCharacter } from "@/domain/shared/forbiddenNameCharacter";
import { collapseWhitespace, nameComparisonKey } from "@/domain/shared/nameComparisonKey";

type SingleLineNameLimits = {
  // 入力の長さの先行判定（前後の空白を削った後の length）。巨大な入力で空白のまとめなどの処理をしない（L-443）
  inputMaxLength: number;
  // 空白をまとめた後の長さの上限。countLength で数える
  maxLength: number;
  countLength: (value: string) => number;
};

type SingleLineNameResult =
  | { ok: true; name: string }
  | { ok: false; reason: "empty" | "too-long" | "invalid" };

// 名前の入力を、保存する名前にする。検証と保存と表示は同じ値を使う（L-018）。
// 検査の順: 前後の空白を削る → 空 → 入力の長さの先行判定（L-443）→ 連続する空白を半角スペース 1 個にまとめる →
// 使えない文字（invalid）→ 許可した見えない書式文字（と空白）だけで見た目が空（nameComparisonKey が空。invalid）→
// まとめた後の長さ（too-long）。大文字小文字・全角半角は変えない（最初の表記を残す）
export function normalizeSingleLineName(
  input: string,
  { inputMaxLength, maxLength, countLength }: SingleLineNameLimits,
): SingleLineNameResult {
  const trimmed = input.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };
  if (trimmed.length > inputMaxLength) return { ok: false, reason: "too-long" };
  const collapsed = collapseWhitespace(trimmed);
  if (hasForbiddenNameCharacter(collapsed)) return { ok: false, reason: "invalid" };
  if (nameComparisonKey(collapsed) === "") return { ok: false, reason: "invalid" };
  if (countLength(collapsed) > maxLength) return { ok: false, reason: "too-long" };
  return { ok: true, name: collapsed };
}
