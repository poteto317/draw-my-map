# Node.js のバージョンを engines と .nvmrc で固定する（#108）設計

- かんばん: https://scrum-board-ajs5phscdq-an.a.run.app/items/108?project=5
- 確認した知見: L-591・L-355（同じ事実の写しが一部古いまま残る）、L-1538（Dependabot の更新の単位）、L-1889（固定と書いて実際は範囲指定）。

## 背景

カードの起票時点（2026-12-05、main a07850f4）の指摘は次の 3 点だった。

1. `client` と `collab-worker` の `package.json` に `engines` が無い。
2. `.nvmrc` が無い。
3. 手順書 `docs/development/developer-guide.md:17` は「Node.js 20 以上」と書くが、開発環境は v24 で、`client` の `@types/node` は `^26`。

その後、#102（CI の追加）で次を済ませている。

- ルートの `.nvmrc`（`24`）を Node の版の正本にした。CI（`.github/workflows/ci.yml`）の `actions/setup-node` は `node-version-file: .nvmrc` で読む。
- 手順書（`docs/development/developer-guide.md:17`、`README.md:179`、`collab-worker/README.md:72`）を「Node.js 24（リポジトリのルートの `.nvmrc`。CI と同じ）」に揃えた。

残っているのは次の 2 点。

- `client/package.json`・`collab-worker/package.json` に `engines` が無い。
- `client` の `@types/node` が `^26`（lockfile は 26.6.6）で、実行に使う Node 24 と型が合っていない（Node 26 で入った API を型の上では使えてしまう）。

`collab-worker` は `@types/node` を直接の依存に持たない。Worker の実行環境は workerd で、`tsconfig.json` の `types` は `@cloudflare/workers-types` と `jest` だけ。lockfile にある `@types/node`（26.6.11 など）は jest などの推移的な依存で、型チェックの対象に入らない。

## 要件

1. `client/package.json` と `collab-worker/package.json` に `"engines": { "node": ">=24 <25" }` を足す（`.nvmrc` の `24` と同じメジャーに固定する。`collab-worker` が使う wrangler 4 の要件 22.12 以上も満たす）。
2. `client` の `@types/node` を `^24` に下げる（`npm install --save-dev @types/node@^24`。lockfile の差分は `@types/node` とその依存（`undici-types`）だけであることを確かめる）。
3. `.github/dependabot.yml` の `/client` に、`@types/node` のメジャー更新を無視する `ignore`（`dependency-name: "@types/node"`、`update-types: ["version-update:semver-major"]`）を足す。`ignore` が無いと `@types/node` 25・26 のメジャー更新の PR が毎週来て、`.nvmrc` の Node と型がまたずれるため（next-auth の版を `ignore` しなかった #103 とは目的が違う。#103 は版の更新を止めないための判断で、今回は実行の Node のメジャーに型を合わせ続けるため。L-1538・L-1380 の「ignore しない」は audit の指摘の抑止や peer の衝突の押し通しの話で、ここは version updates のメジャーだけを止め、手で上げる手順を手順書に書く）。コメントは理由 1 行と、手順の正本（`docs/development/developer-guide.md` の「1.1 必要なもの」）への参照だけにし、揃える場所の一覧は写さない（L-355・L-1538）。
4. 手順書に、Node のメジャーを上げるときの手順を 1 か所だけ書く。正本は `docs/development/developer-guide.md` の「1.1 必要なもの」。揃える場所は、ルートの `.nvmrc`、両ディレクトリの `engines.node`、`client` の `@types/node`、「1.1 必要なもの」の Node.js の版、`README.md` と `collab-worker/README.md` の Node.js の行（README の 2 か所は `.nvmrc` を参照しつつ版の数字も書いているため、記述は今のまま残して一覧に含める）。あわせて、漏れの確認に使う grep と、Dependabot の `ignore` は Node のメジャーを上げた後も残すことを書く（設計書の「テスト」の grep は今回の変更で古くなる記述の確認用で、手順書の grep とは目的が違う）。
5. 検証: `client` の `npm run verify`、`collab-worker` の typecheck と Jest、両ディレクトリの `npm ci` が Node 24 で警告（`EBADENGINE`）なしに通ること。`engines` の効き方を、版の合わない Node で `npm ci` したときに `EBADENGINE` の警告が出ることで確かめる（手元に別の Node が無ければ、`engines` を一時的に `>=99` にした写し（リポジトリの外）で `npm ci` を実行し、警告 `EBADENGINE` が出てインストール自体は終わることを確かめる。`engine-strict` は付けない。リポジトリには残さない）。
6. `ROADMAP.md` の「現在地」に #108 の行を足す。

## 方針

- `engines` は警告だけにする（`.npmrc` に `engine-strict=true` を置かない）。理由: CI は `.nvmrc` の Node で動き、手元の版のずれは `EBADENGINE` の警告で気づける。`engine-strict` にすると、Dependabot など Node の版を選べない実行環境で `npm ci` が止まる恐れがある。
- `engines` の書き方は `>=24 <25`（`^24` と同じ意味だが、範囲であることが読み取りやすい形）。「固定」は「メジャーを 24 に限る」の意味で、パッチ・マイナーは範囲に含む（L-1889）。
- `@types/node` は `^24`（範囲指定）。Node 24 のマイナーで足された API の型はマイナーの更新で入る。

## テスト

- `client`: `npm ci` で `EBADENGINE` が出ないこと、`npm run verify`、`npx tsc --noEmit`（`@types/node` を下げて型エラーが出ないこと）。
- `collab-worker`: `npm ci`、`npm run typecheck`、`npm test`。
- `npm ls @types/node`（client）で 24 系に解決されていること。
- 写しの確認: `grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=superpowers --exclude-dir=.claude -e "Node.js 2" -e "Node 2" -e "nvmrc" -e "engines" -e "@types/node" --include=*.md --include=*.yml .` で、古くなる記述が無いこと（`package.json` はこの変更で直接編集するため対象外。実装プランの Task 3 Step 4 と同じコマンド）。

## 決めたこと

- `.nvmrc` はルートの 1 つだけ（#102 の正本を維持）。各ディレクトリに写しを置かない。
- `engines` は警告だけ（`engine-strict` にしない）。
- `client` の `@types/node` を `^24` に下げ、Dependabot で `@types/node` のメジャー更新を無視する。
- `collab-worker` には `@types/node` を足さない（Worker の型は `@cloudflare/workers-types`）。
- カードの「手順書の記載を揃える」は #102 で済んでいるため、Node のメジャーを上げるときに揃える場所の一覧を足すだけにする。
