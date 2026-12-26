import { nameComparisonKey } from "@/domain/shared/nameComparisonKey";
import { COMPOSED_PAIRS, LOWERCASE_NFKC_PAIRS, SPACE_PAIRS } from "@/testing/nameComparisonKeyPairs";

describe("nameComparisonKey", () => {
  it.each<[string, string, string]>([
    ["大文字小文字", "Python", "PYTHON"],
    ["全角と半角の英字", "python", "ｐｙｔｈｏｎ"],
    ["半角カナと全角カナ", "ﾊﾟｲｿﾝ", "パイソン"],
    ["丸数字と数字", "①", "1"],
  ])("%s を同じ鍵にする", (_name, a, b) => {
    expect(nameComparisonKey(a)).toBe(nameComparisonKey(b));
  });

  it("NFKC＋小文字化の値を返す", () => {
    expect(nameComparisonKey("Ｐｙｔｈｏｎ")).toBe("python");
  });

  it.each<[string, string, string]>([
    ["数学用太字の AI（NFKC で大文字の AI になる）と AI", "\u{1D400}\u{1D408}", "AI"],
    ["二重線の H（ℍ。NFKC で大文字の H になる）と h", "\u210d", "h"],
    ["修飾文字の ᴬ + I（NFKC で A になる）と AI", "\u1d2cI", "AI"],
  ])("小文字化は NFKC の後（%s）。NFKC で大文字になる文字も、小文字の同じ文字と同じ鍵にする", (_name, a, b) => {
    expect(nameComparisonKey(a)).toBe(nameComparisonKey(b));
    expect(nameComparisonKey(a)).toBe(b.toLowerCase());
  });

  it("空白のまとめと trim は NFKC の後（U+FFE3 は NFKC で空白 + 結合マクロンになる）", () => {
    // U+FFE3（全角マクロン）は NFKC で U+0020 + U+0304 に展開される。NFKC の前にまとめると空白が 2 つ並んで残る
    expect(nameComparisonKey("顔\uffe3")).toBe(nameComparisonKey("顔 \uffe3"));
    expect(nameComparisonKey("顔 \uffe3")).toBe("顔 \u0304");
    expect(nameComparisonKey("\uffe3")).toBe("\u0304");
  });

  it.each<[string, string, string]>([
    ["U+200D（ZWJ）を挟んだもの", "A\u200dI", "AI"],
    ["U+FE0F（絵文字表示の異体字セレクタ）を挟んだもの", "A\ufe0fI", "AI"],
    ["U+FE0E（テキスト表示の異体字セレクタ）を挟んだもの", "A\ufe0eI", "AI"],
    ["絵文字の ❤ と ❤️", "\u2764", "\u2764\ufe0f"],
  ])("%s は、ないものと同じ鍵にする", (_name, a, b) => {
    expect(nameComparisonKey(a)).toBe(nameComparisonKey(b));
  });

  it.each(COMPOSED_PAIRS)("合成済みの文字と、U+200D・U+FE0E・U+FE0F で合成が途切れた並び（%s）は同じ鍵にする", (_name, composed, split) => {
    expect(nameComparisonKey(split)).toBe(nameComparisonKey(composed));
  });

  it.each(LOWERCASE_NFKC_PAIRS)("toLowerCase の後に NFKC が崩れる組（%s）は同じ鍵にする", (_name, a, b) => {
    expect(nameComparisonKey(a)).toBe(nameComparisonKey(b));
  });

  it.each([
    "\u0390",
    "\u03aa\u0301",
    "\u03ab\u0301",
    "\u1e97",
    "T\u0308",
    "\u0391\u0342",
    "\u0130\u3099",
    "i\u3099\u0307",
    "AI",
    "A\u200dI",
    "\u2764\ufe0f",
    "\u00e9",
    "e\u200d\u0301",
    "\uff76\u200d\uff9e",
    "\u1100\u200d\u1161",
    "A\ufe0e\u030a",
  ])("冪等（鍵の鍵が鍵と同じ）: %j", (name) => {
    expect(nameComparisonKey(nameComparisonKey(name))).toBe(nameComparisonKey(name));
  });

  it.each(SPACE_PAIRS)("3 文字を除いて残る空白は、まとめて前後を削る（%s）。冪等", (_name, a, b) => {
    expect(nameComparisonKey(b)).toBe(nameComparisonKey(a));
    expect(nameComparisonKey(nameComparisonKey(b))).toBe(nameComparisonKey(b));
  });

  it("鍵の空白は半角スペース 1 個にまとめ、前後を削る（見た目が空白だけなら空）", () => {
    expect(nameComparisonKey("\u200d \u200d")).toBe("");
    expect(nameComparisonKey(" \ufe0f\ufe0e ")).toBe("");
    expect(nameComparisonKey("a\u200d\t\u3000\ufe0fb")).toBe("a b");
  });

  it("空白の有無は区別する（空白は半角スペース 1 個にまとめるだけで、なくしはしない）", () => {
    expect(nameComparisonKey("機械学習")).not.toBe(nameComparisonKey("機械 学習"));
  });
});
