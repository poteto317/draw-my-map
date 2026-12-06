# 認証基盤 next-auth のプレリリース版の扱いを決める（#103）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `chore/next-auth-version-policy`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `client/package.json` の next-auth の指定をキャレット付き（`^5.0.0-beta.32`）から exact pin（`5.0.0-beta.32`）にし、版の方針（固定する理由、更新のきっかけ、更新の手順）を `SECURITY.md` に英語で記録する。版は上げない（カード #103）。

**Architecture:** 依存の指定（`client/package.json`・`client/package-lock.json` の `packages[""]` の 1 行）と文書（`SECURITY.md`・`docs/architecture/overview.md`・`ROADMAP.md`）の変更だけ。ソースコード、テスト、`.github/dependabot.yml` は変えない。

**Tech Stack:** npm 11（ローカルは Node.js 24・npm 11.12.1 で確認）、next-auth 5.0.0-beta.32、`@auth/core` 0.41.3、GitHub Dependabot

**設計:** `docs/superpowers/specs/2026-12-06-next-auth-version-policy-design.md`

## Global Constraints

- 設計書が正本。
- `npm audit fix` は使わない（next-auth 以外の依存まで動くため。L-1599）。
- next-auth の版は上げない（解決済みの版は 5.0.0-beta.32、`@auth/core` は 0.41.3 のまま）。
- `client/package-lock.json` の差分は `packages[""]` の `"next-auth"` の指定 1 行（`"^5.0.0-beta.32"` → `"5.0.0-beta.32"`）だけ。ほかが動いたら原因を報告して止まる（勝手に戻さない）。
- `SECURITY.md` と `docs/architecture/overview.md` には版の番号（`5.0.0-beta…`・`^5`）を書かない。今の版は `client/package.json` を正とする（L-591）。
- `SECURITY.md` の追記は英語、ほかの文書は日本語。
- `.github/dependabot.yml` は変えない（`ignore`・`groups` を入れず、`open-pull-requests-limit` も変えない）。
- 新しいユニットテストは作らない（設定と文書の変更のため）。検証はコマンドの結果で行う。
- 設計書の「起票するカード」（Better Auth への移行を判断するカード）の起票は、実装タスクでは行わない。PR 作成時（`pr-ja`）にメインセッションが起票し、番号を PR 本文と `ROADMAP.md` の #103 の行に書く（Task 4 の Step 1 の「PR 作成時の差し替え」）。メインセッションは実装の完了時に、この宿題（カードの起票、ROADMAP の仮の文言の差し替え、PR 本文への番号の記載）を `.claude/dev-flow/state.json` の `prTodo` に残し、終えたら消す。差し替えの完了の条件は、リポジトリのルートで `grep -cE "移行検討カードは PR 作成時に起票|PR の CI での確認は未実施" ROADMAP.md` が `0` になること。`pr-merge` の前にメインセッションがこれを確かめ、`0` でなければマージしない。
- **コミットしない。**

## 気をつける知見 ID

- L-1599: npm audit の修正の受け入れをローカルの `npm install` 前提にすると、CI の `npm ci` とずれる。`rm -rf node_modules && npm ci` と PR の CI で同期を確かめる。
- L-1380: 依存の脆弱性を ignore で無視すると担当が消える。`.github/dependabot.yml` に `ignore` を入れない根拠。
- L-1538: peer で結ばれた依存の Dependabot の断片 PR を単独でマージしない。next-auth の更新 PR は `SECURITY.md` の手順で確かめてから取り込む。
- L-591: 版の番号を文書に写すと、更新のたびに直し漏れが出る。

---

### Task 1: next-auth を exact pin にする

**Files:** 変更 `client/package.json`、`client/package-lock.json`（作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`）

- [x] **Step 1: 現状を確かめる（RED 相当）** — `client` で次を実行する。

```sh
node -e 'const v=require("./package.json").dependencies["next-auth"];if(v!=="5.0.0-beta.32"){console.error(v);process.exit(1)}'; echo "exit=$?"
npm ls next-auth @auth/core
```

期待: 1 つ目は `^5.0.0-beta.32` を出して `exit=1`。2 つ目は `next-auth@5.0.0-beta.32` と、その下の `@auth/core@0.41.3`。

- [x] **Step 2: exact pin にする** — `client` で実行する。`npm audit fix` は使わない。

```sh
npm install next-auth@5.0.0-beta.32 --save-exact
```

`client/package.json` の 27 行目が `"next-auth": "5.0.0-beta.32",` になる（キャレットもチルダも無い）。ほかの依存の指定は変えない。

- [x] **Step 3: 指定を確かめる（GREEN）** — Step 1 の 1 つ目のコマンドを再実行し、何も出さずに `exit=0` になることを確かめる。

- [x] **Step 4: lockfile の差分を確かめる** — `client` で次を実行し、出力の全行を報告に載せる。

```sh
git diff --numstat -- package.json package-lock.json
node -e 'const a=JSON.parse(require("child_process").execSync("git show HEAD:client/package-lock.json",{maxBuffer:1<<28})),b=require("./package-lock.json");const d=(x,y,p)=>{if(JSON.stringify(x)===JSON.stringify(y))return;if(x&&y&&typeof x==="object"&&typeof y==="object"){for(const k of new Set([...Object.keys(x),...Object.keys(y)]))d(x[k],y[k],p.concat(k));return}console.log(JSON.stringify(p),JSON.stringify(x),"->",JSON.stringify(y))};d(a,b,[])'
```

期待:

- `git diff --numstat` は `1	1	client/package.json` と `1	1	client/package-lock.json` の 2 行（パスはリポジトリのルートからの表示）。
- `node -e` の出力は次の 1 行だけ（HEAD の lockfile と JSON として比べ、値が違う場所を全部出す）。

```text
["packages","","dependencies","next-auth"] "^5.0.0-beta.32" -> "5.0.0-beta.32"
```

ほかの行が出たら、原因を報告して止まる（勝手に戻さない）。

- [x] **Step 5: CI と同じ手順で確かめる** — `client` で実行する。最初に `node -v` と `npm -v` を報告に載せる。

```sh
rm -rf node_modules && npm ci
npm ls next-auth @auth/core
npm audit --omit=dev --json | node -e 'const v=JSON.parse(require("fs").readFileSync(0)).vulnerabilities;console.log(Object.keys(v).join(" ")||"(none)");for(const n of ["next-auth","@auth/core"])if(v[n])console.log("NG",n)'
git diff --numstat -- package.json package-lock.json
```

期待:

- `npm ci` が ERESOLVE などのエラー無しで終わる。
- `npm ls` が `next-auth@5.0.0-beta.32` と `@auth/core@0.41.3`。
- `npm audit` の確かめで `NG` の行が出ない（2026-12-06 時点では 1 行目に `ws` だけが出る見込み。next-auth と無関係の既存の指摘で、このカードの対象外）。1 行目の内容を報告に載せる。
- `npm ci` の後も `git diff --numstat` が Step 4 と同じ 2 行（`npm ci` が lockfile を書き換えていない）。

**Interfaces:** `client/package.json` の dependencies の `next-auth` が `"5.0.0-beta.32"`（exact）。解決済みの版は next-auth 5.0.0-beta.32、`@auth/core` 0.41.3。Task 4 は Step 5 の `npm audit` の 1 行目と `npm ls` の結果を ROADMAP に使う。

---

### Task 2: SECURITY.md に版の方針の節を足す

**Files:** 変更 `SECURITY.md`（作業ディレクトリ: リポジトリのルート `/Users/mash/Desktop/draw-my-map`）

- [x] **Step 1: 現状を確かめる（RED 相当）** — 次を実行する。

```sh
grep -n "^##" SECURITY.md
grep -c "Dependency version policy" SECURITY.md
```

期待: 1 つ目は `## Supported versions`（3 行目）、`## Reporting a vulnerability`（7 行目）、`## Local credentials and deployment`（13 行目）、`## Response headers`（21 行目）の 4 行。2 つ目は `0`。

- [x] **Step 2: 節を足す** — `## Local credentials and deployment` の節の最後の箇条書き（`- If this repository became public, ...` の行）と空行の後、`## Response headers` の行の直前に、次の文書をそのまま挿入する（末尾に空行を 1 つ置き、`## Response headers` との間を 1 行空ける）。既存の節は変えない。

```markdown
## Dependency version policy

### next-auth (Auth.js)

`next-auth` is pinned to an exact version in `client/package.json` (no `^` or `~` range). `client/package.json` is the source of truth for the current version; this section intentionally does not repeat the version number. `@auth/core` is an exact dependency of `next-auth`, so it is pinned together with it. The dependencies of `@auth/core` itself (such as `jose`, `oauth4webapi`, and `@panva/hkdf`) use ranges and can move whenever the lockfile changes, so check them in every lockfile diff.

Why: there is no stable 5.0.0 release yet, and beta releases may include breaking changes. Authentication (Google sign-in, and identifying the owner and participants of shared and collaborative maps) must not be broken by an unreviewed update.

How updates are noticed:

- Primary: Dependabot alerts and Dependabot security update pull requests for `next-auth` and `@auth/core` (based on GitHub Security Advisories). Receive alert notifications by watching this repository on GitHub (Watch → Custom → Security alerts).
- Secondary: Dependabot version update pull requests. They may not arrive (for example, while `open-pull-requests-limit` is reached), so do not rely on them alone.
- Upstream releases: watch the releases of [nextauthjs/next-auth](https://github.com/nextauthjs/next-auth) on GitHub (Watch → Custom → Releases).

Do not add `next-auth` or `@auth/core` to `ignore` in `.github/dependabot.yml`, so that update pull requests keep signaling new versions. Do not merge a Dependabot pull request for `next-auth` as is; verify it with the steps below first. For a Dependabot pull request, run steps 1 and 3 to 6 on its branch; run step 2 only if its lockfile diff does not meet step 3. After checking out the branch, run `npm ci` before step 3.

Update steps (run commands in `client/`):

1. Read the upstream changelog (release notes) and the GitHub Security Advisories to check for breaking changes and security fixes. Run `npm audit --omit=dev` and check the findings for `next-auth`, `@auth/core`, and their dependency tree.
2. Run `npm install next-auth@<version> --save-exact`.
3. Check the lockfile changes with `git fetch origin && git diff --merge-base origin/main -- package-lock.json` (it compares the working tree with the branch point, so both uncommitted and committed changes are included):
   - Only packages in the `next-auth` dependency tree may change. To check a package, use `npm explain <package>` or look under `next-auth` in `npm ls --all` (peer dependencies shown as `deduped`, such as `next` and `react`, are not part of the tree).
   - If anything else changes, find the cause and do not include unintended updates.
   - A package removed from the lockfile cannot be checked with `npm explain` after the update, so check that it was in the `next-auth` tree before the update (for example, with `npm ls --all` on `main`).
   - For each package that moved, check its publish date with `npm view <package>@<version> time`. Do not accept a version published within the last 7 days without a reason (such as a fix for a GitHub Security Advisory); 7 days is a guideline, not a strict rule.
   - Include the dependencies of `@auth/core` (such as `jose`) in these checks.

   Then, run `rm -rf node_modules && npm ci`.
4. Run `npm run verify`.
5. Test in a real browser: run AP-01 (Google sign-in and starting a share), AP-02 (view link), AQ-01 (sign in, then post and resolve a comment), and AR-01 (collaborative editing in two browsers) in `docs/testing/browser-test-cases.md`, and also check signing out (including that the owner and participants are identified correctly). See `docs/setup/share-setup.md` for the required setup.
6. Open a pull request (if there is none yet) and make sure its CI checks pass.

When the stable 5.0.0 release is published, upgrade with the same steps and keep the exact pin.

Auth.js is now part of Better Auth. Migrating to another library (such as Better Auth) will be decided in a separate task.
```

- [x] **Step 3: 確かめる（GREEN）** — 次を実行する（期待件数は、上の文書を挿入した `SECURITY.md` で数えて確かめたもの。ローカルレビュー第 2 周の修正後と、PR レビューの修正後に数え直した値）。

```sh
grep -n "^##" SECURITY.md
grep -cE "5\.0\.0-beta|\^5" SECURITY.md
grep -c "exact pin" SECURITY.md
grep -c "client/package.json" SECURITY.md
git diff --numstat -- SECURITY.md
```

期待:

- 見出しは `## Supported versions`（3）、`## Reporting a vulnerability`（7）、`## Local credentials and deployment`（13）、`## Dependency version policy`（21）、`### next-auth (Auth.js)`（23）、`## Response headers`（57）の 6 行（括弧内は行番号）。
- `5\.0\.0-beta|\^5` は `0`（版の番号を写していない）。
- `exact pin` は `1`（最後から 2 つ目の段落の行だけ。冒頭の段落は "is pinned to an exact version" で、`exact pin` を含まない）、`client/package.json` は `1`（冒頭の段落の同じ行に 2 回出るため行数は 1。``Update steps (run commands in `client/`):`` の行は `client/package.json` を含まない）。
- `git diff --numstat` は `36	0	SECURITY.md`（追加だけで削除が無い）。

**Interfaces:** `SECURITY.md` の `## Dependency version policy` → `### next-auth (Auth.js)`。Task 3 の `docs/architecture/overview.md` から `SECURITY.md` を方針の参照先として指す。

---

### Task 3: 技術スタックの表から next-auth の版の番号を外す

**Files:** 変更 `docs/architecture/overview.md`（作業ディレクトリ: リポジトリのルート `/Users/mash/Desktop/draw-my-map`）

- [x] **Step 1: 現状を確かめる（RED 相当）** — 次を実行する。

```sh
grep -n "next-auth" docs/architecture/overview.md
sed -n 91p docs/architecture/overview.md | grep -cE "5\.0\.0-beta|\^5"
```

期待: 1 つ目は 91 行目の 1 行だけ。2 つ目は `1`。

- [x] **Step 2: 91 行目を直す** — 技術スタックの表（「1.3 技術スタックとコンパイラ・ビルド設定」）の「所有者認証」の行だけを変える。ほかの行（`Next.js 16.1.6` などの版）は変えない（対象外）。

変更前:

```markdown
| **所有者認証** | **Auth.js / next-auth ^5**（Google） | 共有・共同編集の所有者／参加者識別。未ログインでもローカル編集可 |
```

変更後:

```markdown
| **所有者認証** | **Auth.js / next-auth**（Google。exact pin。版は `client/package.json`、方針は `SECURITY.md`） | 共有・共同編集の所有者／参加者識別。未ログインでもローカル編集可 |
```

- [x] **Step 3: 確かめる（GREEN）** — 次を実行する。

```sh
grep -n "next-auth" docs/architecture/overview.md
sed -n 91p docs/architecture/overview.md | grep -cE "5\.0\.0-beta|\^5"
git diff --numstat -- docs/architecture/overview.md
```

期待: 1 つ目は 91 行目の 1 行だけで、内容が Step 2 の変更後と一致する。2 つ目は `0`。3 つ目は `1	1	docs/architecture/overview.md`。

**Interfaces:** なし（文書）

---

### Task 4: ROADMAP と最終確認

**Files:** 変更 `ROADMAP.md`（作業ディレクトリ: リポジトリのルート `/Users/mash/Desktop/draw-my-map`。Step 2 の `npm run verify`・`node -e`・`npm ls` は `client`）

前提: Task 1〜3 が終わっていること。Task 1 の報告（`npm ls`、`npm audit --omit=dev` の 1 行目）を使う。

- [x] **Step 1: ROADMAP を更新する**
  - 3 行目の「最終更新」を `date +%Y-%m-%d` の日付にする（2026-12-06 のままなら変更なし）。
  - 「現在地」の #102 の行（`- #102（CI の追加）が完了（ロードマップ外・かんばん #102）。` で始まる行）の直後、`- Phase 26（視覚表現と資料添付）は**進行中**。` の行の前に、次の 1 行を足す。実行した検証の結果に合わせて書き、実施していない確認は「未実施」と書く。

```markdown
- #103（next-auth の版の方針）が完了（ロードマップ外・かんばん #103）。`client/package.json` の next-auth の指定からキャレットを外して exact pin にした（版は上げていない。lockfile は `packages[""]` の指定 1 行だけが変わった）。`SECURITY.md` に `Dependency version policy` の節を足し、exact pin にする理由、更新のきっかけ（主に Dependabot alerts と security update PR、補助に version update PR、上流の Releases の通知）、更新の手順（changelog と GHSA の確認、`--save-exact` での入れ直し、lockfile の差分の確認、`npm ci`・`npm run verify`・実ブラウザでの確認・PR の CI）を書いた。`docs/architecture/overview.md` の技術スタックの表から next-auth の版の番号を外し、`client/package.json` と `SECURITY.md` を参照するようにした。`.github/dependabot.yml` は変えていない（`ignore` を入れない）。Better Auth への移行は別カードで判断する（移行検討カードは PR 作成時に起票）。client の `rm -rf node_modules && npm ci`・`npm ls next-auth @auth/core`・`npm audit --omit=dev`（next-auth・`@auth/core` の指摘なし）・`npm run verify` で確認済み。実ブラウザでの確認は未実施（版を変えていないため）。PR の CI での確認は未実施。
```

  - **PR 作成時の差し替え（このタスクでは行わない）:** 移行検討カードの番号は PR 作成時に決まるので、実装時は上の行を番号なしの「（移行検討カードは PR 作成時に起票）」のままにする。PR 作成時（`pr-ja`）にメインセッションが、設計書の「起票するカード」の内容でかんばん（project=5）の Todo にカードを起票し、この括弧を「（移行検討カード: かんばん #<番号>）」に置き換えて、PR 本文にも同じ番号を書く。PR の CI の成功を確かめたら、「PR の CI での確認は未実施。」を「PR #<PR 番号> のチェックで `client`・`collab-worker` のジョブが成功することを確認済み。」に直す（#102 と同じ扱い）。どちらも別のコミットにしてよい。
  - **差し替えの完了の条件:** リポジトリのルートで `grep -cE "移行検討カードは PR 作成時に起票|PR の CI での確認は未実施" ROADMAP.md` が `0` になること（実装の直後は #103 の行の 1 行に両方が残るので `1`）。メインセッションは実装の完了時に、PR 作成時の宿題（カードの起票、ROADMAP の 2 か所の差し替え、PR 本文への移行検討カードの番号の記載）を `.claude/dev-flow/state.json` の `prTodo` に残す。`pr-merge` の前にこの grep を実行し、`0` でなければマージせずに差し替えを済ませる。宿題を終えたら `prTodo` から消す。

- [x] **Step 2: 最終確認** — 次を実行する。

```sh
cd /Users/mash/Desktop/draw-my-map/client && npm run verify
cd /Users/mash/Desktop/draw-my-map/client && node -e 'const v=require("./package.json").dependencies["next-auth"];if(v!=="5.0.0-beta.32"){console.error(v);process.exit(1)}'; echo "exit=$?"
cd /Users/mash/Desktop/draw-my-map/client && npm ls next-auth @auth/core
cd /Users/mash/Desktop/draw-my-map && git status --short
cd /Users/mash/Desktop/draw-my-map && grep -cE "5\.0\.0-beta|\^5" SECURITY.md; sed -n 91p docs/architecture/overview.md | grep -cE "5\.0\.0-beta|\^5"
cd /Users/mash/Desktop/draw-my-map && grep -c "^- #103（next-auth の版の方針）" ROADMAP.md
```

期待:

- `npm run verify`（tailwind:scan・lint・typecheck・Jest・build）が成功する。
- exact pin の確かめ（Task 1 の Step 1 の 1 つ目と同じ `node -e`）が何も出さずに `exit=0`。
- `npm ls` が `next-auth@5.0.0-beta.32` と、その下の `@auth/core@0.41.3`。
- `git status --short` が次の 7 行だけ（順不同。設計書の「変更するファイル」と、未追跡の設計書・計画）。

```text
 M ROADMAP.md
 M SECURITY.md
 M client/package-lock.json
 M client/package.json
 M docs/architecture/overview.md
?? docs/superpowers/plans/2026-12-06-next-auth-version-policy.md
?? docs/superpowers/specs/2026-12-06-next-auth-version-policy-design.md
```

- 版の番号の grep は 2 つとも `0`。
- ROADMAP の #103 の行は `1`。

`.github/dependabot.yml` が一覧に出たら、Global Constraints に反するので報告して止まる。

**Interfaces:** なし（文書と最終確認）。PR 作成時の差し替えはメインセッションが行う（Step 1）。

**ローカルレビューで変えた点:** `SECURITY.md` の節（Task 2 Step 2 の文書）に 4 文を足した。`@auth/core` 自身の範囲指定の依存（`jose`・`oauth4webapi`・`@panva/hkdf` など）を lockfile の差分ごとに確かめること、Dependabot の PR はそのブランチで手順 1 と 3〜6 を行うこと（手順 2 は lockfile の差分が手順 3 を満たさないときだけ）、手順 3 で lockfile から消えたパッケージは更新前の木（main の `npm ls --all` など）で確かめること、動いたパッケージの公開日を `npm view <package>@<version> time` で確かめ、日が浅い版は理由（GHSA の修正など）が無ければ入れないこと。設計書の「SECURITY.md に足す節（英語）」にも同じ趣旨を足した。Task 2 Step 3 の期待値は数え直して変わらない。

**ローカルレビュー第 2 周で変えた点:** `SECURITY.md` の節を 6 点直した。手順 3 の差分を `git diff main -- package-lock.json` にし、Dependabot の PR ではブランチを checkout したら手順 3 の前に `npm ci` を実行すると足した。手順 3 を下位の箇条書きにし、`rm -rf node_modules && npm ci` を独立した行にした。公開日の目安を「7 日以内」とした（目安で、GHSA の修正など理由があれば入れてよい）。言い回し（`is pinned to an exact version`・`Test in a real browser`・`accept`・`will be decided`・`based on GitHub Security Advisories`）を直し、「Update steps」の 2 行を 1 行にまとめ、手順 6 を PR の作成と CI の成功にした。これに合わせ Task 2 Step 3 の期待値（`## Response headers` の行番号 57、`exact pin` 1 件、numstat 36 行）を数え直した。

**PR レビューで変えた点:** `SECURITY.md` の手順 3 の差分のコマンドを `git diff main -- package-lock.json` から `git fetch origin && git diff --merge-base origin/main -- package-lock.json` に直した（ローカルの main が古いときや分岐後に main へ別の依存更新が入ったときの無関係の差分を除き、手動の更新のコミット前の作業ツリーも含めるため。三点の `origin/main...HEAD` は作業ツリーを含まないので使わない）。設計書の手順 3 も揃えた。Task 2 Step 3 の期待値は数え直して変わらない（見出し 21・23・57 行、版の番号 0、`exact pin` 1、`client/package.json` 1、numstat `36	0`）。
