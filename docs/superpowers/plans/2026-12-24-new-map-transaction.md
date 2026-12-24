# 新しいマップの保存手順を 1 つの関数にまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 新しいマップを作る 3 つの操作の、保存と後始末の写しを `writeNewMap` にまとめる。

**設計:** `docs/superpowers/specs/2026-12-24-new-map-transaction.md`

## Global Constraints

- `UseMapLibraryResult` の型・操作の結果・通知の文言を変えない。既存のテストは変えずに通す。
- `writeNewMap` の型は設計書のとおり。services から hooks を import しない。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。知見の番号が付いた今のコメントは、処理と一緒に残す。
- コミットはメインセッションが行う。

## Task 1: `writeNewMap`

**Files:**

- Create: `client/src/services/persistence/newMapTransaction.ts`、`client/src/services/persistence/__tests__/newMapTransaction.test.ts`

- [x] 設計書の「テスト」の `writeNewMap` の項目を書き、関数が無いことで失敗するのを確かめる。
- [x] 関数を作る。
- [x] 1 つずつ壊し、挙げたテストが失敗することを確かめて戻す: 索引の失敗で本体を消さない（索引の失敗・本体あり）、本体の失敗でも索引を書く（本体の失敗）、`bodyJson` が null でも空の本体を書く（本体なしの成功）、本体なしの索引の失敗でも本体を消す（`createRecordingStorage` の `operations` に `removeItem` が無いことで見る）、表示ブックマークを避けない（使用済みの ID・ブックマーク）。

## Task 2: `useMapLibrary` の 3 つの操作を置き換える

**Files:**

- Modify: `client/src/hooks/useMapLibrary.ts`
- Test: `client/src/hooks/__tests__/useMapLibrary*.test.tsx`（追加だけ）

- [x] 設計書の「テスト」の `useMapLibrary` の項目を足し、変更前の実装で通ることを確かめる（振る舞いを固定するテストなので、RED は下の壊し方で確かめる）。
- [x] 3 つの操作を `writeNewMap` と、確定までの内部の関数に置き換える。
- [x] 1 つずつ壊し、失敗するテストがあることを確かめて戻す: `saveCurrentAsNewMap` で flush する、`createMapFromTemplate` で flush しない、`createMap`・`createMapFromTemplate` のそれぞれで flush の `conflict` でも中止する、`failed` でも続ける、索引の書き込みに失敗してもセッションを確定する、`createMap`・`createMapFromTemplate` のそれぞれで flush の前の索引を使う、同じくそれぞれで名前の検証を flush の後にする。検出するテストが無いものは足す。

## Task 3: 文書と全体の検証

- [x] 設計書の「文書」のとおりに更新する。`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
