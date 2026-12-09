# Node.js のバージョンを engines と .nvmrc で固定する（#108）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `chore/node-engines`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `client`・`collab-worker` の `package.json` に `engines.node` を足し、`client` の `@types/node` を実行の Node（24）のメジャーに合わせ、ルートの `.nvmrc`・手順書と一致させる（カード #108）。

**Architecture:** アプリのコードは変えない。`package.json`・lockfile・`.github/dependabot.yml`・手順書・`ROADMAP.md` だけ。

**Tech Stack:** npm、Node 24（ルートの `.nvmrc`）、TypeScript 5、Dependabot

**設計:** `docs/superpowers/specs/2026-12-09-node-engines-design.md`

## Global Constraints

- `engines` の値は両ディレクトリとも `"node": ">=24 <25"`（`.nvmrc` の `24` と同じメジャー。パッチ・マイナーは範囲に含む。「固定」はメジャーを 24 に限る意味で使う。L-1889）。`package.json` の `devDependencies` の後ろ（`overrides` があればその前）に置く。
- `.npmrc` を作らない（`engine-strict` にしない。警告だけ）。
- `.nvmrc` はルートの 1 つだけ。各ディレクトリに写しを置かない。
- `client` の `@types/node` は `^24`。`collab-worker` に `@types/node` を足さない。
- lockfile の差分は、`packages[""]` の `engines`・`devDependencies` の行と、`@types/node`・`undici-types` の版だけ（ほかのパッケージの版が変わらないこと）。確認は次のコマンドで行う（`<dir>` は `client` か `collab-worker`。`<dir>` の中で実行）:

  ```sh
  git show HEAD:<dir>/package-lock.json > /tmp/old-lock.json && node -e 'const a=require("/tmp/old-lock.json").packages,b=require("./package-lock.json").packages;const ks=new Set([...Object.keys(a),...Object.keys(b)]);let n=0;for(const k of [...ks].sort()){if(!k)continue;const x=a[k]?.version,y=b[k]?.version;if(x!==y){n++;console.log(`${k}: ${x??"(なし)"} → ${y??"(なし)"}`)}}console.log(`変更 ${n} 件`)' && rm /tmp/old-lock.json
  ```
- 手順の正本は `docs/development/developer-guide.md` の「1.1 必要なもの」。`.github/dependabot.yml` のコメントは理由 1 行と、この節への参照だけにする（揃える場所の一覧を写さない。L-355・L-1538）。
- 文書の文は通常の日本語で書く。
- `npm audit fix` は使わない。`npm ci`・`npm install` の結果に `EBADENGINE` が出ないこと（Node 24 で）。
- 一時ファイル（`/tmp/old-lock.json`、`coverage/`、確認用の写し）は残さない。

---

### Task 1: client の engines と @types/node

**Files:**
- Modify: `client/package.json`
- Modify: `client/package-lock.json`

- [ ] **Step 1: 変更前の記録** — `node -v`（v24 であること）、`npm ls @types/node`（26.6.6）を報告に書く。
- [ ] **Step 2: @types/node を下げる** — `client` で `npm install --save-dev @types/node@^24`。`package.json` の指定が `"^24"`（`npm` が `^24.x.y` と書いたら `^24` に直して `npm install` をもう一度）であること。
- [ ] **Step 3: engines を足す** — `client/package.json` に `"engines": { "node": ">=24 <25" }` を Global Constraints の位置に足し、`npm install` で lockfile の `packages[""]` に反映する。出力に `EBADENGINE` が無いこと。
- [ ] **Step 4: 差分の確認** — Global Constraints のコマンドで、版が変わったのが `node_modules/@types/node`（24 系へ）と `node_modules/undici-types`（`@types/node@24` の要求する版へ）だけであること。`git diff client/package-lock.json` の `packages[""]` の変化が `engines` と `@types/node` の指定だけであること。`npm ls @types/node` が 24 系であること（`invalid` が無いこと）。
- [ ] **Step 5: 型チェック** — `npx tsc --noEmit` がエラー無く通ること。エラーが出たら、そのエラーが Node 25/26 だけの API の使用によるものかを調べて報告する（勝手にアプリのコードを直さない。BLOCKED で返す）。
- [ ] **Step 6: verify** — `npm run verify` が成功すること（テスト件数を報告に書く）。
- [ ] **Step 7: npm ci** — `rm -rf node_modules && npm ci` が `EBADENGINE` 無しで終わり、`npm ls @types/node` が 24 系（`invalid` 無し）で、`npx tsc --noEmit` がもう一度通ること。

### Task 2: collab-worker の engines と engines の効き方の確認

**Files:**
- Modify: `collab-worker/package.json`
- Modify: `collab-worker/package-lock.json`

- [ ] **Step 1: engines を足す** — `collab-worker/package.json` の `devDependencies` の後ろ、`overrides` の前に `"engines": { "node": ">=24 <25" }` を足し、`npm install` で lockfile の `packages[""]` に反映する。`EBADENGINE` が無いこと。
- [ ] **Step 2: 差分の確認** — Global Constraints のコマンドで「変更 0 件」（版は変わらない）であること。`git diff collab-worker/package-lock.json` が `packages[""]` の `engines` だけであること。
- [ ] **Step 3: 検証** — `npm run typecheck`、`npm test`（件数を報告に書く）、`rm -rf node_modules && npm ci`（`EBADENGINE` 無し）。
- [ ] **Step 4: engines が警告で効くことの確認** — リポジトリの外の一時ディレクトリ（例: `$(mktemp -d)`）に `collab-worker/package.json` と `package-lock.json` を写し、写しの `engines.node` だけを `>=99` に書き換えて `npm ci --ignore-scripts` を実行する。出力に `EBADENGINE` の警告が出て、終了コードが 0 であること（警告だけでインストールは止まらない）を報告に書き、一時ディレクトリを消す。`engine-strict` は付けない。

### Task 3: Dependabot・手順書・ROADMAP

**Files:**
- Modify: `.github/dependabot.yml`
- Modify: `docs/development/developer-guide.md`
- Modify: `ROADMAP.md`

**前提:** Task 1・2 の報告（`@types/node` の解決版、テスト件数）。

- [ ] **Step 1: Dependabot** — `.github/dependabot.yml` の `/client` の項目（`open-pull-requests-limit: 5` の後ろ）に次を足す。

  ```yaml
    ignore:
      # @types/node は実行に使う Node（ルートの .nvmrc）のメジャーに合わせる。メジャーは Node と一緒に手で上げる（手順は docs/development/developer-guide.md の「1.1 必要なもの」）。
      - dependency-name: "@types/node"
        update-types:
          - version-update:semver-major
  ```
  上のスニペットは Markdown の都合で行頭に 2 スペース足してある。ファイルでは `ignore:` を行頭 4 スペース（`schedule:` と同じ階層）、`- dependency-name` を 6 スペース、`update-types:` を 8 スペース、`- version-update:semver-major` を 10 スペースにする。`ruby -ryaml -e 'YAML.load_file(".github/dependabot.yml")'` か `node -e` の YAML 読み込みが無ければ `python3 -c 'import yaml'` などで構文を確かめる（使えるものが無ければ目視でインデントを確かめたと書く）。
- [ ] **Step 2: 手順書** — `docs/development/developer-guide.md` の「1.1 必要なもの」の Node.js の行の直後に、次の行を足す（下の文面は雛形。最終版は `docs/development/developer-guide.md` を正本とする。実装後の最終レビューと SRP の周回で、揃える場所に版の行と README の 2 か所を加え、漏れの確認の grep と Dependabot の項目を子項目に分けた）。

  ```markdown
  - Node のメジャーを上げるときは、ルートの `.nvmrc`、`client/package.json` と `collab-worker/package.json` の `engines.node`、`client/package.json` の `@types/node` を同じメジャーに揃えます（`@types/node` のメジャー更新は Dependabot の対象外にしています。`.github/dependabot.yml` の `ignore` は Node のメジャーを上げた後もそのまま残します）。
  ```
- [ ] **Step 3: ROADMAP** — 「現在地」の #107 の行の後に次の行を足す（文中の `24.x.y` は Task 1 の `npm ls @types/node` の実測の版に置き換える。テスト件数は書かない）。「最終更新」は今日の日付（`date +%F`）。

  ```markdown
  - #108（Node.js のバージョンの固定）が完了（ロードマップ外・かんばん #108）。`client/package.json`・`collab-worker/package.json` に `engines.node`（`>=24 <25`。ルートの `.nvmrc` の 24 と同じメジャー）を足し、`client` の `@types/node` を `^26` から `^24`（24.x.y）に下げた。`engines` は警告だけで、`engine-strict` にはしていない（CI は `.nvmrc` の Node で動く）。`.github/dependabot.yml` で `@types/node` のメジャー更新を無視し、Node のメジャーを上げるときに揃える場所を `docs/development/developer-guide.md` の「1.1 必要なもの」に書いた。`.nvmrc` と手順書の Node 24 は #102 で対応済み。client の `npm run verify`・`npm ci`、collab-worker の typecheck・Jest・`npm ci`、版の合わない `engines` で `EBADENGINE` の警告が出ることで確認済み。Dependabot の `ignore` が実際に `@types/node` のメジャーの PR を止めるかの確認は未実施。
  ```
- [ ] **Step 4: 写しの確認** — リポジトリのルートで次を流し、ヒットした行ごとに、この変更で古くなる記述かを判断して報告に書く（想定: `README.md:179`・`collab-worker/README.md:72`・`docs/development/developer-guide.md` は Node 24 と `.nvmrc` の参照で変更不要。ROADMAP の過去の行は記録で変更不要）。

  ```sh
  grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=superpowers --exclude-dir=.claude -e "Node.js 2" -e "Node 2" -e "nvmrc" -e "engines" -e "@types/node" --include=*.md --include=*.yml .
  ```
- [ ] **Step 5:** `git status --short` と `git diff --stat` を報告に書く（変わったのは Task 1〜3 のファイルと、未追跡の設計書・計画だけ）。
