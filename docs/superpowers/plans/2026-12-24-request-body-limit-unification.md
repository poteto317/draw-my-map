# 上限付きの本文の読み取りを 1 か所にまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 上限付きのストリームの読み取りを `server/common/requestBody.ts` の 1 か所だけにし、イラスト API にも上限を付ける。

**設計:** `docs/superpowers/specs/2026-12-24-request-body-limit-unification.md`

## Global Constraints

- STT と AI 支援の応答と確認の順序を変えない。両方の既存のテストは変更しない。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。
- コミットはメインセッションが行う。

## Task 1: 共通関数への統一とイラスト API の上限

**Files:**

- Modify: `client/src/server/stt/sttRequestBody.ts`、`client/src/server/stt/handleSttRequest.ts`、`client/src/server/aiAssist/handleAiAssistRequest.ts`、`client/src/server/illustration/handleIllustrationRequest.ts`、`client/src/services/illustration/illustrationClient.ts`
- Test: `client/src/server/illustration/__tests__/handleIllustrationRequest.test.ts`、`client/src/server/common/__tests__/requestBody.test.ts`、`client/src/server/stt/__tests__/handleSttRequest.test.ts`（追加だけ）、`client/src/services/illustration/__tests__/illustrationClient.test.ts`

**Interfaces:**

- `ILLUSTRATION_MAX_BODY_BYTES = 16 * 1024`（`handleIllustrationRequest.ts` から export）
- `readSttBodyWithinLimit` と AI 支援の中の `readBodyWithinLimit` は消し、`@/server/common/requestBody` の `readBytesWithinLimit`・`readBodyWithinLimit` を使う。

- [x] 設計書の「テスト」を先に書く。イラスト API の 413 を期待するテストと `illustrationClient` の 413 が、「413 が返らない」「種類が違う」という理由で失敗することを確かめる（上限の値はテストに `16 * 1024` と直接書く）。送信元の 403、ちょうど 16 KiB、途中の失敗と空の本文の 400、正本と STT の追加分は今の動作の固定なので、最初から通ってよい。分割転送のテストは `handleAiAssistRequest.test.ts` の `chunkedPost` と同じく、読んだ個数と打ち切りを記録する。
- [x] 実装する。
- [x] `git grep -n "getReader()" client/src/server` で、残るのが `requestBody.ts` と `checkMutationRequest.ts` だけであることを確かめる。
- [x] 次の変更を 1 つずつ入れ、テストが失敗することを確かめて戻す。
  - イラスト API の上限: Content-Length だけで判定する、判定を外す、全部読んでから大きさを判定する。
  - イラスト API の順序: 本文の読み取りを送信元の確認の前へ移す、設定の確認を本文の読み取りの前へ移す。
  - STT の順序: 先頭の Content-Length の確認を消す、本文の読み取りをレート制限の前・設定の確認の前へそれぞれ移す。
- [x] 対象のテスト、`npm run typecheck`、変更したファイルの eslint、`npm run test:layers` を通す。

## Task 2: 文書と全体の検証

- [x] `docs/specifications/api.md` を設計書の「文書」のとおりに更新する。
- [x] `ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
