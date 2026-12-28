# 実装計画: collab-worker の `wrangler.toml` で `workers.dev` とプレビュー URL を明示的に無効にする

> **For agentic workers:** このリポジトリの `AGENTS.md` に従い、必ずタスク単位のサブエージェント駆動で実装し、各タスク後に別のサブエージェントで二段階レビュー（仕様適合・コード品質）を行う。インライン実行は使わない。

- 対象カード: かんばん #211（`https://scrum-board-ajs5phscdq-an.a.run.app/items/211?project=5`）
- 設計書: `docs/superpowers/specs/2026-12-29-collab-worker-disable-workers-dev.md`
- 作成日: 2026-12-29

## Global Constraints

- すべての返答・コメント・コミットメッセージは日本語（識別子・コマンド・技術固有名詞は英語可）。
- TDD を守る: Task 1 では実装（`wrangler.toml`）より先にテスト（`wranglerConfig.test.ts`）を変更し、`npm test` の RED を確認してから GREEN にする。
- `collab-worker/wrangler.toml` には `workers_dev = true` の `[env.*]` を追加しない（未確定の試験環境の複製と誤デプロイを防ぐため）。
- `collab-worker/src/` と `client/` のアプリコードは変更しない。
- `docs/setup/share-setup.md` および `collab-worker/README.md` は既存の記述・リンクと重複させず統合する。
- `ROADMAP.md` の「現在地」には直近の完了内容（かんばん #211）のみを置き、過去の記録（かんばん #208）は `docs/roadmap-history.md` へ移す（相対リンク先頭の `docs/` を外す）。
- 実装完了後に `collab-worker` で `npm run typecheck` と `npm test`、`client` で `npm run verify`、`git diff --check` を通す（`npx wrangler deploy --dry-run` は現環境で `esbuild` の `win32-x64` / `win32-arm64` 差異により不可のため、`unstable_readConfig` テストで検証する）。

## Interfaces

- `wranglerConfig.test.ts` が読む設定の最小型:
  ```ts
  type WranglerConfigSummary = {
    migrations?: unknown;
    workers_dev?: unknown;
    preview_urls?: unknown;
  };
  ```
- `collab-worker/wrangler.toml` トップレベルに追加するキー:
  - `workers_dev = false`
  - `preview_urls = false`
- 参照アンカー:
  - `docs/setup/share-setup.md#接続前認証の切替130`
  - `collab-worker/README.md` からは `../docs/setup/share-setup.md#接続前認証の切替130`
  - `docs/roadmap-history.md` のかんばん #208 からは `setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有`

---

## Task 1: `wrangler.toml` で `workers_dev`・`preview_urls` を無効化しテストで固定する

**対象ファイル:**
- Modify: `collab-worker/tests/wranglerConfig.test.ts`
- Modify: `collab-worker/wrangler.toml`

**手順:**
1. **RED**: `collab-worker/tests/wranglerConfig.test.ts` を更新する。
   - 動的 import の理由コメント（`// 型まで読み込むと @types/node が src の型検査にも入るので、パッケージ名を変数で渡す`）を維持する。
   - `beforeAll`（タイムアウト `30_000` ms）で `unstable_readConfig({ config: "wrangler.toml" })` を 1 回だけ読み込み、`let config: WranglerConfigSummary = {};` のように初期化して保持する（`strict: true` 下で TS2454 を防ぐ）。
   - 以下の 3 つの `it` を置く:
     - 既存: `CollabRoom を SQLite 方式で作る`（`expect(config.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["CollabRoom"] }])`）
     - 追加: `workers_dev を明示的に無効にする`（`expect(config.workers_dev).toBe(false)`）
     - 追加: `preview_urls を明示的に無効にする`（`expect(config.preview_urls).toBe(false)`）
   - `collab-worker` で `npm test -- tests/wranglerConfig.test.ts` を実行し、追加した 2 件が `undefined` で RED になることを確認する。
2. **GREEN**: `collab-worker/wrangler.toml` の `compatibility_date = "2025-11-01"` の直後に以下を追加する。
   ```toml
   # ゾーン外の workers.dev やプレビュー URL が WAF レート制限の迂回路になるのを防ぐ。
   # routes が空だと wrangler は既定で workers.dev を有効化するため、明示的に無効化する。
   # 本番の経路（routes または Custom Domain）は公開先と本番構築（かんばん #204・#206）の確定後に設定する。
   workers_dev = false
   preview_urls = false
   ```
3. `collab-worker` で `npm run typecheck` と `npm test` を実行し、すべて PASS することを確認する。
4. `git diff collab-worker/wrangler.toml collab-worker/tests/wranglerConfig.test.ts` と `git diff --check` を確認する。

**完了条件:**
- `wranglerConfig.test.ts` の 3 ケースがすべて PASS し、`typecheck` にエラーがない。
- `wrangler.toml` に `[env.*]` や `workers_dev = true` が含まれない。

---

## Task 2: 手順書・README・ROADMAP・履歴の更新

**依存:** Task 1 のレビュー完了後。

**対象ファイル:**
- Modify: `docs/setup/share-setup.md`
- Modify: `collab-worker/README.md`
- Modify: `ROADMAP.md`
- Modify: `docs/roadmap-history.md`

**手順:**
1. `docs/setup/share-setup.md` の `#### 接続前認証の切替（#130）` 手順 3 末尾の既存文（「ゾーン外の workers.dev やプレビュー URL が迂回路にならないよう無効化し、Next の接続先も保護対象のホストに揃える。」）を以下に統合・置換する。
   - `collab-worker/wrangler.toml` のトップレベルで `workers_dev = false`・`preview_urls = false` を明示しており、デプロイ時にゾーン外の `workers.dev` やプレビュー URL が意図せず有効化されないようにしている（かんばん #211）。
   - 本番の経路（プロキシ済みゾーンの `routes` または Custom Domain）は公開先と本番デプロイ（かんばん #204・#206）の確定後に設定し、Next の接続先も WAF レート制限の対象ホストに揃える。
   - 試験デプロイで一時的に `workers.dev` を使う必要がある場合は、本番のトップレベル設定を書き換えず、別の Worker 名の `[env.<環境名>]` または別の設定ファイルへ分離する。本番の秘密・データと分け、`COLLAB_ALLOWED_ORIGINS` も試験用 Origin に限定したうえで、`--env` / `--config` を明示して本番 Worker を上書きしないようにし、試験終了後に試験用 Worker を削除する（`preview_urls` は試験時も不要なら `false` のまま維持する）。
2. `collab-worker/README.md` の `## 配備の順序` の既存段落に、`wrangler.toml` で `workers_dev = false`・`preview_urls = false` を明示していることを簡潔に統合する（既存の `../docs/setup/share-setup.md#接続前認証の切替130` へのリンクを二重にしない）。
3. `ROADMAP.md` を更新する:
   - `最終更新: 2026-12-29`
   - `## 現在地` の先頭行（かんばん #208）を、かんばん #211 の完了内容に差し替え、`[share-setup.md の接続前認証の切替（#130）](docs/setup/share-setup.md#接続前認証の切替130)` へリンクする。
4. `docs/roadmap-history.md` の `## 改善と検証の記録` 先頭に、かんばん #208（GitHub PR #237）の記録を移す。相対リンクから先頭の `docs/` を外し、既存の書式に揃えて以下とする:
   `- かんばん #208（GitHub PR #237）で、共同編集セッションの開始上限（未終了・直近 24 時間・保持成果物）と localMapId 長の上限を追加した。上限の値と理由、超過時の扱いは [share-setup.md の 4.4](setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有) を参照。`
5. `git diff --check` を実行し、相対リンクと改行コード・末尾空白に問題がないことを確認する。

**完了条件:**
- `docs/setup/share-setup.md` と `collab-worker/README.md` に記述の重複やリンク切れがない。
- `ROADMAP.md` と `docs/roadmap-history.md` が `AGENTS.md` の更新ルールに一致し、かんばん #208 の内容が重複していない。

---

## 最終検証（全タスクのレビュー完了後にメインセッションで実行）

1. `collab-worker/` で `npm run typecheck`、`npm test`、`node -v` を実行し、全通過を確認する（PR 本文へ `node -v` を記録するため）。
2. `client/` で `npm run verify` を実行し、全通過を確認する（`docs/development/developer-guide.md` §1.4 に従う）。
3. `git diff --check` で空白・改行コードの不備がないことを確認する。
4. `$DEV_FLOW_KIT/scripts/dev-flow/require-feature-reviews.sh` を実行し、設計書・実装計画のレビューゲートを通過することを確認する。
