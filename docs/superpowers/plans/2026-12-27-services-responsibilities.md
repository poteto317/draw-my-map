# services の規則の重複をまとめ、責務ごとに分ける 実装プラン（#226）

> **For agentic workers:** `AGENTS.md` のとおり、タスクごとに新しいサブエージェントを 1 つずつ起動して進める。各タスクの後に、実装者とは別のサブエージェントがレビューする。

**Goal:** `client/src/services` の処理の重複をまとめ、変わる理由の違う処理を分ける。動作は変えない。

**設計:** `docs/superpowers/specs/2026-12-27-services-responsibilities.md`（以下「設計」。項目の番号は設計の「決めたこと」の番号）

パスは、特記が無ければ `client/src/services/` からの相対。

## Global Constraints

- 始める前に、設計の該当する項目と「テスト」の節を読む。設計とプランが食い違うときは、止めて報告する。
- 最初に、`unused.cjs` の出力と、触るテストファイルの件数を記録する。終わりに同じものを取り、前後を報告に書く。
- 画面の動作・文言・保存する値・通信の内容・公開している関数の結果を変えない。`localStorage` を読み書きする順と回数（設計の項目 5 で許した読む順の違いを除く）、コールバックを呼ぶ順も変えない。
- 設計の「対象外」に触らない。設計に無い整理は足さず、気づいたことは報告に書く。
- 新しい関数には直接のテストを先に書き、失敗（RED）を確かめてから実装する。既存の動作を固定するテストは、変更前のコードで通ることを確かめてから置き換える。
- 置き換える前に、使う側を名前で列挙する。使う側ごとに 1 か所ずつ壊してテストが失敗することを確かめ、必ず元に戻す（L-7792）。戻すのは編集で行い、`git checkout`・`git restore`・`git stash` は使わない（前のタスクの未コミットの変更まで消えるため）。戻した後に対象のテストを通す。
- 既存のテストの期待値を変えない。変えてよいのは import 先と、設計が決めた引数の形だけ。移すだけのテストは件数と名前を保つ。
- 再入（コールバックの中から取り消しや解除が呼ばれる場合）で、今の再確認の順を保つ（L-523）。
- 再 export のためだけのファイルを残さない。循環 import を作らない。各タスクの終わりに、`client` で `node ../.claude/dev-flow/unused.cjs`（git 管理外の調査用。約 10 秒）を実行し、循環が 0 件のままで、使われない export が増えていないことを確かめる。型だけの import の循環は数えないので、次の import が無いことも検索で確かめる: `pendingJournal.ts` → `mapLibraryStorage`、`mapTrashTransaction.ts` → `mapTrashRestoreTransaction`、`nodeGestureFactory.ts`・`pendingDragGesture.ts` → `stageInteractions`、`renderNodeMarkers.ts`・`renderNodeLabel.ts`・`nodeColors.ts` → `renderMapNodes`。
- コメントは日本語で、理由だけを書く。規則の理由を書いた既存のコメントは、規則と一緒に移す。
- 各タスクの終わりに、`client` で触ったディレクトリのテスト（`npx jest <パス>`）、`npx tsc --noEmit`、触ったファイルの `npx eslint --max-warnings 0` を通す（使われない import は警告にしかならないため）。コミットはしない。文書は Task 5 で直す。

## Task 1: 保存とジャーナル（項目 5）

**Files:** 新規 `persistence/pendingJournal.ts`・`persistence/blockedJournalRecovery.ts`・`persistence/mapTrashRestoreTransaction.ts`。変更 `persistence/mapLibraryStorage.ts`・`libraryBackupExport.ts`・`libraryRestoreTransaction.ts`・`branchMoveTransaction.ts`・`mapLibraryStartupRunner.ts`・`mapTrashTransaction.ts`、`client/src/hooks/useMapLibraryTrashActions.ts`。テストは同名の `persistence/__tests__/`。両方のテストが使う見本は `client/src/testing/`

**Interfaces:** Produces
- `hasPendingJournal(storage: MapLibraryStorage): boolean`（`MapLibraryStorage` は `@/types/mapStorageSession` から import する。`./mapLibraryStorage` からでは型の循環になる。Task 6 で `hasActiveJournal` を移した後は循環しないが、型の定義元を指すままにする）
- `rawMatchesMapIndex(raw: string, index: MapIndexV1): boolean`（`mapLibraryStorage.ts`）
- `type BlockedJournalRecovery`
- `restoreMapFromTrash`（引数と戻り値は今のまま、置き場所だけ変える）
- `mapTrashTransaction.ts` から export するのは、`persistRemainingTrashIndex`・`resolveTrashEntryForAction`・`TrashTransactionFailure`。`ResolvedTrashActionTarget` は名前で使う所が無いので、export しない

- [x] 次の固定のテストを足し、変更前のコードで通ることを確かめる。拒否は `ok` だけでなく `error` の文言まで比べる。読み取りの例外は、ジャーナルのキーだけで投げる（`libraryBackupExport.test.ts` のように `storage.getItem` を差し替える。全キーで投げると、先に一覧の読み取りで失敗する）
  - `prepareLibraryBackup`: ジャーナルの読み取りの例外の文言、一覧の不一致とジャーナルが重なるときは一覧の不一致が優先すること
  - `checkWritable`: ジャーナルと元の値の不一致が重なるときはジャーナルが優先すること、ライブラリの追加復元のジャーナルのキーだけの例外
  - `planLibraryRestore`: 補正の要る一覧、一致しない一覧、各ジャーナル、ジャーナルのキーだけの例外。どれも `generateId` が呼ばれないことまで確かめる（後の検証が同じ文言で拒むので、戻り値だけでは最初の判定を外しても落ちない）。`indexBeforeRaw` と保存領域の生の値は同じにする
  - `writeLibraryRestore`: 計画の後に各ジャーナルが現れたとき、ジャーナルのキーだけの例外。どちらも書き込みが 0 回であること
  - `readMatchingIndexRaw`: 補正の要る一覧。見本は `maps` に同じ ID が 2 つあるものにし、渡す `index` は重複を除いた後の一覧と同じにする（`libraryBackupExport.test.ts` の「修復を要する生一覧と…」と同じ形）
  - ゴミ箱からの復元: 枝の移動のジャーナルがあるとき、ゴミ箱の一覧の後始末だけの失敗、書き込みの順、失敗のときの `nextTrash`
- [x] `hasPendingJournal` と `rawMatchesMapIndex` を直接のテストから作り、使う側（5 か所と 3 か所）を置き換える
- [x] 復旧を止めたときの型と、起動の変換の関数を 1 つにする
- [x] 復元を `mapTrashRestoreTransaction.ts` へ移し、復元のテストを `mapTrashRestoreTransaction.test.ts` へ移す（件数と名前を保つ。describe「ゴミ箱と表示ブックマーク」は復元の分だけを移す）

## Task 2: ステージ操作と保留のジェスチャー（項目 1・2・7 の一部）

**Files:** 新規 `pixi/pendingDragGesture.ts`・`pixi/nodeGestureFactory.ts`。変更 `pixi/stageInteractions.ts`・`shiftNodePendingGesture.ts`・`toggleNodePendingGesture.ts`・`touchLongPressGesture.ts`。テストは `pixi/__tests__/`

**Interfaces:** Produces `createPendingDragGesture({ nodeId, startSample, dragThreshold, onActivate, onEndWithoutDrag }): PointerGesture | null`（`onActivate: () => PointerGesture | null`、`onEndWithoutDrag: () => void`）と次のファクトリー（`stageInteractions.ts` だけが使う）

```ts
createNodeGestureFactory(deps: NodeGestureInputs & {
  dragThreshold: number; // 既定値を決めた後の値。既定値は stageInteractions.ts だけに置く
  isToggleModifier: (modifiers: ModifierKeys) => boolean;
  structureEditEnabled: () => boolean;
  shouldAbortLongPressRef: LatestValue<() => boolean>;
  currentLeaseGesture: () => PointerGesture | null;
}): {
  createNodeGesture(nodeId: number, sample: PointerSample, modifiers: ModifierKeys): PointerGesture | null;
  createTouchNodeGesture(nodeId: number, sample: PointerSample, modifiers: ModifierKeys): PointerGesture | null;
  siblingReorderLeaseGesture: () => PointerGesture | null;
}
```

`NodeGestureInputs` は、ジェスチャーを選ぶ処理が使う ref だけの型。`StageInteractionOptions` はこれを含めて定義する。`isToggleModifier`・`structureEditEnabled`・`shouldAbortLongPressRef` は `stageInteractions.ts` で作って渡す。

- [x] 次の固定のテストを足し、変更前のコードで通ることを確かめる。`createController` には、リサイズの ref を渡さない指定と長押しのコールバックを足してよい（今の期待値は変えない）
  - 3 つのジェスチャーそれぞれ: 内側が `null` のときの続く `move` と `end`、`end`・`cancel` の後の呼び出しが何もしないこと、有限でない座標の `move`
  - Shift: `onSelectNode` が、接続のジェスチャーを作る前に呼ばれること
  - 長押し: 成立の後の `move`・`end`・`cancel`、メニューのコールバックの中から `end`・`cancel` を呼んでも何も起きないこと。タイマーの解除は、`clearScheduled` に `jest.fn()` を渡し、しきい値を超えたとき・終了・取り消し・成立のそれぞれで呼ばれることを見る（メニューが開かないことだけでは、解除を消しても落ちない）
  - ハンドルの確認の順: 編集できないとき・コールバックが無いときは、`composedPath` も座標も読まず、進行中のジェスチャーを取り消さないこと
  - ハンドルの、取り消しの後の再確認: 取り消しの中でノードが隠れたとき（続く `move` で `onBeginNodeResize` が呼ばれない）と、解除されたとき（`hasActiveGesture()` が `false`）。ノードが消える見本は、ジェスチャーの側でも `null` になるので、壊して確かめるのには使わない
  - 1 本目の指でハンドルを押した後に、2 本目でピンチへ移ること
  - 並べ替えの lease: タッチの長押し経由は `false`。並べ替えの候補つきのプレビューが呼ばれたことも一緒に確かめる（プレーンとトグル経由の `true` は既存）
- [x] `createPendingDragGesture` を直接のテストから作り、shift・toggle・長押しを載せ替える。長押しの外側は、タイマーが登録中であることを成立の条件にする。成立したら、タイマーを外して共通の側の `cancel()` を呼び、その後でメニューを開く
- [x] `acceptNodePointerDown` にまとめ、`pointerupoutside` と `pointercancel` の処理を 1 つにする
- [x] ジェスチャーの選択と lease の記録を `nodeGestureFactory.ts` へ移す。入力の型と `ModifierKeys` はこのファイルに置き、`stageInteractions.ts` から一方向に import する
- [x] `stageInteractions.ts` の使われていない再 export（`LatestValue`・`MarqueeRect`・`MarqueeSelectionMode`）を消す（`TouchLongPressContextRequest` は使われているので残す）

## Task 3: ノードと線の描画（項目 3・4・7 の一部）

**Files:** 新規 `pixi/renderNodeMarkers.ts`・`pixi/renderNodeLabel.ts`・`pixi/nodeColors.ts`・`pixi/resolveHighlightAlpha.ts`。変更 `pixi/renderMapNodes.ts`・`renderMapEdges.ts`・`renderMapRelations.ts`・`renderMapPresenceMarkers.ts`、`client/src/domain/imageExport/mapSvgEdges.ts`、`client/src/components/share/ShareMapView.tsx`、`client/src/components/map/testing/AutoLayoutMapStageHarness.tsx`。テストは `pixi/__tests__/`（`renderMapNodes.test.ts` と `renderMapScene.test.ts` は import 先も直す）と `client/src/domain/imageExport/__tests__/mapSvgEdges.test.ts`

**Interfaces:** Consumes `indexFirstNodes`（`@/domain/nodes/nodeTree`）。Produces `resolveHighlightAlpha(firstId: number, secondId: number, highlightNodeIds: ReadonlySet<number>): number`

- [x] 次の固定のテストを足し、変更前のコードで通ることを確かめる
  - 子の順。1 つの見本では全部がそろわないので 3 つに分ける: ロックあり・進捗あり、ロックあり・進捗なし、ロックなし・単一選択（ハンドルが件数の文字より後）
  - 印の描画の命令の順（円 → 塗り → 縁）を、`mock.invocationCallOrder` で比べる
  - 線・関連線・在席の印・SVG の線のそれぞれで、同じ ID のノードが位置を変えて 2 つあるとき、先のノードの座標を使うこと
  - 関連線の強調の、片方だけ・両方・無し（線の側は既存）
- [x] ID の表の作成 4 か所（線・関連線・在席の印・`mapSvgEdges.ts`）を `indexFirstNodes` に置き換える
- [x] `resolveHighlightAlpha` を直接のテストから作り、線と関連線を置き換える
- [x] 共有する色を `nodeColors.ts` へ、印とラベルを分けたファイルへ移す。新しいファイルから `renderMapNodes.ts` を import しない。`RESIZE_HANDLE_SIZE` の再 export を消し、テストは元のファイルから import する

## Task 4: AI の通信と再 export（項目 6・7 の一部）

**Files:** 変更 `aiAssist/aiAssistClient.ts`、`collab/collabWsSession.ts`、`collab/__tests__/collabWsSession.test.ts`・`collabApiClient.test.ts`、`aiAssist/__tests__/aiAssistClient.test.ts`。削除 `collab/index.ts`・`collab/collabConnectionTypes.ts`（同じ名前の `client/src/domain/collab/collabConnectionTypes.ts` は残す）

- [x] 次の固定のテストを足し、変更前のコードで通ることを確かめる
  - 子の候補の本文と `invalid-output`（ほかの 5 つは既存）
  - 失敗の応答の種類（要約のほかの 5 つ）
  - 検証に使う値の計算の時点（`requestClassifyReorder` と `requestDuplicatePairs`）: 応答を待つ間に `nodes` の配列を変えると、変えた後の内容で検証されること。読むと例外になる `nodes` でも、失敗の応答なら元の種類の失敗になること
- [x] 6 つの要求を 1 つの関数にまとめる
- [x] 再 export だけの 2 ファイルを消し、使う側を元のファイルへ向ける。`collabApiClient.test.ts` は再 export を確かめる 1 件だけを消し、ほかは `@/services/collab/collabApiClient` から import する

## Task 5: 文書と検証

- [x] `aiAssist/aiAssistClient.ts` の `classifyReorderSimLayoutFromState`・`ClassifyReorderSimLayout` の再 export を消し、使う側（`client/src/hooks/aiAssistSendPlan.ts`・`useAiAssistDialog.ts` と、そのテスト）を `@/domain/aiAssist/aiClassifyReorderValidation` へ向ける（Task 4 の後に見つけた、項目 7 と同じ種類の再 export）
- [x] `docs/architecture/`・`docs/specifications/`・コードのコメント（`collab-worker/` を含む）の、移した・消した・名前を変えたファイルと関数に触れている記述を直す。使う所を列挙している記述も見直す。触れていることが分かっている所: `docs/architecture/services.md`（描画・ジェスチャー・保存・ゴミ箱の行）・`rendering.md`・`domain.md`・`state.md`・`learning.md`、`docs/specifications/features.md`・`api.md`、`client/src/types/node.ts` のコメント。旧名を検索して残りが無いことを確かめる。残るファイル名（`renderMapNodes.ts`・`stageInteractions.ts`・`mapTrashTransaction.ts`）でも検索し、説明している処理が移っていないかを 1 件ずつ見る（`docs/superpowers/` と履歴は当時の記録なので変えない）
- [x] `ROADMAP.md` の「現在地」と「最終更新」、`docs/roadmap-history.md` を更新する
- [x] 循環 import が 0 件であることを確かめ、`client` で `npm run verify` を実行する

## Task 6: 責務の確認で足した変更（項目 8）

**Files:** 新規 `persistence/journalRollback.ts`。変更 `persistence/branchMoveTransaction.ts`・`libraryRestoreTransaction.ts`・`pendingJournal.ts`・`mapLibraryStorage.ts`・`mapDeleteTransaction.ts`・`mapTrashTransaction.ts`・`mapTrashRestoreTransaction.ts`、`pixi/renderMapNodes.ts`・`stageInteractions.ts`、`client/src/components/map/useMapStageInteractions.ts`、`client/src/testing/mapTrashFixtures.ts`、テスト、storage を直接呼ぶファイルを列挙している文書（`docs/architecture/services.md`・`docs/architecture/state.md`・`docs/development/developer-guide.md`・`client/README.md`）

**Interfaces:** Produces `restoreOriginals(storage: MapLibraryStorage, entries: readonly { key: string; value: string | null }[], journalKey: string): boolean`

- [x] 次の固定のテストを足し、変更前のコードで通ることを確かめる: `recoverLibraryRestore` の操作の順（一覧、本体の逆順、ジャーナル）と、途中の 1 つが失敗しても残りを戻し、ジャーナルを消さないこと。ゴミ箱からの復元で、同じ ID・作成日時のマップが一覧にあればブックマークを移さないこと
- [x] `restoreOriginals` を直接のテストから作り、3 か所を置き換える
- [x] 進捗と件数の条件を `resolveNodeRenderState` にまとめ、進捗の表示を作る関数を分ける
- [x] 修飾キーを読む関数にまとめ、`TouchLongPressContextRequest` の再 export を消す
- [x] `mapDeleteTransaction.test.ts` の見本を共有のものに置き換える（件数を保つ）
- [x] `hasActiveJournal` を `pendingJournal.ts` へ移し、使う側の import とテストを合わせる
- [x] 文書の列挙を直す
