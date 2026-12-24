// 見えない書式文字（Unicode の Default_Ignorable_Code_Point。ゼロ幅スペース U+200B・双方向制御・WORD JOINER U+2060 など・
// ソフトハイフン U+00AD・ハングルの埋め字・異体字セレクタ・タグ文字 U+E0000 台）。\s にも NFKC にも消えないので、
// 見た目が同じ名前が並ぶのを避けるため拒否する（L-816・L-112。文字を列挙すると解釈の差の数だけ漏れる: L-032）。
// BOM U+FEFF は、呼び出し側が先に空白のまとめ（\s）で半角スペースにするので、ここには届かない。
// 行内注釈の制御 U+FFF9〜U+FFFB は、Default_Ignorable_Code_Point に含まれない（書式文字 Cf）が、同じく見えないので足す
const INVISIBLE_FORMAT = /[\p{Default_Ignorable_Code_Point}\u{FFF9}-\u{FFFB}]/u;

// 絵文字に要るので許可する見えない書式文字: ゼロ幅結合子 U+200D（連結）、異体字セレクタ U+FE0E・U+FE0F（表示の切り替え）。
// 重複を判定する鍵（domain/nodes/nodeTag.ts の nodeTagKey、domain/mapLibrary/mapLibraryMetaModel.ts の mapFolderNameKey）は
// この 3 文字を除いて比べるので、許す文字を変えるときは両方の鍵も見直す
function isAllowedInvisibleCodePoint(codePoint: number): boolean {
  return codePoint === 0x200d || codePoint === 0xfe0e || codePoint === 0xfe0f;
}

// 制御文字: U+0000〜U+0008・U+000E〜U+001F・U+007F〜U+009F（U+0085 を含む）。
// 正規表現に書くと no-control-regex に当たるので、コード単位で判定する
function isControlCodeUnit(code: number): boolean {
  return code <= 0x08 || (code >= 0x0e && code <= 0x1f) || (code >= 0x7f && code <= 0x9f);
}

// 名前に使えない文字を含むか。対象はタグ名（同じ規則を使う担当者名・カスタム属性の名前と選択肢も）・出典のタイトルとページ・フォルダー名。
// 前提: 呼び出し側が、連続する空白（\s）を先に半角スペースにまとめておく。タブ・改行などの U+0009〜U+000D はそこで消えるので、
// ここでは拒否しない。
// 制御文字はコード単位、見えない書式文字はコードポイント単位（サロゲートペアの U+E0000 台を含む）で判定する。
// 対になっていないサロゲートは特別に扱わない
export function hasForbiddenNameCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (isControlCodeUnit(value.charCodeAt(index))) return true;
  }
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (INVISIBLE_FORMAT.test(character) && !isAllowedInvisibleCodePoint(codePoint)) return true;
  }
  return false;
}
