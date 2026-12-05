# セキュリティヘッダーを付ける（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/99?project=5
- 種別: セキュリティ修正（重要度 中）

## 背景

`client/next.config.ts` の `headers()` は、`/collab/:token*` に `Referrer-Policy: no-referrer` を付けているだけである。CSP（`frame-ancestors` を含む）、`X-Frame-Options`、`X-Content-Type-Options`、`Permissions-Policy`、`Strict-Transport-Security` はどこでも設定していない。`poweredByHeader` も既定のままで、`X-Powered-By: Next.js` が出る。middleware（proxy）は無い。

このため次の問題がある。

- ログイン中の所有者の画面を別サイトの iframe に埋め込み、共有の解除・リンクの失効・共同編集の終了などをクリックさせるクリックジャッキングができる。
- 応答の MIME の推測（sniffing）を止めていない。
- 音声入力（`useVoiceInput`）でマイクを使うが、Permissions-Policy で自分のオリジンに絞っていない。

## 要件

1. すべての経路（`/:path*`。ページと API の両方）の応答に、次のヘッダーを付ける。
   - `X-Frame-Options: DENY`
   - `Content-Security-Policy: frame-ancestors 'none'`
   - `X-Content-Type-Options: nosniff`
   - `Permissions-Policy: microphone=(self), camera=(), geolocation=()`
   - `Strict-Transport-Security: max-age=63072000`
2. `/collab/:token*` と `/share/:token*` のページは、応答ヘッダーでも `Referrer-Policy: no-referrer` にする（平文のトークンを Referer に載せない。metadata の `referrer` と揃える。L-1233）。
   - 全経路の規則には `Referrer-Policy` を入れない。Next 16 では、next.config の `headers()` が付けたヘッダーは、route handler が付けた同名のヘッダーより優先される（`next/dist/server/send-response.js` は、出力にまだ無いときだけ handler のヘッダーを足す）。全経路に `Referrer-Policy` を入れると、共有 API（`/api/share/view/[token]/**` など）の handler が付けている `no-referrer`（`src/server/share/shareResponses.ts` の `withViewResponseHeaders`）を黙って上書きしてしまう。
3. `poweredByHeader: false` にして、`X-Powered-By` を出さない。
4. 既存の `reactCompiler: true` と、`/collab` の `Referrer-Policy` のテストは壊さない。

## 方針

- ヘッダーの一覧は `client/src/config/securityHeaders.ts`（新規）に純粋なデータと関数として置く。`next.config.ts` はそれを `headers()` で返すだけにする。テストから直接読めるようにするため。
  - `export const SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }>` — 要件 1 の 5 つ。
  - `export const TOKEN_PAGE_SOURCES = ["/collab/:token*", "/share/:token*"] as const`
  - `export function buildHeaderRules(): Array<{ source: string; headers: Array<{ key: string; value: string }> }>` — 先頭に `{ source: "/:path*", headers: SECURITY_HEADERS.map((header) => ({ ...header })) }`（readonly の配列は Next の `Header` 型の変更できる配列に代入できず、呼び出し側の変更で定数が書き換わらないよう、要素ごとにコピーして渡す）、その後にトークン画面ごとの `{ source, headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }` を並べる。
- Next.js は、同じパスに複数の規則が当たり同じキーを持つとき、**後の規則の値で上書きする**。全経路の規則には `Referrer-Policy` を入れないので、トークン画面の規則と同じキーがぶつかることは無い。順序は全経路を先、トークン画面を後に置く（将来キーが重なったときにトークン画面の値が勝つように）。
- `next.config.ts` が `client/src/config/` を相対パスで import することは、既存の構成（`next.config.ts` は `client/` 直下）で問題ない。Next の設定ファイルは TypeScript として読み込まれる。

## 決めたこと

- **全経路の `Referrer-Policy` は付けない。** カードの改善案は `strict-origin-when-cross-origin` を付けるとしているが、これは現在の主要ブラウザの既定と同じで、付けても挙動は変わらない。一方で、要件 2 の理由で API の `no-referrer` を上書きする害がある。トークンを含むページ（`/collab`・`/share`）だけに `no-referrer` を付ける。
- next.config の `headers()` は route handler の同名ヘッダーより優先されるため、今後 handler 側で要件 1 の 5 つのヘッダーを付けても効かない。このことを `securityHeaders.ts` のコメントに残す。
- **CSP は `frame-ancestors 'none'` だけを強制する。** スクリプトやスタイルを制限する完全な CSP（nonce 方式）は、Next.js のインラインスクリプト、Pixi の WebGL・Worker、AI イラストの data URL などへの影響を洗い出す必要があり、1 つの計画に収まらない。別カード #119 で扱う。`Content-Security-Policy-Report-Only` も、報告先が無いと利用者のコンソールに出るだけなので今回は入れない。
- **HSTS は常に送り、`includeSubDomains` と `preload` は付けない。** ブラウザは HTTP の応答の HSTS を無視するので、ローカル開発（`http://localhost`）に影響しない。配信先のドメインの他のサブドメインに影響しないよう、`includeSubDomains` は付けない。
- **`X-Frame-Options: DENY` と `frame-ancestors 'none'` を両方付ける。** 古いブラウザは `frame-ancestors` を解釈しないため。アプリ自身のページを iframe に埋め込む画面は無い。`src` で iframe を作るのは印刷用の `client/src/services/printExport/printMapSvg.ts`（`createPrintFrame()`）だけで、これは `about:blank` を読み込むだけなので応答ヘッダーを持たず、埋め込まれる側の応答に付く `X-Frame-Options`・`frame-ancestors` の影響を受けない。
- **Permissions-Policy は、使う機能（マイク）だけを `self` に許し、使わないカメラと位置情報を止める。** それ以外の機能は今回は列挙しない。
- 配信先（Vercel など）が自動で付けるヘッダーは確認できないため、アプリ側で必要なものをすべて付ける。

## テスト

- `client/src/config/__tests__/securityHeaders.test.ts`（新規）
  - `buildHeaderRules()` の先頭が `/:path*` で、要件 1 の 5 つのヘッダーをちょうど含み、`Referrer-Policy` を含まない（handler の `no-referrer` を上書きしないため）。
  - `/collab/:token*` と `/share/:token*` の規則があり、`Referrer-Policy: no-referrer` を持つ。
  - どの値にも空文字が無い。
  - 呼ぶたびに新しい配列を返し、返り値を変更しても `SECURITY_HEADERS` が書き換わらない。
  - `TOKEN_PAGE_SOURCES` が collab と share の 2 つである（一覧の変更を検知する）。
  - Next がサーバーで headers の source を照合するときと同じ `getPathMatch`（`strict`・`removeUnnamedParams`・`modifyRouteRegex`）で、`/:path*` が `/`・`/favicon.ico`・`/_next/static/...`・`/api/share/view/...` に当たり、`/collab/:token*`・`/share/:token*` がそれぞれの画面に当たり、`/api/share/view/...` に当たらないことを確かめる。
- `client/src/app/__tests__/nextConfig.test.ts`（新規）
  - `nextConfig.poweredByHeader` が `false`。
  - `nextConfig.reactCompiler` が `true`（既存の設定を落としていない）。
  - `nextConfig.headers` が関数であることを確かめてから（既存の `page.metadata.test.ts` と同じく `headersFn!()` で）呼び、結果を `toEqual(buildHeaderRules())` で中身として比べる。
- 既存の `client/src/app/collab/[token]/__tests__/page.metadata.test.ts` がそのまま通る。
- `client` で `npm run verify` が通る。

## 変更するファイル

- `client/src/config/securityHeaders.ts`（新規）、`client/src/config/__tests__/securityHeaders.test.ts`（新規）
- `client/next.config.ts`
- `client/src/app/__tests__/nextConfig.test.ts`（新規）
- `SECURITY.md`（既存の英語の書き方に合わせ、応答ヘッダーの方針を 1 節追記）
- `ROADMAP.md`

## 対象外

- スクリプト・スタイルを制限する完全な CSP。カード #119（https://scrum-board-ajs5phscdq-an.a.run.app/items/119?project=5）で起票済み。URL を PR 本文に、カード番号を ROADMAP に記す（ROADMAP の既存の書き方に合わせる）。別カードで洗い出す影響範囲: Next のインラインスクリプト、Pixi の WebGL・Worker、イラストの `data:` 画像、`NodeNoteMarkdown` の外部画像、`connect-src` に入る collab-worker の WebSocket の接続先、AI・STT の API 呼び出し先、印刷用 iframe（`printMapSvg.ts`。`about:blank` の iframe は親文書の CSP を継承するため、iframe 内で読む印刷画像の `blob:` URL が `img-src` で阻まれないか）。
- 配信先の設定でのヘッダー付与
