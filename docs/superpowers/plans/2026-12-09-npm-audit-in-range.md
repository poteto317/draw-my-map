# npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch の解消（#107）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `fix/npm-audit-in-range`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `client` と `collab-worker` の `ws`・`cross-spawn` を範囲内の修正版へ上げ、jest 連鎖の `glob`・`minimatch` を `overrides` で修正版へ固定して、`npm audit` の指摘をなくす（カード #107）。

**Architecture:** コードは変えない。lockfile の対象パッケージだけの更新（`npm update`）と、`package.json` への `overrides` の追加だけ。overrides の採否はディレクトリ単位で、jest のテストとカバレッジの収集が通ることで決める。

**Tech Stack:** npm（overrides）、Jest 30.5.2、Next.js 16、Node 24（`.nvmrc`）

**設計:** `docs/superpowers/specs/2026-12-09-npm-audit-in-range-design.md`

**レビュー:** サブエージェントのプランレビュー 2 周（要件との対応／タスクの整合と知見）済み。

## Global Constraints

- 設計書が正本。食い違いに気付いたら、勝手に決めずに報告して止まる。
- `npm audit fix`（`--force` を含む）を使わない。上げるのは `npm update <対象>` だけ。
- `package.json` の変更は `overrides` の追加だけ（依存の指定・scripts は変えない）。overrides の内容は次で確定:

  ```json
  "overrides": {
    "glob@>=9 <14.0.6": "^14.0.9",
    "minimatch@>=7 <11.0.10": "^11.0.12"
  }
  ```

  キーが受理されない、または効かない場合だけ、依存元の範囲を列挙したキー（`"glob@^13"`・`"glob@^10"`・`"minimatch@^10"`・`"minimatch@^9"`。値は上と同じ）に置き換えて試す。
- 列挙キーでも `npm ls` が期待どおり（glob がすべて 14.0.9、minimatch が 11.0.12 と 3.1.5 だけ）にならない場合も、そのディレクトリの overrides を外す（下の失敗時の扱いと同じ）。
- overrides の採否はディレクトリ単位。ディレクトリ内では glob と minimatch を一括で入れるか一括で外す。テストかカバレッジの収集が失敗したら、そのディレクトリの overrides を外して `npm install` で lockfile を戻し、失敗の内容（コマンドとエラーの要点）を報告に書く。テストやカバレッジを止めて通すことはしない。
- lockfile の差分に、対象以外のパッケージの版の変更を入れない。「対象」は、`npm update` の段階では `ws`・`cross-spawn`（どちらも依存なしなので、これだけ）、overrides の段階では `glob`・`minimatch` と、新しい glob・minimatch が依存するパッケージ（`npm ls <pkg> --all` で glob・minimatch の下にあるもの。`path-scurry`・`lru-cache`・`minipass`・`brace-expansion`・`balanced-match` など）と、それらが不要になって消えるパッケージ（`jackspeak`・`foreground-child` など、旧 glob だけが依存していたもの）。
- lockfile の差分は次の 1 行で確かめる（作業ディレクトリで実行。`<dir>` は `client` か `collab-worker`。追加・削除・版変更を `名前: 旧 → 新` で出す）:

  ```sh
  git show HEAD:<dir>/package-lock.json > /tmp/old-lock.json && node -e 'const a=require("/tmp/old-lock.json").packages,b=require("./package-lock.json").packages;const ks=new Set([...Object.keys(a),...Object.keys(b)]);let n=0;for(const k of [...ks].sort()){if(!k)continue;const x=a[k]?.version,y=b[k]?.version;if(x!==y){n++;console.log(`${k}: ${x??"(なし)"} → ${y??"(なし)"}`)}}console.log(`変更 ${n} 件`)'
  ```

  （`/tmp/old-lock.json` は作業後に削除する。最後の行の「変更 N 件」で空振りと区別できる。）
- PR は後の `pr-ja` で作る。Task 3 の報告に、PR 本文用のメモ（Task 3 Step 5）をまとめる。
- `npm run verify` などの重いコマンドは同時に 2 つ走らせない。
- コードと文書は変えない（ROADMAP は Task 3 だけ）。**コミットしない。**

## 気をつける知見 ID

- L-591・L-355: 同じ事実の写しを増やさない・古いまま残さない。overrides の理由と外す条件の正本は ROADMAP の #107 の行 1 か所。`collab-worker/README.md`・`SECURITY.md` には書かない。

---

### Task 1: client の依存を直す

**Files:**
- Modify: `client/package.json`（`overrides` の追加だけ）
- Modify: `client/package-lock.json`

作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`

- [ ] **Step 1: 変更前の記録** — `npm audit --json | python3 -c "import json,sys;print(json.load(sys.stdin)['metadata']['vulnerabilities'])"`、`npm audit --omit=dev`、`npm ls ws cross-spawn glob minimatch` の結果を報告に書く（変更前は 26 件・`--omit=dev` は high 1 件の想定）。
- [ ] **Step 2: 対象だけを上げる** — `npm update ws cross-spawn`。`npm ls ws cross-spawn` で `ws` 8.23.x・`cross-spawn` 7.1.x になったことを確かめる。
- [ ] **Step 3: lockfile の差分を確かめる** — Global Constraints の差分のコマンド（`<dir>` は `client`）を流し、出力が `node_modules/ws` と `node_modules/cross-spawn` の版の変更だけ（「変更 2 件」）であることを確かめる（`typescript-eslint` などが変わっていたら止まって報告）。出力を報告に書く。
- [ ] **Step 4: overrides を足す** — `package.json` の末尾（最上位）に Global Constraints の `overrides` を足し、`npm install` を実行する。`npm ls glob minimatch --all` で glob がすべて 14.0.9、minimatch が 11.0.12 と 3.1.5 だけであることを確かめる（3.1.5 は対象外の eslint プラグイン経由）。効いていなければ Global Constraints の列挙キーで試す。続けて差分のコマンドをもう一度流し、Step 3 の 2 件に加えて変わったのが glob・minimatch とその依存（Global Constraints の「対象」の定義）だけであることを確かめ、出力を報告に書く。
- [ ] **Step 5: audit** — `npm audit` が 0 件、`npm audit --omit=dev` が 0 件であること。
- [ ] **Step 6: テスト** — `npm run verify` が終了コード 0（Tests の行を報告に書く）。
- [ ] **Step 7: カバレッジの収集** — `npx jest src/server/share/__tests__/shareConfig.test.ts src/domain --coverage --coverageReporters=text-summary`（`--coverageReporters` は配列の引数で後ろのパスを reporter 名として取り込むため、パスを先に置く） を実行し、エラー無く `Coverage summary` が出ることを確かめる（`babel-plugin-istanbul` → `test-exclude` → glob・minimatch の経路）。`src/domain` が大きすぎて遅ければ、`src/domain` 配下の任意のテストファイル 2〜3 個に置き換えてよい。生成された `coverage/` ディレクトリは削除する（`git status` に出ないこと）。
- [ ] **Step 8: 入れ直しの確認** — `rm -rf node_modules && npm ci` が終了コード 0 で、lockfile と package.json（overrides）の不整合のエラーが出ないこと。その後に `npm ls ws cross-spawn glob minimatch --all` と `npm audit` を流し、Step 4・5 と同じ結果であること。`npm ci` 後の node_modules でも動くことを、Step 7 のカバレッジのコマンドをもう一度流して確かめる（`coverage/` は削除）。
- [ ] Step 5 で 0 件にならず、残りが glob・minimatch 以外（またはその依存元以外）なら、止めて報告する（ROADMAP の文面と食い違うため先へ進まない）。
- [ ] Step 4 で overrides が効かない、または Step 6・7・8 のどれかが失敗したら、Global Constraints のとおり overrides を外して `npm install` し、次をやり直して報告する: 差分のコマンド（Step 3 と同じ 2 件だけに戻ること）、`npm audit --omit=dev` が 0 件で `npm audit` に `ws`・`cross-spawn` が出ないこと、`npm audit` の残りがすべて jest 連鎖の glob・minimatch とその依存元であること（件数と名前を報告に書く）、Step 6、Step 8。

### Task 2: collab-worker の依存を直す

**Files:**
- Modify: `collab-worker/package.json`（`overrides` の追加だけ）
- Modify: `collab-worker/package-lock.json`

作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/collab-worker`

- [ ] **Step 1: 変更前の記録** — Task 1 Step 1 と同じコマンド（`npm ls cross-spawn glob minimatch`）。変更前は 19 件・`--omit=dev` は 0 件の想定。
- [ ] **Step 2: 対象だけを上げる** — `npm update cross-spawn`。`cross-spawn` 7.1.x を確かめる。
- [ ] **Step 3: lockfile の差分** — Global Constraints の差分のコマンド（`<dir>` は `collab-worker`）を流し、`node_modules/cross-spawn` の版の変更だけ（「変更 1 件」）であること。
- [ ] **Step 4: overrides を足す** — Task 1 Step 4 と同じ（差分のコマンドの再確認を含む）。ただし collab-worker には eslint のプラグインが無く `minimatch@3` が無いので、期待は glob が 14.0.9 だけ、minimatch が 11.0.12 だけ。`npm ls glob minimatch --all` の結果を報告に書く。
- [ ] **Step 5: audit** — `npm audit` が 0 件、`npm audit --omit=dev` が 0 件。
- [ ] **Step 6: テスト** — `npm run typecheck` と `npm test` が終了コード 0。
- [ ] **Step 7: カバレッジの収集** — `node --experimental-vm-modules ./node_modules/jest/bin/jest.js --runInBand --coverage --coverageReporters=text-summary` を実行し、エラー無く `Coverage summary` が出ること。生成された `coverage/` は削除する。
- [ ] **Step 8: 入れ直しの確認** — `rm -rf node_modules && npm ci` が終了コード 0 で不整合のエラーが無いこと。その後に `npm ls cross-spawn glob minimatch --all` と `npm audit`、続けて `npm test` をもう一度流す。
- [ ] 失敗時の扱いは Task 1 と同じ（`ws` は collab-worker に無いので `cross-spawn` だけを見る）。

### Task 3: ROADMAP を更新し、写しを確かめる

**Files:**
- Modify: `ROADMAP.md`

**前提:** Task 1・2 の報告（各ディレクトリで overrides を入れたか、audit の件数、glob・minimatch の版）。

- [ ] **Step 1: #101 の行** — `ROADMAP.md` の #101 の行の「関連カード「npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch を解消する」で扱う。」の直後に「（#107 で対応。結果は #107 の行）」を足す。ほかは変えない。
- [ ] **Step 2: #107 の行** — 「現在地」の #106 の行の後に、次の内容の行を足す（版の数値は Task 1・2 の `npm ls` の実測値に合わせて書き換える。overrides を入れなかったディレクトリがあれば、その旨と失敗の要点と残った指摘に書き換える）。「最終更新」は `2026-12-09`（日付が違えば今日）。下の文面は雛形で、最終の文面の正本は `ROADMAP.md` の #107 の行（実装後の最終レビューで、client の `typescript-eslint` も minimatch の overrides の外す条件に入ることと、`^14.0.9`・`^11.0.12` の範囲指定であることを足した）。

```markdown
- #107（npm audit の範囲内修正）が完了（ロードマップ外・かんばん #107）。`client` の `ws`（8.22.2 → 8.23.1。GHSA-37g9-w4hg-h9qr）と、`client`・`collab-worker` の `cross-spawn`（7.0.6 → 7.1.2）を、`npm audit fix` ではなく対象だけの `npm update` で上げた（`collab-worker/README.md` の依存の更新のルールに合わせ、`client` も無関係な更新を混ぜないよう同じ方法にした）。jest 30.5.2 の連鎖（`@jest/reporters`・`jest-config`・`jest-runtime` の `glob@^13`、`babel-plugin-istanbul` → `test-exclude` の `glob@^10`・`minimatch@^10`）は上流に修正版が無いため、両ディレクトリの `package.json` の `overrides` で `glob` を 14.0.9、`minimatch` を 11.0.12 に固定した（`"glob@>=9 <14.0.6"`・`"minimatch@>=7 <11.0.10"`。`minimatch@3` は対象外）。jest が glob 14.0.6 以降・minimatch 11.0.10 以降に依存する版を出したら、この overrides を外す。両ディレクトリで `npm audit` と `npm audit --omit=dev` が 0 件。client の `npm run verify`、collab-worker の typecheck と Jest、両方のカバレッジの収集（`--coverage`）、`rm -rf node_modules && npm ci` の後の `npm audit` で確認済み。
```

- [ ] **Step 3: 写しの確認** — リポジトリのルートで次を流す。ヒットする想定は、`ROADMAP.md` の #101 の行（Step 1 で直した）と #107 の行（Step 2 で足した）、`ROADMAP.md` の #103 の行（`npm audit --omit=dev` で next-auth を確かめた記録で変更不要）、`collab-worker/README.md` の「依存の更新」の節（ルールの記述で変更不要）、`SECURITY.md` の next-auth の更新手順の `npm audit --omit=dev`（audit を使う手順で overrides に触れておらず変更不要）、`docs/review-findings/` 配下の別の意味の `overrides`（別件で変更不要）。これ以外にヒットがあれば、この変更で古くなる記述かどうかを判断する。見た行と判断を報告に書く。

```sh
grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=superpowers --exclude-dir=.claude -e overrides -e "npm audit" -e "cross-spawn" -e "minimatch" --include=*.md --include=*.yml .
```

- [ ] **Step 4:** `git status --short` と `git diff --stat` を報告に書く（変わったのは両ディレクトリの `package.json`・`package-lock.json` と `ROADMAP.md` だけであること。`coverage/` が残っていないこと）。
- [ ] **Step 5: PR 本文用のメモ** — 報告の末尾に次をまとめる。(a) カードの「両ディレクトリで `npm audit fix`」に対し、対象だけの `npm update` にした判断（collab-worker は README のルール、client は差分最小化）と、それでカードの完了条件を満たすこと、(b) 各ディレクトリの `npm audit`・`npm audit --omit=dev` の件数（変更前→変更後）、`npm ls` の ws・cross-spawn・glob・minimatch の版、カバレッジの集計が出たか、(c) overrides の理由と外す条件は「ROADMAP の #107 の行を参照」とすること。
