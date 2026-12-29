# 共有用の本番 D1 と外部サービスの準備 実装計画

> **For agentic workers:** superpowers:subagent-driven-development を使う。タスクごとに実装、仕様適合レビュー、品質レビューの順で進める。

**Goal:** かんばん #205 の共有専用 D1 を初期化し、#116 の索引を本番で検証して、残る利用者作業と区別して記録する。

**Architecture:** 手順書にない基本 3 表の SQL を補い、既存の索引・追加表・トリガーと組み合わせて検証する。本番操作と証拠収集は親が担当し、リポジトリの実装は各タスクの担当者が行う。

**Tech Stack:** Node.js 24、Jest、node:sqlite、Cloudflare D1、Wrangler、Vercel。

**Spec:** [共有用の本番 D1 と外部サービスの準備](../specs/2026-12-29-production-services-design.md) ・ [#205](https://scrum-board-ajs5phscdq-an.a.run.app/items/205?project=5)

## Global Constraints

- 認証は管理操作に限定し、秘密値・個人情報・環境固有 ID・実データを出力や Git、カード、PR に残さない（L-029、L-1004）。本番操作は今回認証したアカウントに限定する。
- 新規 DB に対する追加のみ。削除・再構築・自動補修は行わない。実行先や前提を確認できなければ書き込まない（L-002、L-1068）。実機とローカルの結果を混同しない（L-059）。列の追加順を守る（L-791）。
- 利用者の指定により R2 有効化は保留。利用者担当の Google OAuth クライアント、Cloudflare API トークンは代行発行しない。#206 のデプロイと #207 の本番動作検証は対象外。残件を Done にしない。
- 作業者はコミットせず、レビュー後の commit-ja で計画と設計、SQL と対応テスト・手順、運用記録を責務別にまとめる。

## Review Focus

1. D1 一覧の取得失敗や既存 ID の指定があれば作成しない。
2. 未公開のマップや無期限リンクは格納でき、同一所有者の同一マップは重複できない。
3. 失効済みを含む重複があれば、非一意の索引も作成しない。
4. 同名で列や一意性の違う索引を見逃さず、成功済みの処理を再実行しない。
5. 共有件数制限より前のバックアップと適用後の整合を確認し、保留の作業を完了扱いにしない。

## Task 1 新規 D1 の基本 SQL と検証

**Files:** `docs/setup/share-base.sql` と `client/src/server/share/__tests__/shareSetup.test.ts` を追加、`docs/setup/share-setup.md` §4 を修正する。

**Interfaces:** 入力は Phase 37 設計 §5.1 と共有手順書、出力は `shared_maps`、`share_revisions`、`share_links` の CREATE TABLE 各 1 文を含む新規専用 SQL。#116 の索引は §4.5.3 にのみ置く。

- [x] `client/AGENTS.md` と同梱の Next.js テストガイド、既存の `shareQuota.test.ts` を読み、Node 環境の Jest テストを先に書く。新規の `DatabaseSync(":memory:")` に配布用 SQL、その後に手順書 §4.5、§4.1〜4.1c、メール制限、§4.3、件数制限の各 SQL を順に適用する。旧環境用の手順を含めず、表定義をテストに複製しない。
- [x] `client` で `npm test -- --runInBand --runTestsByPath src/server/share/__tests__/shareSetup.test.ts` を実行し、基本 SQL がなく失敗することを確認する。
- [x] 設計の各列と制約を SQL に記述する。§4 に空の DB 専用であること、直後の §4.5 と後続手順への案内を入れる。実行時のアプリ、既存 DB 用の移行処理、既存テスト用の部分スキーマは変えない。
- [x] 空の結果から開始すること、所有者とローカルマップの一意性、NULL 許容、権限 3 種と不正値、失効済みも含む重複検出、3 本の表・列・一意性と後続 SQL の列・表・トリガーを検査する。重複ありのケースは別のメモリ DB で止める。上記コマンドに同じディレクトリの `shareQuota.test.ts` を加えて再実行し、両方の成功を確認する。

## Task 2 本番の確認結果と残作業をロードマップに反映

**Files:** `ROADMAP.md`、`docs/roadmap-history.md`、本番 URL が決まった場合は `docs/setup/workers-trial.md` の該当箇所。

**Interfaces:** 入力はタスク 1 の検証済み SQL、§4.5.4 の結果と確認日、外部サービスの確認状況。出力はカードの記録、ロードマップと履歴の一致。

- [x] 親は環境と設定に既存の `CF_SHARE_D1_DATABASE_ID` がなく、認証アカウント 1 件、D1 一覧が正常で 0 件であることを再確認する。設計の名前・配置ヒントで新設し、受け取った ID と管理 API・Wrangler の名前と ID、共有専用の一時設定が一致する場合だけ進む。応答不明時は再送前に一覧を取得する。
- [x] 親はアプリ未接続のまま Wrangler の `d1 execute` に名前と `--config`、`--remote`、`--command` を付けて空であることを確認し、基本表を作る。§4.5.1 から始め、意味不一致なら停止、全部一致なら作成を省く。不足時のみ §4.5.2 が 0 行であることを確認して §4.5.3 の不足分を 1 文ずつ実行する。中断時も §4.5.1 に戻る。§4.5.4 と PRAGMA で 3 本の対象表・列・一意性を確認する。
- [x] 親は §4.1〜4.1c、メール制限、§4.2 の確認、§4.3 の新規向け手順を実行する。空のまま `d1 export --remote` で退避・確認後に `share-quota.sql` を一度だけ適用する。失敗時は接続せず停止し、実状態を照合する。`retired`、`share_writes` とトリガー 3 件、残件 0 と索引を確認する。
- [x] 親は利用者が希望した場合に限り Vercel Hobby の対象を再照合し、未作成なら空のプロジェクトを用意する。割り当て確認後だけ OAuth 用の URI を案内する。カードの既存情報を維持し、確認日と索引の `name` / `sql`、利用者作業の状況を記録、再取得する。
- [x] 担当者は親からの確認結果と既存の #116 の未適用記述を照合し、履歴に適用日、#204 の経緯、現在地に検証済みの内容と残作業を反映する。最終更新日・既存 Phase・次の未完了項目とリンクを照合する。親は `git diff --check` と `client` の `npm ci`、`npm run verify` を確認する。
