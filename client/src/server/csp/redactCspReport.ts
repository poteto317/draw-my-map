// CSP 違反の報告（application/csp-report）を、ログに出してよい項目だけに直す。
// 共有トークンを含む URL が届くので、許可した値だけを組み立て、受け取った文字列は転記しない（L-1233）。

export type RedactedCspReport = {
  directive: string;
  document: string;
  blocked: string;
  source?: string;
  line?: number;
  disposition?: "report" | "enforce";
};

const MAX_VALUE_LENGTH = 200;

const DIRECTIVES: ReadonlySet<string> = new Set([
  "default-src",
  "script-src",
  "script-src-elem",
  "script-src-attr",
  "style-src",
  "style-src-elem",
  "style-src-attr",
  "img-src",
  "font-src",
  "connect-src",
  "worker-src",
  "child-src",
  "frame-src",
  "media-src",
  "manifest-src",
  "object-src",
  "base-uri",
  "form-action",
  "frame-ancestors",
  "report-uri",
  "require-trusted-types-for",
  "trusted-types",
]);

const BLOCKED_KEYWORDS: ReadonlySet<string> = new Set([
  "inline",
  "eval",
  "wasm-eval",
  "data",
  "blob",
]);
const BLOCKED_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:", "ws:", "wss:"]);
const PAGE_PATHS: ReadonlySet<string> = new Set(["/", "/help", "/auth/error"]);
const STATIC_PATH_PREFIX = "/_next/static/";
// エンコードされた / \ % は、復号すると別のパス（共有トークンを含むページなど）になり得る
const ENCODED_SEPARATOR = /%(2f|5c|25)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isHttp(url: URL): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}

function redactDirective(effective: unknown, violated: unknown): string {
  const name =
    typeof effective === "string" && effective !== ""
      ? effective
      : typeof violated === "string"
        ? violated.trim().split(/\s+/)[0]
        : "";
  return DIRECTIVES.has(name) ? name : "other";
}

/** パスのひな形。クエリとフラグメントは捨てる */
function redactDocument(url: URL | null): string {
  if (url === null || !isHttp(url)) return "other";
  if (PAGE_PATHS.has(url.pathname)) return url.pathname;
  const tokenPage = /^\/(share|collab)\/[^/]+$/.exec(url.pathname);
  return tokenPage ? `/${tokenPage[1]}/[token]` : "other";
}

function redactBlocked(value: unknown): string {
  if (typeof value === "string" && BLOCKED_KEYWORDS.has(value)) return value;
  const url = parseUrl(value);
  if (url === null || !BLOCKED_PROTOCOLS.has(url.protocol)) return "other";
  return url.origin.slice(0, MAX_VALUE_LENGTH);
}

/** 画面と同じ origin のビルド成果物のときだけパスを返す */
function redactSource(value: unknown, documentUrl: URL | null): string | undefined {
  const url = parseUrl(value);
  if (url === null || documentUrl === null) return undefined;
  if (!isHttp(url) || url.origin !== documentUrl.origin) return undefined;
  if (!url.pathname.startsWith(STATIC_PATH_PREFIX)) return undefined;
  if (ENCODED_SEPARATOR.test(url.pathname)) return undefined;
  return url.pathname.slice(0, MAX_VALUE_LENGTH);
}

/** 形が違う（csp-report がオブジェクトでない）ときは null */
export function redactCspReport(value: unknown): RedactedCspReport | null {
  if (!isRecord(value)) return null;
  const report = value["csp-report"];
  if (!isRecord(report)) return null;

  const documentUrl = parseUrl(report["document-uri"]);
  const redacted: RedactedCspReport = {
    directive: redactDirective(report["effective-directive"], report["violated-directive"]),
    document: redactDocument(documentUrl),
    blocked: redactBlocked(report["blocked-uri"]),
  };

  const source = redactSource(report["source-file"], documentUrl);
  if (source !== undefined) redacted.source = source;

  const line = report["line-number"];
  if (typeof line === "number" && Number.isSafeInteger(line) && line >= 0) redacted.line = line;

  const disposition = report.disposition;
  if (disposition === "report" || disposition === "enforce") redacted.disposition = disposition;

  return redacted;
}
