# viewport frame の外部ストア化と awareness の間引き 実装プラン

> **For agentic workers:** このリポジトリでは AGENTS.md に従い、`superpowers:subagent-driven-development` でタスクごとにサブエージェントを起動して進める。チェックボックス（`- [ ]`）で進捗を追う。

**Goal:** viewport frame を `MapEditor` の state に上げず、外部ストア（`useSyncExternalStore`）で必要な子へ直接渡して、パン中に `MapEditor` を再レンダーしない。共同編集中の awareness の送信を `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` で間引き、Worker の上限（20 通/秒）以下にしつつ、最後の値を（接続が `active` のまま、かつ Worker の上限内なら）必ず送る。

**設計書:** `docs/superpowers/specs/2026-12-10-viewport-frame-store-design.md`（要件 1〜10。値と契約の正本）

**Tech Stack:** TypeScript、React（`useSyncExternalStore`）、Jest（jsdom）、`@testing-library/react`。

**適用する知見:** L-002、L-060、L-108、L-295、L-355、L-399、L-467、L-469、L-521、L-861、L-1332。

## Global Constraints

- TDD: 実装より先にテストを書き、RED を確かめる。
- jest の実行は `cd client && npx jest <file>`。各タスクの最後に `cd client && npx tsc --noEmit` を流し、エラーが無いことを確かめる。
- 一括のフォーマッタ（`prettier --write .`、`eslint --fix` の一括など）を使わない。触るファイルだけ手で整える。
- コミットはしない（メインセッションがまとめて行う）。
- コメントは日本語で書く。
- 実 API・実 Worker へデータを送らない（テストは偽の scheduler・偽のストア・モックで閉じる）。
- 新しい依存を足さない。`collab-worker` の値と `collabDocumentSession` の awareness の送信契約は変えない。
- `useViewportFrameNotification` と `MapStage` の契約（`onViewportFrameChange` の callback prop）は変えない。
- `useMapViewport` の state（パン中の `MapStage` の再レンダー）、ズーム（`viewportScale`）、共同編集中の `refreshAwarenessUi` による再レンダーは対象外。
- 定数どうしの関係をテストで固定し、数値を写さない（L-295・L-355）。
- 各段（Task 1〜2、Task 3〜4）の終わりで、`npx tsc --noEmit` と関連テストが通る状態にする。
- PR 本文に、間隔をカードの「100ms 程度」から 125ms（`COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS`）に変えた理由を書く（2 タブで上限を分け合うとき、100ms だと通常送信だけで 20 通/秒になり、初回送信と `flush` の余白が無い。125ms は余白を確保できる最小の整数ミリ秒の間隔）。メモとして残し、PR 作成のステップで忘れない。

## 段 1: ストア系

### Task 1: viewportFrameStore と購読フック

**Files**

- 新規: `client/src/components/map/viewportFrameStore.ts`
- 新規: `client/src/components/map/__tests__/viewportFrameStore.test.tsx`（フックの描画テストを含むため `.tsx`）

**Interfaces**

```ts
import type { ViewportFrame } from "@/components/map/useViewportFrameNotification";

export type ViewportFrameStore = {
  getSnapshot: () => ViewportFrame | null;
  subscribe: (listener: () => void) => () => void;
  publish: (frame: ViewportFrame) => void;
  // 保持する frame を null に戻す。すでに null なら通知しない。
  clear: () => void;
};

export function createViewportFrameStore(): ViewportFrameStore;
export function useViewportFrame(store: ViewportFrameStore): ViewportFrame | null;
export function useHasViewportFrame(store: ViewportFrameStore): boolean;
```

- `getSnapshot` は `publish` の間は同じ参照を返す。初期値は `null`。
- `publish` は frame をコピーせず保持する。`frame.viewport.offsetX`・`frame.viewport.offsetY`・`frame.viewport.scale`・`frame.screen.width`・`frame.screen.height`（`useViewportFrameNotification.ts` のキーと同じ 5 つ）がすべて等しければ、保持する参照もリスナーも変えない。
- `clear` は保持する frame を `null` に戻し、リスナーを呼ぶ。すでに `null` なら呼ばない（Task 5 でアウトライン表示のときに使う）。
- `subscribe` の解除関数は冪等。通知は開始時点のリスナーの写しに対して行い、リスナーの例外で残りの通知を止めない。
- `useViewportFrame` は `useSyncExternalStore(store.subscribe, store.getSnapshot, () => null)`。`useHasViewportFrame` は snapshot が非 `null` かの boolean を返す。

**書くテストのケース**

- 初期の `getSnapshot()` は `null`。
- `publish` のあと、`getSnapshot()` を 2 回呼んで `toBe` で同じ参照になる。
- 値が同じ `publish` は、リスナーを呼ばず、参照も変えない。値が違えば呼ぶ。
- `clear` で `getSnapshot()` が `null` に戻りリスナーが呼ばれる。すでに `null` の `clear` は呼ばない。`clear` の後に同じ値を `publish` すると通知される。
- 解除関数が冪等で、解除後は通知されない。
- 通知中の登録・解除が、その回の通知に影響しない。例外を投げるリスナーがあっても、残りのリスナーが呼ばれる。
- 描画回数を数えるコンポーネントで、`useViewportFrame` は `publish` のたびに再レンダーされる。`useHasViewportFrame` は最初の `publish` で 1 回だけ再レンダーされ、2 回目以降の `publish` では再レンダーされない。

**手順**

- [x] テストを書き、`cd client && npx jest src/components/map/__tests__/viewportFrameStore.test.tsx` で RED を確かめる。
- [x] `viewportFrameStore.ts` を実装する。ファイル先頭に `"use client";` を置く。
- [x] テストが通ることを確かめ、`cd client && npx tsc --noEmit` を流す。

**完了条件:** 上記のテストが通り、`tsc` にエラーが無い。

### Task 2: Minimap の接続コンポーネントと PresenceLayer

**Files**

- 新規: `client/src/components/map/ViewportFrameMinimap.tsx`
- 新規: `client/src/components/map/__tests__/ViewportFrameMinimap.test.tsx`
- 変更: `client/src/components/map/PresenceLayer.tsx`
- 変更: `client/src/components/map/__tests__/PresenceLayer.test.tsx`

**Interfaces**

```ts
// ViewportFrameMinimap.tsx
export type ViewportFrameMinimapProps = Omit<MinimapProps, "viewport" | "screenSize"> & {
  viewportFrameStore: ViewportFrameStore;
};
export function ViewportFrameMinimap(props: ViewportFrameMinimapProps): JSX.Element | null;

// PresenceLayer.tsx
export type PresenceLayerProps = {
  remoteSelections: ReadonlyMap<string, readonly number[]>;
  remoteViewports: ReadonlyMap<string, { x: number; y: number }>;
  participants: readonly CollabParticipant[];
  nodes: readonly Node[];
  viewportFrameStore: ViewportFrameStore; // 必須（L-060）。viewport prop は削除する
};
```

- `ViewportFrameMinimap` は `useViewportFrame` を呼び、`null` のときは `null` を返し、非 `null` のとき `Minimap` に `viewport`・`screenSize` を渡す。`Minimap` 自体の props と挙動は変えない。`MinimapProps` は既存の `Minimap` の props 型（なければ `ComponentProps<typeof Minimap>`）を使う。
- `PresenceLayer` は内部で `useViewportFrame` を呼び、`null` のときは `INITIAL_VIEWPORT` を使う。

**書くテストのケース**

- `ViewportFrameMinimap`: `null` のあいだは何も描画しない。`publish` の後に `Minimap` が描画される。さらに `publish` すると矩形（`minimap-viewport-rect`）のスタイルが更新される。
- `PresenceLayer`: ストアが `null` のとき、初期 viewport で枠の位置が決まる。`publish` で viewport が変わると、枠の位置が変わる。既存のテストは、`viewport` の代わりにストアを渡す形に直し、期待値は変えない。

**手順**

- [x] 新しいテストと、直した `PresenceLayer.test.tsx` で RED を確かめる（`cd client && npx jest src/components/map/__tests__/ViewportFrameMinimap.test.tsx src/components/map/__tests__/PresenceLayer.test.tsx`）。
- [x] `ViewportFrameMinimap.tsx` を作り、`PresenceLayer.tsx` を直す。
- [x] `PresenceLayer` を使う箇所（`MapEditor.tsx`）は Task 5 で直す。この段の終わりで `tsc` を通すため、`MapEditor.tsx` の `PresenceLayer` の呼び出しだけ、`viewportFrameStore` を渡す形にここで暫定で直す。そのために、`MapEditor.tsx` に `const [viewportFrameStore] = useState(() => createViewportFrameStore());` を足し、`handleViewportFrameChange` の中で、先に `setViewportFrame(frame)` を呼び、そのあとに `viewportFrameStore.publish(frame)` を呼ぶ（Task 5 で `setViewportFrame` ごと消す）。Task 5 で state を消すまでは、`MapEditor` に組み込んだ状態での「最後の値の保証」（awareness 側は従来の state 経由のまま）は Task 5 で成り立つ。この段で確かめるのは、ストアと各部品の単体の振る舞いだけ。`Minimap` は、この段では `MapEditor` が従来の state の `viewportFrame` を渡したまま変えない。
- [x] テストが通ることを確かめ、`cd client && npx tsc --noEmit` と `MapEditor.test.tsx` を流す。

**完了条件:** 上記のテストと既存の `MapEditor.test.tsx` が通り、`tsc` にエラーが無い。

## 段 2: 間引き系

### Task 3: 定数と awareness の間引き部品

**Files**

- 変更: `client/src/domain/collab/collabRoomPolicy.ts`（`COLLAB_AWARENESS_UPDATE_LIMIT` の隣に追加）
- 変更: `client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`（定数どうしの関係）
- 新規: `client/src/services/collab/collabAwarenessPublishThrottle.ts`
- 新規: `client/src/services/collab/__tests__/collabAwarenessPublishThrottle.test.ts`
- 再利用: `client/src/services/collab/collabUpdateSendBatcher.ts` の `CollabSendScheduler`・`defaultCollabSendScheduler`、`client/src/services/collab/testing/fakeCollabSendScheduler.ts`、`client/src/services/collab/testing/sendWindowCount.ts`

**Interfaces**

```ts
// collabRoomPolicy.ts
/** ローカルの awareness を送る最小の間隔（ユーザー単位 20 通/秒の上限を 2 タブで分け合うため 125ms） */
export const COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS = 125;

// collabAwarenessPublishThrottle.ts
export type CollabAwarenessPublishThrottle = {
  request: () => void;
  flush: () => void;
  dispose: () => void;
};
export type CreateCollabAwarenessPublishThrottleOptions = {
  publish: () => void;
  scheduler?: CollabSendScheduler;
  intervalMs?: number;
};
export function createCollabAwarenessPublishThrottle(
  options: CreateCollabAwarenessPublishThrottleOptions,
): CollabAwarenessPublishThrottle;
```

- `request()`: 前回の送信から `intervalMs` 以上（初期値 `-Infinity`。時計の巻き戻りも経過済み）ならその場で `publish()` を呼び、前回の送信を更新する。そうでなければ、トレーリングのタイマーを、無ければ 1 本だけ、前回の送信から `intervalMs` たつ時点に掛ける（掛かっていれば何もしない。L-399）。満了時にまだ間隔がたっていなければ残りで掛け直し、たっていれば `publish()` を呼ぶ。
- `flush()`: タイマーが掛かっていれば消して `publish()` を呼び、前回の送信を更新する。掛かっていなければ何もしない。
- `dispose()`: タイマーを消す。以後の `request`・`flush`、`dispose` 前に掛けたタイマーの満了では `publish` を呼ばない（L-108）。
- 既定の scheduler は `defaultCollabSendScheduler`（呼び出し時にグローバルを参照する）。`publish` が送る値は、呼び出し時に呼び出し側が読む（部品は値を持たない）。

**書くテストのケース**（偽の scheduler）

- 最初の `request()` はその場で `publish` を呼ぶ（リーディング）。
- 間隔内の `request()` は `publish` を呼ばず、タイマーは 1 本だけ（`pendingTimers()` が 1）。間隔がたつと 1 回だけ `publish` を呼ぶ（トレーリング）。
- 回数の上限: 16ms ごとに 3 秒間 `request()` を続け、`maxSendsInWindow(publishTimes, COLLAB_AWARENESS_UPDATE_LIMIT.windowMs)` が `Math.ceil(COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS)` 以下で、かつ `COLLAB_AWARENESS_UPDATE_LIMIT.limit` 以下。
- 最後の値: `publish` が読む変数を `request()` のたびに更新し、最後の `request()` の後に時計を進めると、最後の値で `publish` が呼ばれる。
- 満了時にまだ間隔がたっていなければ掛け直す（`fireNextTimerEarly`）。時計の巻き戻りは経過済みとして扱う。
- `flush()`: タイマーを消して即 `publish` を呼ぶ。掛かっていなければ何もしない。`flush` のあと、時計を進めても `publish` が増えない（同じ区間で追加の送信が無い）。`maxSendsInWindow` で上限内も確かめる。
- `dispose()`: タイマーを消し、以後の `request`・`flush` と、`dispose` 前に掛けたタイマーの満了で `publish` が呼ばれない。満了の再現には、`clearTimeout` を何もしない形にした scheduler を使う（`createFakeCollabSendScheduler` の `clearTimeout` はタイマーを実際に消すので、そのままでは満了を再現できない）。`createFakeCollabSendScheduler().scheduler` の `clearTimeout` だけを no-op に差し替えた scheduler を渡し、`dispose` 後に `advance` で満了させて `publish` が増えないことを確かめる。
- 既定の scheduler で作った部品が、Jest の fake timers の下で実際に間引く（配線漏れの検出。1 件）。
- `collabRoomPolicy.sync.test.ts`: `Math.ceil(COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS) * 2 + 2 * 2 <= COLLAB_AWARENESS_UPDATE_LIMIT.limit`。

**手順**

- [x] テスト（部品と定数の関係）を書き、`cd client && npx jest src/services/collab/__tests__/collabAwarenessPublishThrottle.test.ts src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts` で RED を確かめる。
- [x] 定数を足し、部品を `collabUpdateSendBatcher.ts` と同じ作りで実装する。
- [x] テストが通ることを確かめ、`cd client && npx tsc --noEmit` を流す。

**完了条件:** 上記のテストが通り、`tsc` にエラーが無い。

## 段 3: 配線

### Task 4: useMapEditorCollab の配線

**Files**

- 新規: `client/src/hooks/useCollabAwarenessThrottle.ts`（間引きの寿命・購読・revision の要求を持つ hook。refactor-srp で `useMapEditorCollab` から切り出した）
- 新規: `client/src/hooks/__tests__/useCollabAwarenessThrottle.test.tsx`（同上。hook 単体のテスト）
- 変更: `client/src/hooks/useMapEditorCollab.ts`
- 変更: `client/src/hooks/__tests__/useMapEditorCollab.test.tsx`

**Interfaces**

```ts
// UseMapEditorCollabOptions に追加（必須。L-060）
viewportFrameStore: Pick<ViewportFrameStore, "subscribe">;
// awarenessRevision は選択 ID だけの文字列の意味に変わる（型は据え置き）
```

- `plan.enterActive` の `publishLocalAwareness(document)` の直接呼び出し（332 行付近）を削除する。初回の送信は部品の初回 `request()` に一本化する。`plan.enterActive` の戻り値と `planCollabConnectionTransition.test.ts` は変えない（`enterActive` は投影などほかの用途に残る）。
- 既存の「`awarenessRevision` が変わるたび rAF 1 回」の effect を、`useCollabAwarenessThrottle({ active, resolvePublish, awarenessRevision, viewportFrameStore })` の呼び出しに置き換える。hook は `{ flush }` を返す。`active` は `collabSession.status === "active"`。hook の中身（`useMapEditorCollab` の中ではなく hook 側にある。refactor-srp で切り出した）は次のとおり。
  1. 部品を作る effect（依存は `active` と `resolvePublish`）。`resolvePublish()` が `null` なら何もしない。作った部品を hook 内の ref に入れ、直後に `request()` を 1 回呼ぶ。cleanup で `dispose()` して ref を `null` に戻す（L-108・L-469・L-521。ref は effect で設定する）。
  2. 購読の effect。`viewportFrameStore.subscribe(() => throttleRef.current?.request())` を登録し、cleanup で解除する（依存は `active` と `viewportFrameStore`）。
  3. 選択の effect。依存は `awarenessRevision` だけで、前回値の ref と比べて変わったときだけ `request()` を呼ぶ。**前回値の ref は、部品を作る effect 1 の中で、作成時に同期して `awarenessRevision` に更新する**（加えて、effect 3 が変化を検出したときにも更新する）。このため、active 化と revision の変更が同じコミットで起きても、effect の宣言順に依存せず、初回の `request()` が二重にならない。inactive の間に `awarenessRevision` が変わっても、active 化で部品を作る時点で前回値が追随するので、「変わった」と誤判定して二重に `request()` を呼ばない。
- `useMapEditorCollab` 側は、`resolvePublish`（`runtimeRef.current?.document` から `publishLocalAwareness` を束ねた送信関数を返す。文書が無ければ `null`）を `useCallback` で安定させて hook に渡す。**不変条件:** `resolvePublish` は active 化の effect で一度だけ呼ばれ、`null` のときは再試行しないので、`runtimeRef.current` は `status` を `active` にする前に代入する（順序を崩すと送信が止まる）。
- `pagehide` のハンドラ（既存の `flushPendingUpdates` と同じ effect）に、hook が返す `flush`（`flushAwareness`）の呼び出しを足す。`onLeaveCollab`・`onEndCollab`・アンマウントでは `flush` しない（`dispose` のみ）。
- `publishLocalAwareness` は、送る時点で `getAwarenessSelectionRef.current()` を読む（変更なし。tearing は問題にならない）。

**書くテストのケース**（`useMapEditorCollab.test.tsx`。偽のストアを使い、既定の scheduler を Jest の fake timers で進める）

- active になった直後に `setLocalAwareness` が 1 回だけ呼ばれる（`enterActive` の直接呼び出しを消したので二重送信が無い）。さらに、時計を `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` 以上（`advance` 相当。Jest の fake timers の `advanceTimersByTime`）進めたあとも、呼び出しが 1 回のままであること（初回の `request()` が二重になって、トレーリングで 2 回目が出ないこと）。
- active 中、ストアの通知を 60Hz 相当で 1 秒続けたとき、`setLocalAwareness` の呼び出しが `Math.ceil(COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS)` 以下で、最後の呼び出しの `viewportCenter` が、最後に読まれた値になる。
- inactive の間に `awarenessRevision` が変わってから active になった場合でも、active 直後の `setLocalAwareness` は 1 回で、時計を間隔以上進めたあとも 1 回のまま。
- 選択の変化（`awarenessRevision`）も同じ間引きを通る。
- `active` を離れて再び `active` になると、部品が作り直され、初回の `request()` で最新の値が 1 回送られる。
- `viewportFrameStore` を渡さない呼び出しが、型で拒否される（`@ts-expect-error`）。
- active でないとき（`idle`・`error`）は購読せず、`pagehide` でも何も送らない。
- アンマウント後、掛かっていたタイマーが満了しても `setLocalAwareness` が呼ばれず、ストアのリスナーが解除されている（L-108）。「マウント → アンマウント → マウント」（StrictMode 相当）でも、購読が 1 つだけ残る（L-469）。StrictMode の再マウントでは、開発時に初回送信が 2 回出ることを許容する（本番では出ない）。このテストでは送信回数を断定せず、購読が 1 つだけ残ることだけを確かめる。
- `pagehide` では awareness の `flush` が呼ばれ、`onLeaveCollab`・`onEndCollab` では呼ばれない。確かめ方: 直前にストアの通知で `request()` を呼んでタイマーが掛かっている状態（間隔内に 2 回目の通知を入れる）にして、`onLeaveCollab`（と、別のケースで `onEndCollab`）を行い、その時点で `setLocalAwareness` の呼び出しが増えていないこと（その後の `dispose` でタイマーが消えるので、時計を進めても増えない）を確かめる。対比として、同じ状態で `window.dispatchEvent(new Event("pagehide"))` を行うと、その場で `setLocalAwareness` の呼び出しが 1 回増えること。
- 既存テストのうち、active への遷移で `setLocalAwareness` が呼ばれることを期待しているもの（`useMapEditorCollab.test.tsx` 内。`setLocalAwareness` の記述は 800〜840 行付近）の期待値を、「active 直後に 1 回（部品の初回 `request()` 経由）」に直す。そのほかのテストの `useMapEditorCollab` の呼び出しには、空のストア（`createViewportFrameStore()`）を渡す。

**手順**

- [x] テストを書き、既存テストを直し、`cd client && npx jest src/hooks/__tests__/useMapEditorCollab.test.tsx` で RED を確かめる。
- [x] hook を直す。`MapEditor.tsx` の呼び出しに `viewportFrameStore` を渡す（Task 5 より前に `tsc` を通すため、ここで `viewportFrameStore` を足す。`awarenessRevision` と `getCollabAwarenessSelection` の整理は Task 5）。
- [x] テストが通ることを確かめ、`cd client && npx tsc --noEmit` を流す。

**完了条件:** 上記のテストが通り、`planCollabConnectionTransition.test.ts` が変更なしで通り、`tsc` にエラーが無い。

### Task 5: MapEditor の配線と完了条件のテスト

**Files**

- 変更: `client/src/components/map/MapEditor.tsx`
- 変更: `client/src/components/map/__tests__/MapEditor.test.tsx`（完了条件のテスト）
- 確認（期待値を変えずに通すこと）: `client/src/components/map/__tests__/MapEditorCollab.test.tsx`、`MapEditorCollabYjsPush.test.tsx`、`MapEditorCollabPaletteMutating.test.tsx`、`MapEditorPresentation.test.tsx`、`MapEditor.test.tsx` のミニマップのテスト

**Interfaces**（`MapEditor.tsx` の内部。外部の公開面は変えない）

- `const [viewportFrameStore] = useState(() => createViewportFrameStore());`（1 つだけ。再レンダーで作り直さない）
- `<MapStage onViewportFrameChange={viewportFrameStore.publish} ... />`。`viewportFrame` の state と `handleViewportFrameChange` を削除する。
- `<PresenceLayer viewportFrameStore={viewportFrameStore} ... />`。
- `viewMode !== "map"` のとき effect で `viewportFrameStore.clear()` を呼ぶ（依存は `viewMode` と `viewportFrameStore`）。理由: 同じ値の `publish` は参照を変えず通知しないため、アウトライン表示から地図へ戻ったときに、`useHasViewportFrame` が `true` のままで発表の開始待ちの effect が再通知されない。以前の state 版は `MapStage` の再マウントで新しいオブジェクトが `setViewportFrame` され、再通知されていた。副作用として、アウトライン表示のあいだ awareness の viewport は古い値ではなく `null` になる。ストアのテスト（Task 1）に `clear()`（frame を `null` に戻して通知する、すでに `null` なら通知しない）を含める。
- `{viewMode === "map" && uiPrefs.showMinimap && <ViewportFrameMinimap viewportFrameStore={viewportFrameStore} nodes=... visibleNodeIds=... onPanToWorldPoint={handleMinimapPan} />}`（`viewportFrame !== null` の条件は接続コンポーネントが持つ）。
- 発表開始待ちの effect の依存を `const hasViewportFrame = useHasViewportFrame(viewportFrameStore);` に置き換える。
- `getCollabAwarenessSelection` は `viewportFrameStore.getSnapshot()` を読む（依存は `selectedNodeIds` と `viewportFrameStore`）。`awarenessRevision` は `selectedNodeIds.join(",")` だけにする。

**書くテストのケース**（`MapEditor.test.tsx`）

- パン中に `MapEditor` が再レンダーされない。
  - **パンを起こす入力:** `MapEditor.test.tsx` の既存のパンのテスト（「パンとホイールでは履歴を追加せず…」）と同じく、`act` の中で `mockStageHandlers.pointerdown?.(pointer(0, 0, { target: mockStage }))`、`mockStageHandlers.pointermove?.(pointer(40, 30))`（座標を変えて数回）、`mockStageHandlers.pointerup?.(pointer(40, 30))` を呼ぶ（`mockStageHandlers`・`mockStage`・`pointer` は `MapEditor.test.tsx` が `@/components/map/testing/mapStageTestRuntime` などから既に取り込んでいるものを使う）。背景のドラッグでパンされ、`MapStage` の `useMapViewport` が viewport を更新し、`useViewportFrameNotification` がストアへ `publish` する。**ホイールによるズームはパンの入力に使わない**（`viewportScale` が変わり、`MapEditor` が再レンダーするため。ズームは対象外）。
  - **描画回数の数え方:** `MapEditor` が直接描画していて `memo` されていない子として `MapViewportZoomControls` を、描画回数を数えるラッパーにモックする。
    ```tsx
    const mockZoomControlsRender = jest.fn();
    jest.mock("@/components/map/MapViewportZoomControls", () => {
      const actual = jest.requireActual("@/components/map/MapViewportZoomControls");
      return {
        ...actual,
        MapViewportZoomControls: (props: ComponentProps<typeof actual.MapViewportZoomControls>) => {
          mockZoomControlsRender();
          return <actual.MapViewportZoomControls {...props} />;
        },
      };
    });
    ```
    パンの前に `mockZoomControlsRender.mockClear()`（または前の回数を控える）し、パンの後で呼び出し回数が増えていないことを確かめる。`jest.mock` の巻き上げに合わせ、ファクトリー内で外側の変数を参照する名前は `mock` で始める（既存の他の `jest.mock` と同じ）。
  - **RED の確認:** Task 2 の暫定配線（`handleViewportFrameChange` が `setViewportFrame` も呼ぶ段階）では、パンのたびに `MapEditor` が再レンダーされるので、このテストが RED になることを確かめる。Task 5 の実装で GREEN にする。
- 同じテストで、`minimap-viewport-rect` の位置がパンに追従して変わる（購読する子は更新される）。
- 既存のミニマップのテスト（ズームでの矩形の追従）が、期待値を変えずに通る。

**手順**

- [x] 完了条件のテストを書き、`cd client && npx jest src/components/map/__tests__/MapEditor.test.tsx` で RED を確かめる（`MapEditor` が再レンダーされる状態で落ちること）。
- [x] `MapEditor.tsx` を直す。Task 2 の暫定の `handleViewportFrameChange` と `viewportFrame` の state を完全に削除する。
- [x] `cd client && npx jest src/components/map src/hooks src/services/collab src/domain/collab` を流し、`MapEditorCollab*.test.tsx`・`MapEditorPresentation.test.tsx` が期待値を変えずに通ることを確かめる。通らないものがあれば、原因を確かめ、期待値の変更が要るものだけを直し、理由を報告する。
- [x] `cd client && npx tsc --noEmit` を流す。

**完了条件:** 完了条件のテストが通り、上記の既存テストが通り、`tsc` にエラーが無い。`MapEditor.tsx` に `viewportFrame` の state が残っていない（`grep -n "setViewportFrame\|useState<ViewportFrame" client/src/components/map/MapEditor.tsx` が空）。

## 仕上げ

### Task 6: アーキテクチャ文書の確認・更新

**Files**

- 変更: `docs/architecture/overview.md`（「リアルタイム共同編集」節のクライアントの項（`services/collab/`・`hooks/useMapEditorCollab`）。1239 行付近）

**Interfaces:** なし（文書のみ）。

**書くテストのケース:** なし。

**手順**

- [x] 「クライアント」の項に、viewport frame を外部ストア（`components/map/viewportFrameStore`）に置き、`MapEditor` の state に上げないこと、awareness の送信を `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` で間引くこと（リーディング + トレーリング。`services/collab/collabAwarenessPublishThrottle`）を、1〜2 文で追記する。値は写さず、定数名で書く。
- [x] 文書内に `viewportFrame` の state や、rAF での awareness の束ねを前提にした記述が残っていないか、`grep -n "viewportFrame\|rAF\|awareness" docs/architecture/overview.md` で確かめ、あれば直す。

**完了条件:** 追記があり、古い記述が残っていない。

### Task 7: ROADMAP の更新と全体検証

**Files**

- 変更: `ROADMAP.md`

**Interfaces:** なし（文書のみ）。

**書くテストのケース:** なし。

**手順**

- [x] 「現在地」に、#110 の項目（58 行付近）と同じ書式で、#111 の 1 項目を足す。冒頭は「#111（viewport frame の外部ストア化と awareness の間引き）が完了（ロードマップ外・かんばん #111）。」とし、viewport frame を `MapEditor` の state に上げず必要な子が外部ストアを直接購読すること、awareness の送信を `COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS` で間引き最後の値を送ること、再レンダーコスト（ms）の実測と実ブラウザ・実 Worker での確認は未実施であることを書く。値は定数名で書き、数値を写さない。
- [x] `最終更新` を `2026-12-10` にする（すでに同じ日付なら、そのまま）。実装していない項目は完了にしない。
- [x] `cd client && npm run verify` を実行し、成功を確かめる。
- [x] 実際に完了したタスクのチェック欄を更新する。

**完了条件:** `ROADMAP.md` に #111 の項目があり、`npm run verify` が成功している。
