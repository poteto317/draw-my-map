# CSP を Report-Only で導入する（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/119?project=5
- 作成日: 2026-12-12
- 種別: セキュリティ改善（#99 の続き）

## 背景と現状

アプリが送る CSP は `Content-Security-Policy: frame-ancestors 'none'` だけである（`client/src/config/securityHeaders.ts:14-15`、`client/next.config.ts` の `headers()`）。script・style・接続先などは制限していない。カードの完了条件は、これらを制限する CSP を nonce か Report-Only で導入し、主要な画面の動作を確認することである。

### 影響範囲の調査結果

| 対象 | 事実 | CSP への影響 |
| --- | --- | --- |
| Next のインラインスクリプト | 本番ビルドの静的 HTML（`/`、`/help` など）にインライン `<script>` が 3 個ある。`/`・`/help`・`/auth/error` は `prerender-manifest.json` に載る静的ページ | nonce にはすべてのページの動的レンダリングが必要（`next/dist/docs/01-app/02-guides/content-security-policy.md`） |
| style | 本番の HTML に `<style>` と `style` 属性がある（`_not-found` など）。印刷は `<style>` を動的に作り、本文に用紙サイズを埋め込む（`services/printExport/mapPrintDocument.ts:12-17`） | 内容が固定でないのでハッシュにできない。`style-src` に `'unsafe-inline'` が要る |
| Pixi と eval | Pixi 8 はレンダラーの初期化で `new Function` が使えるかを調べ、使えなければ例外を投げる。`pixi.js/unsafe-eval` を読み込むと、この検査と eval を使う生成処理がポリフィルに置き換わる。現状は読み込んでいない（`components/map/pixi/preloadPixi.ts:7`） | 読み込まないと、`'unsafe-eval'` の無い CSP を強制したときにキャンバスが出ない |
| Web Worker | アプリは Worker を作らない。Pixi は `blob:` の Worker を持つが `Assets` 経由で使うもので、アプリは `Assets` を使わない | `worker-src 'self'` とする（違反が出れば見直す） |
| 画像 | イラストは `data:image/jpeg`（`components/layout/IllustrationImage.tsx`、`components/map/pixi/illustrationTextureLoader.ts:8`）。画像書き出し（`services/imageExport/loadMapSvgImage.ts:7`）と印刷（`printMapSvg.ts:164`）は `blob:` | `img-src 'self' data: blob:` |
| メモの外部画像 | `NodeNoteMarkdown` は画像を読み込まず、リンクにする（`MarkdownImage`） | `img-src` に外部オリジンは要らない（カードの想定と異なる） |
| 印刷用 iframe | `about:blank`（`printMapSvg.ts:49`）。親の CSP を継承する | `<style>` と `blob:` 画像は上の 2 行で足りる。実機で確認する |
| 共同編集の WebSocket | ブラウザが `new WebSocket(url)` する（`services/collab/browserCollabWsTransport.ts:10`）。origin は実行時の env `CF_COLLAB_WS_ORIGIN`（`server/collab/collabConfig.ts:38-46`） | `connect-src` に実行時の値を入れる |
| AI・STT・翻訳・画像生成 | 外部 API を呼ぶのはサーバーだけ。ブラウザは同一オリジンの `/api/*` を呼ぶ。Web Speech API はブラウザ内部の通信で CSP の対象外 | 外部オリジンは要らない |
| D1・R2・Resend | サーバーだけが呼ぶ。署名付き URL は使わない | 要らない |
| フォント | `next/font/google` はビルド時に取得して自オリジンから配る（`app/layout.tsx:2`） | `font-src 'self'` |
| 認証 | `next-auth/react` の `signIn("google")`。fetch で URL を受けて遷移する。Auth.js 組み込みのページはフォーム送信から Google へ移る | `form-action` に `https://accounts.google.com` を足す |
| その他 | Service Worker、解析、第三者スクリプトは無い | 許可を足さない |

### ビルドと配信

`next.config.ts` の `headers()` はビルド時に評価され、結果がルートの一覧に固定される。`CF_COLLAB_WS_ORIGIN` は実行時の env なので、ここで組み立てると、ビルド環境に値が無い場合や実行環境と違う場合に `connect-src` がずれる。リポジトリには配信先の設定が無く（CI は `npm run verify` だけ）、ビルドと実行で env が同じとは仮定できない。Next 16 の Proxy（旧 middleware）は Node.js ランタイムで動き、リクエストのたびに env を読める。

## 決めたこと

1. **第 1 段階は `Content-Security-Policy-Report-Only` と受信先だけにする。** 既存の強制ヘッダー `frame-ancestors 'none'` と `X-Frame-Options` は変えない。このカードでは強制へ切り替えない。
2. **nonce は使わない。** 静的ページをすべて動的にする必要があり、表示速度と CDN のキャッシュに影響する。Report-Only では `script-src` に `'unsafe-inline'` を入れる。入れないと Next のインラインスクリプトだけで毎回報告が出て、他の違反が埋もれる。このためこの段階のポリシーは、インラインスクリプトの注入を検出しない。nonce か SRI で `'unsafe-inline'` を外すかは、強制へ切り替えるカードで決める。
3. **Report-Only ヘッダーは `client/src/proxy.ts`（新規）で付ける。** 実行時の env を使うためである。組み立ては純粋な関数 `client/src/config/contentSecurityPolicy.ts`（新規）に置く。nonce を使わないので、リクエストヘッダーは書き換えない。
4. **本番のポリシーに `'unsafe-eval'` を入れず、`pixi.js/unsafe-eval` を読み込む。** 強制のときに `'unsafe-eval'` を許さずに済むようにする。
5. **報告は `report-uri` だけで受ける。** `report-to` を併記すると、対応ブラウザは `report-uri` を無視する。`report-to` は `Reporting-Endpoints` と HTTPS が要り、送信も遅延するので、ローカルで確かめにくい。`report-uri` は非推奨だが主要ブラウザが対応する。受信側は `application/csp-report` だけを受け付ける。`application/reports+json` への対応は `report-to` へ移すときに足す。
6. **報告はサーバーのログ（`console.warn` の 1 行）にだけ残す。** 保存先や外部サービスは足さない。記録するのは許可した項目だけで、受け取った内容は転記しない。
7. **開発時（`NODE_ENV=development`）も同じヘッダーを付け、`script-src` に `'unsafe-eval'` を足す。** React の開発用機能が eval を使う。HMR の WebSocket は同一オリジンなので `'self'` で足りる（違反が出れば開発時だけ `ws:` を足す）。
8. 却下した案:
   - `next.config.ts` の `headers()` に足す: 上の「ビルドと配信」の理由。
   - 全ページ nonce: 決めたこと 2 の理由。
   - `connect-src` に `wss:` を丸ごと許可する: 任意の接続先へ送れてしまう。

## 要件

1. **ポリシーの組み立て**: `buildContentSecurityPolicy({ wsOrigin, isDev })` は次を返す。
   - `default-src 'self'`
   - `script-src 'self' 'unsafe-inline'`（開発時だけ `'unsafe-eval'` を足す）
   - `style-src 'self' 'unsafe-inline'`
   - `img-src 'self' data: blob:`
   - `font-src 'self'`
   - `connect-src 'self'` と、要件 2 の WebSocket の origin
   - `worker-src 'self'`
   - `object-src 'none'`
   - `base-uri 'self'`
   - `form-action 'self' https://accounts.google.com`
   - `report-uri /api/csp-report`
   - `frame-ancestors` と `upgrade-insecure-requests` は入れない（Report-Only では無視され、コンソールに警告が出る）。
2. **WebSocket の origin**: env の値は前後の空白を除き、URL として解釈できて、scheme が `ws:`・`wss:`・`http:`・`https:` のときだけ使う。`http` は `ws`、`https` は `wss` に直し、`scheme://host[:port]` の形にする。未設定・不正な値は何も足さない（`collabConfig` のように生の文字列へ戻さない。ヘッダーへ `;` などが混ざるのを防ぐ）。host は CSP の host-source の文法（英数字と `-` のラベル）だけを通し、IPv6 リテラル・`_`・空のラベルは足さない。
3. **Proxy**: 応答に `Content-Security-Policy-Report-Only` を 1 つ付ける。matcher は `api`・`_next/static`・`_next/image`・`favicon.ico` を除く（区切り単位の一致。`/apifoo` や `/favicon.icox` には付く）。`/api` を除くのは、Proxy が API のリクエスト本文の扱いに影響しないようにするためである。
4. **Pixi**: `preloadPixi()` が `pixi.js` と `pixi.js/unsafe-eval` の両方の読み込みを待つ。どちらも動的 import にして初期 JS を増やさない。失敗時に Promise を捨てて再試行できる現行の動きは保つ。`pixi.js/unsafe-eval` は型定義を解決できず `await import` が型検査で失敗する（TS7016）ので、`declare module "pixi.js/unsafe-eval";` を書いた `client/src/types/pixi-unsafe-eval.d.ts` を追加する（`tsconfig.json` の `include` の `**/*.ts` に含まれる）。
5. **受信 API**: `POST /api/csp-report`（`app/api/csp-report/route.ts`、処理は `server/csp/handleCspReport.ts`）。認証は無い。次の順で処理する。
   - レート制限: 既存の `createShareRateLimiter` と `clientIpFromRequest`（`TRUSTED_IP_HEADER`）を使う。IP は `clientIpFromRequest(request, readTrustedClientIpConfig(process.env))` で取る。リミッタは IP ごと（1 分 60 回）と全体（1 分 300 回。IP を変えた大量送信でログがあふれないように）の 2 つを、モジュールで 1 回だけ作る。全体の枠は、IP ごとの判定を通ったリクエストだけが消費する。超過は 429。
   - `Content-Type`（パラメータを除き、小文字で比較）が `application/csp-report` でなければ 415（`application/reports+json` も 415）。
   - 本文は 16 KiB まで。`Content-Length` の申告と実際の読み取りの両方で打ち切り、超過は 413（`readShareBytesWithinLimit`）。
   - JSON として読めない、または形が違う場合は 400。
   - 成功は 204。応答の本文は返さない。
6. **伏せ字（必須）**: ログに出すのは次の項目だけにする。
   - `directive`: `effective-directive` を使い、無ければ `violated-directive` の最初の語を使う。次の許可リストに一致するときだけ出し、それ以外は `other`: `default-src`、`script-src`、`script-src-elem`、`script-src-attr`、`style-src`、`style-src-elem`、`style-src-attr`、`img-src`、`font-src`、`connect-src`、`worker-src`、`child-src`、`frame-src`、`media-src`、`manifest-src`、`object-src`、`base-uri`、`form-action`、`frame-ancestors`、`report-uri`、`require-trusted-types-for`、`trusted-types`。
   - `document`: パスのひな形。`/`、`/help`、`/auth/error`、`/share/[token]`、`/collab/[token]` のどれか。それ以外は `other`。クエリとフラグメントは捨てる。
   - `blocked`: `inline`・`eval`・`wasm-eval`・`data`・`blob` のキーワードか、`http`・`https`・`ws`・`wss` の URL の origin だけ（200 文字まで）。パス・クエリ・資格情報は捨てる。それ以外は `other`。
   - `source`: `source-file` の origin が同じ報告の `document-uri` の origin と一致し、かつパスが `/_next/static/` で始まるときだけ、パスを出す。それ以外（URL として解釈できない場合を含む）は出さない。クエリとフラグメントは出さない。同一オリジンの判定にリクエストのヘッダーと env は使わない。パスが `%2F`・`%5C`・`%25`（大文字・小文字を問わない）を含む場合は出さない。パスは 200 文字まで。`line` は 0 以上の安全な整数（`Number.isSafeInteger`）のときだけ。
   - `disposition`: `report` か `enforce` のときだけ。
   - 生の本文、`referrer`、`script-sample`、`original-policy`、クライアント IP、解析の例外の文言は、どの経路（成功・拒否・解析の失敗）でも出さない。
   - 値の長さに上限を付け、改行が 1 行のログを崩さないようにする（`JSON.stringify` で出す）。
7. **文書**: 次を更新する。
   - `securityHeaders.ts` の「完全な CSP はカード #119」のコメント。
   - `SECURITY.md` の Response headers 節（Report-Only で強制していないことを書く）と、レート制限の段落（受信 API も対象に足す）。
   - `client/.env.example`（`CF_COLLAB_WS_ORIGIN` は CSP の `connect-src` にも使う。`TRUSTED_IP_HEADER` は報告の受信 API にも適用する）。
   - `docs/specifications/api.md`（受信 API）、`docs/architecture/overview.md`、`docs/testing/browser-test-cases.md`、`ROADMAP.md`。
8. **完了条件**: Report-Only の CSP が本番ビルドの画面の応答に付き、受信 API が動き、下の確認表の画面が動作し、想定外の違反が無い。違反が出た場合は、ポリシーを直すか、直さない理由を記録する。認証情報の要らない画面の確認は必須とする。共有閲覧・共同編集・音声入力のどれかを確認できない場合は、ROADMAP に「Report-Only 導入済み、<画面> は未確認」と書いて完了にせず、カードは Review のままにする。

## 対象外

- 強制の CSP への切り替え、`'unsafe-inline'` の除去（nonce・SRI）。別カードを起票する。
- `report-to`・`Reporting-Endpoints`、報告の保存・集計・通知。
- `/api` の応答への Report-Only ヘッダー。
- 既存の強制ヘッダーの変更。
- collab-worker の変更。

## テスト方針

### 自動テスト（先に書いて RED を確認する）

- `buildContentSecurityPolicy`: ディレクティブの全文、開発時の差分、WebSocket の origin（`ws`・`wss`・`http`・`https`・パス付き・空白・未設定・不正な値・`;` を含む値）。
- Proxy: ヘッダーが付くこと、強制の `Content-Security-Policy` を付けないこと、env を呼び出しのたびに読むこと。matcher が画面に当たり、除外するパスに当たらないことは、正規表現を自作せず、`next/experimental/testing/server` の `unstable_doesMiddlewareMatch` で確かめる。
- 受信 API: `application/csp-report` は受け付け、それ以外（`application/reports+json` を含む）は 415、204・400・413・429、申告より大きい本文、窓がリクエストをまたいで保持されること、IP ごとの上限（60）と全体の上限（300）、IP ごとの判定で拒否したリクエストが全体の枠を消費しないこと、`TRUSTED_IP_HEADER` の設定に従って IP を分けること。
- route: `app/api/csp-report/route.ts` の実際の `POST` を呼び、env（`TRUSTED_IP_HEADER`）を読むこと、モジュールで作ったリミッタが呼び出しをまたいで共有されることを確かめる。
- `directive` と `source`: 許可リストの名前と `other`、`violated-directive` の最初の語への代替、`source` が `document-uri` と同じ origin の `/_next/static/` のときだけ出ること（別の origin・別のパス・解釈できない値は出さない）、クエリとフラグメントが出ないこと。
- 伏せ字: `/share/<token>`・`/collab/<token>`、クエリ付きの `blocked-uri`、資格情報付き URL、`referrer`・`script-sample` にトークンを入れた入力で、`console.warn` のすべての引数にトークンが現れないことを、成功と失敗の全経路で確かめる。
- `preloadPixi`: 両方を読み込むこと、失敗後に再試行できること。型定義の追加は `npm run typecheck` が通ることで確かめる。
- `client` で `npm run verify`。

### 本番ビルドでのブラウザ確認

`npm run build && npm start` で起動し、DevTools のコンソールと `[csp-report]` のログを見る。モックでは実際の違反が分からないので、この確認は省かない。まず、わざと違反する接続（コンソールから外部への `fetch`）で、報告がログに届くことを確かめる。

起動した本番ビルドに `curl -sI` を `/`・`/help`・`/auth/error`・`/share/x`・`/collab/x`・`/api/csp-report` へ実行し、次を確かめる。

- `Content-Security-Policy-Report-Only` が、`/api/csp-report` 以外には付き、`/api/csp-report` には付かない。
- 既存の `Content-Security-Policy: frame-ancestors 'none'` が、すべてのパスに残る。
- 既存の `Referrer-Policy: no-referrer` が、`/share/x` と `/collab/x` に残る。

| 画面 | 操作 | 必要なもの |
| --- | --- | --- |
| 編集 | 表示、ノードの追加・編集・ドラッグ、ズーム、メモの表示、PNG・SVG の書き出し、ファイルの保存。合格条件: `eval` をブロックした違反（`blocked` が `eval`）が報告されない（キャンバスが描画されるだけでは確認にならない） | なし |
| ヘルプ（`/help`） | 表示と操作で想定外の違反が無い | なし |
| 認証エラー（`/auth/error`） | 表示と操作で想定外の違反が無い | なし |
| 印刷 | 印刷ダイアログのプレビューに画像が出る | なし |
| イラスト表示 | イラストを持つマップを取り込み、キャンバスと詳細欄に出る | なし（生成まで見るなら Cloudflare の認証情報） |
| 音声入力 | 音声認識の開始と停止、サーバー STT | 実ブラウザとマイク（STT は OpenAI のキー） |
| 共有閲覧 | ログイン、リンクの発行、閲覧、コメント | Google OAuth、D1、R2 |
| 共同編集 | 2 つのブラウザで同じマップを編集。`connect-src` に origin が入ることも確認 | 上に加えて collab-worker |

認証情報が要る画面は、設定がある環境でないと確認できない。`next dev` でも編集画面を開き、HMR が違反にならないことを確認する。

### ローカルでは確認できないこと

- 配信先で Proxy が動き、ヘッダーが付くこと。
- 配信先の env の `CF_COLLAB_WS_ORIGIN` が `connect-src` に入ること。
- 配信先が自動で差し込むスクリプトや、利用者のブラウザ拡張による違反。
- HTTPS の本番での Google ログインと Safari・Firefox の挙動（対象のブラウザで確認しない場合）。

## リスクと緩和

- **Pixi のポリフィルで描画が変わる、または遅くなる**: このカードで唯一、画面の動きを変える変更である。編集画面の描画（イラスト、グループ、関連線）を確認する。問題があれば読み込みを外し、ポリシーの扱いを強制のカードで決め直す。
- **未認証の受信 API の悪用**: レート制限、本文の上限、保存しないことで抑える。`TRUSTED_IP_HEADER` が未設定なら全員が 1 つの枠を共有し、報告が落ちることがある。リミッタはプロセス内なので、複数インスタンスでは上限が台数分になる。
- **報告の偽装**: 誰でも送れるので、ログは参考情報として扱い、ポリシーを緩める根拠にするときは手元で再現する。
- **ブラウザ拡張の雑音**: origin と扱う項目を絞って記録する。多すぎる場合は後で除外を足す。
- **Report-Only は何も止めない**: この変更だけでは XSS の防御は増えない。強制のカードを起票して引き継ぐ。
- **Proxy の追加で静的ページの応答に処理が 1 つ増える**: ヘッダーを足すだけで、レンダリングの方式は変えない。

## 適用する知見

- L-1233: トークンを含む URL を漏らさない（報告の `document-uri` をひな形に直す）。
- L-017・L-029: 例外の文言やログに秘密を混ぜない。
- L-027: 秘密が漏れないことは、失敗経路もすべて確かめる。
- L-1989・L-032: 拒否リストでなく許可リストで記録する。
- L-018: 検証した値をそのまま使う（WebSocket の origin は解釈し直した値だけをヘッダーに入れる）。
- L-044・L-752: 不正な env を生のまま使わない。前後の空白を除く。
- L-1230: レート制限をリクエストごとに作らない。
- L-1231: origin はリクエストのヘッダーでなく env から取る。
- L-059: モックのテストだけで完了にせず、実ブラウザで確認する。
- L-060: 配線（Proxy の matcher、route とハンドラ、`preloadPixi`）をテストする。
