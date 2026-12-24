# コメント・通知・通知設定の HTTP ハンドラの共通手順をまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 3 つの API の本文の読み取りと、通知系の前段の手順を `shareScopeHttp.ts` の 1 か所にまとめる。

**設計:** `docs/superpowers/specs/2026-12-24-share-scope-http-unification.md`

## Global Constraints

- 応答と確認の順序を変えない。既存のテストは変更しない（追加だけ）。
- コメントは日本語で、理由が分かりにくい点だけ書く。今あるコメントのうち、共通の手順の説明は移した先に 1 つだけ残す。
- コミットはメインセッションが行う。

## Task 1: 共通手順の移動

**Files:**

- Modify: `client/src/server/share/shareScopeHttp.ts`、`handleShareCommentsApi.ts`、`handleShareNotificationsApi.ts`、`handleShareNotificationPrefsApi.ts`（すべて `client/src/server/share/`）
- Test: `client/src/server/share/__tests__/` の `handleShareCommentsApi.test.ts`・`handleShareNotificationsApi.test.ts`・`handleShareNotificationPrefsApi.test.ts`（追加だけ）

**Interfaces（`shareScopeHttp.ts` から export）:**

```ts
type BodyResult<T> = { ok: true; value: T } | { ok: false; response: Response };
readScopeJson(request: Request): Promise<BodyResult<unknown>>
readScopeJsonRecord(request: Request, allowedKeys: ReadonlySet<string>): Promise<BodyResult<Record<string, unknown>>>
handleNotificationScopeRequest<T>(
  request: Request, scope: ShareCommentsScope, deps: ShareApiDeps, options: { requireActor: boolean },
  run: (notificationService: ShareNotificationService, access: CommentAccess) => Promise<ShareResult<T> | Response>,
): Promise<Response>
RATE_LIMITED, INVALID_REQUEST, UNAUTHENTICATED
```

- [x] 設計書の「テスト」のうち足りないものを足し、変更の前のコードで通ることを確かめる。
- [x] 共通手順を移し、3 つのハンドラから写しを消す。`isJsonContentType` は外で使わなくなれば export をやめる。
- [x] 次の変更を 1 つずつ入れ、挙げた API のテストが失敗することを確かめて戻す。
  - `readScopeJson` の Content-Type の確認を外す、本文の読み取りの後へ移す: 3 つの API
  - `readScopeJsonRecord` の許すキーの確認を外す: コメントと通知の既読
  - `withScopeHeaders` を何も付けない関数にする: 3 つの API
  - 読み取り枠を権限の解決の後へ移す: `handleNotificationScopeRequest` では通知と通知設定、`handleCommentRequest` ではコメント
  - 本文の読み取りを権限の解決の前へ移す: 3 つのハンドラをそれぞれ
  - `handleNotificationScopeRequest` の `requireActor` を常に true にする: 通知（参加者の一覧）
  - `requireActor` を常に false にし、各操作の `actor === null` の確認も外す: 通知と通知設定（片方だけでは、もう片方が 401 を返すので失敗しない）
- [x] 対象のテスト、`npm run typecheck`、変更したファイルの eslint、`npm run test:layers` を通す。

## Task 2: 文書と全体の検証

- [x] `docs/architecture/comments.md` と `docs/specifications/api.md` を設計書の「文書」のとおりに更新する。あわせて、#184 で書いたイラスト API の運用の節の参照先の誤り（2.2 節 → 2.3 節）を、コミットを分けて直す。
- [x] `ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
