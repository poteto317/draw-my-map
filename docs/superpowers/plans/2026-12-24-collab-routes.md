# 共同編集のルートの共通手順をまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 共同編集の 9 本のルートの前段を高階関数にまとめ、`sessionFromAuth` を 1 か所にする。

**設計:** `docs/superpowers/specs/2026-12-24-collab-routes.md`

## Global Constraints

- 応答と処理の順を変えない。`handleCollabApi.ts`・`checkMutationRequest.ts`・`shareRoutes.ts` は変えない。既存のテストは変えずに通す（追加だけ）。
- 関数の名前と引数は設計書の表のとおり。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。
- コミットはメインセッションが行う。

## Task 1: `collabRoutes` とルートの置き換え

**Files:**

- Create: `client/src/server/collab/collabRoutes.ts`、`client/src/server/collab/__tests__/collabRoutes.test.ts`
- Modify: `client/src/app/api/collab/` の 9 本の `route.ts`、`client/src/app/api/collab/__tests__/routes.test.ts`（追加だけ）

- [x] 設計書の「テスト」の `collabRoutes` の項目を書き、モジュールが無いことで失敗するのを確かめる。
- [x] `routes.test.ts` に、`end-with-update` は JSON を 415 で拒否し、ほかの変更の 5 本は `application/octet-stream` を 415 で拒否するテストを足す（変更前から通る）。
- [x] 関数を作り、9 本のルートを置き換える。
- [x] 1 つずつ壊し、失敗するテストを確かめて戻す: 検査を外す、検査の前に依存を作る、検査前のリクエストを渡す、`binary` を無視する、`end-with-update` で `binary` を渡さない、`end`・`leave`・`ticket` に `binary` を渡す、依存の生成の前にパラメータを解決する、サービス用の秘密を確かめない、`serviceSecret` を渡さない、サービス間の呼び出しに送信元の検査を付ける。

## Task 2: `sessionFromAuth` を 1 か所にする

**Files:**

- Create: `client/src/server/common/sessionFromAuth.ts`、`client/src/server/common/__tests__/sessionFromAuth.test.ts`
- Modify: `client/src/server/collab/createCollabApiDeps.ts`、`client/src/server/share/createShareApiDeps.ts`
- Test: `client/src/server/collab/__tests__/`・`client/src/server/share/__tests__/` の依存の生成のテスト（追加だけ。無ければ新しく作る）

- [x] ログイン中は ID を持つセッションになり、未ログイン（`auth()` が `null`）と ID の無い利用者では未ログインの結果になるテストを書き、モジュールが無いことで失敗するのを確かめる。
  `auth` はオーバーロードされた型で `jest.mocked(auth).mockResolvedValue(null)` が型の検査に落ちるので、`const mockAuth = jest.fn()` を `jest.mock("@/auth", () => ({ auth: () => mockAuth() }))` で差し込む。
- [x] 依存の生成のテストを足す。共同編集は `deps.getSession` が `sessionFromAuth` と同一。共有はメールアドレスの保存のラッパーが新しい関数を返すので同一にはならない。`sessionFromAuth` を未ログイン（`null`）を返すモックにし、`deps.getSession()` が `null` で、モックが 1 回呼ばれることを確かめる（`null` なら保存は走らず、外部への通信も起きない）。
- [x] 移して、2 か所の定義を消す。`wrapShareProvidersWithEmailUpsert` は外さない。共同編集の `getSession` と、共有でラッパーに渡す `getSession` を別の関数に差し替えると、それぞれのテストが失敗することを確かめて戻す。

- [x] `npm run typecheck` を通す。

## Task 3: 文書と全体の検証

- [x] 設計書の「文書」のとおりに更新する。`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
