// Content-Security-Policy-Report-Only の組み立て（src/proxy.ts から使う）。
// 強制の CSP（frame-ancestors）は securityHeaders.ts にあり、ここでは扱わない。

/** 違反の報告の受信先（app/api/csp-report/route.ts） */
export const CSP_REPORT_PATH = "/api/csp-report";

export type ContentSecurityPolicyOptions = {
  /** env の CF_COLLAB_WS_ORIGIN の生の値（共同編集の WebSocket の接続先） */
  wsOrigin: string | undefined;
  /** 開発時は React の開発用機能が eval を使う */
  isDev: boolean;
};

const WEB_SOCKET_SCHEMES: ReadonlyMap<string, "ws" | "wss"> = new Map([
  ["ws:", "ws"],
  ["http:", "ws"],
  ["wss:", "wss"],
  ["https:", "wss"],
]);

// URL は host に ; , ' * などを残す。CSP の host-source の文法（英数字と - のラベル）だけを通す。
// IPv6 リテラルは host-source で表せず、ブラウザに無視されるので通さない
const SAFE_HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.?(?::[0-9]+)?$/;

/** 解釈し直した scheme://host[:port] だけを返す。使えない値は null（生の値へ戻さない） */
function toWebSocketOrigin(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const scheme = WEB_SOCKET_SCHEMES.get(url.protocol);
  if (scheme === undefined || !SAFE_HOST.test(url.host)) return null;
  return `${scheme}://${url.host}`;
}

export function buildContentSecurityPolicy({
  wsOrigin,
  isDev,
}: ContentSecurityPolicyOptions): string {
  const webSocketOrigin = toWebSocketOrigin(wsOrigin);
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${webSocketOrigin === null ? "" : ` ${webSocketOrigin}`}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join("; ");
}
