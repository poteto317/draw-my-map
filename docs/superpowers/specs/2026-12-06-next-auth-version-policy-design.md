# 認証基盤 next-auth のプレリリース版（5.0.0-beta.32）の扱いを決める（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/103?project=5
- 種別: セキュリティ（重要度 中）。依存の版の方針の決定と記録
- 参照知見:
  - L-1599（npm audit 修正の受け入れがローカルの `npm install` 前提だと、CI の `npm ci` ゲートとずれる。受け入れには CI と同じ手順（`npm ci`）を書き、対象パッケージ以外の lockfile の差分を戻し、PR で CI の成功を確かめる）。この設計書では、lockfile の差分を next-auth に限ることと、`rm -rf node_modules && npm ci` と PR の CI で同期を確かめることの根拠にする。
  - L-1380（依存の脆弱性を ignore などで無視し、理由に先送り先のカードを書くとき、依存の経路を確かめずに書くと、そのカードを終えても消えず、無視が誰の担当でもなくなる）。この設計書では、`.github/dependabot.yml` に `ignore` を入れない判断の根拠にする（無視で更新の通知を止めず、更新 PR と GHSA で気付ける状態を保つ）。
  - L-1538（peer で結ばれた依存を Dependabot の断片 PR のまま単独でマージすると `npm ci` が ERESOLVE になる。断片 PR は単独でマージせず一括で揃え、`--legacy-peer-deps`・`--force`・ignore は使わない）。この設計書では、next-auth の Dependabot の PR を単独でそのままマージせず、`SECURITY.md` の更新手順（changelog と GHSA の確認、exact pin での入れ直し、lockfile の差分の確認、`npm ci`・`npm run verify`・実地確認・PR の CI）で確かめてから取り込むことの根拠にする。

## 背景

- `client/package.json` は `"next-auth": "^5.0.0-beta.32"` を指定している。プレリリースにキャレットを付けると、npm の semver では同じ `5.0.0` の次の beta（`5.0.0-beta.33` など）と `5.x` の安定版が範囲に入る。lockfile を作り直したときや `npm install` で、意図せず次の beta へ上がりうる。
- beta の間は破壊的変更が入りうる。next-auth はログイン（Google）と、共有・共同編集の所有者／参加者の識別に使うため、無確認の更新は認証の不具合に直結する。
- 調査で分かった事実（2026-12-06 時点）:
  - npm の dist-tags は `latest` が 4.24.15（2026-07-20）、`beta` が 5.0.0-beta.32（2026-07-20）。直近（beta.28 以降）の beta の公開間隔は約 1.5〜6 か月（beta.28 2025-05-10、beta.29 2025-06-22、beta.30 2025-10-27、beta.31 2026-04-14、beta.32 2026-07-20）で、5.0.0 の安定版は無い（出典: `npm view next-auth dist-tags time`）。
  - nextauthjs/next-auth の README に "Auth js is now part of Better Auth. We recommend new projects to start with Better Auth ..." とある。告知（https://better-auth.com/blog/authjs-joins-better-auth 、2025-09-22）では、既存の利用者は without disruption で使い続けられ、"addressing security patches and urgent issues as they come up" とされている。新機能より、セキュリティ修正と緊急の修正が中心になる見込み。
  - 2026-07-20 公開の GHSA は beta.32（`@auth/core` 0.41.3）で修正済み: GHSA-7rqj-j65f-68wh（high）、GHSA-xmf8-cvqr-rfgj（high）、GHSA-x445-f3h2-j279（medium）、GHSA-8fpg-xm3f-6cx3（low）。GHSA-5jpx-9hw9-2fx4（medium）は beta.30 で修正済み（出典: GitHub Advisory Database の next-auth・@auth/core）。現在の版で既知の未修正の GHSA は無い。
  - `client/package-lock.json` は next-auth 5.0.0-beta.32、`@auth/core` 0.41.3。`@auth/core` は next-auth から exact で依存しているので、next-auth を固定すれば `@auth/core` も固定される。
  - 使い方: `client/src/auth.ts`（Google provider のみ、`session.strategy: "jwt"`、DB adapter なし）、Route Handler、サーバー側の `auth()` 2 ファイル（3 か所: `client/src/server/collab/createCollabApiDeps.ts` に 1 か所、`client/src/server/share/createShareApiDeps.ts` に 2 か所）、`next-auth/react` の `SessionProvider`・`useSession`・`signIn`、型の拡張 `client/src/types/next-auth.d.ts`、テストのモック（`jest.setup.ts` など）。`next-auth`（`next-auth/react` などのサブパスを含む）を直接 import（`jest.mock` と型の module 宣言を含む）するのは 15 ファイル（`client/src` の 14 と `client/jest.setup.ts`）、`@/auth` 経由を含めると 20 ファイル（`client` で `grep -rlE "['\"](next-auth[^'\"]*|@/auth)['\"]" src jest.setup.ts` で数えた。前者はパターンから `|@/auth` を除いたもの）。
  - client の依存のうち、主要なフレームワーク（`next` 16.4.6・`react` 19.3.1・`react-dom` 19.3.1 など）と SDK（`@anthropic-ai/sdk` 1.14.0・`openai` 7.64.0）は exact pin。ほかはキャレットなどの範囲指定が多い（dependencies は exact 5・範囲 9、devDependencies は exact 2・範囲 14）。
  - `.github/dependabot.yml` の `/client` は週次で、`groups` も `ignore` も無い。プレリリースの次の版を Dependabot が PR にするかは、公式 docs で確かめられていない。
  - リポジトリは public で、Dependabot alerts は有効（`gh api repos/poteto317/draw-my-map/vulnerability-alerts` が 204）、automated security fixes（security update PR）も有効。未解決の alerts は 15 件（cross-spawn・glob・minimatch。client と collab-worker）で、next-auth・`@auth/core` のものは無い。
  - `/client` の version update PR は `open-pull-requests-limit: 5` に達している（開いている version update PR は #114 openai・#108・#101・#62・#61 の 5 件）。上限に達している間は新しい version update PR が来ない。exact pin の `openai` にも version update PR は来ているので、exact pin でも version update PR は止まらない（プレリリースで来るかは未確認）。
  - CI は `npm audit` を実行しない。
  - `@auth/core` 0.41.3 の依存は `@panva/hkdf` ^1.2.1、`jose` ^6.0.6、`oauth4webapi` ^3.3.0、`preact` 10.24.3、`preact-render-to-string` 6.5.11。next-auth を固定しても、範囲指定のこれらは lockfile の作り直しで動きうる。
  - `SECURITY.md` は英語で、Supported versions・Reporting・Local credentials and deployment・Response headers の節があり、依存の版の方針の節は無い。
  - `docs/architecture/overview.md` の 91 行目（技術スタックの表）に「Auth.js / next-auth ^5」とある。
  - `docs/testing/browser-test-cases.md` の認証に関わるケースは、AP-01（Google でログインして共有を開始）、AP-02（別プロファイルで閲覧リンクを開く）、AQ-01（comment リンクを別プロファイルで開き、ログインして投稿・解決する）、AR-01（2 ブラウザで同時編集する）。前提の設定は `docs/setup/share-setup.md`（3 節の Google OAuth、4 節の D1／R2、4.3・4.4 節の共同編集）。ログアウトだけを確かめるケースは無い。

## 要件

1. `client/package.json` の next-auth の指定を `"5.0.0-beta.32"`（キャレット無しの exact）にする。
2. `client/package-lock.json` を `package.json` と同期させる。差分は `packages[""]` の next-auth の指定 1 行だけにする（解決済みの版は 5.0.0-beta.32 のままで、`@auth/core` も 0.41.3 のまま）。
3. `SECURITY.md` に、next-auth の版の方針の節を英語で足す（内容は「方針」の項）。版の番号は書かず、今の版は `client/package.json` を正とする。
4. `docs/architecture/overview.md` の技術スタックの表の「next-auth ^5」を、「Auth.js / next-auth（exact pin。版は `client/package.json`、方針は `SECURITY.md`）」の形に直す。版の番号は書かない。
5. `ROADMAP.md` の「現在地」に「ロードマップ外・かんばん #103」の行を足す（#101・#102 と同じ扱い）。
6. 完了条件: 方針が `SECURITY.md` に記録され、`client/package.json` の指定がその方針と一致している（キャレットもチルダも無い）。`npm ci` と `npm run verify` が通る。
7. PR 作成時に、Better Auth への移行を判断するカードをかんばんの Todo に起票し、カード番号を PR 本文と `ROADMAP.md` の #103 の行に書く（内容は「起票するカード」の項）。

## 方針

### 版の固定

- `cd client` で `npm install next-auth@5.0.0-beta.32 --save-exact` を実行する（または `package.json` を手で直してから `npm install`）。`npm audit fix` は使わない（next-auth 以外の依存まで動くため）。
- `git diff client/package-lock.json` で、差分が `packages[""]` の `"next-auth": "5.0.0-beta.32"` の 1 行だけであることを確かめる。ほかの行が動いた場合は原因を調べ、意図しない更新を入れない。
- 同期の確認は `rm -rf node_modules && npm ci` で行う（L-1599）。

### SECURITY.md に足す節（英語）

`## Dependency version policy` を `## Local credentials and deployment` の後、`## Response headers` の前に新設する（運用上の注意の節に続け、アプリの設定の詳細である Response headers を最後に残す）。その下に `### next-auth (Auth.js)` を設け、次を書く。

- next-auth は `client/package.json` で exact pin する（キャレットもチルダも付けない）。今の版は `client/package.json` を正とし、この節には版の番号を書かない。`@auth/core` は next-auth から exact で依存するので、合わせて固定される。`@auth/core` 自身の依存（`jose`・`oauth4webapi`・`@panva/hkdf` など）は範囲指定なので、lockfile が変わるたびに動きうる。どの lockfile の差分でも、それらの変化を確かめる。
- 理由: 5.0.0 の安定版が無く、beta の間は破壊的変更が入りうる。認証（Google ログインと、共有・共同編集の所有者／参加者の識別）を無確認の更新で壊さないため。
- 更新のきっかけ:
  - 主: Dependabot alerts と security update PR（next-auth・`@auth/core` の GHSA）。alerts の通知は GitHub の Watch（Custom → Security alerts）で受ける。
  - 補助: Dependabot の version update PR。`open-pull-requests-limit` の上限に達している間などは来ないことがあるので、これだけには頼らない。
  - 上流のリリース: nextauthjs/next-auth の Releases を GitHub の Watch（Custom → Releases）で通知を受ける。
- Dependabot の next-auth の PR はそのままマージせず、下の手順で確かめる。Dependabot の PR は、そのブランチで手順 1 と 3〜6 を行う（手順 2 は、lockfile の差分が手順 3 を満たさないときだけ行う）。ブランチを checkout したら、手順 3 の前に `npm ci` を実行する。
- 更新の手順（コマンドはすべて `client` で実行する）:
  1. 上流の changelog（リリースノート）と GHSA を読み、破壊的変更とセキュリティ修正を確かめる。`npm audit --omit=dev` を実行し、next-auth・`@auth/core` と、その依存の木に出ている指摘を確かめる。
  2. `npm install next-auth@<version> --save-exact`。
  3. `git fetch origin && git diff --merge-base origin/main -- package-lock.json` で lockfile の差分を確かめる（作業ツリーを `origin/main` との分岐点と比べる。手動の更新のコミット前でも Dependabot のブランチでも、そのブランチで変えた差分だけが出る。`git diff main` はローカルの main が古いときや分岐後に main へ別の依存更新が入ったときに無関係の差分が混ざり、三点の `origin/main...HEAD` は作業ツリーを含まないので使わない）。手順 3 は次の下位の箇条書きにする。
     - 動いてよいのは next-auth の依存の木のパッケージだけ。パッケージごとに、`npm explain <pkg>` で next-auth から辿れるか、`npm ls --all` の出力の `next-auth@…` の下にあるかで確かめる（`deduped` と表示される peer の `next`・`react` は木に含めない。`npm ls next-auth --all` は next-auth までの経路しか出さないので使わない）。
     - それ以外が動いたら原因を調べ、意図しない更新を入れない。
     - lockfile から消えたパッケージは更新後には `npm explain` できないので、更新前の木（例: main での `npm ls --all`）で next-auth の木にあったことを確かめる。
     - 動いたパッケージの公開日を `npm view <package>@<version> time` で確かめ、公開から 7 日以内の版は、理由（GHSA の修正など）が無ければ入れない（7 日は目安）。
     - `@auth/core` の依存（`jose` など）も含めて確かめる。
     - 続けて（独立した行で）`rm -rf node_modules && npm ci` を通す。
  4. `npm run verify`。
  5. 実地確認: `docs/testing/browser-test-cases.md` の AP-01（Google ログインと共有の開始）、AP-02（閲覧リンク）、AQ-01（ログインしてコメントの投稿・解決）、AR-01（2 ブラウザの共同編集）を行い、あわせてログアウトを確かめる（所有者と参加者の識別を含む）。前提の設定は `docs/setup/share-setup.md` を参照する。
  6. PR を作り（まだ無ければ）、その CI が通ることを確かめる。
- 5.0.0 の安定版が出たら、同じ手順で上げる（exact pin のまま）。
- Auth.js は Better Auth の一部になった。別のライブラリ（Better Auth など）への移行は、別のカードで判断する。
- 英文の言い回しは "is pinned to an exact version"・"Test in a real browser"・"based on GitHub Security Advisories" などとし、手順の前置きは "Update steps (run commands in `client/`):" の 1 行にする。

### Dependabot

- `.github/dependabot.yml` には `ignore` を入れない。next-auth の更新 PR が来たら、上の手順で手動で確かめてからマージする。version update PR は上限などで来ないことがあるので、Dependabot alerts・security update PR と上流の Releases の通知で気付く運用を `SECURITY.md` に書く。`open-pull-requests-limit` は変えない。

### 起票するカード

PR 作成時に、次のカードをかんばんへ起票する。

- 題名: 認証基盤を next-auth（Auth.js）から Better Auth へ移すかを決める
- プロジェクト: https://scrum-board-ajs5phscdq-an.a.run.app （project=5）の Todo
- 種別・重要度: 調査・判断（重要度 低）。上流は既存の利用者へのセキュリティ修正を続けると告知しており、今の版に既知の未修正の GHSA も無いので、急ぐ理由は無い。
- 背景:
  - 上流の告知（Auth.js は Better Auth の一部になり、新規は Better Auth を勧める。既存の利用者にはセキュリティ修正と緊急の修正を続ける。https://better-auth.com/blog/authjs-joins-better-auth 、2025-09-22）。
  - next-auth 5.0.0 の安定版が無く、このアプリは beta を exact pin で使っている。
  - beta の公開間隔は約 1.5〜6 か月（beta.28 2025-05-10 〜 beta.32 2026-07-20）。
- 判断材料:
  - 使っている範囲: `next-auth` を直接 import するのは 15 ファイル、`@/auth` 経由を含めると 20 ファイル（数え方は背景の項）。
  - 構成: JWT セッション（`session.strategy: "jwt"`）、DB adapter 無し、Google provider のみ。
  - 利用者の識別子: Google の `sub` を `owner_user_id` などとして D1 に保存している（`docs/setup/share-setup.md` の 41 行目「`owner_user_id`: Auth.js の Google `sub` をそのまま格納する不透明な文字列」、114・128・149 行目の `recipient_user_id`／`actor_user_id`／`user_id`）。移行後も同じ値を得られるか。
  - サーバー側の `auth()` の置き換え（`client/src/server/collab/createCollabApiDeps.ts`、`client/src/server/share/createShareApiDeps.ts`）。
  - Jest のモック（`client/jest.setup.ts` など）の書き直し。
  - 移行時に既存のログイン（セッション）が切れること。
  - 上流（next-auth・`@auth/core`）のセキュリティ修正が続いているか（GHSA と Releases）。
- 完了条件: 移行するか否かを決め、その根拠を文書に記録する。移行する場合は、実装のカードを分けて起票する。
- 起票したカードの番号を、PR 本文と `ROADMAP.md` の #103 の行に書く。
- カード本文に資格情報（OAuth のクライアント ID・シークレット、トークンなど）や個人情報（メールアドレス、Google の `sub` の実値など）を書かない。

## 決めたこと

- **next-auth を exact pin（`"5.0.0-beta.32"`）し、更新は手動で確かめる方針を `SECURITY.md` に書く。**（ユーザーの決定）キャレットのままだと次の beta へ無確認で上がりうる。認証基盤も、フレームワーク（`next`・`react`・`react-dom`）や SDK（`@anthropic-ai/sdk`・`openai`）と同じく exact pin にする。現在の版に既知の未修正の GHSA は無いので、版は上げずに固定だけを行う。
- **Better Auth への移行はこのカードでは行わない。移行を検討する別カードを Todo に起票する（PR 作成時）。**（ユーザーの決定）上流は既存の利用者へのセキュリティ修正を続けると告知しており、直ちに移行する必要は無い。移行は認証の入れ替えで影響が大きいので、別カードで比較と判断を行う。
- **`SECURITY.md` の追記は既存に合わせて英語で書く。**（ユーザーの決定）
- **`SECURITY.md` と `docs/architecture/overview.md` には版の番号を書かず、今の版は `client/package.json` を正とする。** 版を写すと、更新のたびに写した先の直し漏れが出るため（L-591）。
- **Dependabot に `ignore` は入れない。** 更新 PR は版の変化に気付く手段として残し、マージ前に手動で確かめる。version update PR は上限（`open-pull-requests-limit: 5`、今は埋まっている）などで来ないことがあり、プレリリースの PR が来るかも未確認なので、主なきっかけは Dependabot alerts と security update PR（有効になっている）にし、上流の Releases の通知を併せて受ける。CI は `npm audit` を実行しないので、更新の前に `npm audit --omit=dev` を手で実行する。
- **手順 3 の公開日の目安を 7 日にする。** Dependabot の `cooldown` 設定と同じ考え方で、公開直後の版の取り込み（乗っ取られた版などを含む）を避けるための目安。GHSA の修正など緊急の修正は例外として入れてよい。
- **4.x（`latest` の 4.24.15）へは下げない。** 5 系の API（`auth()`、`client/src/auth.ts` の設定の形）を使っており、下げると書き直しが必要になるため。

## テスト

- 設定と文書の変更なので、新しいユニットテストは作らない。
- `client` で次を確かめる。
  - `node -e 'const v=require("./package.json").dependencies["next-auth"];if(v!=="5.0.0-beta.32"){console.error(v);process.exit(1)}'` で、指定が `5.0.0-beta.32` と等しい（キャレットもチルダも無い）こと。
  - `git diff package-lock.json` の差分が `packages[""]` の next-auth の 1 行だけであること。
  - `npm ls next-auth @auth/core` で next-auth 5.0.0-beta.32、`@auth/core` 0.41.3 が解決されていること。
  - `rm -rf node_modules && npm ci` が通ること。
  - `npm run verify` が通ること。
- リポジトリのルートで、`grep -nE "5\.0\.0-beta|\^5" SECURITY.md` と `sed -n 91p docs/architecture/overview.md | grep -E "5\.0\.0-beta|\^5"` が何も出さないこと（版の番号を写していない）。`SECURITY.md` に「exact pin」と「`client/package.json`」が書かれていること。
- PR で CI（#102 で追加した `client`・`collab-worker` のジョブ）が通ること。

## 変更するファイル

- `client/package.json`（next-auth の指定を exact に）
- `client/package-lock.json`（`packages[""]` の指定 1 行）
- `SECURITY.md`（`Dependency version policy` の節）
- `docs/architecture/overview.md`（技術スタックの表の next-auth を exact pin の記述に。版の番号は書かない）
- `ROADMAP.md`（「現在地」に #103 の行）

## 対象外

- Better Auth などへの移行（別カードで判断。PR 作成時に Todo へ起票する）
- next-auth の版の更新（現在の版に既知の未修正の GHSA が無いため、固定だけを行う）
- `.github/dependabot.yml` の変更（`ignore`・`groups` は入れず、`open-pull-requests-limit` も変えない）
- next-auth 以外の依存の版の方針（キャレットが残る他の依存の扱いは、このカードでは決めない）
- 既存の未解決の Dependabot alerts 15 件（cross-spawn・glob・minimatch。client と collab-worker）。既存の関連カード「npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch を解消する」で扱う。
