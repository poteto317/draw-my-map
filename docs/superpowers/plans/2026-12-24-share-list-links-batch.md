# #180 共有ダイアログの一覧のリンク取得を 1 回にまとめる — 実装計画

> 実装はサブエージェント駆動で行う（`AGENTS.md`）。

**Goal:** `listMaps` の D1 呼び出しを、マップの数によらず最大 2 回にする。

設計: [2026-12-24-share-list-links-batch.md](../specs/2026-12-24-share-list-links-batch.md)

## Global Constraints

- 設計書の「保つ振る舞い」を変えない。
- テストを先に書き、失敗を確かめてから実装する。SQL は `node:sqlite` で実際に実行して確かめる。
- コミットしない（計測後にメインセッションが行う）。

## Task 0: 変更前の計測（メインセッション）

- [x] 設計書の「計測と採否」の条件で、変更前の回数と時間を測り、応答を保存する。スクリプトはリポジトリの外に置く。

## Task 1: まとめた取得と `listMaps`

**Files:** `client/src/server/share/shareStore.ts`、`shareService.ts`、`testing/memoryShareStore.ts`、`__tests__/` の `shareStore`・`shareQuota`・`handleShareApi`・`shareService` 関係（`listLinksByMap` の利用箇所すべて）

`shared_maps`・`share_links`・`share_revisions` の表定義は手順書に無いので、`shareQuota.test.ts` が手で書いている 3 表の定義を `testing/sqliteShareD1.ts` に移して共用する。索引（手順書 §4.5.3 と同じもの）は表ごとに持ち、`createSqliteShareD1(tables)` に渡された表の分だけ作る。手順書に定義がある表は今までどおり手順書から読む。`shareQuota.test.ts` は返り値の `db` に `share-quota.sql` などを流し、確かめる内容を変えない。

**Interfaces（Produces）:** `ShareStore.listLinksByOwner(ownerUserId: string): Promise<ShareLinkRecord[]>`（作成の古い順、同じ時刻は挿入順）。`listLinksByMap` は消す。

- [x] 保存先のテストを書く（メモリ実装と `node:sqlite` の両方で同じ内容）: 複数のマップのリンクを作成順で返す。同じ時刻のリンクは挿入順で返す（複数のマップへ交互に入れ、先に入れる側のマップ id を大きくする。例: m2 の z → m1 の b → m2 の a で、期待値は z, b, a。`rowid` の書き忘れと、`id` での並べ替えの両方を検出できる）。失効済みを含む。ほかの所有者のリンクを含めない。リンクが無ければ空の配列を返す。
- [x] `listMaps` のテストを書く（`node:sqlite` の上の D1 用の保存先で、D1 の呼び出しを数える）: 3 マップ（リンク 2 件で 1 件は失効済み・リンクなし・リンク 1 件）で、マップの順・各マップのリンクの順・全項目が正しく、リンクが別のマップに混ざらない。D1 の呼び出しは計 2 回で、マップが 0 件なら 1 回。リンクの取得が失敗したら `storage-error`。マップの一覧に無いマップのリンクは無視する（1 回目の取得の後、2 回目の前に、同じ所有者のマップとリンクを直接入れる。結果は成功し、元のマップだけが返る）。
- [x] 実装し、`listLinksByMap` を消して既存のテストを合わせる（確かめている内容は弱めない）。
- [x] `client` で共有のテスト・型検査・変更ファイルの eslint が通る。

## Task 2: 計測と文書（メインセッション）

- [x] Task 0 と同じ手順で変更後を測り、応答の一致を確かめ、採否を決める。結果はどちらの場合もカードと設計書に記録する。
- [x] 不採用なら Task 1 で変えたファイルだけを元に戻し、設計書とカードへの結果の記録だけを残す。
- [x] 採用なら `ROADMAP.md` の「現在地」と `docs/roadmap-history.md` を更新する（`docs/architecture/` に一覧の取得方法の記述は無いので変えない）。
- [x] `client` で `npm run verify` と同じ検査が通る。
