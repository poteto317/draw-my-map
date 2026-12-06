# CI を追加し、依存更新 PR で npm ci と検証を自動実行する（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/102?project=5
- 種別: セキュリティ修正（重要度 中）
- 参照知見: L-194（PR で CI が動いていないことに気づかない）、L-642（無効・未実行のワークフローは checks に出ない）、L-637（CI の YAML にだけ検査を書かず、手元の verify と同じスクリプトを呼ぶ）、L-1057（Action をコミット SHA で固定し、`persist-credentials: false`、Dependabot の `github-actions`）、L-1348（ランナーのイメージと言語の版を確かめて決める）、L-1472（Node の版を CI と手順書で揃える）、L-1599（手順書を `npm install` ではなく `npm ci` と engines の要求する Node で書く）、L-1538（peer の断片 PR は CI の `npm ci` で ERESOLVE になる）、L-1757（`continue-on-error`・job の `if` で失敗が成功扱いになる）、L-1818（初めての CI の `timeout-minutes` は 2 vCPU で測って決める）、L-1615（根拠のジョブ・作業ディレクトリを確かめる）、L-1309（Jest の `testMatch`）

## 背景

- `.github/` には `dependabot.yml` と `copilot-instructions.md` だけがあり、`workflows/` が無い。Dependabot が作る `/client`・`/collab-worker` の依存更新 PR は、`npm ci`・型検査・テスト・ビルドを一度も通らずにマージできる（L-194）。peer で結ばれた依存の断片 PR（L-1538）も、ERESOLVE に気づかないままマージされうる。
- 初回セットアップの手順書が `npm install` を案内している。`npm install` は `package-lock.json` を書き換えうるので、手元の依存が lockfile とずれ、CI（`npm ci`）と違う依存で確かめることになる（L-1599）。実物で確かめた箇所:
  - `README.md:192`（クイックスタートの「依存パッケージのインストール」）
  - `docs/development/developer-guide.md:23`（1.1 必要なもの）
  - `docs/setup/share-setup.md:251`（4.4 の `cd collab-worker` の後）
  - `docs/testing/browser-test-cases.md:15`（事前準備 `cd client && npm install`（初回のみ））
  - `collab-worker/README.md` の「テスト」はすでに `npm ci`（#101 で直した。カードの `:37` は古い行番号）。
- Node の前提が手順書と依存でずれている。`README.md:179` は「20.x 以上」、`docs/development/developer-guide.md:17` は「Node.js 20 以上」だが、依存の engines は次のとおり（lockfile で確認）。
  - client: `eslint`（10）`^20.19.0 || ^22.13.0 || >=24`、`next` `>=20.9.0`、`@typescript-eslint/*` `^18.18.0 || ^20.9.0 || >=21.1.0`、`@tailwindcss/oxide` `>= 20`
  - collab-worker: `wrangler`・`miniflare` `>=22.12.0`、`undici` `>=20.18.1`
  - Node 20 は 2026-04 にサポートが終わっている。
- 手元の Node は v24.15.0、npm は 11.12.1。

## 調べた事実（秘密なしで通るか）

- client では、`src/app/api/**/route.ts`（`force-dynamic`）がリクエストのたびに `process.env` を `src/server/**` の設定読み込み（`aiAssistConfig`・`sttConfig`・`shareConfig`・`collabConfig` など）へ渡す。ほかの参照は `NODE_ENV`（`src/components/map/useMapPresenceRenderOptions.ts`）と `TZ`（テスト）だけで、どれも実行時に読む。`next.config.ts` は環境変数を読まない。`jest.setup.ts` は `next-auth/react` をモックする。
- `client/.env.local` が手元にあるので、メインのチェックアウトで試すと `next build` がそれを読む。そこで `git archive HEAD client collab-worker` で追跡中のファイルだけを一時ディレクトリへ出し（`.env.local` も `node_modules` も無い、CI の checkout と同じ状態）、次の 3 通りで確かめた。
  1. macOS（Node v24.15.0・npm 11.12.1）、`env -i PATH=$PATH HOME=$HOME CI=true`: collab-worker の `npm ci`・`npm run typecheck`・`npm test` は成功（17 suites・267 tests）。client は単体のテストは通るが、全体は下の 2 の計測と同時に走らせて CPU を取り合い、途中で止めた（結論は 3 で確かめた）。
  2. Linux（`docker run --cpus=2 --memory=7g node:22`、Node v22.23.5・npm 10.9.9、`TZ` 未設定＝UTC）: collab-worker は成功（`npm ci` 23 秒、typecheck と test で 14 秒）。**client の `npm run verify` は Jest で失敗した**（881 suites 中 6 failed、11,750 tests 中 15 failed、Jest だけで 1,199 秒）。失敗は 2 種類。
     - **時間帯に依存するテスト（3 ファイル・CI でも必ず落ちる）**: `src/domain/mapLibrary/__tests__/mapTimestamp.test.ts`・`src/components/layout/__tests__/MapLibraryListScreen.test.tsx`・`MapLibraryTrashScreen.test.tsx`。期待 `更新: 2026/10/22 00:04`、実際 `更新: 2026/10/21 15:04`（UTC のまま）。3 ファイルとも先頭で `process.env.TZ = "Asia/Tokyo"` を書いているが、Jest はテストファイルごとに `process.env` の写しを渡すので、本物のプロセスの時間帯は変わらない。手元（macOS）はシステムの時間帯が Asia/Tokyo なので偶然通っている。手元でも `TZ=UTC npx jest src/domain/mapLibrary/__tests__/mapTimestamp.test.ts` で 4 件失敗する（RED を再現できる）。
     - **5 秒のテストの時間切れ（`MapEditor.test.tsx`・`MapEditorCommandPalette.test.tsx`・`pageMapLibrarySwitch.test.tsx`）**: 1 の実行と同時に走らせ、ホストの load average が 20 を超えていた状態の計測。3 では起きなかった。
  3. Linux（`docker run --cpus=4 --memory=16g node:24`、Node v24.23.0、`TZ` 未設定、`CI=true`・`NEXT_TELEMETRY_DISABLED=1` のほかは環境変数なし、ほかの重い処理を止めた状態）で、**Jest の `globalSetup` で `process.env.TZ = "Asia/Tokyo"` を設定する修正を当てた** client: `npm ci` 16 秒、`npm run verify` 成功 318 秒（881 suites・11,750 tests すべて成功、Jest 266 秒、`next build` 成功）。リポジトリは public なので、GitHub の標準の Linux ランナー（4 vCPU・16 GB）に合わせた。
- 以上から、**秘密もダミーの環境変数もワークフローに書かない**（`next build` も Jest も秘密なしで通る）。ただし **client の Jest の時間帯の固定を CI の追加と同じ変更で直す**（直さないと CI の client ジョブが必ず赤になる）。

## 要件

1. `.github/workflows/ci.yml` を追加し、main 宛ての `pull_request` と main への `push` で次を実行する。
   - ジョブ `client`: `client` で `npm ci` → `npm run verify`
   - ジョブ `collab-worker`: `collab-worker` で `npm ci` → `npm run typecheck` → `npm test`
2. どのステップの失敗もそのジョブの失敗になり、PR のチェックに失敗として出る（`continue-on-error` も job の `if` も付けない。L-1757）。
3. ワークフローは秘密を使わず、`GITHUB_TOKEN` の権限は `contents: read` だけにする。
4. 使う Action はすべて 40 桁のコミット SHA で固定し、`.github/dependabot.yml` に `github-actions` を足して更新させる。
5. 手順書の初回セットアップの `npm install` を `npm ci` に直し、Node の前提を CI と同じ版に揃える。
6. client の Jest がホストの時間帯によらず Asia/Tokyo で動く（`TZ=UTC` でも `npm test` が通る）。
7. 完了条件: PR で `client`・`collab-worker` の 2 つのチェックが走り、成功する。失敗すれば PR のチェックに失敗として表示される。

## 方針

### ワークフロー（`.github/workflows/ci.yml`）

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

- SHA は 2026-12-06 時点の最新リリース（`gh api repos/<owner>/<repo>/releases/latest` のタグを `commits/<tag>` で SHA にした）。実装時に同じ方法で確かめ直す。
- 検査の中身は `package.json` のスクリプトだけを呼び、YAML にコマンドの本体を書かない（L-637）。手元の `npm run verify` と CI の client ジョブは同じ検査になる。
- `persist-credentials: false` は checkout の `with:` の下に置く（step の直下に置くと無視される。L-1057）。

### Node の版（`.nvmrc`）

- リポジトリのルートに `.nvmrc`（中身 `24`）を足し、両ジョブの `setup-node` は `node-version-file: .nvmrc` で読む。CI と手元（nvm・fnm・Volta など）の版の正本を 1 つにする（L-1472）。
- 手順書の前提を「Node.js 24（リポジトリのルートの `.nvmrc`。CI と同じ）」に直す。engines の下限は client が 20.19（ESLint 10）、collab-worker が 22.12（wrangler 4）だが、CI で確かめるのは 24 だけなので、手順書には 24 を書く。`collab-worker/README.md` の「Node.js 22.12 以上が必要（wrangler 4 の要件）」も「Node.js 24（リポジトリのルートの `.nvmrc`。CI と同じ）」に直し、wrangler 4 の下限は括弧書きで残す。

### 依存の取得とキャッシュ

- `setup-node` の `cache: npm` と、ジョブごとに自分の lockfile を `cache-dependency-path` に指定する（キャッシュの鍵が lockfile のハッシュになる。キャッシュするのは `~/.npm` で、`node_modules` ではない）。2 つのジョブで別々の鍵になる。
- `package.json` に `packageManager` が無いので、`setup-node` の自動キャッシュ（`package-manager-cache`）は働かない。`cache: npm` を明示する。

### client の Jest の時間帯（`client/jest.globalSetup.ts`）

- `client/jest.globalSetup.ts` を足し、`process.env.TZ = "Asia/Tokyo"` を設定する。`client/jest.config.ts` の `config` に `globalSetup: "<rootDir>/jest.globalSetup.ts"` を足す。`globalSetup` は Jest の親プロセスで、テストの環境を作る前に 1 回だけ走るので、本物のプロセスの時間帯が変わり、`--runInBand` でも並列のワーカー（親の環境変数を引き継ぐ）でも効く（一時ディレクトリで、`TZ=UTC` のもと両方で 3 ファイルが通ることを確かめた）。
- 3 ファイルの先頭の `process.env.TZ = "Asia/Tokyo";` は効いていないので消す（残すと「ファイルごとに時間帯を変えられる」と誤読される）。
- TDD: 先に `TZ=UTC npx jest src/domain/mapLibrary/__tests__/mapTimestamp.test.ts` で失敗（4 件）を確かめ、`globalSetup` を足して同じコマンドが通ることを確かめる。新しいテストファイルは作らない（既存の 3 ファイルが `TZ=UTC` での回帰テストになる）。

### Dependabot（`.github/dependabot.yml`）

- `package-ecosystem: github-actions`、`directory: /`、`interval: weekly` を足す。SHA の固定と、行末の `# vX.Y.Z` のコメントを Dependabot が一緒に更新する。

### 手順書

- 初回セットアップの `npm install` を `npm ci` に直す（下の「変更するファイル」の 4 か所）。依存を追加・更新する手順の `npm install` は残す（今回の grep では該当なし）。
- `docs/development/developer-guide.md` の「1.3 よく使うコマンド」の、表の後の `npm run verify` の説明の段落の直後に、PR では GitHub Actions（`.github/workflows/ci.yml`）が `client` の `npm run verify` と `collab-worker` の typecheck・test を実行することを 1 行で書く。

## 決めたこと

- **トリガーは `pull_request`（main 宛て）と `push`（main）。`pull_request_target` は使わない。** `pull_request` は fork・Dependabot の PR でも秘密を渡さず、読み取りのトークンで PR のコードを実行する。このワークフローは秘密を使わないので、Dependabot の PR でもそのまま全部の検査が走る。`pull_request_target` は基準ブランチの権限で PR のコードを実行しうるので使わない。
- **`paths` フィルタは使わない。** フィルタで飛ばされたワークフローのチェックは「実行されない」ので、必須チェックにすると永久に待ち状態になる（L-194・L-642 の「checks に出ない」と同じ構造）。ジョブ単位で分けたうえで、どちらのジョブも毎回走らせる。collab-worker のジョブは数分で、無駄な実行の費用は小さい（リポジトリは public で Actions の時間は無料）。
- **ジョブは `client` と `collab-worker` の 2 つに分け、並列で走らせる。** チェックの名前で失敗した側が分かり、必須チェックも個別に指定できる。
- **Node は 24（`.nvmrc`）。** 手元が 24、wrangler（`>=22.12.0`）と ESLint 10（`>=24` を含む）の engines を満たす。Node 22 は 2027-04 にサポートが終わるので、新しく決める版にはしない。マトリクスで複数の版は試さない（最小の CI）。
- **`runs-on: ubuntu-24.04` に固定する。** `ubuntu-latest` は指す先が変わる（L-1348）。Node は `setup-node` が入れるのでイメージの既定の Node には依存しないが、ネイティブバイナリ（client は tailwind の oxide・Next の SWC、collab-worker は wrangler の workerd。workerd は `npm ci` の postinstall で実行される）が glibc に依存するため、イメージを変えるときは意図して変える。
- **`permissions: contents: read` をワークフローの最上位に書く。** ジョブごとの上書きはしない。
- **公式の `actions/*` もコミット SHA で固定する。** タグは書き換えられる（L-1057）。更新は Dependabot の `github-actions` に任せる。`uses:` の形式を検査するガードのスクリプトは今回は足さない（Action は 2 種類 4 か所だけで、レビューで見られる。足すなら別カード）。
- **`concurrency` で同じ PR の古い実行を取り消す。** main への push は取り消さない（`cancel-in-progress` を `pull_request` のときだけ真にする）。main の各コミットの結果を残すため。グループは PR では PR 番号、push ではコミットの SHA（`github.sha`）にする。GitHub Actions の concurrency は `cancel-in-progress: false` でも、同じグループで待機中（pending）の実行を 1 つしか持てず、後から来た実行が待機中の実行を取り消して置き換える（既定の `queue: single`。https://docs.github.com/en/actions/using-jobs/using-concurrency ）。push のグループを `github.ref`（`refs/heads/main` の 1 つ）にすると、client の実行中（約 11 分）に main へ続けてマージしたとき途中のコミットの CI が取り消されるため、コミットごとに別のグループにする（PR レビューで変更）。
- **`timeout-minutes` は client 25 分、collab-worker 10 分。** PR #113 の実際の実行（run 47642960889、`ubuntu-24.04` の public リポジトリの標準ランナー、npm のキャッシュなし）で、client は 10 分 39 秒（`npm ci` 1 分 9 秒、`verify` 9 分 21 秒のうち Jest `--runInBand` 459.9 秒・`next build` 約 45 秒）、collab-worker は 34 秒だった。L-1818 の「測った時間の約 2 倍」（約 21 分）に、ランナーの混み具合による Jest の揺れを見込んで少し足し、client は約 2.3 倍の 25 分にした（これ以上延ばすと、固まったときに気づくのが遅れる）。collab-worker は約 17 倍の 10 分のまま（`npm ci` の postinstall で workerd を取得する時間の揺れを見込む）。設計時の手元の計測（4 vCPU・16 GB の Linux のコンテナで client 約 5.6 分）は実際のランナーより速く、PR レビューで実測に合わせて 20 分から変えた。Jest の 5 秒のテストの時間切れが CI で続くなら、別カードでテスト側を直す。
- **環境変数は `NEXT_TELEMETRY_DISABLED=1` だけ。** 秘密でも、ビルドに要る値でもない（CI から Next のテレメトリを送らないため）。秘密もダミーの値も書かない（上の「調べた事実」）。
- **client の Jest の時間帯は `globalSetup` で固定する（推奨案）。** ほかの案: (a) ワークフローの `env` に `TZ: Asia/Tokyo` を書く — CI でだけ直り、手元の時間帯が違う開発者では落ちたままで、CI と手元の検査がずれる（L-637）。(b) `package.json` の `test` を `TZ=Asia/Tokyo jest` にする — Windows の npm（cmd）で動かない。`globalSetup` は手元と CI の両方で同じに効く。 固定によって「時間帯に依存しないこと」はテストで確かめられなくなる（L-181）。時間帯に依存してはいけない処理のテストは、ローカルの getter を spy で差し替える方式で個別に固定する（今回は該当するコードの追加なし。`mapTimestamp.ts` は意図してローカル時刻で整形している）。
- **Next のビルドキャッシュ（`.next/cache`）はキャッシュしない。** 最小の CI にとどめる。
- **`package.json` に `engines` は足さない。** 足すと lockfile のルートの項目も変わり、`npm ci` を通すための lockfile の更新が要る。版の正本は `.nvmrc` にする（足すなら別カード）。
- **ブランチ保護（必須チェック）はこのカードでは設定しない。** GitHub の設定でリポジトリのファイルではない。ユーザーが設定する（下の「対象外」）。

## テスト

- 新しいユニットテストは作らない。client の時間帯の修正は、既存の 3 ファイルを `TZ=UTC` で走らせて RED → GREEN を確かめる（上の「client の Jest の時間帯」）。あわせて `TZ=UTC npm test -- --runInBand` で全体が通ることを確かめる。
- `.github/workflows/ci.yml` と `.github/dependabot.yml` が YAML として読めること、ワークフローの最上位の `permissions` が `{contents: read}` だけ、トリガーが `pull_request` と `push` だけ（`pull_request_target` が無い）、すべての `uses:` が `@<40 桁の 16 進>` で、checkout の `with.persist-credentials` が `false`、`continue-on-error` と job の `if` が無いことを、`python3 -c 'import yaml…'` で確かめる。`actionlint` はこのためにインストールせず、既に手元に入っている場合だけ `actionlint` も通す。
- `git ls-files -z -co --exclude-standard -- .nvmrc client collab-worker | tar --null -T - -cf - | tar -xf - -C <一時ディレクトリ>` で追跡中と未追跡（無視されていない）のファイルを書き出した一時ディレクトリ（`.env.local` も `node_modules` も無い）で、`env -i PATH=$PATH HOME=$HOME CI=true TZ=UTC`（client は `NEXT_TELEMETRY_DISABLED=1` も）のもと、ワークフローと同じ手順（client: `npm ci`・`npm run verify`、collab-worker: `npm ci`・`npm run typecheck`・`npm test`）が通ることを確かめる。`node -v`・`npm -v` を記録する（L-1599）。変更が未コミットのうちに確かめるので、`HEAD` しか出せない `git archive` は使わない（背景の事前調査は `git archive` で行った）。
- client を変えるので、メインのチェックアウトで `npm run verify` を通す（AGENTS.md の規約）。
- PR を作った後、`gh pr checks` で `client`・`collab-worker` の 2 つのチェックが出て成功していることを確かめる（L-194・L-642）。ログで各ジョブの作業ディレクトリと実行したスクリプトを確かめる（L-1615）。Jest の件数が手元と同じ（collab-worker 17 suites・267 tests など）ことも見る（L-1309）。
- 失敗が PR のチェックに出ることは、`continue-on-error` と job の `if` が無いこと（上の YAML の検査）で担保する。わざと失敗させるコミットは PR に入れない。

## 変更するファイル

- `.github/workflows/ci.yml`（新規）
- `.github/dependabot.yml`（`github-actions` の更新を追加）
- `.nvmrc`（新規。中身 `24`）
- `client/jest.globalSetup.ts`（新規）
- `client/jest.config.ts`（`globalSetup` を追加）
- `client/src/domain/mapLibrary/__tests__/mapTimestamp.test.ts`・`client/src/components/layout/__tests__/MapLibraryListScreen.test.tsx`・`client/src/components/layout/__tests__/MapLibraryTrashScreen.test.tsx`（先頭の効いていない `process.env.TZ` を削除）
- `README.md`（クイックスタートの前提の Node と、`npm install` → `npm ci`）
- `docs/development/developer-guide.md`（1.1 の Node と `npm install` → `npm ci`、1.3 に CI の 1 行）
- `collab-worker/README.md`（テスト手順の前提の Node を 24 に。「依存の更新」に、Dependabot の PR では CI の `collab-worker` ジョブ（`npm ci`・typecheck・test）が走り、peer の断片 PR はこのチェックの `npm ci` が ERESOLVE で失敗して分かることを 1 行足す（L-637・L-1538））
- `docs/setup/share-setup.md`（4.4 の `npm install` → `npm ci`）
- `docs/testing/browser-test-cases.md`（事前準備の `npm install` → `npm ci`）
- `ROADMAP.md`（「現在地」に #102 の行、「最終更新」）
- ローカルレビューで追加: `docs/architecture/overview.md`（5.1 の Jest 設定に `globalSetup` と `client/jest.globalSetup.ts` の項目）・`client/README.md`（Jest テスト環境に `jest.globalSetup.ts` と Asia/Tokyo の固定）・`docs/development/developer-guide.md`（3.1 にテストの時間帯の 1 行）

## 対象外

- **ブランチ保護（main の必須チェックに `client`・`collab-worker` を指定する）。** GitHub のリポジトリの設定で、ファイルでは管理しない。マージ後にユーザーが設定する（「Settings → Branches」か Rulesets）。`paths` フィルタを使わないので、どちらを必須にしても待ち続けることはない。
- `npm audit` のジョブ（脆弱性の検査）。関連カード「npm audit の範囲内修正（ws・cross-spawn）と jest 連鎖の glob・minimatch を解消する」の後で検討する（今入れると既知の脆弱性で常に赤になる）。
- `uses:` の形式を検査するガードのスクリプト（L-1057・L-1757 の回帰防止。`uses` の 40 桁 SHA、checkout の `with.persist-credentials: false`、`continue-on-error` と job の `if` の禁止を CI で検査する）。このカードの PR 作成時に別カードとして Todo へ起票する。
- `package.json` の `engines` の追加。
- Next のビルドキャッシュ、複数の Node の版のマトリクス、E2E。
- CPU の少ない環境での `MapEditor.test.tsx` などの 5 秒の時間切れ（4 vCPU では起きなかった。CI で続くなら別カード）。
- collab-worker の `wrangler deploy --dry-run` の CI 化と、実デプロイ。
