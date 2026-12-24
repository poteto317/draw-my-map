# #181 共同編集の受信ごとに MapEditor 全体を再レンダーしない — 実装計画

> 実装はサブエージェント駆動で行う（`AGENTS.md`）。

**Goal:** 他者の選択・表示位置の変化で `PresenceLayer` だけを、内容の変わらない受信では何も再レンダーしない。

設計: [2026-12-24-collab-presence-store.md](../specs/2026-12-24-collab-presence-store.md)

## Global Constraints

- 設計書の「保つ振る舞い」を変えない。
- テストを先に書き、失敗を確かめてから実装する。
- 既存のテストは新しい受け渡しに合わせて直してよいが、確かめる内容を弱めない。
- コミットしない（計測後にメインセッションが行う）。

## Task 1: ストアと受け渡し

**Files:**
- Create: `client/src/hooks/collabPresenceStore.ts`、`client/src/hooks/__tests__/collabPresenceStore.test.tsx`
- Create（レビュー後）: `client/src/hooks/createExternalStore.ts`（`viewportFrameStore.ts` も使うように変更）
- Modify: `client/src/hooks/useMapEditorCollab.ts`、`client/src/components/map/PresenceLayer.tsx`、`client/src/components/map/MapEditor.tsx`、`client/src/domain/collab/`（参加者一覧と presence の比較を純粋な関数として置く）
- Test: `domain/collab/__tests__/collabRemotePresence.test.ts` と参加者側のテスト、`useMapEditorCollab.awareness.test.tsx`・`useMapEditorCollab.connection.test.tsx`、`PresenceLayer.test.tsx`、`MapEditorCollab.test.tsx`、hook をモックする `MapEditorCollabLock`・`MapEditorCollabPaletteMutating`・`MapEditorCollabPublishConfirm`・`MapEditorCollabYjsPush`、`hooks/testing/useMapEditorCollabSetup.ts`

**Interfaces（Produces）:**

```ts
export type CollabPresenceStore = {
  getSnapshot: () => PresenceMaps;
  subscribe: (listener: () => void) => () => void;
  publish: (maps: PresenceMaps) => void;
  clear: () => void;
};
export function createCollabPresenceStore(): CollabPresenceStore;
export function useCollabPresence(store: CollabPresenceStore): PresenceMaps;
```

`UseMapEditorCollabResult` と `PresenceLayerProps` は `remoteSelections`・`remoteViewports` の代わりに `presenceStore: CollabPresenceStore` を持つ。比較は `isSamePresenceMaps(a, b)`（`collabRemotePresence.ts`）と `isSameCollabParticipants(a, b)`（`collabAwarenessParticipants.ts`）。

- [x] 設計書の「テスト」の項目を書き、失敗を確かめる。次の点を守る。
  - hook の再レンダーの回数は、描画のたびに数える部品で確かめる。`mockReadParticipants`・`mockReadPresenceMaps` は本物と同じく呼ぶたびに新しい配列・Map を返す（固定の参照だと、比較が無い実装でも通る）。
  - sync の場面は、`classifyCollabMessage` が `"sync"` と判定するバイト列を流す。
  - `MapEditor` のテストは、hook のモックがテスト側のストアを返し、描画の後に `publish` して `PresenceLayer` の表示が変わることを確かめる。
  - 実装の後に、参加者の比較と presence の比較を片方ずつ外し、それぞれテストが失敗することを確かめる（確かめたら戻す）。
- [x] `useSyncExternalStore` のサーバー用のスナップショットは、呼ぶたびに作らず、モジュールの定数の空の値を返す。
- [x] 比較関数・ストア・hook・`PresenceLayer`・`MapEditor` の順に実装する。
- [x] `client` で関係するテスト・型検査・変更ファイルの eslint・`npm run test:layers` が通る。

## Task 2: 計測と文書（メインセッション）

- [x] 設計書の条件で変更前後を測り、採否を決める。結果はどちらの場合も、対象のコミットと Chrome の版を添えて設計書とカードに記録する。
- [x] 不採用なら Task 1 の変更だけを元に戻す。
- [x] 採用なら `docs/architecture/collaboration.md` に presence の受け渡しを書き、`ROADMAP.md` の「現在地」と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` と同じ検査が通る。
