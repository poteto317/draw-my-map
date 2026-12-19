export type ShareResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: string; omittedNodeCount?: number };

export type DeleteShareValue = void | { omittedNodeCount?: number };

export function omissionMessage(count?: number, failed = false): string {
  if (!count || !Number.isSafeInteger(count) || count <= 0) return "";
  return failed
    ? `不正なノード${count}件を除くと復旧できるノードがありません。現在の文書を維持しました。`
    : `不正なノード${count}件を除外しました。`;
}
