/** サービス秘密を送るコールバックは全環境で HTTPS に限定する。 */
export function resolveCallbackUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}
