import { codePointLength } from "@/domain/shared/codePointLength";
import { normalizeSingleLineName } from "@/domain/shared/normalizeSingleLineName";

const LIMITS = { inputMaxLength: 10, maxLength: 4, countLength: (value: string) => value.length };

describe("normalizeSingleLineName", () => {
  it("前後の空白を削り、連続する空白を半角スペース 1 個にまとめ、表記は変えない", () => {
    expect(normalizeSingleLineName(" Ａ\t\n\u3000b ", LIMITS)).toEqual({ ok: true, name: "Ａ b" });
  });

  it.each<[string, string, "empty" | "too-long" | "invalid"]>([
    ["空文字", "", "empty"],
    ["空白だけ（入力の長さの上限を超えていても empty）", " ".repeat(11), "empty"],
    ["入力の長さは、使えない文字より先", "\u0000".repeat(11), "too-long"],
    ["入力の長さは、空白をまとめる前に数える", `a${" ".repeat(9)}b`, "too-long"],
    ["使えない文字は、まとめた後の長さより先", "abcde\u0000", "invalid"],
    ["鍵が空になる名前は、まとめた後の長さより先", "\u200d".repeat(5), "invalid"],
    ["まとめた後の長さ", "abcde", "too-long"],
  ])("%s", (_name, input, reason) => {
    expect(normalizeSingleLineName(input, LIMITS)).toEqual({ ok: false, reason });
  });

  it("上限ちょうどは受け付ける", () => {
    expect(normalizeSingleLineName(`ab${" ".repeat(7)}c`, LIMITS)).toEqual({ ok: true, name: "ab c" });
    expect(normalizeSingleLineName("abcd", LIMITS)).toEqual({ ok: true, name: "abcd" });
  });

  it("countLength は、まとめた後の長さにだけ使う（入力の長さは length で数える）", () => {
    const limits = { ...LIMITS, countLength: codePointLength };

    expect(normalizeSingleLineName("😀".repeat(3), LIMITS)).toEqual({ ok: false, reason: "too-long" });
    expect(normalizeSingleLineName("😀".repeat(3), limits)).toEqual({ ok: true, name: "😀".repeat(3) });
    expect(normalizeSingleLineName(`😀😀${" ".repeat(4)}😀`, limits)).toEqual({ ok: true, name: "😀😀 😀" });
    // コードポイント数は 8 だが、length は 11
    expect(normalizeSingleLineName(`😀😀${" ".repeat(5)}😀`, limits)).toEqual({ ok: false, reason: "too-long" });
  });
});
