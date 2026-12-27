import {
  isUsableSecret,
  MIN_SECRET_LENGTH,
  secretFailureKey,
  secretUnusableReason,
  timingSafeEqualStr,
} from "../src/secret";

describe("MIN_SECRET_LENGTH", () => {
  // client/src/server/collab/collabSecret.ts の MIN_COLLAB_SECRET_LENGTH と同じ値にする（別パッケージで import できないため、両方のテストで固定する）
  it("32 文字", () => {
    expect(MIN_SECRET_LENGTH).toBe(32);
  });
});

describe("isUsableSecret", () => {
  // 境界はリテラルで書く（定数から作らない）
  it.each([
    [undefined, false],
    [null, false],
    [123, false],
    ["", false],
    ["   ", false],
    ["\t\n", false],
    ["a".repeat(31), false],
    ["a".repeat(32), true],
    [`${"a".repeat(31)} `, false],
    [` ${"a".repeat(31)} `, false],
    [` ${"a".repeat(32)} `, true],
    ["s".repeat(32), true],
    [" padded ", false],
  ])("%p は %p", (value, expected) => {
    expect(isUsableSecret(value)).toBe(expected);
  });
});

describe("secretUnusableReason", () => {
  it.each([
    [undefined, "missing"],
    [null, "missing"],
    [123, "missing"],
    ["", "missing"],
    ["   ", "missing"],
    ["\t\n", "missing"],
    ["a".repeat(31), "too-short"],
    [`${"a".repeat(31)} `, "too-short"],
    [" padded ", "too-short"],
    ["a".repeat(32), null],
    [` ${"a".repeat(32)} `, null],
  ])("%p は %p", (value, expected) => {
    expect(secretUnusableReason(value)).toBe(expected);
  });
});

describe("secretFailureKey", () => {
  it.each([
    ["service", undefined, "service-secret-missing"],
    ["service", "a".repeat(31), "service-secret-too-short"],
    ["ticket", "   ", "ticket-secret-missing"],
    ["ticket", "a".repeat(31), "ticket-secret-too-short"],
  ] as const)("%s の秘密が %p なら %s", (name, secret, expected) => {
    expect(secretFailureKey(name, secret)).toBe(expected);
  });
});

describe("timingSafeEqualStr", () => {
  it.each([
    ["同じ文字列", "abc", "abc", true],
    ["空どうし", "", "", true],
    ["最後の 1 文字だけ違う", "abc", "abd", false],
    ["最初の 1 文字だけ違う", "abc", "xbc", false],
    ["後ろが長い", "abc", "abcd", false],
    ["前が長い", "abcd", "abc", false],
  ])("%s", (_name, a, b, expected) => {
    expect(timingSafeEqualStr(a, b)).toBe(expected);
  });
});
