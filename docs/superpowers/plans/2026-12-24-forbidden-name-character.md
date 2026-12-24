# 名前に使えない文字の判定を 1 つにまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 3 つのモデルにある使えない文字の判定を、`hasForbiddenNameCharacter` 1 つにする。

**設計:** `docs/superpowers/specs/2026-12-24-forbidden-name-character.md`

## Global Constraints

- 名前の検証の結果（受け付ける文字・失敗の理由・検査の順）を変えない。既存のテストは変えずに通す（追加だけ）。
- `domain/shared` から `domain/nodes`・`domain/mapLibrary` を import しない。
- TDD。コメントは日本語。テストの文字は `\u` の表記で書く（見えない文字をそのまま書かない）。
- コミットはメインセッションが行う。

## Task 1: 判定の共通化

**Files:**

- Create: `client/src/domain/shared/forbiddenNameCharacter.ts`、`client/src/domain/shared/__tests__/forbiddenNameCharacter.test.ts`
- Modify: `client/src/domain/nodes/nodeTag.ts`、`client/src/domain/nodes/nodeSource.ts`、`client/src/domain/mapLibrary/mapLibraryMetaModel.ts`、`client/src/domain/nodes/nodeNoteMarkdownUrl.ts`（コメントの参照先だけ）

- [x] 設計書の「テスト」の `hasForbiddenNameCharacter` の項目を書き、モジュールが無いことで失敗するのを確かめる。
- [x] 関数を作り、3 つのモデルを置き換えて写しを消す。新しい関数のコメントに、設計書のとおり、空白を先にまとめる前提・`nodeTag.ts` から移す理由の説明（知見の番号を含む）・許す文字を変えるときは `nodeTagKey` と `mapFolderNameKey` も見直すことを書く。
- [x] 1 つずつ壊し、失敗するテストを確かめて戻す: 制御文字の判定の式にある 5 つの境界値（`0x08`・`0x0e`・`0x1f`・`0x7f`・`0x9f`）を 1 つずつずらす、`U+0000` を外す、許可する 3 文字を 1 つずつ外す、`U+FFF9`〜`U+FFFB` を外す、コードポイントではなくコード単位で見る、先頭の文字だけを見る、4 か所の呼び出し（タグ・タイトル・ページ・フォルダー名）を 1 つずつ外す。

## Task 2: 文書と全体の検証

- [x] 設計書の「文書」のとおりに更新する。`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
