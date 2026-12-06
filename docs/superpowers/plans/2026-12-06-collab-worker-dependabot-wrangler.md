# collab-worker を Dependabot の対象に加え、wrangler を脆弱性修正版へ上げる（#101）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `fix/collab-worker-dependabot-wrangler`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `collab-worker` を Dependabot の自動更新の対象に加え、`wrangler` を `ws` の脆弱性（GHSA-37g9-w4hg-h9qr）の修正版へ上げる。peer の衝突を抑えていただけの `overrides` を、`@cloudflare/workers-types` を 5 へ上げることで不要にする（カード #101）。

**Architecture:** 設定ファイル（`.github/dependabot.yml`）と依存（`collab-worker/package.json`・`package-lock.json`）の変更だけ。ソースコードは変えない。

**Tech Stack:** GitHub Dependabot（version 2）、npm 11、wrangler 4、Jest（ESM）、TypeScript

**設計:** `docs/superpowers/specs/2026-12-06-collab-worker-dependabot-wrangler-design.md`

## Global Constraints

- 設計書が正本。
- `npm audit fix` は使わない（対象外のパッケージまで変わるため。L-1599）。
- `collab-worker/package-lock.json` の差分は、`wrangler` とその依存（`miniflare`・`ws`・`workerd`・`@cloudflare/workerd-*`・`@cloudflare/workers-utils` など）、`@cloudflare/workers-types`（4→5）、`overrides` の削除に伴う変化だけ。jest の連鎖は変えない。
- `client` のファイルは変えない。
- 新しいユニットテストは作らない（設定と lockfile の変更のため）。検証はコマンドの結果で行う。
- **コミットしない。**

## 気をつける知見 ID

- L-1538: peer で結ばれた依存を Dependabot の断片 PR のままマージすると `npm ci` が ERESOLVE になる。
- L-1599: npm audit の修正の受け入れをローカルの `npm install` 前提にすると、CI の `npm ci` とずれる。
- L-1380: 先送りする脆弱性は依存の経路を残す（設計書の「決めたこと」に記載済み）。

---

### Task 1: Dependabot の対象に `/collab-worker` を加える

**Files:** 変更 `.github/dependabot.yml`（作業ディレクトリ: リポジトリのルート）

- [x] **Step 1: 現状を確かめる（RED 相当）** — 次のコマンドで `/collab-worker` が無いことを確かめる。

```sh
ruby -ryaml -e 'puts YAML.load_file(".github/dependabot.yml")["updates"].map { |u| u["directory"] }.inspect'
```

期待: `["/client"]`（`ruby` が無ければ `grep -n "directory:" .github/dependabot.yml` で確かめる）。

- [x] **Step 2: 設定を足す** — `.github/dependabot.yml` を次にする（`/client` の項目は変えない）。

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /client
    schedule:
      interval: weekly
    open-pull-requests-limit: 5
  - package-ecosystem: npm
    directory: /collab-worker
    schedule:
      interval: weekly
    open-pull-requests-limit: 5
    groups:
      # dev 依存のマイナー・パッチは 1 つの PR にまとめる（wrangler と @cloudflare/workers-types の peer を同じ PR で揃える。L-1538）。
      # 本番の依存（yjs・lib0・y-protocols）とメジャー更新は個別の PR にする。
      collab-worker-dev-minor-patch:
        dependency-type: development
        update-types:
          - minor
          - patch
```

- [x] **Step 3: 確かめる（GREEN）** — Step 1 のコマンドで `["/client", "/collab-worker"]` になることと、次のコマンドの出力が `{"collab-worker-dev-minor-patch"=>{"dependency-type"=>"development", "update-types"=>["minor", "patch"]}}` になることを確かめる。

```sh
ruby -ryaml -e 'p YAML.load_file(".github/dependabot.yml")["updates"][1]["groups"]'
```

**Interfaces:** なし（設定ファイル）

---

### Task 2: wrangler と @cloudflare/workers-types を上げ、overrides を消す

**Files:** 変更 `collab-worker/package.json`、`collab-worker/package-lock.json`（作業ディレクトリ: `collab-worker`）

- [x] **Step 1: 現状を記録する（RED 相当）** — `collab-worker` で次を実行し、結果を報告に残す。
  - `npm audit --json` で `wrangler`・`miniflare`・`ws` が `vulnerabilities` にあること。
  - `npm ls wrangler @cloudflare/workers-types ws` の版（wrangler 4.168.0、workers-types 4.x、ws 8.21.0 の見込み）。
  - 比較の元は Step 4 で `git show HEAD:collab-worker/package-lock.json` から読むので、コピーは要らない。

- [x] **Step 2: overrides を消す** — `collab-worker/package.json` から次の `overrides` を消す。手で消さず、`collab-worker` で下のコマンドを使う（JSON を壊さないため）。

```json
  "overrides": {
    "@cloudflare/workers-types": "^4.20251122.0"
  }
```

```sh
node -e 'const f="package.json",fs=require("fs"),p=JSON.parse(fs.readFileSync(f));delete p.overrides;fs.writeFileSync(f,JSON.stringify(p,null,2)+"\n")'
node -e 'require("./package.json")' && git diff --stat package.json
```

- [x] **Step 3: 依存を上げる** — `collab-worker` で実行する。

```sh
npm install --save-dev wrangler@^4.171.0 @cloudflare/workers-types@^5.20261201.1
shasum package.json package-lock.json > "$TMPDIR"/s101-before-2nd.sha
npm install
shasum -c "$TMPDIR"/s101-before-2nd.sha
```

2 回目の `npm install` が ERESOLVE にならず、`shasum -c` が両方 `OK` になる（`package.json` と lockfile が変わらない）ことを確かめる。終わったら `.sha` のファイルを消す。`package.json` の版は npm が書く実際の版（`^4.171.x`・`^5.2026xxxx.x`）でよい。

- [x] **Step 4: lockfile の差分を確かめる** — 変更前（`HEAD`）の lockfile と新しい lockfile の `packages` を比べ、版・有無が変わったパッケージの一覧を出す。`collab-worker` で次を実行し、出力の全行を報告に載せる。

```sh
node -e 'const a=JSON.parse(require("child_process").execSync("git show HEAD:collab-worker/package-lock.json")).packages,b=require("./package-lock.json").packages;for(const k of new Set([...Object.keys(a),...Object.keys(b)])){const x=a[k]?.version,y=b[k]?.version;if(x!==y)console.log(k||"(root)",x,"->",y)}'
```

一覧が Global Constraints の範囲に収まることを確かめる。範囲外のパッケージが変わっていたら、原因を報告して止まる（勝手に戻さない）。

- [x] **Step 5: 検証（GREEN）** — `collab-worker` で実行する。最初に `node -v` と `npm -v` を報告に載せる（wrangler 4.171 の engines は `node >=22.12.0`。CI はまだ無いので、CI と同じ手順での確認は関連カード「CI を追加し、依存更新 PR で npm ci と verify を自動実行する」へ先送りすることも報告に書く。L-1599）。最後に `npm ls wrangler @cloudflare/workers-types ws` で変更後の版を報告に載せる（Task 3 の ROADMAP に使う）。
  - `rm -rf node_modules && npm ci`
  - `npm run typecheck`
  - `npm test`（全件）
  - `npm audit`：`wrangler`・`miniflare`・`ws` が出ないこと（`cross-spawn`（critical）と jest の連鎖（moderate）は残る見込み）。次のコマンドで `NG` が出ないことを確かめる。

    ```sh
    npm audit --json | node -e 'const v=JSON.parse(require("fs").readFileSync(0)).vulnerabilities;console.log(Object.keys(v).join(" "));for(const n of ["wrangler","miniflare","ws"])if(v[n])console.log("NG",n)'
    ```
  - `npx wrangler deploy --dry-run --outdir <一時ディレクトリ>`（認証なしで通ること。終わったら出力ディレクトリを消す）

**Interfaces:** `collab-worker` の devDependencies の `wrangler` が `^4.171.x`、`@cloudflare/workers-types` が `^5.x`。`overrides` は無い。

---

### Task 3: ROADMAP と最終確認

**Files:** 変更 `ROADMAP.md`

- [x] **Step 1: ROADMAP** — 「最終更新」を `date +%Y-%m-%d` の日付にする。「現在地」の #120 の行の直後に次の 1 行を足す（実行した検証の結果に合わせて書き、実施していない確認は「未実施」と書く。`wrangler` の版は Task 2 の報告の `npm ls` の実際の版を書く）。

```markdown
- #101（collab-worker の Dependabot と wrangler の更新）が完了（ロードマップ外・かんばん #101）。`.github/dependabot.yml` に `/collab-worker` を加え、dev 依存のマイナー・パッチを 1 つのグループにまとめた（本番の依存とメジャーは個別の PR）。`wrangler` を 4.171.0（Task 2 の実際の版）へ上げて `ws` の脆弱性（GHSA-37g9-w4hg-h9qr）を解消し、`wrangler` の peer に合わせて `@cloudflare/workers-types` を 5 へ上げ、衝突を抑えていただけの `overrides` を消した。`cross-spawn` と jest の連鎖の脆弱性（dev 依存の jest・ts-jest の経路）は、関連カード「npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch を解消する」で扱う。collab-worker の `npm ci`・typecheck・Jest・`npm audit`・`wrangler deploy --dry-run` で確認済み。Dependabot が実際に PR を作るかの確認と Worker の実デプロイは未実施。
```

- [x] **Step 2: 最終確認** — `git status --short` で、変更が `.github/dependabot.yml`、`collab-worker/package.json`、`collab-worker/package-lock.json`、`ROADMAP.md`、設計書・計画だけであることを確かめる。`client` は変えていないので `npm run verify` は不要（設計書のテスト節）。

**ローカルレビュー・PR レビューで追加した変更:** `collab-worker/README.md` の「依存の更新」節（workers-types 5 の型と `compatibility_date` のずれの注意を含む）とテスト手順の前提（`npm ci`・Node.js 22.12 以上）、`.github/dependabot.yml` の `groups` に足した、運用は README を参照するという 1 行のコメント。このため Task 3 Step 2 の変更ファイルには `collab-worker/README.md` も含まれる。
