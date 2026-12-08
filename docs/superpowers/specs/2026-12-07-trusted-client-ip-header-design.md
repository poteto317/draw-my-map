# レート制限のクライアント IP を、偽装できるヘッダーから取らない（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/104?project=5
- 種別: セキュリティ（重要度 低）。レート制限のキーにするクライアント IP の取り出し方の修正
- 参照知見:
  - L-1029（レート制限のクライアント IP に改ざん可能な X-Forwarded-For の先頭を使う）。この設計書では、XFF の先頭を読まないことと、手前のプロキシが確定した値（`CF-Connecting-IP`・`X-Real-IP`、または XFF の末尾から N 番目）だけを読むこと、ヘッダーの扱いを表の形のテストで固定することの根拠にする。前段が増えると接続元が全員で共通になりうる点（同知見の Cloud Run の例）は、経路ごとの設定表に段数（`TRUSTED_PROXY_HOPS`）を書く根拠にする。
  - L-1231（発行 URL の origin に検証なしの X-Forwarded-Host を使う）。この設計書では、転送ヘッダーは env で許したものだけを使い、既定では使わないことの根拠にする（`collabConfig.ts` の `resolveCollabWsOrigin`・`shareConfig.ts` の `resolveSharePublicOrigin` と同じ考え方）。
  - L-752（env の値を trim せず、数値の env の上限を検証しない）。この設計書では、`TRUSTED_IP_HEADER`・`TRUSTED_PROXY_HOPS` の前後の空白を除き、空白だけは未設定とすること、`TRUSTED_PROXY_HOPS` に上限を設けることの根拠にする。
  - L-044（不正な値を「指定なし」へ流さない。`aiAssistConfig.ts` の `readProvider` のコメントが引く）。この設計書では、不正な値のときに既定（1 段）や別のヘッダーへ黙って切り替えず、どのヘッダーも信頼しない側（`"unknown"`）へ倒すことの根拠にする。
  - L-1230（リクエストごとにレート制限器を作り直し、窓が保たれない）。この設計書では、制限器はこれまでどおりプロセス共有のものを使い、変えるのはキーの IP の取り出しだけにすることを確かめる根拠にする。
  - L-060（省略可能な引数と既定値のせいで、組み立て役の配線漏れをどのテストも検出しない）。この設計書では、`ShareApiDeps` に足す設定を必須の項目にし、`createShareApiDepsFromEnv` が env から設定を通すことを配線のテストで確かめることの根拠にする。
  - L-591・L-355（同じ事実を複数の文書へ写し、一部が古いまま残る／新しい設定を一部の文書にだけ書く）。この設計書では、経路ごとの設定表の正本を `docs/specifications/api.md` の 7.3 節の 1 か所にし、ほかの文書（`client/.env.example`・`docs/setup/share-setup.md`・`SECURITY.md`・api.md の 22.6 節と 23.2 節・`docs/specifications/features.md`）は短い説明と参照にすることの根拠にする。

## 背景

- `clientIpFromRequest`（`client/src/server/share/handleShareApi.ts:233-243`）は、`cf-connecting-ip` があればそれを使い、無ければ `x-forwarded-for` の先頭（カンマで区切った最初の項目）を検証せずに使い、どちらも無ければ `"unknown"` を返す。どちらのヘッダーもクライアントが自由に付けられるので、リクエストごとに値を変えれば IP の枠を回避できる。
- 呼び出し元は 4 か所。
  - STT（`client/src/server/stt/handleSttRequest.ts:36`）。キーは `stt:ip:<ip>` で、STT のレート制限は IP の枠だけ（`STT_RATE_LIMIT` 1 分 20 回）。回避されると Whisper の課金を止めるものが無くなる。
  - 閲覧 API の IP 枠（`handleShareApi.ts:252`、`shareViewRateKeys` の `view:ip:<ip>`）。
  - コメント系のトークン経路の読み取り枠（`client/src/server/share/shareScopeHttp.ts:45`。閲覧 API と同じ枠）。
  - コメント書き込みの IP 枠（`client/src/server/share/handleShareCommentsApi.ts:47`、`comment-write:ip:<ip>`）。
- 制限器はプロセス内の `Map`（`client/src/server/share/shareRateLimit.ts` の `createShareRateLimiter`。コメントに「本番は単一インスタンス想定の最低限制御」）。share の制限器は `processShare*RateLimiter`、STT の制限器は `createSttRouteDeps.ts` のモジュール級の `sttRateLimiter` で、どちらもリクエストをまたいで共有される。
- 調査で分かった事実（2026-12-07 時点）:
  - リポジトリに client のデプロイ設定は無い。`wrangler` の設定は `collab-worker/` だけで、`vercel.json`・`Dockerfile` は無く、CI（`.github/workflows/ci.yml`）にデプロイの手順も無い。文書はローカル利用を前提にしている（`README.md:211`・`README.md:223`「キーを入れたまま公開 URL へデプロイしないでください」、`client/README.md:190`「インターネット上の公開 URL へデプロイしないでください」、`docs/specifications/api.md:416`「ローカル環境での単一開発者による利用を主眼」）。本番の配信経路は決まっていない。
  - Next 16.4.6（`client/node_modules/next/package.json`）は、`x-forwarded-for` が無いときだけ socket の接続元で埋める（`client/node_modules/next/dist/server/base-server.js:604` の `req.headers['x-forwarded-for'] ??= originalRequest?.socket?.remoteAddress`）。クライアントが `x-forwarded-for` を付けて `next start` に直接つないだ場合、その値がそのまま残り、接続元は足されない。Route Handler が受け取る `Request` からは接続元のアドレスを取れない。したがって `next start` を直接公開した場合は、信頼できる IP の情報が無い。
  - Cloudflare の公式文書（https://developers.cloudflare.com/fundamentals/reference/http-headers/ ）では、`X-Forwarded-For` はクライアントが付けた値を残し、末尾に Cloudflare へ接続した IP を足す。`CF-Connecting-IP` を信頼してよいのは、オリジンへの接続を Cloudflare の IP に限ったときだけ（https://developers.cloudflare.com/support/troubleshooting/restoring-visitor-ips/restoring-original-visitor-ips/ ）。クライアントが付けた `CF-Connecting-IP` を Cloudflare が必ず上書きするかは、公式文書に明記が見つからない（未確認）。Vercel のヘッダーの仕様は確かめていない（未確認）。
  - 既存のテストのうち、IP のヘッダーを付けて結果を期待しているのは `client/src/server/share/__tests__/handleShareApi.test.ts:489-533` の 2 件と `client/src/server/share/__tests__/handleShareCommentsApi.test.ts:547`（`comment-write:ip:203.0.113.7` を期待）。ただし `handleShareApi.test.ts` の 2 件は、既定が「信頼しない」（全員 `unknown`）になっても偶然通る。1 件目（"view API は異なるトークンでも同一 IP ならレート制限する"、`limit: 1`）は、2 回とも `view:ip:unknown` の同じ枠に当たるので 429 になる。2 件目（"view API は IP が違えば別バケット（token 単位制限は維持）"）は、同じトークン（`same-tok`）の `view:<tokenHash>` の枠で 429 になり（テストのコメントも「同一 tokenHash なので IP が違っても token 側で 429」）、IP を区別しているかを確かめていない。したがってこの 2 件は IP の取り出しの変更を検出しない。`handleShareCommentsApi.test.ts:547` は既定でヘッダーを信頼しなくなると落ちるので、設定を明示する形に直す必要がある。`handleShareCommentsApi.test.ts:698` は `view:ip:unknown` を期待しており、既定のままで通る。`clientIpFromRequest` を直接確かめるテストは無い。`client/src/server/share/__tests__/shareRateLimit.test.ts:48・56` はキーの組み立て（`shareViewRateKeys`）だけを見ており、影響しない。
  - env の読み取りの前例:
    - `client/src/server/stt/sttConfig.ts` の `readEnv`（trim して空は未設定）・`readSttAllowedHosts(env)`・`readSttConfig(env)`。STT の handler は `deps.env` からリクエストごとに読む（`handleSttRequest.ts` の `readSttAllowedHosts(deps.env)`・`readSttConfig(deps.env)`）。route は `createSttRouteDeps(process.env)`（`client/src/app/api/stt/transcribe/route.ts`）。
    - `client/src/server/share/shareConfig.ts` の `readShareEnvConfig(env)`。share の route は `createShareApiDepsFromEnv(process.env, request)` を呼び、`ShareApiDeps` は設定済みの値（`tokenSecret`・`publicOrigin` など）を持つ。`ShareApiDeps` に env は無い。
    - `client/src/server/aiAssist/aiAssistConfig.ts` の `readProvider`: 不正な値は「指定なし」へ流さず無効にする。
    - 転送ヘッダーを見ない前例: `client/src/server/collab/collabConfig.ts:58` の `resolveCollabWsOrigin`（テスト `client/src/server/collab/__tests__/handleCollabApi.test.ts:615`）、`shareConfig.ts` の `resolveSharePublicOrigin`（テスト `client/src/server/share/__tests__/shareConfig.test.ts:92・100`）。
    - client に数値の env を読む前例は無い（`parseInt`・`Number(env…)` の使用なし）。env の不正な値で起動を止める前例も無い。
  - `client/src/server/` は機能ごとのディレクトリ（`aiAssist`・`collab`・`illustration`・`share`・`stt`）だけで、共通のディレクトリは無い。機能をまたぐ利用は、`stt` が `aiAssist/aiAssistRequestOrigin` と `share/shareRateLimit`・`share/handleShareApi` を import する形で行われている。`node:` の import は `node:crypto` を `server/` で使っている前例がある。
  - 文書の該当箇所: `docs/architecture/overview.md:1222`（「`handleShareApi` から受け取るのは `ShareApiDeps` と `clientIpFromRequest` だけです」）、`docs/specifications/api.md` の 22.6 節（`view:ip:<ip>`・`comment-write:ip:<ip>` の表）と 23.2 節の 2（「同一 IP 相当キーで 20 回／分」）、`docs/specifications/features.md:3589`（STT の「API・設定」の行）と `:3733`（コメント書込みの「IP ごとに 1 分 20 回」）、`client/.env.example`、`docs/setup/share-setup.md` の 5 節の env の表。README 類（`README.md`・`client/README.md`）はレート制限の IP に触れていない。

## 要件

1. クライアント IP の取り出しは、env で許したヘッダーだけを読む。env が未設定なら、どのヘッダーも信頼せず `"unknown"` を返す（全員が 1 つのバケット）。
2. env の名前と意味:
   - `TRUSTED_IP_HEADER`: 信頼するヘッダー名。受け付ける値は `cf-connecting-ip`・`x-real-ip`・`x-forwarded-for` の 3 つ（前後の空白を除き、小文字にしてから比べる）。空・空白だけ・それ以外の値は未設定と同じ扱い（どのヘッダーも信頼しない）。
   - `TRUSTED_PROXY_HOPS`: `TRUSTED_IP_HEADER=x-forwarded-for` のときだけ読む。XFF の末尾から何番目を読むか（1 が末尾）。既定 1。前後の空白を除いて 10 進の整数で 1 以上 10 以下。それ以外（`0`・負・小数・数字以外）は、どのヘッダーも信頼しない扱いにする（既定の 1 へ黙って戻さない）。`TRUSTED_IP_HEADER` が `x-forwarded-for` 以外のときは読まない。
3. 取り出した値は `node:net` の `isIP` で IP の形かを確かめ、IP でなければ `"unknown"`。IPv6 は小文字にそろえる。ポート付き（`203.0.113.1:443`）や角かっこ付き（`[2001:db8::1]`）は IP の形でないので `"unknown"`。
4. `cf-connecting-ip`・`x-real-ip` は値の全体（前後の空白を除く）を 1 つの IP として読む。カンマを含むなど IP の形でなければ `"unknown"`。
5. `x-forwarded-for` は、`Headers.get` の値（複数行は `, ` で連結される）をカンマで区切り、各項目の前後の空白を除いた列の末尾から `TRUSTED_PROXY_HOPS` 番目を読む。項目の数が足りないときは `"unknown"`（先頭側へは戻らない）。選んだ項目が空・IP の形でないときも `"unknown"`。
6. 呼び出し元 4 か所（STT・閲覧 API・コメント系のトークン経路の読み取り枠・コメント書き込み）がすべて新しい取り出しを使う。キーの形（`stt:ip:<ip>`・`view:ip:<ip>`・`comment-write:ip:<ip>`）と制限の回数は変えない。
7. 完了条件: 設定外のヘッダー（`TRUSTED_IP_HEADER` で選んでいないヘッダー、未設定なら全部）を付けても、取り出す IP（と制限器へ渡るキー）が変わらないことをテストで確認できる。
8. 公開するときは `TRUSTED_IP_HEADER` を必ず設定すること、経路ごとの設定、設定しない場合の影響（全員で 1 つの枠を共有する）を文書に書く。正本は `docs/specifications/api.md` の 7.3 節にする。
9. `ROADMAP.md` の「現在地」に「ロードマップ外・かんばん #104」の行を足し、「最終更新」の日付を更新する（#101〜#103 と同じ扱い）。
10. `client` で `npm run verify` が通る。

## 方針

### モジュール

- 新しいモジュール `client/src/server/clientIp/trustedClientIp.ts` を作る。share と STT の両方から使うので、`share/` の中に置かない。`server/` の既存の構成（機能・関心ごとのディレクトリ）に合わせ、関心ごとのディレクトリ `clientIp/` を足す。テストは `client/src/server/clientIp/__tests__/trustedClientIp.test.ts`（`/** @jest-environment node */`）。
- 公開するもの（名前は実装時に既存の命名に合わせて調整してよいが、純関数であることと引数の形は守る）:

  ```ts
  export const UNKNOWN_CLIENT_IP = "unknown";
  export const TRUSTED_PROXY_HOPS_MAX = 10;

  export type TrustedClientIpConfig =
    | { kind: "none" }
    | { kind: "single"; header: "cf-connecting-ip" | "x-real-ip" }
    | { kind: "forwarded-for"; hops: number };

  /** env から読む。未設定・不正は { kind: "none" } */
  export function readTrustedClientIpConfig(
    env: Record<string, string | undefined>,
  ): TrustedClientIpConfig;

  /** config で許したヘッダーだけを読む。取れなければ UNKNOWN_CLIENT_IP */
  export function clientIpFromRequest(
    request: Request,
    config: TrustedClientIpConfig,
  ): string;
  ```

- `readTrustedClientIpConfig` は `sttConfig.ts`・`aiAssistConfig.ts` と同じく、前後の空白を除いて空なら未設定とする小さな `readEnv` を自前で持つ（モジュールごとに持つのが既存の形。共通化はこのカードではしない）。
- `TRUSTED_PROXY_HOPS` の検証は `/^[0-9]+$/` に合い、`Number` にした値が 1 以上 `TRUSTED_PROXY_HOPS_MAX` 以下のときだけ受け付ける。`"01"` は 1 として受け付ける（害が無いため）。
- 既存の `clientIpFromRequest`（`handleShareApi.ts:233-243`）は消し、呼び出し元は新しいモジュールから import する。`handleShareApi.ts` に互換の再 export は置かない（呼び出し元を直すので不要。古い 1 引数の形が残ると、設定を渡し忘れても型で気付けない）。
- `isIP` は `node:net` から import する。`server/` は `node:crypto` を使う前例があり、route は Node ランタイム（`runtime = "edge"` の指定は無い）。

### share への設定の通し方

- `ShareApiDeps` に必須の項目 `trustedClientIp: TrustedClientIpConfig` を足す（L-060。省略可能にすると、`createShareApiDepsFromEnv` での渡し忘れをどのテストも検出しない）。
- `createShareApiDepsFromEnv(env, request)` で `trustedClientIp: readTrustedClientIpConfig(env)` を設定する。route（`client/src/app/api/share/**/route.ts`）は変えない。
- 呼び出し元は `clientIpFromRequest(request, deps.trustedClientIp)` にする（`handleShareApi.ts` の `handleViewShare`、`shareScopeHttp.ts` の `takeScopeRateLimit`、`handleShareCommentsApi.ts` の `takeWriteRateLimit`）。
- `ShareApiDeps` を組み立てているテストの fixture（`handleShareApi.test.ts`・`handleShareCommentsApi.test.ts`・`handleShareNotificationsApi.test.ts`・`handleShareNotificationPrefsApi.test.ts`・`createShareApiDeps.test.ts` など。漏れは `npm run typecheck` で洗い出す）に `trustedClientIp: { kind: "none" }`（または `readTrustedClientIpConfig({})`）を足す。既定の fixture は「信頼しない」にし、IP を見るテストだけが明示的に設定する。

### STT への設定の通し方

- `SttRouteDeps` は既に `env` を持ち、handler は `readSttAllowedHosts(deps.env)`・`readSttConfig(deps.env)` をリクエストごとに読んでいる。これに合わせ、`handleSttTranscribeRequest` で `clientIpFromRequest(request, readTrustedClientIpConfig(deps.env))` とする。`SttRouteDeps` に項目は足さない（STT の既存の形に合わせ、env の正本を 1 つに保つ）。`createSttRouteDeps.ts` と route は変えない。
- STT の `import { clientIpFromRequest } from "@/server/share/handleShareApi"` は新しいモジュールからの import に変える（STT が share の HTTP 層に依存しなくなる）。

### 経路ごとの設定表（正本: `docs/specifications/api.md` の 7.3 節）

api.md の 7 章（本番公開に向けたセキュリティ・運用の考慮事項）に「7.3 レート制限に使うクライアント IP（`TRUSTED_IP_HEADER`・`TRUSTED_PROXY_HOPS`）」を足し、次を書く。ほかの文書はこの節を参照する。

- どの枠が IP を使うか（閲覧 API と、コメント系のトークン経路の読み取り枠、コメント書き込み、STT。キーの詳細は 22.6 節・23.2 節）。
- 未設定なら全員が `unknown` の 1 つの枠を共有する（ローカルの単一利用者では問題にならない。公開すると 1 人の連打で全員が 429 になる）。**公開するときは必ず設定する。**
- 信頼してよいのは、アプリ（`next start` のポート）へ直接つなげず、そのヘッダーを付ける（上書きする）プロキシだけを通る経路にしたときだけ。直接つなげる経路があると、クライアントがヘッダーを付けて偽装できる。
- 設定値の規則（要件 2〜5 の要約）と、不正な値はどのヘッダーも信頼しない扱いになること。ヘッダーの値は、ポート・角かっこを付けない IP そのものであること（`203.0.113.1:443`・`[2001:db8::1]` のようにプロキシがポートや角かっこを付けて書く構成では、全員が `"unknown"` になる）。
- 表（本番の経路は未定。経路を決めたら、その行の前提を実地で確かめてから設定する）:

  | 経路 | `TRUSTED_IP_HEADER` | `TRUSTED_PROXY_HOPS` | 前提・注意 |
  |---|---|---|---|
  | ローカル（`npm run dev`・`next start` を手元だけで使う） | 未設定 | — | 全員 `unknown`。利用者が 1 人なので問題ない |
  | `next start` をそのまま公開（プロキシ無し） | 未設定 | — | 信頼できるヘッダーが無い（Next は XFF が無いときだけ接続元で埋め、クライアントの XFF は残す）。全員 `unknown` の 1 つの枠になる。この形での公開は勧めない |
  | 1 段のリバースプロキシ（nginx など）→ Node | `x-real-ip`（`proxy_set_header X-Real-IP $remote_addr;`）または `x-forwarded-for` | XFF なら `1`（`$proxy_add_x_forwarded_for`） | Node のポートをプロキシ以外から到達できないようにする（`127.0.0.1` で待ち受けるなど） |
  | Cloudflare のプロキシ → Node | `cf-connecting-ip` または `x-forwarded-for` | XFF なら `1` | オリジンへの接続を Cloudflare の IP に限る。限らないと直接つないで偽装できる（Cloudflare 公式）。クライアントが付けた `CF-Connecting-IP` を Cloudflare が上書きするかは公式に明記が無い（未確認） |
  | Cloudflare Tunnel（`cloudflared`）→ Node | `cf-connecting-ip`（勧める） | — | Node のポートを `cloudflared` 以外から到達できないようにする（`127.0.0.1` で待ち受けるなど）。Tunnel 経由での `X-Forwarded-For` の扱い（`cloudflared` が足すか、段数がいくつになるか）は未確認なので、`x-forwarded-for` は使わず `cf-connecting-ip` を勧める。採用時に実地で確かめる |
  | Cloudflare → nginx → Node | `x-forwarded-for` | `2`（Cloudflare が足した値の後に nginx が足す） | nginx が Cloudflare からの接続だけを受け、Node へは nginx だけがつなげること。段数は実環境のヘッダーを見て確かめる |
  | Cloudflare Workers 上の OpenNext | `cf-connecting-ip` | — | Workers へのリクエストに Cloudflare が付ける値を使う想定。クライアントが付けた値の扱いは未確認なので、採用時に実地で確かめる。`node:net` の `isIP` が Workers で使えるかも未確認（採用時に確かめる） |
  | Vercel | 未確認 | 未確認 | ヘッダーの仕様を確かめていない。採用するときに調べて表を更新する |

### 文書

- `docs/specifications/api.md`:
  - 7.3 節を新設する（上の内容。経路ごとの設定表の正本）。
  - 7.1 節の 3（レートリミットの導入。425 行付近の「IP アドレスまたはユーザー ID 単位でのレート制限を設けます」）の後に、「IP をキーにするときは、7.3 節の `TRUSTED_IP_HEADER` を設定する」の参照を 1 文足す。
  - 22.6 節の表の直後に「`<ip>` は `clientIpFromRequest` が `TRUSTED_IP_HEADER` に従って取り出す値。未設定なら `unknown`（7.3 節）」の 1 文を足す。
  - 23.2 節の 2 を「同一 IP 相当キー（`stt:ip:<ip>`。`<ip>` の取り出しは 7.3 節。未設定なら全員が 1 つの枠）で 20 回／分」の形に直す。
  - 23.4 節（公開時の注意）に「公開するときは `TRUSTED_IP_HEADER` を設定する。未設定なら全員が 1 つの枠（7.3 節）」の 1 項目を足す。
  - 23.5 節（関連ソース）に `client/src/server/clientIp/trustedClientIp.ts` を足す。22.8 節（関連ソース）にも同じ行を足す。
- `client/.env.example`: 末尾に「レート制限のクライアント IP（かんばん #104）」の節を足し、`TRUSTED_IP_HEADER=` と `TRUSTED_PROXY_HOPS=` を空で置く。コメントは「ローカルでは空のまま（全員が 1 つの枠）。公開するときは必ず設定する。受け付ける値は `cf-connecting-ip`・`x-real-ip`・`x-forwarded-for`。`TRUSTED_PROXY_HOPS` は `x-forwarded-for` のときだけ使う（既定 1）。経路ごとの値は `docs/specifications/api.md` の 7.3 節」の範囲にし、表は写さない。
- `docs/setup/share-setup.md` の 5 節: 共同編集の表（5）の後に「6. 公開するときは、`TRUSTED_IP_HEADER`（と必要なら `TRUSTED_PROXY_HOPS`）を入れます。ローカルでは空のままでよい。値は `docs/specifications/api.md` の 7.3 節」の手順を足し、「開発サーバーを起動し直します」を 7 にする。
- `docs/specifications/features.md`:
  - 3589 行（STT の「API・設定」）に `TRUSTED_IP_HEADER`（公開時。api.md 7.3 節）を足す。
  - 3733 行（コメント書込みの回数）に「IP は `TRUSTED_IP_HEADER` で取り出す。未設定なら全員で 1 つの枠（api.md 7.3 節）」の短い注記を足す。
- `docs/architecture/overview.md`:
  - 1222 行の「`handleShareApi` から受け取るのは `ShareApiDeps` と `clientIpFromRequest` だけです」を、`ShareApiDeps`（`trustedClientIp` を含む）だけを受け取り、IP の取り出しは `server/clientIp/trustedClientIp` の `clientIpFromRequest` を使う、の形に直す。
  - 「ノードコメント・解決管理・変更通知（Phase 38）」の節の 1222 行（`server/share/` の説明）の直後に、`server/clientIp/`（`readTrustedClientIpConfig`・`clientIpFromRequest`。share と STT のレート制限が使う）の 1 項目を足す（overview.md には `server/` の機能ディレクトリを網羅的に並べた一覧が無いため、`clientIp` を使う share の説明の直後に置く。実装プランの作成時に確定）。実装時に `server/` のディレクトリを列挙している箇所を grep し、ほかにあれば同じ周で直す（L-591）。ただし README 類のディレクトリツリー（`client/README.md:126-128` の `server/` の下は `aiAssist/`・`illustration/` だけ、`README.md:242` の `server/` の行は「`aiAssist/` 等」の例示）は、既存の `share/`・`stt/`・`collab/` も載せていない網羅的でない一覧なので変えない。
- `SECURITY.md`（英語）: `## Local credentials and deployment` に 1 項目を足す。内容は「share の閲覧・コメントと STT のレート制限はクライアント IP をキーにする。`TRUSTED_IP_HEADER` が未設定ならどの転送ヘッダーも信頼せず、全クライアントが 1 つの枠を共有する。公開する前に必ず設定し、そのヘッダーを付けるプロキシ以外からアプリへ直接つなげないようにする。経路ごとの値は `docs/specifications/api.md` section 7.3」。表は写さない。
- `README.md`・`client/README.md`: レート制限の IP に触れておらず、ディレクトリツリーも網羅的な一覧ではない（上の `overview.md` の項）ので変えない。実装時に `TRUSTED_IP_HEADER`・`clientIpFromRequest`・`cf-connecting-ip`・`x-forwarded-for` で docs 全体を grep し、ほかに列挙している箇所があれば同じ周で直す（`docs/superpowers/` の過去の設計書・計画は直さない）。
- `ROADMAP.md`: 「現在地」の #103 の行の後に #104 の行（変えたことの要約、未設定時は全員 `unknown`、公開時に必ず設定、経路の表は api.md 7.3 節、本番の経路は未定）を足し、「最終更新」を更新する。

## 決めたこと

- **env が未設定なら、どのヘッダーも信頼せず、全員を `"unknown"` の 1 つのバケットにする。公開するときは必ず設定すると文書に書く。**（ユーザーの決定）既定で `cf-connecting-ip` などを信頼すると、Cloudflare を通らない経路（`next start` の直接公開など）でそのまま偽装できる。ローカル利用が前提なので、既定は安全側（偽装できないが全員で枠を共有する）に倒す。
- **`x-forwarded-for` は、`TRUSTED_IP_HEADER=x-forwarded-for` のときだけ、`TRUSTED_PROXY_HOPS`（既定 1、1 以上の整数）で末尾から N 番目を読む。**（ユーザーの決定）先頭はクライアントが自由に書ける。信頼できるのは、手前の信頼するプロキシが足した末尾側だけ（L-1029、Cloudflare 公式の「末尾に足す」）。
- **本番の配信経路は決めず、経路ごとの設定表だけを文書に載せる。**（ユーザーの決定）リポジトリに client のデプロイ設定が無く、文書もローカル前提なので、経路を決めるのは別の判断にする。表の未確認の行（Workers 上の OpenNext のクライアントの値の扱い、Vercel）は未確認と書いて残す。
- **受け付けるヘッダーは `cf-connecting-ip`・`x-real-ip`・`x-forwarded-for` の 3 つに限る。** 任意のヘッダー名を許すと、カンマの列を持つヘッダー（`forwarded` など）を単一の値として読むなど、意味の違うヘッダーを誤って信頼しうる。ヘッダーごとに読み方（単一の値か、末尾から N 番目か）が違うので、足すときはコードとテストを足す。`x-real-ip` は nginx の 1 段の構成（L-1029 の例）で使うために入れる。
- **不正な値（`TRUSTED_IP_HEADER` が 3 つ以外、`TRUSTED_PROXY_HOPS` が 1〜10 の整数でない）は、どのヘッダーも信頼しない扱いにする。起動時のエラーにはしない。** client に env の不正で起動を止める前例は無く、`aiAssistConfig.ts` の `readProvider` も不正な値を無効（L-044）にしている。既定（1 段）へ黙って戻すと、2 段の構成で 1 と読んで手前のプロキシの IP を全員の値にする、などの誤りを隠すので戻さない。警告のログも出さない（既存の env の読み取りに前例が無いため。必要なら別カード）。
- **`TRUSTED_PROXY_HOPS` の上限は 10。** L-752（数値の env に上限を設ける）。実際の構成は 1〜2 段で、10 を超える段数は設定の誤りとみなす。
- **XFF の項目が段数より少ないときは `"unknown"` にし、先頭側へ戻らない。** 戻ると、プロキシを通らずに来たリクエスト（短い XFF）でクライアントの値を読んでしまう。
- **取り出した値は `isIP` で確かめ、IP の形でなければ `"unknown"`。IPv6 は小文字にそろえるだけで、それ以上の正規化はしない。** 値は信頼するプロキシが書くので、表記の揺れを攻撃者は選べない。ポート付きの値を書くプロキシ（構成によってはある）は `"unknown"` になるので、表の前提として文書に書く。
- **share は `ShareApiDeps` の必須の項目 `trustedClientIp` で設定を受け取り、STT は既存の `deps.env` からリクエストごとに読む。** それぞれの既存の形（share は組み立て時に読んだ値を持つ、STT は env を持って handler で読む）に合わせる。share は必須にして渡し忘れを型で防ぐ（L-060）。
- **純関数を `client/src/server/clientIp/` に置く。** share と STT の両方が使うので、どちらかの機能のディレクトリに置かない。STT が share の HTTP 層（`handleShareApi`）を import する今の依存もなくなる。
- **経路ごとの設定表の正本は `docs/specifications/api.md` の 7.3 節の 1 か所にする。** 公開時の注意をまとめた 7 章に置き、ほかの文書は参照だけにする（L-355・L-591）。

## テスト

TDD で進め、実装より先にテストを足して RED を確かめる。

- `client/src/server/clientIp/__tests__/trustedClientIp.test.ts`（新規。表の形の `it.each` で固定する。IP は文書用の範囲 `203.0.113.0/24`・`198.51.100.0/24`・`2001:db8::/32` を使う）:
  - `readTrustedClientIpConfig`:
    - `{}`・`TRUSTED_IP_HEADER: ""`・`"  "` → `{ kind: "none" }`。
    - `"cf-connecting-ip"`・`" CF-Connecting-IP\n"` → `{ kind: "single", header: "cf-connecting-ip" }`。`"x-real-ip"` も同様。
    - `"x-forwarded-for"` で `TRUSTED_PROXY_HOPS` 未設定・空 → `hops: 1`。`"2"`・`" 2 "` → 2。`"10"` → 10。`"01"` → `hops: 1`（`/^[0-9]+$/` に合い、`Number` で 1 になるので受け付ける。方針の `TRUSTED_PROXY_HOPS` の検証の規則どおり）。
    - `TRUSTED_PROXY_HOPS` が `"0"`・`"-1"`・`"1.5"`・`"abc"`・`"11"` → `{ kind: "none" }`。
    - `TRUSTED_IP_HEADER` が `"forwarded"`・`"x-forwarded-host"`・`"true-client-ip"` → `{ kind: "none" }`。
    - `TRUSTED_IP_HEADER: "cf-connecting-ip"` と `TRUSTED_PROXY_HOPS: "abc"` → `single`（XFF 以外では hops を読まない）。
  - `clientIpFromRequest`（完了条件）:
    - 設定 `none` で、`cf-connecting-ip`・`x-real-ip`・`x-forwarded-for` を付けても、付けなくても `"unknown"`。
    - 設定 `cf-connecting-ip` で、`x-forwarded-for`・`x-real-ip` を別の値にしても、`cf-connecting-ip` の値だけが返る。`cf-connecting-ip` が無ければ、ほかのヘッダーがあっても `"unknown"`（XFF へ戻らない）。
    - 設定 `x-real-ip` も同様（`cf-connecting-ip`・XFF を無視する）。
    - 設定 `x-forwarded-for`（hops 1）で、`x-forwarded-for: 198.51.100.9, 203.0.113.5` → `203.0.113.5`。先頭を偽装した値（`1.2.3.4, 5.6.7.8, 203.0.113.5`）でも `203.0.113.5`。`cf-connecting-ip` を付けても無視される。
    - hops 2 で `198.51.100.9, 198.51.100.10, 203.0.113.5, 203.0.113.250`（4 項目）→ `203.0.113.5`。項目が 1 つだけ → `"unknown"`。4 項目にするのは、先頭から数える誤り（hops 2 で 2 番目の `198.51.100.10` を返す）と、`items[hops - 1]` の誤り（同じく `198.51.100.10`）がこの行で落ちるようにするため（3 項目だと先頭から 2 番目と末尾から 2 番目が同じ項目になり区別できない）。
    - XFF の複数行（`Headers.append` で 2 回）が連結されて末尾から数えられる。
    - 設定 `cf-connecting-ip` で、`cf-connecting-ip` を `Headers.append` で 2 回付ける（`Headers.get` の値が `, ` で連結される）→ `"unknown"`。
    - 不正な値: `not-an-ip`・`203.0.113.1:443`・`[2001:db8::1]`・`203.0.113.1, 203.0.113.2`（単一のヘッダー）・XFF の選んだ項目が空（`203.0.113.1,`）→ `"unknown"`。
    - IPv6: `2001:DB8::1` → `2001:db8::1`。`::FFFF:203.0.113.1` → `::ffff:203.0.113.1`（IPv4 射影アドレスを IPv4 に直さないことの固定）。
- 呼び出し元（各テストは、設定外のヘッダーで制限器へ渡るキーが変わらないことを確かめる）:
  - `handleShareApi.test.ts`: 既存の 489-533 の 2 件は、背景のとおり既定が none でも偶然通るので、`deps({ trustedClientIp: readTrustedClientIpConfig({ TRUSTED_IP_HEADER: "cf-connecting-ip" }) })` で設定を明示したうえで、IP を区別していることを確かめる形に直す。1 件目（同一 IP なら 429）は記録する制限器で 2 回ともキーが `view:ip:203.0.113.10` であることも確かめる。2 件目（IP が違えば別バケット）は、記録する制限器（`take` に渡ったキーを記録し、判定は元の制限器へ委ねる）で 1 回目のキーが `view:ip:203.0.113.1`、2 回目が `view:ip:203.0.113.2` であることを確かめる形に書き直す（または、トークンを変えて `view:<tokenHash>` の枠が効かないようにし、IP の枠だけで許可／429 が決まる形にする）。新しく「既定（none）では `cf-connecting-ip`・`x-forwarded-for` を毎回変えても同じ IP の枠に当たり 429」と「設定 `cf-connecting-ip` で `x-forwarded-for` だけを変えても同じ枠」を足す（記録する制限器でキーが `view:ip:unknown`／`view:ip:203.0.113.10` のままであることを見る）。RED の確認は、新しく足すキーを記録するテスト（既定 none で `view:ip:unknown` のままであることなど。今の `clientIpFromRequest` はヘッダーの値を返すので落ちる）で行う。直す前の既存の 2 件は既定が none でも通るので、RED の確認には使わない。
  - `handleShareCommentsApi.test.ts`: 547 行のテストは `f.deps` に `trustedClientIp`（`cf-connecting-ip`）を渡す。`x-forwarded-for` を付けても `comment-write:ip:203.0.113.7` のままであることを足す。既定の fixture では `comment-write:ip:unknown` になることを 1 件足す。トークン経路の読み取り枠（`shareScopeHttp.ts`）も、設定 `cf-connecting-ip` を渡し、そのリクエストに別の値の `x-forwarded-for` も付けたときに、キーが `cf-connecting-ip` の値の `view:ip:<ip>` のままになる 1 件を足す。あわせて、既定の fixture（none）で `cf-connecting-ip`・`x-forwarded-for` を付けてもキーが `view:ip:unknown` になる 1 件を足す（698 行の `view:ip:unknown` はヘッダーを付けていないので、既定のまま通るが、ヘッダーを無視することは確かめていない）。
  - `client/src/server/stt/__tests__/handleSttRequest.test.ts`: 記録する制限器を渡し、`env` に `TRUSTED_IP_HEADER` が無ければ `x-forwarded-for`・`cf-connecting-ip` を付けてもキーが `stt:ip:unknown`、`TRUSTED_IP_HEADER: "x-forwarded-for"` なら先頭を偽装しても末尾の値になることを確かめる。
  - `client/src/server/share/__tests__/createShareApiDeps.test.ts`（配線、L-060）: 既存の `describe("createShareApiDeps wiring（email・shareUrl）")` とは別に新しい `describe` を足し、その中で `createShareApiDepsFromEnv` を呼ぶ。必須の env は `client/src/app/api/share/__tests__/routes.test.ts` の `configuredEnv` と同じ値（`NODE_ENV`・`CF_SHARE_TOKEN_SECRET`・`CF_SHARE_ACCOUNT_ID`・`CF_SHARE_API_TOKEN`・`CF_SHARE_D1_DATABASE_ID`・`CF_SHARE_R2_ACCESS_KEY_ID`・`CF_SHARE_R2_SECRET_ACCESS_KEY`・`CF_SHARE_R2_BUCKET`・`CF_SHARE_R2_ENDPOINT`）を使う。それに `TRUSTED_IP_HEADER: "cf-connecting-ip"` を足して渡すと `trustedClientIp` が `{ kind: "single", header: "cf-connecting-ip" }`、`TRUSTED_IP_HEADER` が無ければ `{ kind: "none" }` になることを確かめる。`client/src/app/api/share/__tests__/routes.test.ts` の既存のテスト "passes the request and route parameters to the handler" と同じ形で、`process.env` に `TRUSTED_IP_HEADER` を入れたときに handler へ渡る deps の `trustedClientIp` がその値になることを足す（route → `createShareApiDepsFromEnv` → handler の 1 段）。
- 変異の確認: 実装後に次の変異を 1 つずつ入れ、それぞれで対応するテストが落ちることを確かめる（テストの名前は実装時に付けたものに読み替えてよいが、対応は保つ）。
  1. `createShareApiDepsFromEnv` の `trustedClientIp` を `{ kind: "none" }` に固定する → `createShareApiDeps.test.ts` の新しい `describe` の「`TRUSTED_IP_HEADER: "cf-connecting-ip"` なら `trustedClientIp` が `{ kind: "single", header: "cf-connecting-ip" }`」の `it`、と `routes.test.ts` の「`process.env` に `TRUSTED_IP_HEADER` を入れたときに handler へ渡る deps の `trustedClientIp` がその値になる」の `it` が落ちる。
  2. 呼び出し元 4 か所のそれぞれで、config を `{ kind: "none" }` に差し替える（1 か所ずつ）:
     - `handleShareApi.ts` の `handleViewShare` → `handleShareApi.test.ts` の、設定 `cf-connecting-ip` で記録する制限器のキーが `view:ip:203.0.113.1`／`view:ip:203.0.113.2`（書き直した 2 件目）や `view:ip:203.0.113.10` であることを見るテストが落ちる。
     - `shareScopeHttp.ts` の `takeScopeRateLimit`（トークン経路の読み取り枠）→ `handleShareCommentsApi.test.ts` の、設定 `cf-connecting-ip` でキーが `view:ip:<ip>` になることを見る新しいテストが落ちる。
     - `handleShareCommentsApi.ts` の `takeWriteRateLimit` → `handleShareCommentsApi.test.ts` の 547 行のテスト（`comment-write:ip:203.0.113.7`）と、`x-forwarded-for` を付けても `comment-write:ip:203.0.113.7` のままであることを見る新しいテストが落ちる。
     - `handleSttRequest.ts` の `readTrustedClientIpConfig(deps.env)` → `handleSttRequest.test.ts` の、`TRUSTED_IP_HEADER: "x-forwarded-for"` で先頭を偽装しても `x-forwarded-for` の末尾の値がキー（`stt:ip:<ip>`）になることを見るテストが落ちる。
  3. XFF を末尾でなく先頭から数える → `trustedClientIp.test.ts` の `clientIpFromRequest` の表のうち、hops 1 の `198.51.100.9, 203.0.113.5` → `203.0.113.5` の行、先頭を偽装した `1.2.3.4, 5.6.7.8, 203.0.113.5` → `203.0.113.5` の行、hops 2 の 4 項目の行が落ちる。`items[hops - 1]` の誤りも hops 2 の 4 項目の行で落ちる。
  4. hops の上限を外す → `trustedClientIp.test.ts` の `readTrustedClientIpConfig` の表のうち、`TRUSTED_PROXY_HOPS: "11"` → `{ kind: "none" }` の行が落ちる。
- `client` で `npm run verify` が通ること。
- 文書: リポジトリのルートで `grep -rn "TRUSTED_IP_HEADER" docs client/.env.example SECURITY.md` が api.md・features.md・share-setup.md・overview.md・`.env.example`・`SECURITY.md` に出ること、`grep -rn "clientIpFromRequest" client/src` が新しいモジュールと呼び出し元だけを指すこと（`handleShareApi.ts` に定義が残っていない）。

## 変更するファイル

- `client/src/server/clientIp/trustedClientIp.ts`（新規。`readTrustedClientIpConfig`・`clientIpFromRequest`）
- `client/src/server/clientIp/__tests__/trustedClientIp.test.ts`（新規）
- `client/src/server/share/handleShareApi.ts`（`clientIpFromRequest` の削除、`ShareApiDeps.trustedClientIp`、`handleViewShare` の呼び出し）
- `client/src/server/share/shareScopeHttp.ts`（呼び出しと import）
- `client/src/server/share/handleShareCommentsApi.ts`（呼び出しと import）
- `client/src/server/share/createShareApiDeps.ts`（`trustedClientIp: readTrustedClientIpConfig(env)`）
- `client/src/server/stt/handleSttRequest.ts`（`readTrustedClientIpConfig(deps.env)` と import）
- テスト: `client/src/server/share/__tests__/handleShareApi.test.ts`・`handleShareCommentsApi.test.ts`・`createShareApiDeps.test.ts`、`client/src/server/stt/__tests__/handleSttRequest.test.ts`、`client/src/app/api/share/__tests__/routes.test.ts`、ほか `ShareApiDeps` の fixture を持つテスト（`handleShareNotificationsApi.test.ts`・`handleShareNotificationPrefsApi.test.ts` など。typecheck で洗い出す）
- `client/.env.example`
- `docs/specifications/api.md`（7.3 節の新設、7.1 節の 3 に 7.3 節への参照、22.6 節・22.8 節・23.2 節・23.4 節・23.5 節）
- `docs/specifications/features.md`（3589 行・3733 行）
- `docs/setup/share-setup.md`（5 節）
- `docs/architecture/overview.md`（1222 行、`server/` の説明）
- `SECURITY.md`（`Local credentials and deployment` に 1 項目）
- `ROADMAP.md`（「現在地」に #104 の行、「最終更新」）

## 対象外

- 制限器がプロセス内の `Map` であること（複数インスタンスや Workers の分離された実行環境では枠がインスタンスごとに分かれる）。共有のストア（Durable Object・KV・Redis など）への置き換えは別カードで扱う。
- 本番の配信経路の決定と、その経路での実地の確認（表の未確認の行を含む）。
- IPv6 のアドレスを `/64` などの範囲でまとめてキーにすること（1 人が多数の IPv6 アドレスを使える場合の回避）。このカードはヘッダーの偽装だけを扱う。
- レート制限の回数・窓の長さ・キーの形の変更、所有者の枠（`owner:<userId>`）とユーザーの書き込み枠（`comment-write:user:<userId>`）。
- AI 支援・イラスト生成の API へのレート制限の追加（どちらも IP の取り出しを使っていない）。
- 不正な env の値の警告ログ、起動時の検証。
- collab-worker（`collab-worker/`）。IP の取り出しを使っていない。
