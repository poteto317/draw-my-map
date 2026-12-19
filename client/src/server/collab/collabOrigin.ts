/** 設定と管理 API の両方で同じ送信先制限を適用する。 */
export function parseCollabOrigin(
  raw: string | undefined,
  nodeEnv: string | undefined,
): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.username || url.password) return null;
    if (url.protocol === "https:" || url.protocol === "wss:") return url;
    if (url.protocol !== "http:" && url.protocol !== "ws:") return null;
    return nodeEnv === "development" || nodeEnv === "test" || url.hostname === "localhost"
      ? url
      : null;
  } catch {
    return null;
  }
}
