// 比較の鍵が同じになる名前の組（名前の鍵のテストと、タグのテストで使う）

export const COMPOSED_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ["é と e+U+200D+U+0301", "\u00e9", "e\u200d\u0301"],
  ["é と e+U+FE0F+U+0301", "\u00e9", "e\ufe0f\u0301"],
  ["ガ と 半角ｶ+U+200D+ﾞ", "\u30ac", "\uff76\u200d\uff9e"],
  ["ガ と カ+U+200D+U+3099", "\u30ac", "\u30ab\u200d\u3099"],
  ["가 と U+1100+U+200D+U+1161", "\uac00", "\u1100\u200d\u1161"],
  ["Å と A+U+FE0E+U+030A", "\u00c5", "A\ufe0e\u030a"],
];

// 大文字小文字だけが違う同じ名前だが、toLowerCase の結果が NFKC の正規形とは限らないため、最後にもう一度 NFKC をかけないと鍵が違う組
export const LOWERCASE_NFKC_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ["ΐ と Ϊ + 結合アキュート", "\u0390", "\u03aa\u0301"],
  ["ΰ と Ϋ + 結合アキュート", "\u03b0", "\u03ab\u0301"],
  ["ẗ と T + 結合ダイエレシス", "\u1e97", "T\u0308"],
  ["ᾶ と Α + 結合ギリシャ語の曲アクセント", "\u1fb6", "\u0391\u0342"],
  ["İ + 結合濁点 と i + 結合濁点 + 結合ドット", "\u0130\u3099", "i\u3099\u0307"],
];

// 3 文字（U+200D・U+FE0E・U+FE0F）を除くと、前後や中の空白が残る（または増える）組
export const SPACE_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ["AI と、末尾に空白と U+200D を足したもの", "AI", "AI \u200d"],
  ["AI と、先頭に U+200D と空白を足したもの", "AI", "\u200d AI"],
  ["機械 学習 と、間に U+200D を挟んで空白が 2 つ並ぶもの", "機械 学習", "機械 \u200d 学習"],
  ["機械 学習 と、間に U+FE0F を挟んで空白が 2 つ並ぶもの", "機械 学習", "機械 \ufe0f 学習"],
];
