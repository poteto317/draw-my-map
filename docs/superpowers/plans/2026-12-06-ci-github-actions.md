# CI を追加し、依存更新 PR で npm ci と検証を自動実行する（#102）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `ci/add-github-actions`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `.github/workflows/ci.yml` を足し、main 宛ての PR と main への push で `client`（`npm ci`・`npm run verify`）と `collab-worker`（`npm ci`・typecheck・test）を秘密なしで実行する。CI が赤にならないよう client の Jest の時間帯を `globalSetup` で固定し、手順書の Node の版と `npm ci` を CI に揃える（カード #102）。

**Architecture:** 検査の中身は各 `package.json` のスクリプトだけを呼び、ワークフローには手順の並びだけを書く。Node の版の正本はルートの `.nvmrc`（`24`）で、CI の `setup-node` と手順書が参照する。client の時間帯は Jest の `globalSetup`（親プロセスで 1 回）で `process.env.TZ` を設定し、手元と CI の両方で同じに効かせる。

**Tech Stack:** GitHub Actions（`actions/checkout` v7.0.1・`actions/setup-node` v7.2.0、`ubuntu-24.04`）、GitHub Dependabot（version 2）、Node.js 24・npm、Jest 30（client は `next/jest`）、TypeScript

**設計:** `docs/superpowers/specs/2026-12-06-ci-github-actions-design.md`

## Global Constraints

- 設計書が正本。食い違いに気づいたら実装を止めて報告する。
- ワークフローは秘密を使わない（`secrets.` を書かない）。ダミーの環境変数も書かない。環境変数は client ジョブの `NEXT_TELEMETRY_DISABLED: "1"` だけ。
- トリガーは `pull_request`（`branches: [main]`）と `push`（`branches: [main]`）だけ。`pull_request_target` は使わない。`paths` フィルタは使わない。
- `permissions` はワークフローの最上位の `contents: read` だけ。ジョブごとの上書きはしない。
- 使う Action はすべて 40 桁のコミット SHA で固定し、行末に `# vX.Y.Z` を書く。checkout は `with:` の下に `persist-credentials: false`。
- `continue-on-error` と job の `if` は書かない（step の `if` も書かない）。
- `runs-on: ubuntu-24.04`（`ubuntu-latest` にしない）。`timeout-minutes` は client 25・collab-worker 10（PR レビューで client を 20 から 25 に変更）。
- Node の版の正本はリポジトリのルートの `.nvmrc`（中身 `24`）。`package.json` に `engines` を足さない。
- client の Jest の時間帯は `client/jest.globalSetup.ts` で `process.env.TZ = "Asia/Tokyo"` にする。ワークフローの `env` の `TZ` や `package.json` の `TZ=… jest` では直さない。
- 新しいテストファイルは作らない（既存の 3 ファイルを `TZ=UTC` で走らせて RED → GREEN を確かめる）。
- 手順書は初回セットアップの `npm install` だけを `npm ci` に直す。依存を追加・更新する手順の `npm install` は残す。
- ブランチ保護・`npm audit` のジョブ・`uses:` のガードスクリプト・Next のビルドキャッシュ・Node のマトリクスは対象外。
- `actionlint` などのツールをこのタスクのためにインストールしない（入っていれば使う）。設計書の「入れられる場合」は「既に入っている場合」と解釈する（インストールはしない）。
- **コミットしない。** push・PR 作成もしない。

## 気をつける知見 ID

- L-194: PR で CI が動いていないことに気づかない（PR 作成後に `gh pr checks` で 2 つのチェックを確かめる）。
- L-642: 無効・未実行のワークフローは checks に出ない（`paths` フィルタを使わない）。
- L-637: CI の YAML にだけ検査を書かず、手元の `npm run verify` と同じスクリプトを呼ぶ。
- L-1057: Action をコミット SHA で固定し、`persist-credentials: false` は `with:` の下、Dependabot の `github-actions`。
- L-1348: ランナーのイメージと言語の版を確かめて決める（`ubuntu-24.04` 固定）。
- L-1472: Node の版を CI と手順書で揃える（`.nvmrc`）。
- L-1599: 手順書を `npm install` ではなく `npm ci` と engines の要求する Node で書く。検証の報告に `node -v`・`npm -v` を載せる。
- L-1538: peer の断片 PR は CI の `npm ci` で ERESOLVE になる。
- L-1757: `continue-on-error`・job の `if` で失敗が成功扱いになる。
- L-1818: 初めての CI の `timeout-minutes` は測って決める（設計書の計測に基づく値をそのまま使う）。
- L-1615: 根拠のジョブ・作業ディレクトリを確かめる。
- L-1309: Jest の `testMatch`（CI のログの件数が手元と同じかを見る）。
- L-181: 時間帯を固定すると「時間帯に依存しないこと」はテストで確かめられなくなる（設計書の「決めたこと」に記載済み。今回は該当コードの追加なし）。

---

### Task 1: client の Jest の時間帯を `globalSetup` で Asia/Tokyo に固定する

**Files:**
- Create: `client/jest.globalSetup.ts`
- Modify: `client/jest.config.ts`（`config` に `globalSetup` を追加）
- Modify: `client/src/domain/mapLibrary/__tests__/mapTimestamp.test.ts:1-2`（先頭の `process.env.TZ = "Asia/Tokyo";` と直後の空行を削除）
- Modify: `client/src/components/layout/__tests__/MapLibraryListScreen.test.tsx:1-2`（同上）
- Modify: `client/src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx:1-2`（同上）
- Test: 上の既存 3 ファイル（新しいテストファイルは作らない）

**Interfaces:**
- Consumes: なし
- Produces: `client/jest.globalSetup.ts` の `export default function globalSetup(): void`。`client/jest.config.ts` の `config.globalSetup === "<rootDir>/jest.globalSetup.ts"`。以降、client の `npm test`・`npm run verify` はホストの時間帯によらず Asia/Tokyo で動く（Task 5 が `TZ=UTC` で確かめる）。

作業ディレクトリはすべて `client`（`cd /Users/mash/Desktop/draw-my-map/client`）。

- [x] **Step 1: RED を確かめる** — 先頭の `process.env.TZ` が効いていないことを、修正前の状態で確かめる。

```sh
TZ=UTC npx jest src/domain/mapLibrary/__tests__/mapTimestamp.test.ts
```

期待: FAIL。4 件失敗し、`更新: 2026/10/22 00:04` を期待して `更新: 2026/10/21 15:04` のような UTC の時刻が出る。次も同じく失敗することを確かめる（件数は報告に書く）。

```sh
TZ=UTC npx jest src/components/layout/__tests__/MapLibraryListScreen.test.tsx src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx
```

期待: FAIL（日時の表示を見るテストが失敗する）。

- [x] **Step 2: `client/jest.globalSetup.ts` を作る** — 中身は次のとおり。

```ts
// Jest の親プロセスで、テストの環境を作る前に 1 回だけ走る。ここで本物のプロセスの時間帯を変えると、
// --runInBand でも並列のワーカー（親の環境変数を引き継ぐ）でも、ホストの時間帯によらず Asia/Tokyo で動く。
// テストファイルの先頭で process.env.TZ を書いても、Jest はファイルごとに process.env の写しを渡すので効かない。
export default function globalSetup(): void {
  process.env.TZ = "Asia/Tokyo";
}
```

- [x] **Step 3: `client/jest.config.ts` に `globalSetup` を足す** — `config` を次にする（ほかの行は変えない）。

```ts
const config: Config = {
  testEnvironment: "jest-environment-jsdom",
  globalSetup: "<rootDir>/jest.globalSetup.ts",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
};
```

- [x] **Step 4: GREEN を確かめる（並列と `--runInBand` の両方）**

```sh
TZ=UTC npx jest src/domain/mapLibrary/__tests__/mapTimestamp.test.ts src/components/layout/__tests__/MapLibraryListScreen.test.tsx src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx
TZ=UTC npx jest --runInBand src/domain/mapLibrary/__tests__/mapTimestamp.test.ts src/components/layout/__tests__/MapLibraryListScreen.test.tsx src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx
```

期待: どちらも PASS（3 suites すべて成功）。

- [x] **Step 5: 3 ファイルの効いていない行を消す** — 3 ファイルとも、1 行目の `process.env.TZ = "Asia/Tokyo";` と 2 行目の空行を消し、1 行目が `import …` になるようにする。消した後に次で残りが無いことを確かめる。

```sh
grep -rn 'process.env.TZ' src; echo "exit=$?"
grep -c '^  process.env.TZ = "Asia/Tokyo";$' jest.globalSetup.ts
```

期待: 1 つ目は出力なしで `exit=1`（`src` には残っていない）。2 つ目は `1`（`globalSetup` 側の代入の 1 行はある。コメントの中の `process.env.TZ` は数えない）。

- [x] **Step 6: 消した後も GREEN** — Step 4 の 2 つのコマンドをもう一度実行する。期待: どちらも PASS。

- [x] **Step 7: 型と lint**

```sh
npm run typecheck
npx eslint jest.globalSetup.ts jest.config.ts src/domain/mapLibrary/__tests__/mapTimestamp.test.ts src/components/layout/__tests__/MapLibraryListScreen.test.tsx src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx
```

期待: どちらもエラー 0 件・警告 0 件。

- [x] **Step 8: 全体を `TZ=UTC` で確かめる**

```sh
TZ=UTC npm test -- --runInBand
```

期待: 全 suites・全 tests が成功（設計書の計測では 881 suites・11,750 tests。件数は報告に書く）。数分かかるので `timeout` を十分に取る（600000 ms でも足りなければバックグラウンドで実行して待つ）。5 秒の時間切れが出たら、そのテストだけを `TZ=UTC npx jest <パス>` で再実行して時間帯と無関係かを確かめ、結果を報告する（テスト側は直さない。設計書の「対象外」）。

---

### Task 2: `.nvmrc` と `.github/workflows/ci.yml` を足す

**Files:**
- Create: `.nvmrc`
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: Task 1 の `client/jest.globalSetup.ts`（CI の client ジョブの Jest が UTC のランナーでも通る前提）
- Produces: ルートの `.nvmrc`（中身 `24`）。リポジトリの外の検査スクリプト `/private/tmp/claude-501/s/025800847920/scratchpad/ci-102/check_ci.py`（中身は Task 2 Step 2。Task 5 Step 4 が再実行する）。ワークフロー名 `CI`、ジョブ ID（＝PR のチェック名）`client` と `collab-worker`。Task 4 の手順書と Task 5 の ROADMAP がこれらの名前を書く。

作業ディレクトリはリポジトリのルート（`/Users/mash/Desktop/draw-my-map`）。

- [x] **Step 1: Action の SHA を確かめ直す**

```sh
for r in actions/checkout actions/setup-node; do t=$(gh api repos/$r/releases/latest --jq .tag_name); echo "$r $t $(gh api repos/$r/commits/$t --jq .sha)"; done
```

期待（2026-12-06 時点）:

```text
actions/checkout v7.0.1 3d3c42e5aac5ba805825da76410c181273ba90b1
actions/setup-node v7.2.0 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
```

違う結果が出たら、Step 4 の YAML の SHA と `# vX.Y.Z` を出た値に置き換え、違いを報告に書く。

- [x] **Step 2: 検査のスクリプトを用意する（RED）** — リポジトリの外の `/private/tmp/claude-501/s/025800847920/scratchpad/ci-102/check_ci.py` に次の内容で作る（`mkdir -p /private/tmp/claude-501/s/025800847920/scratchpad/ci-102` を先に実行する）。リポジトリには置かない。

```python
import re
import sys

import yaml

path = sys.argv[1]
text = open(path, encoding="utf-8").read()
wf = yaml.safe_load(text)

# PyYAML（YAML 1.1）は `on` を真偽値 True として読む
on = wf.get("on", wf.get(True))
assert set(on) == {"pull_request", "push"}, on
assert on["pull_request"] == {"branches": ["main"]}, on["pull_request"]
assert on["push"] == {"branches": ["main"]}, on["push"]
assert "pull_request_target" not in text
assert "secrets." not in text
assert "paths" not in on["pull_request"] and "paths" not in on["push"]
assert wf["permissions"] == {"contents": "read"}, wf["permissions"]
assert set(wf["jobs"]) == {"client", "collab-worker"}, list(wf["jobs"])
assert "continue-on-error" not in text
assert wf["concurrency"]["group"] == "${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}", wf["concurrency"]
assert wf["concurrency"]["cancel-in-progress"] == "${{ github.event_name == 'pull_request' }}", wf["concurrency"]
uses_lines = [l for l in text.splitlines() if l.strip().startswith(("uses:", "- uses:"))]
assert uses_lines, "uses: が無い"
for line in uses_lines:
    assert re.search(r"@[0-9a-f]{40} # v\d+\.\d+\.\d+$", line), line

for name, job in wf["jobs"].items():
    assert "if" not in job, (name, "job if")
    assert "permissions" not in job, (name, "job permissions")
    assert job["runs-on"] == "ubuntu-24.04", (name, job["runs-on"])
    assert job["defaults"]["run"]["working-directory"] == name, name
    checkout_seen = False
    for step in job["steps"]:
        assert "if" not in step, (name, "step if")
        if "uses" in step:
            assert re.fullmatch(r"[\w.-]+/[\w.-]+@[0-9a-f]{40}", step["uses"]), step["uses"]
            if step["uses"].startswith("actions/checkout@"):
                checkout_seen = True
                assert step.get("with", {}).get("persist-credentials") is False, (name, "checkout の with: の下に persist-credentials: false が無い", step)
            if step["uses"].startswith("actions/setup-node@"):
                assert step["with"]["node-version-file"] == ".nvmrc", (name, step)
                assert step["with"]["cache"] == "npm", (name, step)
                assert step["with"]["cache-dependency-path"] == f"{name}/package-lock.json", (name, step)
    assert checkout_seen, name

runs = {n: [s["run"] for s in j["steps"] if "run" in s] for n, j in wf["jobs"].items()}
assert runs["client"] == ["npm ci", "npm run verify"], runs["client"]
assert runs["collab-worker"] == ["npm ci", "npm run typecheck", "npm test"], runs["collab-worker"]
assert wf["jobs"]["client"]["timeout-minutes"] == 25
assert wf["jobs"]["collab-worker"]["timeout-minutes"] == 10
assert wf["jobs"]["client"]["env"] == {"NEXT_TELEMETRY_DISABLED": "1"}
assert "env" not in wf["jobs"]["collab-worker"] and "env" not in wf
print("OK")
```

実行する。

```sh
python3 /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/check_ci.py .github/workflows/ci.yml
```

期待: `FileNotFoundError`（まだファイルが無い）。

- [x] **Step 3: `.nvmrc` を作る** — 中身は `24` の 1 行（末尾に改行）。

```sh
printf '24\n' > .nvmrc
cat .nvmrc
```

期待: `24`。

- [x] **Step 4: `.github/workflows/ci.yml` を作る** — 全文は次のとおり（Step 1 で SHA が違った場合だけ SHA とコメントを置き換える）。

```yaml
name: CI

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  # PR は PR 番号で古い実行を取り消す。push はコミットごとにグループを分ける（同じグループの待機中の実行は後続に置き換えられ、途中のコミットが検証されないため）。
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  client:
    # ネイティブバイナリ（tailwind の oxide・Next の SWC）が glibc に依存するので、イメージを変えるときは意図して変える（L-1348）。
    runs-on: ubuntu-24.04
    timeout-minutes: 25
    defaults:
      run:
        working-directory: client
    env:
      NEXT_TELEMETRY_DISABLED: "1"
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          cache: npm
          cache-dependency-path: client/package-lock.json
      - run: npm ci
      - run: npm run verify

  collab-worker:
    # ネイティブバイナリ（wrangler の workerd）が glibc に依存し、npm ci の postinstall で実行されるので、イメージを変えるときは意図して変える（L-1348）。
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    defaults:
      run:
        working-directory: collab-worker
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          cache: npm
          cache-dependency-path: collab-worker/package-lock.json
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
```

注意: `setup-node` の `node-version-file` と `cache-dependency-path` は `defaults.run.working-directory` の影響を受けず、リポジトリのルートからの相対パスで読まれる（だから `.nvmrc` と `client/package-lock.json` と書く）。

- [x] **Step 5: 検査を通す（GREEN）**

```sh
python3 /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/check_ci.py .github/workflows/ci.yml
command -v actionlint && actionlint .github/workflows/ci.yml || echo "actionlint なし（スキップ）"
```

期待: 1 行目は `OK`。2 行目は `actionlint` があれば出力なしで終了コード 0、無ければ `actionlint なし（スキップ）`（インストールはしない。どちらだったかを報告に書く）。

- [x] **Step 6: 検査が失敗を見逃さないことを変異で確かめる（L-1757）** — `ci.yml` を scratchpad の `/private/tmp/claude-501/s/025800847920/scratchpad/ci-102/mutants/` に写して 1 か所ずつ壊した変異を 5 つ作り、`check_ci.py` がどれも非 0 で終わることを確かめる。リポジトリの `ci.yml` は変えない。

```sh
cd /Users/mash/Desktop/draw-my-map
S=/private/tmp/claude-501/s/025800847920/scratchpad/ci-102
rm -rf "$S/mutants" && mkdir -p "$S/mutants"
cp .github/workflows/ci.yml "$S/mutants/ci.yml"
python3 - "$S/mutants" <<'EOF'
import sys
out = sys.argv[1]
base = open(f"{out}/ci.yml", encoding="utf-8").read()
mutants = {
    # (a) step に continue-on-error: true
    "a-continue-on-error": ("      - run: npm ci\n", "      - run: npm ci\n        continue-on-error: true\n"),
    # (b) job に if: always()
    "b-job-if": ("\n  client:\n", "\n  client:\n    if: always()\n"),
    # (c) npm ci と npm run verify の入れ替え
    "c-swap-run": ("      - run: npm ci\n      - run: npm run verify\n", "      - run: npm run verify\n      - run: npm ci\n"),
    # (d) checkout の persist-credentials を with: の外（step の直下）へ
    "d-persist-outside-with": ("        with:\n          persist-credentials: false\n", "        persist-credentials: false\n"),
    # (e) uses をタグ @v7 に
    "e-tag-v7": ("actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1", "actions/checkout@v7"),
}
for name, (old, new) in mutants.items():
    assert old in base, name
    open(f"{out}/{name}.yml", "w", encoding="utf-8").write(base.replace(old, new, 1))
EOF
for f in "$S"/mutants/[a-e]-*.yml; do
  python3 "$S/check_ci.py" "$f" >/dev/null 2>"$f.err" && echo "NG（通ってしまった）: $(basename "$f")" || echo "OK（非 0）: $(basename "$f") / $(tail -1 "$f.err")"
done
rm -rf "$S/mutants"
```

期待: 変異を作る Python は失敗しない（Step 1 で SHA が変わった場合は (e) の置き換え元の SHA とコメントも合わせる）。5 行とも `OK（非 0）` で、末尾はそれぞれ次の `AssertionError`（`NG` が 1 行でも出たら `check_ci.py` を直してから Step 5 からやり直す）。
- (a) `AssertionError`（`"continue-on-error" not in text`）
- (b) `AssertionError: ('client', 'job if')`
- (c) `AssertionError: ['npm run verify', 'npm ci']`
- (d) `AssertionError: ('client', 'checkout の with: の下に persist-credentials: false が無い', …)`
- (e) `AssertionError:       - uses: actions/checkout@v7`

最後の `rm -rf` で `mutants` を消す（`check_ci.py` は Task 5 で使うので消さない）。

- [x] **Step 7: 参照先が実在することを確かめる**

```sh
ls .nvmrc client/package-lock.json collab-worker/package-lock.json
node -e 'for (const d of ["client","collab-worker"]) { const s = require(`./${d}/package.json`).scripts; console.log(d, ["verify","typecheck","test"].filter(k => s[k]).join(",")); }'
```

期待: 3 ファイルとも存在する。`client verify,typecheck,test`、`collab-worker typecheck,test`（collab-worker に `verify` は無く、ワークフローも呼ばない）。

---

### Task 3: Dependabot に `github-actions` を足す

**Files:**
- Modify: `.github/dependabot.yml`（末尾に項目を追加）

**Interfaces:**
- Consumes: Task 2 の `.github/workflows/ci.yml`（Dependabot が `uses:` の SHA と行末の `# vX.Y.Z` を更新する対象）
- Produces: `.github/dependabot.yml` の `updates` に `package-ecosystem: github-actions`・`directory: /`・`interval: weekly` の項目。

作業ディレクトリはリポジトリのルート。

- [x] **Step 1: 現状を確かめる（RED 相当）**

```sh
python3 -c 'import yaml; print([u["package-ecosystem"] + ":" + u["directory"] for u in yaml.safe_load(open(".github/dependabot.yml"))["updates"]])'
```

期待: `['npm:/client', 'npm:/collab-worker']`。

- [x] **Step 2: 項目を足す** — `.github/dependabot.yml` の末尾（`collab-worker-dev-minor-patch` の `update-types` の後）に次を足す。既存の 2 項目は変えない。

```yaml
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    # .github/workflows/ci.yml の uses: はコミット SHA で固定している。SHA と行末の # vX.Y.Z を一緒に更新させる（L-1057）。
```

コメントは `- package-ecosystem: github-actions` の項目の中（`schedule` の後）に置き、インデントは既存の項目のキーに揃える（4 スペース）。

- [x] **Step 3: 確かめる（GREEN）**

```sh
python3 -c 'import yaml; d = yaml.safe_load(open(".github/dependabot.yml")); print(d["version"], [u["package-ecosystem"] + ":" + u["directory"] + ":" + u["schedule"]["interval"] for u in d["updates"]])'
git diff .github/dependabot.yml
```

期待: `2 ['npm:/client:weekly', 'npm:/collab-worker:weekly', 'github-actions:/:weekly']`。差分は追加行だけ（既存行の変更・削除なし）。

---

### Task 4: 手順書の Node の版と `npm ci` を CI に揃える

**Files:**
- Modify: `README.md:179`（前提条件の Node）、`README.md:192`（依存パッケージのインストール）
- Modify: `docs/development/developer-guide.md:17`（1.1 の Node）、`docs/development/developer-guide.md:23`（1.1 の `npm install`）、`docs/development/developer-guide.md` の 1.3（`npm run verify` の段落の直後に CI の 1 行）
- Modify: `docs/setup/share-setup.md:251`（4.4 の `npm install`）
- Modify: `docs/testing/browser-test-cases.md:15`（事前準備の `npm install`）
- Modify: `collab-worker/README.md` の「依存の更新」（CI の 1 行を追加）と「テスト」の前提の Node（71 行目）

**Interfaces:**
- Consumes: Task 2 の `.nvmrc`（`24`）、`.github/workflows/ci.yml`、ジョブ名 `client`・`collab-worker`
- Produces: 文書の変更のみ（コードの名前は増えない）。

作業ディレクトリはリポジトリのルート。行番号は 2026-12-06 時点のもので、ずれていたら文言で探す。

- [x] **Step 1: 対象を確かめる（RED 相当）**

```sh
grep -n 'npm install\|Node.js 20\|20\.x 以上\|Node.js 22.12' README.md docs/development/developer-guide.md docs/setup/share-setup.md docs/testing/browser-test-cases.md collab-worker/README.md
```

期待: 次の 7 行が出る。
- `README.md:179` `- **Node.js**: 20.x 以上（推奨: 最新の LTS バージョン）`
- `README.md:192` `   npm install`
- `docs/development/developer-guide.md:17` `- Node.js 20 以上と npm 10 以上`
- `docs/development/developer-guide.md:23` `npm install`
- `docs/setup/share-setup.md:251` `   npm install`
- `docs/testing/browser-test-cases.md:15` ``1. `cd client && npm install`（初回のみ）。``
- `collab-worker/README.md:71` `Node.js 22.12 以上が必要（wrangler 4 の要件）。`

これ以外に初回セットアップの `npm install` が出たら、直さずに報告する（依存の追加・更新の手順の `npm install` は残す）。

- [x] **Step 2: `README.md`** — 179 行目を次にする（180 行目の npm の行は変えない）。

```markdown
- **Node.js**: 24（リポジトリのルートの `.nvmrc`。CI と同じ）
```

192 行目のコードブロックの中の `npm install` を `npm ci` にする（インデントはそのまま）。

```markdown
2. **依存パッケージのインストール**
   ```bash
   npm ci
   ```
```

- [x] **Step 3: `docs/development/developer-guide.md`** — 17 行目を次にする。

```markdown
- Node.js 24（リポジトリのルートの `.nvmrc`。CI と同じ）と npm 10 以上
```

23 行目の `npm install` を `npm ci` にする。1.3 の段落「`npm run verify` はビルドまで含むので時間がかかります。作業中は、…最後に `verify` を流すのが効率的です。」の直後に、空行を 1 つ挟んで次の 1 段落を足す。

```markdown
PR（main 宛て）と main への push では、GitHub Actions（`.github/workflows/ci.yml`）が、ジョブ `client` で `client` の `npm ci` と `npm run verify` を、ジョブ `collab-worker` で `collab-worker` の `npm ci`・`npm run typecheck`・`npm test` を実行します。
```

- [x] **Step 4: `docs/setup/share-setup.md`** — 4.4 の手順 1 のコードブロック（`cd collab-worker` の次の行）の `npm install` を `npm ci` にする（インデントはそのまま）。

```markdown
   ```bash
   cd collab-worker
   npm ci
   ```
```

- [x] **Step 5: `docs/testing/browser-test-cases.md`** — 15 行目を次にする。

```markdown
1. `cd client && npm ci`（初回のみ）。
```

- [x] **Step 6: `collab-worker/README.md`** — 「## 依存の更新」の箇条書きの 2 つ目（「peer で結ばれた依存（wrangler と `@cloudflare/workers-types`、jest と ts-jest・`@types/jest`）のメジャーの断片 PR は個別にマージせず、…」）の直後に次の 1 行を足す。

```markdown
- Dependabot の PR では CI の `collab-worker` ジョブ（`.github/workflows/ci.yml` の `npm ci`・typecheck・test）が走る。peer の断片 PR は、このチェックの `npm ci` が ERESOLVE で失敗するので分かる
```

「## テスト」の 71 行目を次にする（wrangler 4 の下限は括弧書きで残す）。

```markdown
Node.js 24 を使う（リポジトリのルートの `.nvmrc`。CI と同じ。wrangler 4 の要件は 22.12 以上）。
```

- [x] **Step 7: 確かめる（GREEN）**

```sh
grep -n 'npm install\|Node.js 20\|20\.x 以上\|Node.js 22.12 以上' README.md docs/development/developer-guide.md docs/setup/share-setup.md docs/testing/browser-test-cases.md collab-worker/README.md
grep -n '\.nvmrc' README.md docs/development/developer-guide.md collab-worker/README.md
grep -n 'ci.yml' docs/development/developer-guide.md collab-worker/README.md
git diff --stat
```

期待: 1 つ目は出力なし（終了コード 1）。2 つ目は README.md・developer-guide.md・collab-worker/README.md で各 1 行。3 つ目は developer-guide.md と collab-worker/README.md で各 1 行。`git diff --stat` の文書は上の 5 ファイルだけが変わっている（Task 1〜3 のファイルも出るのはよい）。

---

### Task 5: 検証と ROADMAP の更新（最終タスク）

**Files:**
- Modify: `ROADMAP.md:3`（「最終更新」）と「現在地」（#100 の行の直後に #102 の行を追加）

**Interfaces:**
- Consumes: Task 1〜4 のすべての変更（`client/jest.globalSetup.ts`、`.nvmrc`、`.github/workflows/ci.yml`、`.github/dependabot.yml`、手順書）
- Produces: `ROADMAP.md` の #102 の行。検証の記録（`node -v`・`npm -v`、各コマンドの結果と件数）を報告に載せる。

- [x] **Step 1: `.env.local` の無い一時ディレクトリで、ワークフローと同じ手順を実行する** — CI の checkout と同じ状態（追跡中＋未追跡で ignore されていないファイルだけ。`.env.local` と `node_modules` は含まない）を、`/private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export/` へ出す（変更はコミットしていないので `git archive HEAD` は使わない）。既にあれば消してから作る。

```sh
cd /Users/mash/Desktop/draw-my-map
rm -rf /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export
mkdir -p /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export
git ls-files -z -co --exclude-standard -- .nvmrc client collab-worker | tar --null -T - -cf - | tar -xf - -C /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export
git ls-files -co --exclude-standard -- .nvmrc client collab-worker | wc -l
(cd /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export && find . -type f | wc -l)
ls -a /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export/client | grep -c '^\.env\.local$'
ls /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export/client/jest.globalSetup.ts /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export/.nvmrc
```

期待: `.env.local` の数は `0`。`jest.globalSetup.ts` と `.nvmrc` は存在する。`git ls-files` の件数と export のファイル数（`find . -type f`）が一致する（`xargs` で分割された `tar -c` が後の書庫だけを残す、といった取りこぼしが無いことを確かめる）。

続けて次を実行する（`TZ=UTC` で CI のランナーと同じ時間帯にする）。

```sh
cd /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export/collab-worker
env -i PATH="$PATH" HOME="$HOME" CI=true TZ=UTC sh -c 'node -v && npm -v && npm ci && npm run typecheck && npm test'
cd /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export/client
env -i PATH="$PATH" HOME="$HOME" CI=true TZ=UTC NEXT_TELEMETRY_DISABLED=1 sh -c 'node -v && npm -v && npm ci && npm run verify'
```

期待: どちらも終了コード 0。collab-worker は 17 suites・267 tests 成功。client は全 suites・全 tests 成功と `next build` 成功（数分かかる。`timeout` を十分に取るか、バックグラウンドで実行して待つ）。`node -v`・`npm -v` と件数を報告に書く。終わったら `/private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export` を消す（`rm -rf /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/export`）。

- [x] **Step 2: メインのチェックアウトで client の `npm run verify`**

```sh
cd /Users/mash/Desktop/draw-my-map/client
npm run verify
```

期待: 終了コード 0（Tailwind のスキャン・lint・typecheck・Jest・build がすべて成功）。件数を報告に書く。

- [x] **Step 3: メインのチェックアウトで collab-worker**

```sh
cd /Users/mash/Desktop/draw-my-map/collab-worker
npm ci && npm run typecheck && npm test
```

期待: 終了コード 0、17 suites・267 tests 成功。

- [x] **Step 4: ワークフローの検査をもう一度** — Task 2 の `/private/tmp/claude-501/s/025800847920/scratchpad/ci-102/check_ci.py` が残っていればそれを実行する。無ければ、計画ファイル `docs/superpowers/plans/2026-12-06-ci-github-actions.md` の Task 2 Step 2 の Python（` ```python ` のコードブロック）を読み、同じパスに同じ内容で作ってから実行する（`mkdir -p /private/tmp/claude-501/s/025800847920/scratchpad/ci-102` を先に実行する）。

```sh
cd /Users/mash/Desktop/draw-my-map
python3 /private/tmp/claude-501/s/025800847920/scratchpad/ci-102/check_ci.py .github/workflows/ci.yml
```

期待: `OK`。

- [x] **Step 5: ROADMAP** — 3 行目の「最終更新」を `date +%Y-%m-%d` の日付にする（2026-12-06 なら変わらない）。「現在地」の #100 の行（`- #100（共同編集 Worker の update と awareness の大きさの上限）が完了…`）の直後に次の 1 行を足す。Step 1〜3 で実際に通らなかった確認があれば「確認済み」から外して「未実施」または結果を書く。

```markdown
- #102（CI の追加）が完了（ロードマップ外・かんばん #102）。`.github/workflows/ci.yml` を足し、main 宛ての PR と main への push で、ジョブ `client`（`npm ci`・`npm run verify`）と `collab-worker`（`npm ci`・typecheck・Jest）を `ubuntu-24.04` で並列に実行する（秘密を使わず権限は `contents: read` だけ、Action はコミット SHA で固定、checkout は `persist-credentials: false`、`paths` フィルタなし）。Node の版の正本をルートの `.nvmrc`（24）にし、手順書の前提を Node.js 24 に揃え、初回セットアップの `npm install` を `npm ci` に直した。`.github/dependabot.yml` に `github-actions` を足した。client の Jest は `globalSetup` で時間帯を Asia/Tokyo に固定し、`TZ=UTC` でも通るようにした（効いていなかったテストファイルごとの `process.env.TZ` を消した）。client の `npm run verify`、collab-worker の `npm ci`・typecheck・Jest、`.env.local` の無い一時ディレクトリでのワークフローと同じ手順（`TZ=UTC`）で確認済み。CI の実際の実行は PR のチェックで確認する。main のブランチ保護（必須チェック）の設定は、マージ後にユーザーが行う（未実施）。
```

- [x] **Step 6: 最終確認**

```sh
cd /Users/mash/Desktop/draw-my-map
git status --short -uall
```

期待: 変更・追加が次のファイルだけであること（`-uall` で未追跡のディレクトリもファイル単位で出る）。
- `.nvmrc`、`.github/workflows/ci.yml`、`.github/dependabot.yml`
- `client/jest.globalSetup.ts`、`client/jest.config.ts`、`client/src/domain/mapLibrary/__tests__/mapTimestamp.test.ts`、`client/src/components/layout/__tests__/MapLibraryListScreen.test.tsx`、`client/src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx`
- `README.md`、`docs/development/developer-guide.md`、`docs/setup/share-setup.md`、`docs/testing/browser-test-cases.md`、`collab-worker/README.md`
- `ROADMAP.md`
- 設計書 `docs/superpowers/specs/2026-12-06-ci-github-actions-design.md` と計画 `docs/superpowers/plans/2026-12-06-ci-github-actions.md`

`client/package-lock.json`・`collab-worker/package-lock.json` が変わっていたら（`npm ci` は変えないはず）、原因を調べて報告する。コミットはしない。

**PR 作成後に確かめること（この計画の外。`pr-ja` の後に行う）:** `gh pr checks` で `client`・`collab-worker` の 2 つのチェックが出て成功していること（L-194・L-642）。ログで各ジョブの作業ディレクトリと実行したスクリプト（L-1615）、Jest の件数が手元と同じこと（L-1309）。`uses:` の形式を検査するガードのスクリプトを別カードとして Todo へ起票する（設計書の「対象外」）。

**ローカルレビューで追加した変更:** Jest の設定を説明する文書に `globalSetup` が無かったため、`docs/architecture/overview.md`（5.1 の `client/jest.config.ts` の列挙に `globalSetup` を足し、`client/jest.globalSetup.ts` の項目を追加）、`client/README.md`（「Jest テスト環境」の見出しに `jest.globalSetup.ts` を加え、時間帯を Asia/Tokyo に固定することを追記）、`docs/development/developer-guide.md`（3.1 に、テストは Asia/Tokyo で動き `process.env.TZ` をテストファイルに書かないこと、正本は `client/jest.globalSetup.ts` であることの 1 行）を更新した。Task 5 Step 6 の期待するファイルの一覧には、このうち `docs/architecture/overview.md`・`client/README.md` が加わる。あわせて設計書の「テスト」の確認手順を、Task 5 Step 1 の `git ls-files … | tar` による書き出しに合わせた。

**PR レビューで変えた点:**

- `concurrency.group` の末尾を `github.ref` から `github.sha` にした。push のグループが `refs/heads/main` の 1 つだと、`cancel-in-progress: false` でも待機中の実行が後続の push に置き換えられて取り消され（既定の `queue: single`）、main の途中のコミットが検証されないため。PR は従来どおり PR 番号でまとめて古い実行を取り消す。`check_ci.py` に `group` の assert を足した。
- client の `timeout-minutes` を 20 から 25 にした。PR の実際の実行（run 47642960889）で client が 10 分 39 秒かかり、設計時の手元の計測（約 5.6 分）と合わなかったため。L-1818 の約 2 倍に揺れの分を足した値で、根拠は設計書の「決めたこと」に書いた。`check_ci.py` の assert も 25 にした。
