# CSP（Report-Only）と違反の受信（かんばん #119）

[設計概要と依存関係に戻る](overview.md)

強制する CSP は `frame-ancestors 'none'` だけです（`config/securityHeaders.ts`。`next.config.ts` の `headers()`）。script・style・接続先などの制限は `Content-Security-Policy-Report-Only` で、違反を報告するだけで何も止めません。

- **組み立て**（`config/contentSecurityPolicy.ts`）: `buildContentSecurityPolicy({ wsOrigin, isDev })`。`connect-src` には `CF_COLLAB_WS_ORIGIN` を解釈し直した `ws(s)://host[:port]` だけを足し、使えない値は足しません。開発時だけ `'unsafe-eval'` を足します。
- **付与**（`src/proxy.ts`）: `headers()` はビルド時に固定されるため、Proxy がリクエストのたびに env を読んで付けます。`/api`・`/_next/static`・`/_next/image`・`/favicon.ico` は対象外です。nonce は使いません（静的ページをすべて動的にする必要があるため）。そのため `script-src` は `'unsafe-inline'` を含み、インラインスクリプトの注入は検出しません。
- **受信**（`app/api/csp-report/route.ts` → `server/csp/handleCspReport.ts`）: レート制限と本文の上限を掛け、`server/csp/redactCspReport.ts` で伏せ字にした項目だけをログに出します（api.md の 24 章）。`TRUSTED_IP_HEADER` が未設定なら全員が IP ごとの 1 分 60 回の枠を共有するので、報告をもとに強制を判断する前に本番の設定を確かめます。
