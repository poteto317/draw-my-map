# ファイルのダウンロードの処理を 1 つにまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 5 つのファイルにあるダウンロードの処理を `downloadBlob` 1 つにする。

**設計:** `docs/superpowers/specs/2026-12-24-download-blob.md`

## Global Constraints

- ダウンロードされるファイルの中身・MIME・名前を変えない。
- 既存のテストで変えてよいのは、`mapImageDownload` のモックの参照先と名前だけ。検査の内容は変えない。例外は、設計書の「テスト」にある `pageMapLibrarySwitch.test.tsx` の 1 件だけ。ほかに変えないと通らないテストがあれば、直す前に報告する。
- TDD。コメントは日本語。コミットはメインセッションが行う。

## Task 1: `downloadBlob` と置き換え

**Files:**

- Move: `client/src/services/imageExport/mapImageDownload.ts` → `client/src/services/download/downloadBlob.ts`（テストも `services/download/__tests__/` へ）
- Modify: `client/src/hooks/useMapPngExport.ts`・`useMapSvgExport.ts`・`useMapHtmlExport.ts`、`client/src/services/exchange/exchangeTextDownload.ts`、`client/src/services/outlineExport/outlineTextDownload.ts`、`client/src/services/persistence/mapJsonDownload.ts`・`libraryBackupFile.ts`、4 つの関数のテスト、`mapImageDownload` をモックしているテストと補助（`grep -rn mapImageDownload client/src` で全件）

- [x] 設計書の「テスト」のとおり、4 つの関数に足りない検査を足し、変更前の実装で通ることを確かめる。
- [x] テストを移して新しい名前に変え、順序の検査を足し、モジュールが無いことで失敗するのを確かめる。
- [x] 関数を移して改名し、4 つの関数と 3 つのフックを置き換える。
- [x] `client/src` で `createObjectURL` を検索し、テスト以外に残るのが `downloadBlob`・`printMapSvg`・`loadMapSvgImage` だけであることを確かめる。`mapImageDownload`・`downloadMapImage` の残りが、`client`（`README.md` を含む）と `docs/`（過去の設計書・計画・履歴を除く）に無いことも確かめる。
- [x] 1 つずつ壊し、失敗するテストを確かめて戻す: `finally` をやめて例外のときに解放しない、解放しない、クリックの前に解放する、ファイル名を付けない、4 つの関数それぞれで中身を変える・MIME を変える（交換形式は 3 形式とも）・ファイル名を変える。検出するテストが無いものは足す。

## Task 2: 文書と全体の検証

- [x] 設計書の「文書」のとおりに更新する。`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
