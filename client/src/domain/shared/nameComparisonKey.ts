// 連続する空白（タブ・改行・全角の空白 U+3000・NBSP・BOM を含む \s）
const WHITESPACE_RUN = /\s+/g;

// 名前の空白をまとめる規則。保存する名前と比較の鍵で同じ規則を使う
export function collapseWhitespace(value: string): string {
  return value.replace(WHITESPACE_RUN, " ");
}

// ZWJ U+200D・異体字セレクタ U+FE0E・U+FE0F。名前には残すが、同じ名前かどうかの比較では無視する
const IGNORED_IN_KEY = /[\u200d\ufe0e\ufe0f]/gu;

// 同じ名前（タグ・属性名・出典のタイトル・フォルダー名）とみなすための鍵
// （U+200D・U+FE0E・U+FE0F を除く → NFKC → 空白のまとめと trim → 小文字化 → NFKC）。
// NFKC と小文字化はノード検索（domain/search/nodeLabelSearch.ts の normalizeNodeSearchText）と同じ規則だが、
// domain/search が domain/nodes に依存し、domain/nodes がこの鍵を使うため、ここに同じ規則を持つ。
// - 3 文字を除く: 絵文字のために名前へ許可しているが、見た目に現れず NFKC でも消えないので、鍵から除かないと
//   見た目が同じ名前（AI と A + U+200D + I など）が別の名前になる。除いた文字列に NFKC をかけるのが素直なので NFKC の前に
//   除く（最後にもう一度 NFKC をかけるので、除く位置を NFKC の後にしても鍵は変わらない）。
//   絵文字の ❤ と ❤️ も同じ名前になる（保存する名前は変えず、最初の表記を残す）。
// - 空白のまとめと trim: normalizeSingleLineName と同じ規則（collapseWhitespace）。名前の検査では 3 文字を除く前にまとめるので、
//   除いた後に前後や連続の空白が残る（AI と "AI " + U+200D など）。鍵でも同じ規則をかけて、見た目が同じ名前を同じ鍵にし、
//   3 文字と空白だけの名前は鍵を空にする（normalizeSingleLineName が invalid にする）。NFKC の後にかけるのは、NFKC が空白
//   （と結合記号）に展開する文字（U+FFE3 など）があり、NFKC の前では展開後の空白が 2 つ並んだり先頭に残ったりするため。
// - 最後の NFKC: toLowerCase の結果が NFKC の正規形とは限らないため（Ϊ + 結合アキュートの小文字化は合成済みの ΐ に
//   ならないなど）。かけないと nameComparisonKey(nameComparisonKey(x)) !== nameComparisonKey(x) になり、大文字小文字だけが
//   違う同じ名前が別の鍵になる。
export function nameComparisonKey(name: string): string {
  return collapseWhitespace(name.replace(IGNORED_IN_KEY, "").normalize("NFKC")).trim().toLowerCase().normalize("NFKC");
}
