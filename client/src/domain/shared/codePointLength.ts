// 文字数をコードポイントの数で数える（サロゲートペアの絵文字を 1 文字とする）
export function codePointLength(text: string): number {
  return Array.from(text).length;
}
