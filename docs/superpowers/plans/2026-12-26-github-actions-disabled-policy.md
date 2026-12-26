# GitHub Actions を無効のままにする方針の文書化 実装プラン

**Goal:** Actions が無効である理由と、ローカル検証での代替手順を文書に書く（かんばん #209）。

**設計書:** [2026-12-26-github-actions-disabled-policy.md](../specs/2026-12-26-github-actions-disabled-policy.md)

## Global Constraints

- 変更するのは Markdown だけ。`ci.yml`、`dependabot.yml`、`scripts/`、Actions の設定は変えない。
- 理由・日付・手順の正本は `docs/development/developer-guide.md` の 1.4。ほかの文書はリンクにする（L-355）。
- 費用が現に発生しているとは書かない。
- 過去の記録は書き換えない。削除や上書きをするコマンドを新しく書かない（L-072）。
- 実装はタスクごとに新しいサブエージェントが行い、別のサブエージェントがレビューする。コミットはしない。

## Task 1: 正本と参照元を直す

**Files:** `docs/development/developer-guide.md`、`client/README.md`、`collab-worker/README.md`、`SECURITY.md`、`docs/setup/share-setup.md`、`AGENTS.md`、`.github/copilot-instructions.md`

- [x] 着手前に次を実行し、CI が動く前提の行が残っていることを確かめる（RED）。

  ```bash
  git grep -nE '(^|[^A-Za-z])CI([^A-Za-z]|$)|GitHub Actions' -- '*.md' ':!docs/superpowers' ':!docs/roadmap-history.md' ':!docs/review-findings'
  ```

- [x] `developer-guide.md` の 1.3 の末尾の「PR（main 宛て）と main への push では…」の段落を消し、1.3 の後に「### 1.4 GitHub Actions とローカル検証」を足す。設計書の要件 1 をすべて書く（文書だけの変更と、`.nvmrc` のように両方に効く変更の扱いと、文書だけの変更の免除が `AGENTS.md` の完了時の `npm run verify` には及ばないことを含む）。検証は「変更した場所 / 実行する場所 / コマンド」の表にする（`client` のテストが読む `collab-worker/` と `docs/setup/` のファイルの扱いを含む）。マージの条件、結果の書き方、他人の PR を検証するときの注意も書く。Ruby が無い環境では Docker の公式イメージ `ruby:3.4-slim` でも実行できることを書く。
- [x] 今の「1.4 作業の進め方」を 1.5 にする。`git grep -nE 'developer-guide.*1\.4|1\.4 作業' -- ':!docs/superpowers'` で、節番号を参照する箇所が他に無いことを確かめる。
- [x] `client/README.md`: 「CI / コミット前に」を「コミット前に」にする。
- [x] `collab-worker/README.md`: Dependabot の PR の行を、「マージの前に、PR のブランチで正本の 1.4 のローカル検証（`collab-worker/` の行）を実行する。peer の断片 PR は `npm ci` が ERESOLVE で失敗するので分かる」という内容にし、1.4 へリンクする。Actions が無効であることとコマンドの一覧は書かない。
- [x] `SECURITY.md` の手順 6: 「(if there is none yet)」を残し、PR の本文に手順 4・5 の結果を書く、という英文にする。CI の代わりの検証は正本の 1.4 へのリンクで示す。
- [x] `docs/setup/share-setup.md`: 「実 DO が無い CI はモック契約テストで固定します」を「実 DO が無い環境の自動テストは、モック契約テストで固定します」にする。
- [x] `AGENTS.md` と `.github/copilot-instructions.md`: マージの条件の「失敗しているCIチェックが無い」の直後に、「CIの `client` と `collab-worker` のどちらか一方でも成功していないとき（チェックが無い場合を含む）は、developer-guide.md の1.4のローカル検証の条件を満たすこと」という条件を、1.4 へのリンクつきで足す。Actions が無効であることは書かない（正本だけに書く。L-355）。2 つの文書で条件の意味を同じにする。
- [x] 最初の grep をもう一度実行し、残る行が、正本・リンク・マージの条件・「CI と同じ」の版の行だけであることを確かめる（GREEN）。

## Task 2: ロードマップを更新する

**Files:** `ROADMAP.md`、`docs/roadmap-history.md`

- [x] `ROADMAP.md` の「現在地」の 1 行目（詳細メモのテスト）を、今回の内容 1 行に置き換える。進行中の Phase と次の未完了項目は変えない。「最終更新」は作業日にする。チェックボックスは変えない。
- [x] `docs/roadmap-history.md` の「改善と検証の記録」の先頭に、`ROADMAP.md` から外した詳細メモのテスト（PR #229）の 1 行だけを足す。#209 は現在地だけに書き、次の更新で外すときに履歴へ移す（重複させない）。

## 検証

- [x] `git diff --check` が成功し、変更が Markdown だけであることを `git status --short` で確かめる。
- [x] 足した相対リンクの先のファイルと見出しがあることを確かめる。
- [x] `docs/setup/share-setup.md` を変えるので `client` の検証が必要。ほかの検証も、書いたコマンドが動くことを確かめるために実行する。手元の `node_modules` を入れ替えないよう、作業ツリーの写しで行う。
  - `client`: Node.js 24 で `npm ci` と `npm run verify`
  - `collab-worker`: Node.js 24 で `npm ci`、`npm run typecheck`、 `npm test`
  - リポジトリのルート: Ruby の 2 つの検査（手元に Ruby が無いので Docker の `ruby:3.4-slim`）
