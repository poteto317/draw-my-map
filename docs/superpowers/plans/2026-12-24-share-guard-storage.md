# #185 共有サービスのストア例外の変換の共通化 — 実装計画

**Goal:** ストア例外の `storage-error` への変換を1つにまとめ、所有者の確認にも適用する。

設計書: `docs/superpowers/specs/2026-12-24-share-guard-storage.md`

## Global Constraints

- 作業は `client/` 内。テストを先に書き、失敗を確かめてから実装する。既存のテストは変更しない。
- 応答の形、理由の文字列、処理の順序、補償は変えない。包む範囲をメソッド全体へ広げない。
- 確認の失敗を許可にも「所有者でない」にも読み替えない（L-050）。例外の生のメッセージを応答に出さない（L-017）。途中の失敗の後に後続の書き込みを行わない。再発行の補償は失わない（L-053）。
- コミットは実装者が行わず、メインセッションが責務ごとに行う。

## Task 1: `guardStorage` を1つにまとめる

**Files**
- 追加: `client/src/server/share/guardStorage.ts`、`client/src/server/share/__tests__/guardStorage.test.ts`
- 変更: `client/src/server/share/shareCommentService.ts`、`client/src/server/share/shareNotificationService.ts`

**Interfaces（後続が使う）**

```ts
export const STORAGE_ERROR = { ok: false, reason: "storage-error" } as const;
export async function guardStorage<T>(run: () => Promise<ShareResult<T>>): Promise<ShareResult<T>>;
```

- [x] `guardStorage.test.ts` を書く: 成功の結果と失敗の結果（`not-found`）をそのまま返す。`run` が reject した場合と同期で throw した場合に `{ ok: false, reason: "storage-error" }` と等しい値を返す（元のメッセージを含まない）。
- [x] `npx jest src/server/share/__tests__/guardStorage.test.ts` が、モジュールが無いために失敗することを確かめる。
- [x] `guardStorage.ts` を作り、2つのサービスの `guardStorage` と `STORAGE_ERROR` の定義を消して import に替える。
- [x] `npx jest src/server/share` と `npx tsc --noEmit`、変更ファイルの `npx eslint` が通る。

## Task 2: 所有者の確認と `shareService` に適用する

**Files**
- 変更: `client/src/server/share/shareService.ts`
- 追加: `client/src/server/share/__tests__/shareService.ownerCheck.test.ts`

**Interfaces**: Task 1 の `guardStorage`・`STORAGE_ERROR` を使う。`requireOwnedMap(store, session, mapId): Promise<ShareResult<SharedMapRecord>>` のシグネチャは変えない。

- [x] テストを書く。`createMemoryShareStore` に実際の共有とリンクを作り、`getMap` だけを例外（`new Error("d1-secret-detail")`）にした場合を `publish`・`createLink`・`revokeLink`・`reissueLink`・`deleteShare` で、`getLink` だけを例外にした場合を `revokeLink`・`reissueLink` で、`handleShareApi` のハンドラ経由で確かめる（計7件）。
  - 502 と `{ ok: false, reason: "storage-error" }` に完全一致する。
  - `commitShare`・`putDocument`・`revokeLink`・`revokeAllLinksByMap`・`setCurrentRevision`・`deleteLink`・`deleteDocument`・`deleteMap` が呼ばれない。
  - 共同編集の切断も行わない。`collab: { store: createMemoryCollabStore(), room: createMemoryCollabRoomClient({ ticketSecret }) }` を渡し、有効なセッションを1件入れ、`revokeLink`・`reissueLink` の対象は `edit` のリンクにする（準備は `handleShareApi.test.ts` の `sharedRooms()` を参考に、新しいテストファイルに用意する）。`room.revokeLink`・`room.destroyIfUnchanged` と collab ストアの `blockStarts` が呼ばれないことを確かめる。
- [x] 7件が、例外がハンドラの外へ出るために失敗することを確かめる。
- [x] `requireOwnedMap` と `requireOwnedLink` で、`requireOwner` の判定の後のストアの読み取りと所有者の照合を `guardStorage` で包む。
- [x] 7件が通る。
- [x] `listMaps`・`createShare`・`publish`・`createLink`・`revokeLink`・`deleteShare` の try/catch を、範囲を変えずに `return guardStorage(async () => { ... })` にする。`reissueLink` は `commitShare` の部分だけを `guardStorage` で包み、失敗ならその結果を返す。切断失敗の補償の try/catch は残し、返す値は `STORAGE_ERROR` にする。
- [x] `npx jest src/server/share src/server/collab`、`npx tsc --noEmit`、変更ファイルの `npx eslint` が通る。

## Task 3: 文書と全体の検証

- [x] `docs/architecture/sharing.md` の「共有 API」の項目に、`guardStorage` の役割と、所有者の確認の失敗も 502 の `storage-error` になることを書く。
- [x] `ROADMAP.md` の「現在地」の直近の完了内容を #185 に替え、#183 の記載を `docs/roadmap-history.md` の「改善と検証の記録」の先頭へ移す（履歴に既にあれば重複させない）。「最終更新」の日付、進行中の Phase、次の未完了項目を確かめる（変更がなければそのまま）。
- [x] `client` で `npm run verify` を実行し、成功を確かめる。
