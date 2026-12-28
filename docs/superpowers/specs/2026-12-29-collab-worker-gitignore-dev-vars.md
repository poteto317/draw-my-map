# 設計書: collab-worker のローカル秘密ファイル `.dev.vars` を `.gitignore` に追加する

- 対象カード: かんばん #212（`https://scrum-board-ajs5phscdq-an.a.run.app/items/212?project=5`）
- 作成日: 2026-12-29

## 1. 背景と問題

ルートの `.gitignore` における `collab-worker` 向けの除外設定は `node_modules/`・`.wrangler/`・`dist/` のみで、共通の除外も `.env` と `.env.*` だけである。そのため、`wrangler dev` がローカルの秘密を読む標準ファイル `collab-worker/.dev.vars`・`collab-worker/.dev.vars.<環境名>` および誤作成されやすい `collab-worker/.dev.vars.local` が除外されていない（`git check-ignore` が exit 1）。

開発者が `TICKET_SECRET` や `SERVICE_SECRET` を `collab-worker/.dev.vars` に記載して `git add .` すると、秘密ファイルがリポジトリに混入するおそれがある。本番と同じ値が入っていた場合、参加チケットの偽造やルーム管理 API の不正呼び出しにつながる。

## 2. 目的と完了条件

1. `.gitignore` で `collab-worker/.dev.vars*` を除外し、将来見本を置く場合のみ `collab-worker/.dev.vars.example` を除外から外す。
2. `git check-ignore` で `collab-worker/.dev.vars`・`collab-worker/.dev.vars.local`・`collab-worker/.dev.vars.<環境名>` が除外され、`collab-worker/.dev.vars.example` が除外されないことを確認する。
3. 手順書（`docs/setup/share-setup.md` §4.4）および `collab-worker/README.md` に、ローカルの秘密の置き場所と、必ず本番とは別の値を使うことを記載する。

## 3. 設計判断

### 3.1 `.gitignore`

ルートの `# Collab Durable Object worker` セクション、`collab-worker/dist/` の直後に以下を追加する。

```gitignore
collab-worker/.dev.vars*
!collab-worker/.dev.vars.example
```

- ルート `.gitignore` に書くのは、`collab-worker/.gitignore` が存在せず既存の `collab-worker` 向け除外もルートに集約しているためである。ルート `.gitignore` の `/` を含むパターンはリポジトリルート基準でアンカーされるため、`wrangler.toml` と同じ `collab-worker/` 直下のファイルに限定して除外する（サブディレクトリに `.dev.vars` を置く場合は別途除外パターンまたはサブディレクトリ側 `.gitignore` が必要）。
- `.dev.vars.example` は `client/.gitignore` の `!.env.example` と同じく見本ファイル用の例外指定とするが、ファイル自体は今回は作成しない（カード要件の「見本を置く場合は〜」に沿う）。将来作成する場合は必ずダミー値または空欄のみを記載する。

### 3.2 `docs/setup/share-setup.md` と `collab-worker/README.md`

- `docs/setup/share-setup.md` §4.4 の手順 4 に以下を箇条書きで追記する（既存段落に続けて箇条書きにし、読みやすさを保つ）:
  - `wrangler dev`（`collab-worker` の `npm run dev`）でローカル実行する場合、ローカル用の秘密（`TICKET_SECRET`・`SERVICE_SECRET` など）は `collab-worker/.dev.vars`（環境別なら `collab-worker/.dev.vars.<環境名>`）に置く。
  - ルートの `.gitignore` で `collab-worker/` 直下の `.dev.vars*`（見本用の `collab-worker/.dev.vars.example` を除く。**現時点では未作成**）を除外しているため、秘密ファイルはコミットしない。将来 `.dev.vars.example` を作成する場合も、`.gitignore` の例外対象となるためダミー値または空欄のみを書き、実値を入れない。
  - ローカルの秘密には必ず本番とは別の値を使う（長さ・ペア一致・秘密同士を別値にする規則は手順 2 と同じで、本番の値をローカルへ持ち込まない）。
- `collab-worker/README.md` の `## 秘密（リポジトリに書かない）` 内の `npx wrangler secret put` コマンドブロック直後に、ローカルの `wrangler dev` 時の置き場所（`collab-worker/.dev.vars`）・`.gitignore` 除外済み・本番と別値を使う旨を 1〜2 文で追記し、`../docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有` へ案内する（常体で統一）。

### 3.3 ロードマップと履歴

- `ROADMAP.md` の `最終更新: 2026-12-29` を維持し、`## 現在地` の先頭行（かんばん #211）をかんばん #212 の完了内容に差し替え、`[share-setup.md の 4.4](docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有)` へリンクする。
- かんばん #211（GitHub PR #238）の記録を `docs/roadmap-history.md` の `## 改善と検証の記録` 先頭へ移す（リンク先頭の `docs/` を外し、`[share-setup.md の接続前認証の切替（#130）](setup/share-setup.md#接続前認証の切替130)` にする）。

## 4. 非対象（スコープ外）

- `collab-worker/.dev.vars.example` ファイルの新規作成。
- `collab-worker/src/`・`client/` のアプリコード変更。
- `collab-worker/wrangler.toml` の変更。

## 5. 検証方針

- 作業ツリーに実際の `.dev.vars` ファイルは作成せず、`git check-ignore` にパス文字列を渡して RED→GREEN を確認する。
  - **RED**: `git check-ignore collab-worker/.dev.vars collab-worker/.dev.vars.local` が `exit 1`（除外されない）。
  - **GREEN**:
    - 除外対象（`collab-worker/.dev.vars`・`collab-worker/.dev.vars.local`・`collab-worker/.dev.vars.staging`）は `git check-ignore` が `exit 0` かつ `git check-ignore -v` で `collab-worker/.dev.vars*` に一致する。
    - 非除外対象（`collab-worker/.dev.vars.example`）は、`-v` なし（または `-q`）の `git check-ignore` が `exit 1`（除外されない）であり、`-v` 付きでは `!collab-worker/.dev.vars.example` に一致する（`-v` は否定規則に一致しても `exit 0` を返すため、判定は `-q` / `-v` なしで行う。将来追跡対象にした後は `--no-index` を付けて確認する）。
- `docs/setup/share-setup.md` を変更するため、`docs/development/developer-guide.md` §1.4 に従い `client/` で `npm run verify` を実行する（依存変更なしのため `npm ci` は省略する旨、ローカル `node -v`、検証したコミットの ID を PR 本文に記録する）。
- `git diff --check` で空白・改行コードの不備がないことを確認する。
