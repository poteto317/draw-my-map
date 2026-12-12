import { isUsableSecret, MIN_SECRET_LENGTH, secretUnusableReason } from "../src/secret";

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
