# 共同編集の配信で送信元を除く 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 自分の編集とパンが自分に送り返されないようにし、配信を 1 通あたり N 件から N−1 件に減らす。

**設計:** `docs/superpowers/specs/2026-12-24-collab-worker-sender-exclusion.md`

## Global Constraints

- 設計書の採用の条件を満たすまで実装をコミットしない。満たさなければコードとテストの変更を取り下げ、計測の結果を書いた設計書だけをコミットする。
- 送信元以外の全員への配信、保存、制限、持ち主の確認の振る舞いを変えない。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。

## Task 1: 送信元を origin として渡す

**Files:**

- Modify: `collab-worker/src/yjsProtocol.ts`、`collab-worker/src/CollabRoom.ts`
- Test: `collab-worker/tests/CollabRoom.test.ts`、`collab-worker/tests/yjsProtocol.test.ts`

**Interfaces:**

- `handleSyncMessage(doc: Y.Doc, data: Uint8Array, origin: unknown = null): Uint8Array | null`
- `handleAwarenessMessage(awareness, data: Uint8Array, origin: unknown = null): void`
- `hasPendingUpdate(doc: Y.Doc): boolean`（`yjsProtocol.ts`。`doc.store.pendingStructs`・`pendingDs` のどちらかがあれば true）

- [x] 設計書の「テスト」を先に書き、失敗を確かめる。既存の「送信元にも届く」という期待（`CollabRoom.test.ts` の 395〜428 行付近）は「届かない」に改める。
- [x] 送り返しに頼っている次の既存テスト（`CollabRoom.test.ts`）を、確かめる内容を弱めずに直す。攻撃側の接続だけで観測すると、持ち主の確認が壊れても通るので避ける。直した後に、持ち主の確認を外して拒否した項目も適用する変更を入れ、下の 3 件が失敗することを確かめて戻す。
  - 1048 行付近「拒否の後も他の接続は続き…」: 3 つ目の接続を開き、そこに届くことを確かめる。
  - 1760 行付近「別の userId の接続は、名乗られた clientID を…」: 持ち主（`sender`）への awareness の送信が 0 件であることを確かめる。
  - 1806 行付近「持ち主が接続中の他人の clientID の null は…」: 送信者でも持ち主でもない 3 つ目の接続の状態で確かめる。
  - 1960 行付近「持ち主が新しい接続へ移った後に…」: 新しい接続（`alice2`）への awareness の送信が 0 件であることを確かめる。
- [x] 依存待ちのテストは、構造だけ（B の `Y.Array` の要素の後ろに A が push。`pendingDs` は null）と、削除だけ（B のキーを A が delete。`pendingStructs` は null）に分け、その前提も expect で固定する。キーの上書きは両方が残るので使わない。
- [x] 2 つの関数に origin を足し、`CollabRoom` から渡す。文書は、適用の前に `hasPendingUpdate` が true なら `null` を渡す。
- [x] `hasPendingUpdate` の条件を外す・`pendingStructs` だけ・`pendingDs` だけにする変更をそれぞれ入れ、テストが失敗することを確かめて戻す。
- [x] `collab-worker` で `npm test` と `npm run typecheck` を実行する。

## Task 2: 計測・文書・検証

- [x] 設計書の条件で変更前後を計測し、採否を決めて、設計書とカードに記録する。
- [x] 採用なら、`docs/architecture/collaboration.md` に送信元を除くことと依存待ちの例外を書き、`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify`、`collab-worker` で `npm test` と `npm run typecheck` を実行する。
