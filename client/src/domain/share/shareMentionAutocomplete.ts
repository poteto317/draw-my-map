/**
 * textarea 内の `@` メンション入力を解釈する純関数。
 * カーソル直前の `@` からクエリを取り、候補の絞り込みと挿入位置を返す。
 */

export type ShareMentionQueryAtCursor = {
  readonly start: number;
  readonly query: string;
};

/** カーソル位置の直前にある `@クエリ` を探す。スペースや改行で区切られた断片のみ。 */
export function findMentionQueryAtCursor(
  text: string,
  cursor: number,
): ShareMentionQueryAtCursor | null {
  if (cursor < 1 || cursor > text.length) return null;
  const before = text.slice(0, cursor);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0) {
    const prev = before[at - 1];
    // 直前が単語の一部ならメンション開始とみなさない（例: email@x）
    if (prev !== undefined && !/\s/.test(prev)) return null;
  }
  const query = before.slice(at + 1);
  if (/[\s\n]/.test(query)) return null;
  return { start: at, query };
}

/** 表示名の前方一致（大小区別あり）。重複名はそのまま残す。 */
export function filterMentionCandidates(
  displayNames: readonly string[],
  query: string,
): string[] {
  if (query.length === 0) return [...displayNames];
  return displayNames.filter((name) => name.startsWith(query));
}

/** `@クエリ` を `@表示名 ` に置き換え、カーソルを挿入後へ進める。 */
export function insertMentionAtQuery(
  text: string,
  query: ShareMentionQueryAtCursor,
  cursor: number,
  displayName: string,
): { text: string; cursor: number } {
  const insertion = `@${displayName} `;
  const next = `${text.slice(0, query.start)}${insertion}${text.slice(cursor)}`;
  return { text: next, cursor: query.start + insertion.length };
}
