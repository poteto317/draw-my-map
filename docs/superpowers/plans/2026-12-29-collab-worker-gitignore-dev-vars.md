# 実装計画: collab-worker のローカル秘密ファイル `.dev.vars` を `.gitignore` に追加する

> **For agentic workers:** このリポジトリの `AGENTS.md` に従い、必ずタスク単位のサブエージェント駆動で実装し、各タスク後に別のサブエージェントで二段階レビュー（仕様適合・コード品質）を行う。インライン実行は使わない。

- 対象カード: かんばん #212（`https://scrum-board-ajs5phscdq-an.a.run.app/items/212?project=5`）
- 設計書: `docs/superpowers/specs/2026-12-29-collab-worker-gitignore-dev-vars.md`
- 作成日: 2026-12-29

## Global Constraints

- すべての返答・コメント・コミットメッセージは日本語（識別子・コマンド・技術固有名詞は英語可）。
- 作業ツリーに実際の `.dev.vars` ファイルは作成しない（`git check-ignore` はパス文字列のみで検証する）。
- `collab-worker/.dev.vars.example` ファイル自体は今回は作成しない（`.gitignore` の例外指定のみ）。
- `collab-worker/src/`・`collab-worker/wrangler.toml`・`client/` のアプリコードは変更しない。
- `ROADMAP.md` の「現在地」には直近の完了内容（かんばん #212）のみを置き、過去の記録（かんばん #211）は `docs/roadmap-history.md` へ移す（相対リンク先頭の `docs/` を外す）。
- 既存ファイルの改行コード（CRLF/LF）を維持する。

## Interfaces

- `.gitignore` に追加する行（`collab-worker/dist/` 直後）:
  ```gitignore
  collab-worker/.dev.vars*
  !collab-worker/.dev.vars.example
  ```
- 参照アンカー:
  - `docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有`
  - `collab-worker/README.md` からは `../docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有`
  - `docs/roadmap-history.md` のかんばん #211 からは `setup/share-setup.md#接続前認証の切替130`

---

## Task 1: `.gitignore` に `collab-worker/.dev.vars*` と `!collab-worker/.dev.vars.example` を追加する

**対象ファイル:**
- Modify: `.gitignore`

**手順:**
1. **事前確認・RED**: リポジトリルートで以下を実行する。
   - `git ls-files 'collab-worker/.dev.vars*'` が空であること（もし追跡済みファイルがあれば削除せず停止して報告する）。
   - `git check-ignore collab-worker/.dev.vars collab-worker/.dev.vars.local collab-worker/.dev.vars.staging` が `exit 1`（除外されない）であること。
2. **GREEN**: `.gitignore` の `# Collab Durable Object worker` セクション、`collab-worker/dist/` の直後に以下を追加する。
   ```gitignore
   collab-worker/.dev.vars*
   !collab-worker/.dev.vars.example
   ```
3. PowerShell 5.1 で 1 パスずつ検証する（各コマンド直後に `$LASTEXITCODE` を確認する）:
   - `collab-worker/.dev.vars`・`collab-worker/.dev.vars.local`・`collab-worker/.dev.vars.staging`: それぞれ `git check-ignore -v <パス>` が `exit 0` かつ `collab-worker/.dev.vars*` に一致すること。
   - `collab-worker/.dev.vars.example`: `git check-ignore -q collab-worker/.dev.vars.example` が **`exit 1`**（除外されない）であり、`git check-ignore -v collab-worker/.dev.vars.example` が `!collab-worker/.dev.vars.example` に一致すること（`-v` は否定規則に一致しても `exit 0` を返すため、非除外判定は必ず `-q` で行う）。
4. `git diff .gitignore`・`git diff --check`・`git status --short`（作業ツリーに `.dev.vars*` が無いこと）を確認する。

**完了条件:**
- `.dev.vars`・`.dev.vars.local`・`.dev.vars.staging` が除外され、`.dev.vars.example` のみ非除外になっている。
- 作業ツリーに `.dev.vars*` ファイルが作成されていない。

---

## Task 2: 手順書・README・ROADMAP・履歴の更新

**依存:** Task 1 のレビュー完了後。

**対象ファイル:**
- Modify: `docs/setup/share-setup.md`
- Modify: `collab-worker/README.md`
- Modify: `ROADMAP.md`
- Modify: `docs/roadmap-history.md`

**手順:**
1. `docs/setup/share-setup.md` §4.4 の手順 4（`4. ローカル開発では DO のメモリモックまたは wrangler ローカルを使えます。...`）の段落直後に空行を 1 行挟み、3 スペースインデントの箇条書きで以下を追記し、手順 5 の前にも空行を 1 行入れる:
   - `wrangler dev`（`collab-worker` の `npm run dev`）でローカル実行する場合、ローカル用の秘密（`TICKET_SECRET`・`SERVICE_SECRET` など）は `collab-worker/.dev.vars`（環境別なら `collab-worker/.dev.vars.<環境名>`）に置く。
   - ルートの `.gitignore` で `collab-worker/` 直下の `.dev.vars*`（見本用の `collab-worker/.dev.vars.example` を除く。**現時点では未作成**）を除外しているため、秘密ファイルはコミットしない。将来 `.dev.vars.example` を作成する場合も、`.gitignore` の例外対象となるためダミー値または空欄のみを書き、実値を入れない。
   - ローカルの秘密には必ず本番とは別の値を使う（長さ・ペア一致・秘密同士を別値にする規則は手順 2 と同じで、本番の値をローカルへ持ち込まない）。
2. `collab-worker/README.md` の `## 秘密（リポジトリに書かない）` の `npx wrangler secret put` コマンドブロック直後に空行を 1 行挟み、箇条書きの `- ` を付けない段落（常体）で以下を追記する:
   > ローカルの `wrangler dev` で使う秘密は `collab-worker/.dev.vars`（環境別なら `collab-worker/.dev.vars.<環境名>`）に置く。ルートの `.gitignore` で除外しているが、本番とは必ず別の値を使う（除外範囲や見本ファイルの扱いは [手順書の 4.4 節](../docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有)）。
3. `ROADMAP.md` を更新する:
   - `最終更新: 2026-12-29` を維持。
   - `## 現在地` の先頭行（かんばん #211）を、以下に差し替える:
     ```markdown
     - ルートの `.gitignore` に `collab-worker/.dev.vars*` と `!collab-worker/.dev.vars.example` を追加し、ローカルの秘密の置き場所と本番と別の値を使う注意を [share-setup.md の 4.4](docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有) に記載した（かんばん #212）。
     ```
4. `docs/roadmap-history.md` の `## 改善と検証の記録` 先頭に、かんばん #211（GitHub PR #238）の記録を移す（相対リンク先頭の `docs/` を外す）:
   ```markdown
   - かんばん #211（GitHub PR #238）で、`collab-worker/wrangler.toml` に `workers_dev = false` と `preview_urls = false` を明示し、テストで固定した。本番経路と試験デプロイ時の分離手順は [share-setup.md の接続前認証の切替（#130）](setup/share-setup.md#接続前認証の切替130) を参照。
   ```
5. `git diff --check` と対象 4 ファイルの差分を確認する。

**完了条件:**
- `docs/setup/share-setup.md` と `collab-worker/README.md` に矛盾やリンク切れがなく、文体・インデントが周辺と揃っている。
- `ROADMAP.md` と `docs/roadmap-history.md` が `AGENTS.md` の更新ルールに一致し、かんばん #211 の内容が重複していない。

---

## 最終検証（全タスクのレビュー完了後にメインセッションで実行）

1. `git check-ignore` で除外対象（`exit 0`・`-v` で `collab-worker/.dev.vars*`）・非除外対象（`-q` で `exit 1`）を再確認する。
2. `docs/setup/share-setup.md` を変更しているため、`docs/development/developer-guide.md` §1.4 に従い `client/` で `npm run verify` を実行し、検証結果・`node -v`・検証したコミットの ID を PR 本文に記録する（`npm ci` は依存ファイル未変更のため省略する場合、既存 `node_modules` が lockfile と整合している前提と省略した事実を PR 本文に明記する）。
3. `git diff --check` で空白・改行コードの不備がないことを確認する。
4. `$DEV_FLOW_KIT/scripts/dev-flow/require-feature-reviews.sh` を実行し、ゲート通過を確認する（Windows PowerShell では Git Bash 経由で実行し、`DEV_FLOW_KIT` 未設定時は利用環境のクローン先に読み替える）。
5. ロールバック: `.gitignore` と文書のみの変更のため、問題があれば `git revert` で巻き戻せる。誤って実 `.dev.vars` を作った場合はコミットせず削除する。
