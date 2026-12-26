import { isPositiveSafeInteger, isSafeInteger } from "@/domain/shared/safeInteger";

describe("isSafeInteger と isPositiveSafeInteger", () => {
  it.each<[string, unknown, boolean, boolean]>([
    ["1", 1, true, true],
    ["安全な整数の最大", Number.MAX_SAFE_INTEGER, true, true],
    ["0", 0, true, false],
    ["負の整数", -1, true, false],
    ["安全な整数の範囲外", Number.MAX_SAFE_INTEGER + 1, false, false],
    ["小数", 1.5, false, false],
    ["NaN", Number.NaN, false, false],
    ["無限大", Number.POSITIVE_INFINITY, false, false],
    ["数字の文字列", "1", false, false],
    ["null", null, false, false],
    ["undefined", undefined, false, false],
  ])("%s", (_name, value, safe, positive) => {
    expect(isSafeInteger(value)).toBe(safe);
    expect(isPositiveSafeInteger(value)).toBe(positive);
  });
});
