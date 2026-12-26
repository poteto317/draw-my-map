// パーセントエンコードを戻した形。不正なパーセントエンコードで decodeURI が例外を投げるときは null
function decodeUrlSafely(url: string): string | null {
  try {
    return decodeURI(url);
  } catch {
    return null;
  }
}

// URL の検索で照合する文字列（元の形と、違えば decodeURI で戻した形）。正規化は呼び出し側でする
// （normalizeNodeSearchText は nodeLabelSearch.ts にあり、ここで使うと循環 import になる）
export function searchableUrls(url: string): readonly string[] {
  const decoded = decodeUrlSafely(url);
  return decoded === null || decoded === url ? [url] : [url, decoded];
}
