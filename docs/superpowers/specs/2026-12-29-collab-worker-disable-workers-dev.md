# 設計書: collab-worker の `wrangler.toml` で `workers.dev` とプレビュー URL を明示的に無効にする

- 対象カード: かんばん #211（`https://scrum-board-ajs5phscdq-an.a.run.app/items/211?project=5`）
- 作成日: 2026-12-29
- 関連カード: かんばん #204（公開先の確定・試験デプロイ）、かんばん #206（本番デプロイと初回手順）

## 1. 背景と問題

`collab-worker/wrangler.toml` には `workers_dev`・`preview_urls`・`routes` のいずれも記述されていない。

導入済みの `wrangler`（4.177.0）のスキーマ（`config-schema.json`）では、`workers_dev` の既定値は `true` である。そのため、`routes` が空のままデプロイすると、Cloudflare ダッシュボードで `workers.dev` を無効にしていてもデプロイ時に再度有効化され、プロキシ済みゾーン外の `*.workers.dev` URL が WAF レート制限（`docs/setup/share-setup.md` の接続前認証の切替手順 3）の迂回路になり得る。

また、`preview_urls` も未指定のままだと将来の wrangler 既定値変更や手動設定の影響を受けやすい。

## 2. 目的と完了条件

1. `collab-worker/wrangler.toml` のトップレベルで `workers_dev = false` と `preview_urls = false` を明示する。
2. `collab-worker/tests/wranglerConfig.test.ts` で両設定が `false` であることをテストで固定し、回帰を防ぐ。
3. 本番の経路（`routes` または Custom Domain）は公開先と本番構築（かんばん #204・#206）の確定後に設定する方針と、試験デプロイで `workers.dev` を使う場合の分離運用を `docs/setup/share-setup.md` に明記する。
4. `collab-worker/README.md` の配備の順序から上記方針へ案内する。
5. かんばん #204・#206 の本番デプロイより前に本変更を完了・マージする。

## 3. 設計判断

### 3.1 `collab-worker/wrangler.toml`

`compatibility_date = "2025-11-01"` の直後に以下を追加する。

```toml
# ゾーン外の workers.dev やプレビュー URL が WAF レート制限の迂回路になるのを防ぐ。
# routes が空だと wrangler は既定で workers.dev を有効化するため、明示的に無効化する。
# 本番の経路（routes または Custom Domain）は公開先と本番構築（かんばん #204・#206）の確定後に設定する。
workers_dev = false
preview_urls = false
```

- **リポジトリに `workers_dev = true` の `[env.*]` を追加しない理由**:
  - 現時点（#204・#206 未実施）で試験環境の構成や名前は未確定である。
  - `[env.*]` は `durable_objects` などの設定継承が一部に限られ、複製を増やすと設定ずれや誤デプロイの温床になる。
  - 試験デプロイ時に `workers.dev` が必要な場合のみ、本番トップレベルを書き換えずに別 Worker 名の `[env.<環境名>]` または別設定ファイルへ分離する運用を手順書に記載する。

### 3.2 `collab-worker/tests/wranglerConfig.test.ts`

- 既存の `CollabRoom` SQLite 方式のテストを維持する。
- `unstable_readConfig({ config: "wrangler.toml" })` の読み込みを `beforeAll`（タイムアウト `30_000` ms）で 1 回にまとめ、動的 import の理由コメントを維持したうえで `config` に最小限の型注釈（`{ migrations?: unknown; workers_dev?: unknown; preview_urls?: unknown }`）を付け、次の 3 ケースを検証する。
  1. `config.migrations` が `[{ tag: "v1", new_sqlite_classes: ["CollabRoom"] }]` であること。
  2. `config.workers_dev` が `false` であること（厳密一致 `toBe(false)`）。
  3. `config.preview_urls` が `false` であること（厳密一致 `toBe(false)`）。
- 変更前（未指定時）は `unstable_readConfig` が `workers_dev: undefined`・`preview_urls: undefined` を返すため、TDD の RED を明確に確認できる。

### 3.3 `docs/setup/share-setup.md` と `collab-worker/README.md`

- `docs/setup/share-setup.md` の `#### 接続前認証の切替（#130）` 手順 3 末尾にある既存文（「ゾーン外の workers.dev やプレビュー URL が迂回路にならないよう無効化し、Next の接続先も保護対象のホストに揃える。」）と重複させず、次へ統合・置き換える。
  - `collab-worker/wrangler.toml` のトップレベルで `workers_dev = false`・`preview_urls = false` を明示しており、デプロイ時にゾーン外の `workers.dev` やプレビュー URL が意図せず有効化されないようにしている（かんばん #211）。
  - 本番の経路（プロキシ済みゾーンの `routes` または Custom Domain）は公開先と本番デプロイ（かんばん #204・#206）の確定後に設定し、Next の接続先も WAF レート制限の対象ホストに揃える。
  - 試験デプロイで一時的に `workers.dev` を使う必要がある場合は、本番のトップレベル設定を書き換えず、別の Worker 名の `[env.<環境名>]` または別の設定ファイルへ分離する。本番の秘密・データと分け、`COLLAB_ALLOWED_ORIGINS` も試験用 Origin に限定したうえで、`--env` / `--config` を明示して本番 Worker を上書きしないようにし、試験終了後に試験用 Worker を削除する（`preview_urls` は試験時も不要なら `false` のまま維持する）。
- `collab-worker/README.md` の `## 配備の順序` に、`wrangler.toml` で `workers_dev = false`・`preview_urls = false` を明示していることを簡潔に追記する（既存の `../docs/setup/share-setup.md#接続前認証の切替130` へのリンクと重複させず統合する）。

### 3.4 ロードマップ更新

- `ROADMAP.md` の「最終更新」を `2026-12-29` に更新する。
- `ROADMAP.md` の「現在地」先頭行（かんばん #208）をかんばん #211 の完了内容に差し替える。
- かんばん #208（GitHub PR #237）の記録を `docs/roadmap-history.md` の「改善と検証の記録」先頭へ移す（リンク先頭の `docs/` を外す）。

## 4. 非対象（スコープ外）

- `routes` / Custom Domain の実ドメイン設定（かんばん #204・#206 確定後に行う）。
- 実際の Cloudflare アカウントへのデプロイおよび WAF ルール作成（かんばん #206 等で行う）。
- `collab-worker/src/` のランタイムコード変更。
- `client/` のアプリコード変更。

## 5. 検証方針

- `collab-worker/` で `npm run typecheck` および `npm test` を実行する（依存関係を変更しないため `npm ci` は省略し、PR 本文にローカル `node -v` を記録する。`npx wrangler deploy --dry-run` は現環境で `esbuild` の `win32-x64` / `win32-arm64` 差異により起動不可のため、`unstable_readConfig` を使う `wranglerConfig.test.ts` で TOML 解析・スキーマ値確認を行う）。
- `docs/development/developer-guide.md` §1.4 に従い、`client/` で `npm run verify` を実行する。
- `git diff --check` で空白・改行の不備がないことを確認する。
