# コメントの 5 つの操作の配線を 1 つのフックにまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 2 つの画面にある 5 つの操作の配線と新規投稿の後始末を、`useShareCommentWrites` にまとめる。

**設計:** `docs/superpowers/specs/2026-12-24-share-comment-writes.md`

## Global Constraints

- 画面の表示と動作を変えない。既存のテストは変えずに通す（`wrapShareWriteOnSuccess.test.ts` は移動と import の変更だけ）。
- hooks から components を import しない。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。知見の番号が付いた今のコメントは残す。
- コミットはメインセッションが行う。

## Task 1: `wrapShareWriteOnSuccess` の移動とフック

**Files:**

- Move: `client/src/components/share/wrapShareWriteOnSuccess.ts` → `client/src/domain/share/`（テストも `domain/share/__tests__/` へ）
- Create: `client/src/hooks/useShareCommentWrites.ts`、`client/src/hooks/__tests__/useShareCommentWrites.test.ts`
- Modify: `client/src/domain/share/shareComment.ts`、`client/src/hooks/useShareCommentsController.ts`（型だけ）、`client/src/components/share/ShareCommentsPanel.tsx`、`client/src/components/layout/MapCommentsDialog.tsx`、`client/src/components/share/useNodeKeyedDrafts.ts`（コメントだけ）
- Test: `client/src/components/share/__tests__/ShareCommentsPanel.test.tsx`・`client/src/components/layout/__tests__/MapCommentsDialog.test.tsx`（追加だけ。長くなるなら別のファイルにする）

- [x] 設計書のとおり、ダイアログとパネルに、5 つの操作ごとの成功・失敗のテストを足し、変更前の実装で通ることを確かめる。
- [x] 設計書の「テスト」のフックの項目を書き、モジュールが無いことで失敗するのを確かめる。
- [x] `wrapShareWriteOnSuccess` を移し、フックを作る。`react-hooks/exhaustive-deps` の警告は `npm run lint` を落とさないので、`comments.createThread` などは分割代入で取り出してから使い、eslint の警告が 0 件であることを確かめる。2 つの画面でも `const { draftFor, setDraft } = useNodeKeyedDrafts()` と受け、`clearThreadDraft` は `useCallback((nodeId: number) => setDraft(nodeId, ""), [setDraft])` にする（戻り値のオブジェクトは毎回新しいので、それを依存にすると警告は出ないが関数が毎回変わる）。
- [x] 2 つの画面を置き換え、写しを消す。設計書の「文書」にある 2 つのコメントも直す。
- [x] 1 つずつ壊し、失敗するテストを確かめて戻す: 5 つの操作の 1 つずつで `onWritten` を呼ばない、失敗でも呼ぶ、`onWritten` と `clearThreadDraft` の順を逆にする、`comments` 全体を依存にする、依存から `onWritten`・`clearThreadDraft` を 1 つずつ外す、例外を捕まえる、2 つの操作を取り違える（解決と再開）、`clearThreadDraft` を呼ばない・失敗でも呼ぶ、毎回新しい関数を返す、ダイアログとパネルのそれぞれで、5 つの受け渡しを 1 つずつ包む前の `comments.*` に差し替える・`onWritten` の中身（通知・メンション候補）を 1 つずつ外す・`clearThreadDraft` を空にする。検出するテストが無いものは足す。

## Task 2: 文書と全体の検証

- [x] 設計書の「文書」のとおりに更新する。`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
