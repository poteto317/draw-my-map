// 応答に付けるセキュリティヘッダー（next.config の headers() から使う）。
// 注意: Next の headers() が付けたヘッダーは route handler が付けた同名ヘッダーより優先される。
// 全経路の規則に Referrer-Policy を入れると、共有 API の handler の no-referrer を上書きするため入れない。
// また handler 側でここにあるヘッダーを付けても効かない。

export type HeaderEntry = { key: string; value: string };
export type HeaderRule = { source: string; headers: HeaderEntry[] };

export const SECURITY_HEADERS: ReadonlyArray<HeaderEntry> = [
  // 古いブラウザは frame-ancestors を解釈しないため、X-Frame-Options と併記する
  { key: "X-Frame-Options", value: "DENY" },
  // 強制する CSP は frame-ancestors だけ。script/style などを制限する CSP は src/proxy.ts が Report-Only で付ける（強制はしていない）
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // マイクは音声入力だけで使う
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
  // 配信先の他のサブドメインに影響させないため includeSubDomains と preload は付けない
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

/** 平文トークンを URL に含むページ（L-1233: metadata と応答ヘッダーの両方で no-referrer） */
export const TOKEN_PAGE_SOURCES = ["/collab/:token*", "/share/:token*"] as const;

export function buildHeaderRules(): HeaderRule[] {
  return [
    { source: "/:path*", headers: SECURITY_HEADERS.map((header) => ({ ...header })) },
    ...TOKEN_PAGE_SOURCES.map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    })),
  ];
}
