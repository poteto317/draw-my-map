/**
 * スレッド内コメント著者の userId を出現順で重複なく集める。
 * excludeUserId（通常は actor）は除外する。ストア I/O は呼び出し側の責務。
 */
export function distinctCommentAuthorIds(
  comments: readonly { readonly authorUserId: string }[],
  excludeUserId: string,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const comment of comments) {
    if (comment.authorUserId === excludeUserId) continue;
    if (seen.has(comment.authorUserId)) continue;
    seen.add(comment.authorUserId);
    out.push(comment.authorUserId);
  }
  return out;
}
