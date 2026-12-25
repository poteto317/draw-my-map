import { codePointLength } from "@/domain/shared/codePointLength";

describe("codePointLength", () => {
  it.each([
    ["空文字列", "", 0],
    ["日本語", "あいう", 3],
    ["サロゲートペアの絵文字", "😀a", 2],
    ["ZWJ で連結した絵文字", "👨‍👩‍👧", 5],
    ["対になっていないサロゲート", "\ud83da", 2],
  ])("%sをコードポイントの数で数える", (_name, text, length) => {
    expect(codePointLength(text)).toBe(length);
  });
});
