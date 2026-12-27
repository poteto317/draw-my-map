# hooks の規則の重複をまとめ、責務ごとに分ける 実装プラン（#228）

> **For agentic workers:** `AGENTS.md` のとおり、タスクごとに新しいサブエージェントを 1 つずつ起動して進める。各タスクの後に、実装者とは別のサブエージェントがレビューする。

**Goal:** `client/src/hooks` の、片方だけ直すと食い違う処理の重複をまとめ、変わる理由の違う処理を分ける。動作は変えない。

**設計:** `docs/superpowers/specs/2026-12-27-hooks-responsibilities.md`（以下「設計」。項目の番号は設計の「決めたこと」の番号。16 は対象外なので無い）

パスは、特記が無ければ `client/src/hooks/` からの相対。`domain/`・`services/`・`components/`・`types/` は `client/src/` からの相対。テストは、特記が無ければ対象と同じディレクトリの `__tests__/` にある。

## Global Constraints

- 始める前に、設計の「守ること」、該当する項目、「テスト」の節を読む。設計とプランが食い違うときは、止めて報告する。項目の条件は設計に書いてあり、プランでは繰り返さない。
- 画面の動作、文言、保存する値、クリップボードと書き出しの文字列、通信の内容、Undo の単位、コールバックの参照の安定、effect の宣言の順と依存配列を変えない。`react-hooks` の規則を、無効化のコメントで避けない。
- 依存配列の例外: 新しく作る `useCallback` の関数や、分けたフックが引数で受け取る関数（`setState` の関数も含む）を、effect や `useCallback` の中で使うときは、依存に足す。`react-hooks/exhaustive-deps` は、依存が空の `useCallback` も、引数で受け取った関数も、変わらないとはみなさないため。足してよいのは、参照が変わらないか、置き換える前の依存が変わるときだけ変わる関数だけ。これなら effect が動く時点も、使う側の関数の参照が変わる時点も変わらない。関数の中へ移って直接使わなくなった値は、依存から外す。
- 設計の「対象外」に触らない。設計に無い整理は足さず、気づいたことは報告に書く。
- 最初に、`unused.cjs` の出力と、触るテストファイルの件数を記録する。終わりに同じものを取り、前後を報告に書く。
- 各タスクで、まず「固定のテスト」を足し、変更前のコードで通ることを確かめる。通らなければ、期待値を合わせず、止めて報告する。その後、新しい関数の直接のテストを書いて失敗（RED）を確かめてから実装する。
- 置き換えたら、「壊す確認」に書いた所を 1 か所ずつ壊し、書いたテストが失敗することを確かめ、必ず元に戻す。戻すのは編集で行い、`git checkout`・`git restore`・`git stash` は使わない（前のタスクの未コミットの変更まで消えるため）。戻した後に対象のテストを通す。壊しても失敗しなければ、変更前の書き方でも通る見本に直してから、もう一度壊す。
- 「レビューで確かめる」と書いた条件は、別の判定が同じ結果にするので、壊してもテストは落ちない。変更の前後のコードを並べ、順と条件が同じことを報告に書く。レビュアーも同じ所を見る。
- 見本は、確かめたい判定だけで結果が変わるものにする。文言は、定数ではなく文字列で比べる。
- 固定のテストを増やすときは、同じ準備の写しを増やさず、`it.each` や、そのファイルに今ある補助を使う。関係のない `describe` には足さない。
- 既存のテストの期待値を変えない。変えてよいのは import 先と、プランに書いた削除・置き換えだけ。移すだけのテストは件数と名前を保つ。
- 新しいファイルから export するのは、ほかの本番のファイルかテストが名前で使うものだけ。移した関数や型を、元の場所から再 export しない。
- 循環 import を作らない。`unused.cjs` は型だけの循環を数えないので、「ファイルを移すタスク」は、新しいファイルが元のファイルを import していないことを検索でも確かめる。
- コメントは日本語で、理由だけを書く。規則の理由を書いた既存のコメントは、規則と一緒に移す。
- 各タスクの終わりの検証（`client` で実行）: `npx tsc --noEmit`、触ったファイルの `npx eslint --max-warnings 0`、触ったファイルに関係する `npx jest <パス>`、`node ../.claude/dev-flow/unused.cjs`（git 管理外の調査用）。循環が 0 件のままで、使われない export が増えていないこと。全体の `npm run verify` は Task 22 で 1 回だけ行う。
- コミットはしない。前のタスクの変更は未コミットのまま積む。文書は Task 22 で直す。報告には、扱った設計の項目の番号を書く。後でコミットするときは、1 つのコミットに入る項目の番号を、件名か本文にすべて書く。

## Task 1: 枝を写す手順と、閉じたものを選ぶ手順（項目 1）

**Files:**
- 新規 `domain/map/nodeMapStateLifecycle.ts`・`domain/map/__tests__/nodeMapStateLifecycle.test.ts`
- 変更 `useNodeSubtreeActions.ts`・`domain/nodes/nodeBranchMove.ts`・`domain/clipboard/subtreeClipboardCodec.ts`・`components/map/MapEditor.tsx`
- テスト `useNodesRelationsGroups.test.ts`・`domain/clipboard/__tests__/subtreeClipboardCodec.test.ts`・`components/map/__tests__/MapEditor.export.test.tsx`・`useNodeSubtreeActions.test.ts`。変えずに通すもの: `useNodesDuplication.test.ts`・`useNodesClipboard.test.ts`・`useNodesForestInsertion.test.ts`、`domain/nodes/__tests__/nodeBranchMove.test.ts`

**Interfaces:** Produces

```ts
// domain/map/nodeMapStateLifecycle.ts（AllocateEntityIds は relationGroupLifecycle.ts の今の型）
type RelatedEntities = Pick<NodeMapState, "relations" | "groups" | "branchLayouts">; // export し、useNodeSubtreeActions.ts と subtreeClipboardCodec.ts でも使う
appendCopiedSubtree(
  target: NodeMapState,
  source: RelatedEntities,
  nodes: Node[],
  nodeIdMapping: ReadonlyMap<number, number>,
  allocateIds: AllocateEntityIds,
): NodeMapState
selectClosedEntities(state: RelatedEntities, nodeIds: Iterable<number>): RelatedEntities
// useNodeSubtreeActions.ts の中だけ
applySubtreeCopy(insert, resolveSource): number | null
```

- [ ] 固定のテストを足す
  - `useNodesRelationsGroups.test.ts`: 複製で、閉じた枝の配置を新しい ID で写す。貼り付けは、閉じた関連線・グループ・枝の配置を持つ枝をコピーし、元の枝を消してから貼り付けて、3 つとも新しい ID で写る
  - `subtreeClipboardCodec.test.ts`: 「閉じたものだけを、決まった並びの文字列にする」。閉じた関連線・グループ・枝の配置と、境界をまたぐ関連線、内側に 2 つと外側に 1 つのノードを持つグループ、外側のノードの枝の配置を渡し、文字列の全体を比べる。3 つを渡さないとき、項目が文字列に無いことも全体で比べる
  - `MapEditor.export.test.tsx`: 「選択スコープの JSON は、閉じた関連線・グループ・枝の配置だけを決まった並びで書き出す」。同じ種類の見本を保存済みの文書として開き、`mockDownloadMapJson` に渡った文字列の全体を比べる
  - 2 つの文字列の期待値は、変更前の出力を確かめてテストに直接書く。組み立ての関数を呼んで作らない
- [ ] 2 つの関数を直接のテストから作る。入力を書き換えないこと、3 つのキーを常に持つこと（空なら `undefined`）、関連線 → グループの順の採番、採番に渡す使用中の ID が「渡した全ノードと `target` の関連線・グループ」であること
- [ ] `duplicateSubtree`・`pasteSubtree` を `applySubtreeCopy` に、`transferNodeBranch` の移動先の側を `appendCopiedSubtree` に置き換える。「pasteSubtree と同型」のコメントを消す
- [ ] `encodeSubtreeClipboard` は `selectClosedEntities(slice ?? {}, subtreeIds)` を使い、続く `validateSubtreeClipboardNodes` と文字列の組み立ては変えない。`getScopedSnapshot` も同じ関数を使い、`useCallback` の依存は変えない。使わなくなった import を消す
- [ ] `resolveSource` の戻り値と `encodeSubtreeClipboard` の引数の型を `RelatedEntities` にし、`copySubtree` は最新の状態をそのまま渡す。`useNodeSubtreeActions.test.ts` に「コピーの文字列は、閉じた関連線・グループ・枝の配置だけを決まった並びで持ち、マップのほかの設定を含まない」を足し、変更前のコードで通す
- [ ] 壊す確認
  - `copySubtree` で 3 つのうち 1 つを渡さない（3 通り） → 足したコピーの文字列のテスト
  - 複製の `resolveSource` を空にする → 複製の 2 件（今の「複製で閉じた relation/group を…」と、足したもの）
  - 貼り付けの `resolveSource` で今の状態を返す → 足した貼り付け
  - `transferNodeBranch` で `appendCopiedSubtree` を外す → `nodeBranchMove.test.ts` の「閉じた relation/group は…」「閉じた branchLayouts は…」
  - `encodeSubtreeClipboard` と `getScopedSnapshot` のそれぞれで、選ぶ前の値を渡す、3 つのうち 1 つを渡さない（3 通り） → それぞれの文字列のテスト
- [ ] `nodeMapStateLifecycle.ts` が `domain/nodes`・`domain/clipboard`・`hooks` を import していないことを検索で確かめる

## Task 2: ノードの削除と統合の後始末（項目 2・3）

**Files:** 変更 `domain/map/nodeMapStateLifecycle.ts`・`useNodeStructureActions.ts`・`domain/aiAssist/aiStructureProposalApply.ts`。テスト `nodeMapStateLifecycle.test.ts`（Task 1 で新規）・`useNodesRelationsGroups.test.ts`。変えずに通すもの: `useNodeStructureActions.test.ts`・`useNodesOnlyDeletion.test.ts`・`useNodes.test.ts`・`useNodesBranchLayout.test.ts`・`useNodesSplitMerge.test.ts`・`useNodesAiStructureProposals.test.ts`、`domain/aiAssist/__tests__/aiStructureProposalApply.test.ts`

**Interfaces:** Produces

```ts
// domain/map/nodeMapStateLifecycle.ts
removeNodesFromState(state: NodeMapState, nodes: Node[], removedIds: readonly number[]): NodeMapState
applyNodeMergeToState(
  state: NodeMapState,
  merged: { nodes: Node[]; survivorId: number; absorbedIds: readonly number[] },
): NodeMapState
// useNodeStructureActions.ts の中だけ
pruneSelectionToRemaining(): void
```

- [ ] 固定のテストを `useNodesRelationsGroups.test.ts` に足す: `deleteNodeOnly` で、消したノードの枝の配置だけが消え、残るノードのものは残る。手動の統合で、吸収されるノードの枝の配置が残る側へ移る
- [ ] 2 つの関数を直接のテストから作り、`deleteNode`・`deleteNodeOnly`・`mergeNodes`・`applyMergePair` を置き換える。計画の見比べと失敗の理由は、それぞれに残す
- [ ] 選択の掃除を `pruneSelectionToRemaining` にまとめる。確定に成功した後だけ呼ぶ
- [ ] 壊す確認
  - `deleteNodeOnly` の `removeNodesFromState` を外す → 足した 1 つ目と「ノードだけ削除でも同様に GC する」。`deleteNode` の側 → 「枝削除で端点欠損…」「ノード削除で branchLayouts が GC される」
  - `mergeNodes` の側を外す → 足した 2 つ目と「統合で rewriteAfterNodeMerge…」。`applyMergePair` の側 → 「統合すると、関連線・グループ・枝の配置の参照も残る側へ移す」
  - `deleteNodeOnly` の選択の掃除を外す → `useNodesOnlyDeletion.test.ts` の「%sで成功し対象だけ選択解除…」。`deleteNode` の側 → `useNodes.test.ts` の「deleteNode は対象と子孫を削除し、選択中の子孫を解除する」

## Task 3: `useNodes.ts` の分割（項目 4）

ファイルを移すタスク。

**Files:** 新規 `useNodeSelectionActions.ts`・`useNodePlacementActions.ts`・`useAiProposalActions.ts`・`__tests__/useNodesPlacementGuards.test.ts`。変更 `useNodes.ts`・`useNodeLayoutState.ts`・`useNodeAttributeActions.ts`・`useNodeResizeActions.ts`（後の 3 つは型だけ）、テスト `useNodes.test.ts`。変えずに通すもの: `useNodeLayoutState.test.ts`・`useNodeAttributeActions.test.ts`・`useNodesNodeResize.test.ts`。`useNodes` の戻り値は変わらないので、使う側（`components/map/` とほかのフック）は変えない

**Interfaces:** Produces。それぞれ `UseNodeSelectionActionsReturn`・`UseNodePlacementActionsReturn`・`UseAiProposalActionsReturn` を export し、`UseNodesReturn` に加える。各操作の型は、今の `UseNodesReturn` の定義のまま移す

```ts
useNodeSelectionActions({
  setSelection, clearNonNodeSelection, selectRelationOnly, selectGroupOnly, getCurrentState,
}): UseNodeSelectionActionsReturn
// apply* の 3 つは useNodes のガードで包んだもの。続く 5 つは useNodeLayoutState の、包んでいないもの
useNodePlacementActions({
  applyManualMove, applyTreeChange, applyPinnedCoordinateMove, isNodeMutationBlocked,
  setTreeDirection, setLayoutSpacing, setLayoutStyle, setBranchLayout, relayoutAfterPinnedMove,
}): UseNodePlacementActionsReturn
useAiProposalActions({
  getCurrentState, applyNonStructuralChange, applyStateChange, allocateEntityIds,
}): UseAiProposalActionsReturn
// useNodeLayoutState.ts。今ある非公開の型を export する
type NodeChange = (currentNodes: readonly Node[]) => Node[] | null
```

- [ ] 固定のテストを足す
  - `useNodes.test.ts`: 「選択・配置・AI の提案の操作の参照は、再描画と更新の後も変わらない」
  - `useNodesPlacementGuards.test.ts`: 配置の 9 操作ごとに「関連線の選択中とリサイズ中は拒み、状態と履歴を変えない」。`setNodeLayoutPinned` と `setBranchLayout` は理由が `invalid`、真偽を返す操作は `false` であることも見る。見本は、拒まれなければ成功するものにする（`commitManualNodes`・`moveNode` は手動配置、ほかは自動配置で、`movePinnedNode`・`finalizePinnedNodeMove` は固定したノード）。拒まれない状態で同じ操作が成功すること（値を返さない操作は状態が変わること）も、同じ表で確かめる
- [ ] `NodeChange` を `useNodeLayoutState.ts` から export し、`useNodeAttributeActions.ts` と `useNodeResizeActions.ts` にある同じ形の写しを消して、型だけの import に替える。新しいフックの引数の型も、`NodeChange` と、今 export されている `TreeChange`・`StateChange` を型だけ import し、書き写さない
- [ ] 3 つのフックへ移す。選択の state、`apply*` をガードで包む処理、`setLayoutMode` のガード、編集ロックの操作（`toggleNodeEditLock` など）は `useNodes` に残す
- [ ] ツアーの操作の別名を消し、`useMapTourActions` の戻り値を直接受け取る。並べ替えの処理が移った後に残ったコメントと、使わなくなった import を消す
- [ ] 壊す確認
  - 3 つのフックのそれぞれで、1 つの操作の依存に描画のたびに新しい値を入れる → 1 つ目
  - 6 つの操作（`setNodeLayoutPinned`・`setTreeDirection`・`setLayoutSpacing`・`setLayoutStyle`・`setBranchLayout`・`finalizePinnedNodeMove`）の先頭の確認を 1 つずつ外す、`applyManualMove` と `applyPinnedCoordinateMove` に包む前のものを渡す → 2 つ目の、その操作の行
  - AI の 2 つの操作で、拒まれても成功を返す → `useNodesAiProposals.test.ts` と `useNodesAiStructureProposals.test.ts` の「関連線の選択中は…」
- [ ] 新しい 3 ファイルが `useNodes.ts` を import していないことを検索で確かめる

## Task 4: 配置に依存しない確定（項目 5）

**Files:** 変更 `useNodeLayoutState.ts`。変えずに通すテスト: `useNodeLayoutState.test.ts`・`useNodesEditLock.test.ts`・`useNodesLayoutPinned.test.ts`・`useNodesNote.test.ts`・`useNodesNodeResize.test.ts`

**Interfaces:** `useNodeLayoutState` の戻り値の名前と型は変えない

- [ ] `applyNonStructuralPreview` と `applyPinnedCoordinateMove` を、内部の 1 つの関数を 2 つの名前で返す形にする。自動配置でも受理する理由のコメントを残す
- [ ] 壊す確認
  - 編集ロックの確認を外す → `useNodesEditLock.test.ts` の「ロック中は文書を変える公開関数が…」（`previewNodeNote` が `true` を返す）
  - `preview` の代わりに `commit` を呼ぶ → 「グループ中は表示上の現在値だけを更新し…」と「ピンドラッグ＋ドロップ後リレイアウトは 1 Undo」

## Task 5: 属性の追加の確定（項目 6）

**Files:** 変更 `useNodeAttributeActions.ts`、テスト `useNodeAttributeActions.test.ts`。変えずに通すもの: `useNodesLinks.test.ts`・`useNodesTags.test.ts`・`useNodesSources.test.ts`・`useNodes.test.ts`

**Interfaces:** `commitNodeAddition(result)` は、フックの中だけの関数。4 つの操作の戻り値の型は変えない

- [ ] 固定のテストを足す: URL・出典・マップ間リンクでも、計算は通り、`applyNonStructuralChange` だけが `false` を返すと `locked` になる（今はタグだけ）
- [ ] 4 つの操作の、計算の結果を確定する部分を `commitNodeAddition` にまとめる。計算は、それぞれの操作の中で `getCurrentState()` から行う
- [ ] 壊す確認
  - 拒まれても成功を返す → 4 つの操作のテスト
  - 操作ごとに、描画中に `getCurrentState().nodes` を取っておき、それで計算する → `useNodesLinks.test.ts`・`useNodesTags.test.ts`・`useNodesSources.test.ts` の「同じイベントの中の連続 2 回の追加は…」と、`useNodes.test.ts` の「同じイベント内の連続 2 回の addNodeMapLink は最新 ref から判定する」

## Task 6: マップのメタデータの操作と保存（項目 7・8）

ファイルを移すタスク。

**Files:** 新規 `useMapLibraryMetaActions.ts`・`mapLibraryMetaPersistence.ts`。変更 `useMapLibrary.ts`・`mapLibraryMetaActions.ts`・`useMapLibraryBackupActions.ts`・`useMapLibraryBranchActions.ts`・`useMapLibraryTrashActions.ts`、テスト `useMapLibraryActions.test.ts`・`useMapLibrary.metadata.test.tsx`。変えずに通すもの: `mapLibraryMetaActions.test.ts`（使う関数は残るので import も変わらない）・`useMapLibrary.backup.test.tsx`・`useMapLibrary.deletion.test.tsx`・`useMapLibrary.trash.test.tsx`・`useMapLibrary.operations.test.tsx`

**Interfaces:** Produces

```ts
// useMapLibraryMetaActions.ts
useMapLibraryMetaActions(
  context: Pick<MapLibraryActionContext, "depsRef" | "commitLibrary" | "requirePersistent">,
): { toggleFavorite; archiveMap; unarchiveMap; assignFolder; createFolder; renameFolder; deleteFolder; resetLibraryMeta }
// 8 つの操作の型は、今の useMapLibrary.ts のまま
// mapLibraryMetaPersistence.ts（今の mapLibraryMetaActions.ts の定義のまま）
type StartupLibraryMetaResult
loadStartupLibraryMeta; persistMapOpenedMeta; persistDeletionMeta; persistRestoredMeta; resolveBackupLibraryMeta; readLatestLibraryMeta
```

- [ ] 固定のテストを `useMapLibraryActions.test.ts` に足す
  - 「各フックの操作は再描画後も…」の表に、8 つの操作を加える
  - 「復元の保存処理中は…」に、`resetLibraryMeta` を除く 7 つを加える。復元の途中の `flush` の中から呼び、「マップ一覧が変わりました。バックアップからの復元を確認し直してください。」で拒まれることと、メタデータを書かないことを見る。復元中でなければ保存まで進む見本にする（実在するマップとフォルダー、`unarchiveMap` はアーカイブ済みのマップ）
  - `resetLibraryMeta` は、メタデータが破損した見本で、同じことを別のテストで見る（正常だと、別の理由で拒まれる）
- [ ] 固定のテストを `useMapLibrary.metadata.test.tsx` に足す: 「保護モードでは、8 つの操作をすべて同じ文言で拒む」。操作ごとの表にし、「保護モード中は、お気に入り・フォルダー・アーカイブ情報を変更できません。」を文字列で比べる。`ok` だけを見ると、確認を外しても後の判定が別の文言で拒むので見分けられない
- [ ] 保存の側を `mapLibraryMetaPersistence.ts` へ移し、使う側 4 つの import を直す。`startupMetaWriteWarningNotice` は、このファイルの中だけで使うので export しない。`readLatestLibraryMeta` は、`mapLibraryMetaActions.ts` の `resolveReadyMeta` と `runResetLibraryMeta` も使うので、export して import する
- [ ] `metaProtectedUnavailableNotice` の再 export を消し、使う側は `domain/mapLibrary/mapLibraryMessages.ts` から import する
- [ ] 操作の側を `useMapLibraryMetaActions.ts` へ移す。`context` は分割代入で受け取り、オブジェクトを依存配列に入れない
- [ ] 壊す確認
  - `requirePersistent` を通さず `libraryRef` の今の状態で実行する（復元中の確認を外す） → 足した拒否の 2 つ。`requirePersistent` の中の保存できるモードの確認を外す → 「保護モードでは、8 つの操作をすべて同じ文言で拒む」
  - 次の状態を `commitLibrary` に渡さない → 「お気に入り切替・フォルダー作成…」
  - 依存配列に `context` を入れる → 「各フックの操作は再描画後も…」
- [ ] `mapLibraryMetaPersistence.ts` が `mapLibraryMetaActions.ts` を、`useMapLibraryMetaActions.ts` が `useMapLibrary.ts` を import していないことを検索で確かめる

## Task 7: 保護モードへの移行（項目 9）

**Files:** 変更 `useMapLibrary.ts`・`mapLibraryActionContext.ts`・`useMapLibraryBackupActions.ts`・`useMapLibraryBranchActions.ts`、テスト `useMapLibrary.backup.test.tsx`。変えずに通すもの: `useMapLibraryBranchMove.test.tsx`・`useMapLibraryBranchExtract.test.tsx`・`useMapLibraryActions.test.ts`

**Interfaces:** Produces

```ts
// MapLibraryActionContext に足す。実体は useMapLibrary.ts
enterProtectedMode: (current: PersistentLibraryState, json: string | null, notice: OperationNotice) => void
```

- [ ] 固定のテストを足す: 「復元で保護モードへ移った後は、古いセッションの書き込みが inactive になり、保存済みの本文を変えない」
- [ ] `enterProtectedMode` を作り、`confirmRestore` の該当する部分と `protectAfterBranchMove` を置き換える。`protectedModeFailure` は、今と同じく呼び出し側が作る
- [ ] 2 つのフックで使わなくなった分割代入と import を消す。`advanceSessionNumber` は `useMapLibraryTrashActions.ts` が使うので、`MapLibraryActionContext` に残す
- [ ] 壊す確認
  - `commitLibrary` を外す → 「rollback 不能時は書込直前の最新 JSON を…」と、移動・切り出しの「復元不能では旧セッションを無効にし…」
  - 復元で、`writeLibraryRestore` の直前に読んだ `latest` ではなく、先に読んだ `snapshot` を渡す → 「復元計画中に editor が変われば…」
- [ ] レビューで確かめる: 今のマップの項目を取る → セッション番号を進める → 状態を確定する、の順

## Task 8: 枝の移動と切り出しの準備（項目 10）

**Files:** 変更 `mapLibraryBranchMutation.ts`・`useMapLibraryBranchActions.ts`、テスト `mapLibraryBranchMutation.test.ts`。変えずに通すもの: `useMapLibraryBranchMove.test.tsx`・`useMapLibraryBranchExtract.test.tsx`

**Interfaces:** `rejectBranchMutationBeforeFlush` → `rejectBranchMutation`、入力の `validateBeforeFlush` → `validateTarget`。`prepareBranchMutationAfterFlush` は消す。`prepareBranchMutation` の戻り値の型は変えない

- [ ] `prepareBranchMutation` の固定のテストを足す
  - `validateBeforeFlush` の失敗と flush の競合が重なると、前者の結果を返す
  - 今のセッションが別のセッションなら拒み、一覧を読まない（読めば成功する `readStoredIndex` を渡し、呼ばれないことを見る）
- [ ] 改名して畳む。直接のテストは消さず、`rejectBranchMutationBeforeFlush` の 2 件は `rejectBranchMutation` に、`prepareBranchMutationAfterFlush` の「セッションが無効なときは拒否する」は `prepareBranchMutation` に替える。期待する結果は変えない。コメントは、flush の後に呼ばれる事実に合わせる
- [ ] 壊す確認
  - `validateTarget` と競合の順を入れ替える → 1 つ目
  - 今のセッションの確認を外す、一覧を読んだ後に移す → 2 つ目

## Task 9: flush の登録（項目 11）

**Files:** 変更 `mapLibrarySession.ts`、テスト `mapLibrarySession.test.ts`

**Interfaces:** `registerFlush` の引数と戻り値の型は変えない

- [ ] 固定のテストを足す: 「同じ関数を 2 回登録し、1 回目を解除しても flush が呼ばれる」
- [ ] `guardedFlush` を消し、受け取った関数を登録する。解除は、今と同じく登録のオブジェクトが自分のものかで判定する
- [ ] 壊す確認: 解除を、登録した関数が同じかで判定する → 足したテスト

## Task 10: ダイアログの通知と戻り先（項目 13）

**Files:** 変更 `mapLibraryDialogState.ts`・`useMapLibraryDialogState.ts`、テスト `mapLibraryDialogState.test.ts`・`useMapLibraryDialogBackup.test.tsx`・`useMapLibraryDialogState.test.tsx`（フォルダーの作成の後の画面の確認を 1 行足すだけ）。変えずに通すもの: `components/layout/__tests__/MapLibraryBackupRestoreDialog.test.tsx`

**Interfaces:** Produces

```ts
// mapLibraryDialogState.ts
type SucceededOperation = Extract<MapLibraryOperationResult, { ok: true }> // export しない
noticesForResult(state: DialogState, result: SucceededOperation): MapLibraryDialogNotices // export しない
returnToScreenAfterAction(
  state: DialogState,
  screen: OpenMapLibraryDialogScreen,
  result: MapLibraryOperationResult,
  focusTarget: MapLibraryDialogFocusTarget,
): DialogState
backToScreen(
  state: DialogState,
  screen: OpenMapLibraryDialogScreen,
  focusTarget: MapLibraryDialogFocusTarget,
  alertMessage?: string,
): DialogState
// returnToList・stayWithResult は名前と型を変えない
```

- [ ] 固定のテストを足す: 「stayWithResult は、通知も再試行の失敗も無ければ同じ状態を返す」（参照の一致）、「stayWithResult は、警告と再試行の失敗を alert に並べ、画面とフォーカス先を変えない」、「フォルダーの操作の失敗は、フォルダー管理の画面へ戻して alert に出す」、「returnToList は、通知が無くても sequence を 1 進め、前の alert を空にする」（前の alert がある状態から始める）
- [ ] `backFrom` の戻り先の画面を、すべての画面で固定する。`mapLibraryDialogState.test.ts` の `nextScreenOnBack` の表（「画面 %o の戻り先は %o」）で、同じ行について `backFrom` の結果の `screen` も比べる。表は写さない
- [ ] 固定のテストを `useMapLibraryDialogBackup.test.tsx` に足す: 「バックアップのダウンロード・復元の読み込み・復元の失敗の後は、一覧へ戻る」。3 つの失敗の表にし、`screen` が `{ kind: "list" }` であることと alert を見る
- [ ] `noticesForResult`・`returnToScreenAfterAction`・`backToScreen` にまとめ、`returnToTrashAfterAction`・`returnToFoldersAfterAction`・`returnToScreen`・`backToList`・`backToTrash`・`backToFolders` を消す。`returnToList` は `returnToScreenAfterAction(state, { kind: "list" }, result, focusTarget)` を呼ぶ。直接のテストは、同じ場面を新しい関数に画面を渡して確かめる形にし、期待する状態は変えない
- [ ] 壊す確認
  - `backFrom` の使う側ごとに、別の画面を渡す → 「画面 %o の戻り先は %o」
  - `useMapLibraryDialogState.ts` の使う側ごとに、別の画面を渡す → 3 つの失敗は足した表、ゴミ箱とフォルダーは `useMapLibraryDialogState.test.tsx` の戻り先のテスト
  - `noticesForResult` に「通知が無ければ今の値を返す」を入れる → 「returnToList は、通知が無くても…」
  - `stayWithResult` が常に番号を進める → 1 つ目。再試行の失敗を落とす → 2 つ目と「status 成功時は status に、…」

## Task 11: ダイアログの画面の遷移（項目 12）

**Files:** 変更 `mapLibraryDialogState.ts`・`useMapLibraryDialogState.ts`、テスト `mapLibraryDialogState.test.ts`・`useMapLibraryDialogBackup.test.tsx`・`useMapLibraryDialogState.test.tsx`。変えずに通すもの: `components/layout/__tests__/MapLibraryBackupRestoreDialog.test.tsx`

**Interfaces:** Consumes `returnToScreenAfterAction`・`backToScreen`（Task 10）。Produces

```ts
// mapLibraryDialogState.ts
screenAfter(screen: MapLibraryDialogScreen, change: (state: DialogState) => DialogState): MapLibraryDialogScreen
returnAfterRestore(state: DialogState, result: MapLibraryOperationResult): DialogState
// useMapLibraryDialogState.ts の中だけ。依存は参照の変わらない transition だけ
applyChange(change: (state: DialogState) => DialogState): void
```

- [ ] 固定のテストを `useMapLibraryDialogBackup.test.tsx` に足す
  - (1)「復元の読み込み中に別の画面を開くと、古い結果で画面を変えない」
  - (2)「閉じて別のファイルを読み直すと、先の読み込みの結果を捨てる」。2 つ目の読み込みも待たせ、画面がどちらも読み込み中の間に 1 つ目を終える
  - (3)「読み込み中にお気に入りの保存が失敗しても、読み込みの結果で確認の画面へ進む」
  - (4)「マップの操作は、1 回の実行で 1 回だけ呼ぶ」。マップの操作を呼んでから `applyChange` を使う操作ごとの表にする
- [ ] `useMapLibraryDialogState.test.tsx` の「操作の関数は、再描画や library・maps の差し替えで変わらない」の一覧に、今は無い `archiveMap`・`unarchiveMap`・`prepareBackup`・`downloadBackup`・`selectRestoreFile`・`confirmRestore`・`moveBranchToMap`・`extractBranchToNewMap` を加え、変更前のコードで通ることを確かめる
- [ ] `screenAfter` と `returnAfterRestore`（保護モード・失敗・成功の 3 つ）を直接のテストから作る。`screenAfter` は、画面を変えない `change` で、渡した画面と同じ参照を返す
- [ ] 画面を変えうる更新を、すべて `applyChange` に置き換える。`openDialogScreen`・`close`・`closeSilently`・`back` も使う。`transition` を直接呼ぶのは、`applyChange` の中と `downloadBackup` だけにする
- [ ] `nextScreenOnBack`・`nextScreenAfterActiveDeletion`・`shouldCloseScreenAfterBranchMapOperation` と、フックの中の画面の分岐を消す。直接のテストは、`screenAfter` に `backFrom`・`returnAfterActiveDeletion`・`nextStateAfterBranchMapOperation` を渡す形にする。画面を変えない場面は、渡した画面と同じ参照であることを見る。期待する画面は変えない
- [ ] `downloadBackup` は、一覧への `transition` を操作の前に行い、操作の後は `setState` だけを呼ぶ
- [ ] `readingRef` を消し、入口の判定を画面が `list` かだけにする。`generationRef` と、`await` の後の世代と画面の確認は残す
- [ ] 壊す確認
  - `applyChange` で `transition` を呼ばない → (1) と「同じ読込中の連続選択を拒否し…」。画面が同じでも呼ぶ → (3)。操作を `change` の中で呼ぶ → (4)
  - `applyChange` の依存に、`library` を入れる → 「操作の関数は、再描画や…」
  - 世代の確認を外す → (2)
  - `transition` で `screenRef` に別の画面を入れる → 「バックアップ確認では空本体の名前を保持し…」
- [ ] レビューで確かめる: `downloadBackup` の順。画面を変えない結果で世代を進めないことと、同じ種類の画面へ戻る操作で世代を進めること

## Task 12: 自動保存（項目 14）

ファイルを移すタスク。

**Files:** 新規 `forcedSaveWatch.ts`・`__tests__/forcedSaveWatch.test.ts`。変更 `useMapStorageAutoSave.ts`、テスト `useMapStorageAutoSave.test.tsx`。変えずに通すもの: `useMapPersistence.test.tsx`、`client/src/app/__tests__/pageSaveReload.test.tsx`

**Interfaces:** Produces

```ts
// forcedSaveWatch.ts（今の useMapStorageAutoSave.ts の定義のまま）
type ForcedSaveWatch
forcedStamp; noteForcedRevision; observeForcedSave
// useMapStorageAutoSave.ts の中だけ。依存は空
cancelPendingTimer(): void
```

- [ ] 固定のテストを足す: 「confirmContentRevision の後は、待っていた予約で書かない」。編集して予約した後に `confirmContentRevision` を呼び、`MAP_AUTOSAVE_DEBOUNCE_MS` だけ進めて、書き込みが 0 回であることを見る
- [ ] 強制保存の印の追跡を `forcedSaveWatch.ts` へ移す。`ForcedSave` は中だけの型にする。describe「observeForcedSave」の全件を `forcedSaveWatch.test.ts` へ、件数と名前を変えずに移す
- [ ] `cancelPendingTimer` にまとめる。effect の後始末には使わない。使う 2 つの effect（`handleWriteResultRef` を同期する layout effect と、保存の effect）と、`flushPendingSave`・`confirmContentRevision` の依存に足す。参照が変わらないので、effect が動く時点と 2 つの関数の参照は変わらない
- [ ] `localSaveEnabledRef` と、それを同期する layout effect の依存の `resolveLocalSaveEnabled` を消す
- [ ] 壊す確認
  - `confirmContentRevision` の取り消しを外す → 足したテスト
  - `flushPendingSave` の、保存の禁止での取り消しを外す → 「保存禁止中の flush は unchanged を返し、再許可後も旧予約で書かない」
  - 保存の直前の取り消しを外す → 「デバウンス未満の保存待ちを同期で 1 回だけ書き…」
- [ ] レビューで確かめる: ほかの取り消し（書き込みの競合、effect の保存の禁止、flush の競合・外部の削除・外部の更新）と、`flushPendingSave` の判定の順
- [ ] `forcedSaveWatch.ts` が `react` と `useMapStorageAutoSave.ts` を import していないことを検索で確かめる

## Task 13: 共有のローカルの記録（項目 15）

ファイルを移すタスク。

**Files:** 新規 `shareLocalMetaPersistence.ts`。変更 `useMapEditorShare.ts`、テスト `useMapEditorShare.test.tsx`

**Interfaces:** Produces

```ts
// shareLocalMetaPersistence.ts（今の useMapEditorShare.ts の定義のまま）
presentMetaValue; readMeta; writeMeta; clearMeta
// useMapEditorShare.ts の中だけ。結果の状態と通知の形への反映は persistLocalMeta の中に置く
persistLocalMeta(next: ShareLocalMetaValue): { notice: "success" } | { notice: "error"; message: string }
rejectNotShared(): { ok: false; reason: "not-shared" }
```

- [ ] 固定のテストを足す
  - 共有の開始・リンクの発行・失効・再発行のそれぞれで、保存が容量超過なら、既存の記録と `localMeta` を保持して警告する。API の結果は成功のまま返る。開始・発行・再発行では、`lastIssuedLink` が出ることも見る
  - 「公開を待つ間にストレージが使えなくなると、localMeta が present から read-error に変わる」。最初は記録を読める見本にし、API の応答の前に、`getStorage` を `null` を返すものへ替えて再描画する
  - 「公開を待つ間に渡すストレージを替えると、新しいストレージに書く」。応答の前に、`getStorage` を別のストレージを返すものへ替えて再描画し、元のストレージが変わらないことも見る
  - 「公開を待つ間にマップを切り替えても、始めたマップの記録だけを書く」。見るのはストレージだけで、始めたマップのキーが変わり、切り替えた先のキーが変わらないこと。画面の `localMeta` は固定しない
  - 「未共有で未ログインなら not-shared を返す」。公開・リンクの発行・共有の解除の 3 つ
- [ ] ストレージの読み書きと失敗の変換を移す。`STORAGE_UNAVAILABLE_PERSIST`・`withShareStorage`・`mapLocalMetaWriteResult` は export しない
- [ ] `persistLocalMeta` を、共有の開始・公開・リンクの発行・失効・再発行で使い、`rejectNotShared` を、公開・リンクの発行・共有の解除で使う。一覧の取得の effect と共有の解除の消去では、`persistLocalMeta` を使わない
- [ ] 壊す確認
  - 5 つの操作で `persistLocalMeta` を 1 つずつ外す → その操作の容量超過のテスト（公開は「公開後の保存が %s なら…」）
  - `persistLocalMeta` の `mapId` を、ref から読む最新の値にする → 切り替えのテスト
  - 3 つの操作で、未共有の判定を 1 つずつログインの確認の後に移す → 最後のテスト
  - `read-error` を `localMeta` に反映しない → 「公開を待つ間にストレージが使えなくなると…」（今の read-error のテストは、最初の読み取りで同じ値になっているので落ちない）
  - `getStorageRef.current` を API の `await` の前に読む → 「公開を待つ間に渡すストレージを替えると…」
- [ ] `shareLocalMetaPersistence.ts` が `react` と `useMapEditorShare.ts` を import していないことを検索で確かめる

## Task 14: 既定の API クライアント（項目 17）

**Files:** 新規 `useLazyClient.ts`・`__tests__/useLazyClient.test.ts`。変更 `useMapEditorCollab.ts`・`useShareCommentsController.ts`・`useShareNotifications.ts`・`useShareMentionCandidates.ts`、テスト `useMapEditorCollab.session.test.tsx`。変えずに通すもの: `useMapEditorCollab.connection.test.tsx`・`useMapEditorCollab.initialSync.test.tsx`・`useMapEditorCollab.awareness.test.tsx`・`useMapEditorCollab.dynamicImport.test.tsx`・`useShareNotifications.test.tsx`・`useMapEditorNotifications.test.tsx`・`useSharePanelNotifications.test.tsx`・`useShareMentionCandidates.test.tsx`・`useShareViewerComments.test.tsx`・`useMapEditorComments.test.tsx`

**Interfaces:** Produces

```ts
useLazyClient<T>(injected: T | undefined, create: () => T): () => T
```

- [ ] 固定のテストを足す: `useMapEditorCollab.session.test.tsx` に「チケットを待つ間に再描画しても、取り直さない」。取り直しの応答を待たせたまま再描画し、呼び出しが 1 回であること
- [ ] `useLazyClient` を直接のテストから作る: 注入した値を優先する、1 回だけ作る、描画だけでは作らない、再描画で参照が変わらない。描画中に作らない理由（描画だけのテスト環境に `fetch` が無い）を、`useShareCommentsController.ts` のコメントからこのファイルへ移す
- [ ] 4 つのフックを置き換える。`create` には、モジュールの関数をそのまま渡す。戻り値を受ける変数は、今の名前（共同編集は `resolveApi`、コメントと通知は `resolveClient`）のままにし、`useShareMentionCandidates.ts` でも `resolveClient` にする。`useShareMentionCandidates` の effect の依存は、`api` を戻り値の関数に替える
- [ ] 壊す確認: 使う側で 1 つずつ、`create` に描画のたびに新しい関数を渡す。新しい関数にするのは最初の数回の描画だけにし、その後は同じ関数を渡す（描画の回数を数える）。毎回渡すと、通知のフックでは effect の中の更新と再描画が繰り返され、テストが終わらない見込みのため
  - 共同編集 → 足したテスト
  - 通知 → 「enabled と scope が揃うと 1 回取得する」
  - メンションの候補 → 「reload で参加者を取り直す…」
  - コメント → `useShareViewerComments.test.tsx` の「セッション loading 中は取得せず、ready になってから token 経路で 1 回取得する」

## Task 15: ダイアログの誤り（項目 19）

Task 16 で移す関数が使うので、先に行う。

**Files:**
- 新規 `dialogError.ts`・`__tests__/dialogError.test.ts`
- 変更 `branchExtractDialogState.ts`・`branchMoveDialogState.ts`・`labelReplaceDialogState.ts`・`nodeSplitMergeDialogState.ts`・`useBranchExtractDialog.ts`・`useBranchMoveDialog.ts`・`useLabelReplaceDialog.ts`・`useNodeMergeDialog.ts`・`useNodeSplitDialog.ts`・`useNodeSplitMergeDialogState.ts`・`useExchangeImport.ts`・`useOutlineImport.ts`、`components/layout/` の `BranchExtractDialog.tsx`・`BranchMoveDialog.tsx`・`LabelReplaceDialog.tsx`・`NodeMergeDialog.tsx`・`NodeSplitDialog.tsx`
- テスト `useExchangeImport.test.tsx`。変えずに通すもの: 4 つの状態のテスト、`useOutlineImport.test.tsx`、4 つの機能のフックと `components/layout/` のダイアログのテスト

**Interfaces:** Produces

```ts
type DialogError = { sequence: number; message: string | null }
INITIAL_DIALOG_ERROR: DialogError
nextDialogError(previous: DialogError, message: string | null): DialogError
```

- [ ] 固定のテストを `useExchangeImport.test.tsx` に足す: 「同じ誤りが続いても、そのたびに sequence を進める」。表にし、次のそれぞれを、間に入力を変えずに 2 回起こして、`sequence` が 2 回とも進むことを見る: 文字列の空の入力・XMind のファイルなし・上限超過・解析の失敗・パーサの読み込みの失敗・`reportInputError`
- [ ] `nextDialogError` を直接のテストから作る: 同じ文言でも番号が 1 進む、入力を書き換えない
- [ ] 4 つの状態のファイルの型・初期値・`nextError` を置き換え、別名の型（`BranchExtractError`・`BranchMoveError`・`LabelReplaceError`・`NodeSplitMergeError`）を消す。古くなったときの文言の関数は残す
- [ ] 取り込みの 2 つの `showInputError` を消し、`nextDialogError(state.inputError, message)` を使う。`changeInputError` と、`ExchangeInputError`・`OutlineInputError` は残す。「同じ文言でも sequence を進め、読み上げ直させる（L-166）」というコメントは `dialogError.ts` へ移す
- [ ] 壊す確認
  - `nextDialogError` で番号を進めない → 直接のテストと、「同じ誤りでも読み上げ直せるように…」「失敗メッセージを蓄積する」、`labelReplaceDialogState.test.ts`・`nodeSplitMergeDialogState.test.ts` の「…変更はエラーを空にして sequence を進める」
  - 取り込みの 2 つの使う側で、1 か所ずつ `changeInputError` を使う → 足した表の、その誤りの行と、`useOutlineImport.test.tsx` の「同じ解析のエラーが続いても、そのたびに sequence を進める」
- [ ] `dialogError.ts` に import が無いことを確かめる

## Task 16: ファイルの取り込み（項目 18）

ファイルを移すタスク。

**Files:** 新規 `exchangeImportState.ts`・`__tests__/exchangeImportState.test.ts`。変更 `useExchangeImport.ts`、`components/layout/ExchangeImportDialog.tsx`・`ExchangeImportInputScreen.tsx`（型の import 元）、テスト `useExchangeImport.test.tsx`。`components/map/` の 3 ファイルは `useExchangeImport` だけを import しているので変えない

**Interfaces:** Consumes `nextDialogError`（Task 15）。Produces

```ts
// exchangeImportState.ts。型・初期値・画面の遷移・解析元の比較・applyExchangeParseResult は、今の定義のまま移す
type ExchangeImportScreen; type ExchangeInputError; type ExchangeDialogNotices; type ExchangeImportFocusRequest
type ImportState; type ExchangeParseSource // 今は非公開。フックに残る側も使うので export する
validateExchangeSource(state: ImportState): string | null
// useExchangeImport.ts の requestPreview の中だけ
isCurrentPreview(): boolean // マウント中・同じ世代・自分の番号
```

- [ ] 固定のテストを足す: 「差し替えた後に、古い番号の読み込みだけが失敗しても、誤りを出さない」。`parseExchangeContentImporter.load` を差し替え、1 つ目を失敗させる間、2 つ目は待たせておく
- [ ] `validateExchangeSource` を直接のテストから作る: XMind はバイト列の有無だけ（文字列が空でも、上限を超えていても見ない）、文字列は空と上限超過。文言は文字列で比べる
- [ ] React に依存しない部分を移す。`parseExchangeContentImporter`・`ExchangeParsers`・読み込み失敗の文言・ファイル名から区切りを決める `defaultDelimiterFromFileName` の呼び出しは、`useExchangeImport.ts` に残す
- [ ] 「値の静的 import は無く、parseExchangeContent は import() だけ」に、`exchangeImportState.ts` も `parseExchangeContent`・`xmindCodec` の値と `fflate` を import していないことを足す
- [ ] `requestPreview` を `isCurrentPreview` に置き換え、解析の後の確認と、成功の側の updater の中の確認を消す。失敗の側の updater の、入力の画面かどうかの確認は残す
- [ ] `changeInputError`・`clearDialogNotices`・`showInsertFailure` は、`useOutlineImport.ts` の同じ関数とまとめない
- [ ] 壊す確認
  - `isCurrentPreview` から、マウント中の確認を外す → 「import 完了前に unmount しても…」。世代 → 「import() が reject しても、世代が変わっていれば…」。番号 → 足したテスト
  - 解析の前の、解析元の確認を外す → 「await 中の setFile で…」「await 中に delimiter が…」
  - 解析中の印を、自分の番号でなくても下ろす → 「import 待ちにファイルを差し替えて…」
- [ ] レビューで確かめる: 成功の側の、入力の画面のままかの確認が残っていること
- [ ] `exchangeImportState.ts` が `react` と `useExchangeImport.ts` を import していないことを検索で確かめる

## Task 17: ツアーの編集の通知（項目 20）

**Files:** 変更 `useMapTourEditor.ts`、テスト `useMapTourEditor.test.ts`。変えずに通すもの: `components/layout/__tests__/TourEditorDialog.test.tsx`

**Interfaces:** `reportOutcome(result, successMessage): result is 成功の型` は、フックの中だけの関数

- [ ] 固定のテストを足す: 「ツアーの作成に失敗したら、focusRequest を変えない」。ツアーが無い状態で開き、`focusRequest` が `title` のまま失敗させる
- [ ] 9 つの操作の、結果を通知にする部分を `reportOutcome` にまとめる。編集できるか・ステップが選ばれているかの確認は、各操作の先頭に残す。選択と下書きの更新は、`true` のときだけ同じイベントの中で行う
- [ ] 壊す確認
  - 9 つの操作の成功の文言を 1 つずつ変える → その操作の成功のテスト
  - `reportOutcome` が、失敗でも `true` を返す、警告を出さない → 「%s の %s が %s を返すと下書きを保ち警告する」
  - `submitCreateTour` で、`reportOutcome` の戻り値を見ない → 「ツアーの作成に失敗したら…」
  - `submitAddStep` で、`stepId` が無くても選択を変える → 「追加したステップを選択し、ID が返らなければ…」

## Task 18: アウトラインの編集の判定（項目 21）

**Files:** 変更 `useOutlineEditorActions.ts`、テスト `useOutlineEditorActions.test.tsx`。変えずに通すもの: `components/outline/__tests__/OutlineEditor.test.tsx`

**Interfaces:** フックの中だけの `mayEdit(id: number, ignoreEnabled: boolean): boolean`・`mayChangeStructure(ignoreEnabled: boolean): boolean`

- [ ] 固定のテストを足す。準備は今の `setup` を使う
  - (1)「重複した ID のときは選択しない」
  - (2)「孤立したノードがあっても、選択とラベルの編集を始められる」
  - (3)「有効なときに受け取った select と beginEdit を、無効になった後に呼んでも、selectNode を呼ばない」。下書きは無効になると別の処理でも消えるので、`selectNode` を見る
  - (4)「無効の間に beginEditCore で始めた編集を取り消しても、有効に戻ったときにフォーカスを要求しない」
  - (5)「無効のときは、%s は API を呼ばない」。`addRoot`・`addChild`・`addSibling`・`move`・`changeIndent`・`deleteSelected` の表
  - (6)「無効でも、%s は API を呼ぶ」。同じ 6 つの Core の操作の表。(5) と同じ見本を使い、有効なら成功するものにする（ノード 2 を選べば、`move("up")` と `changeIndent("indent")` も実行できる）
- [ ] 4 つの判定を 2 つにし、`select` に直接書かれた条件を `mayEdit(id, false)` に替える。学習中の拒否は `runBeginEdit` に残す
- [ ] 壊す確認
  - `mayEdit` から重複の確認を外す → (1)。壊れた構造の確認を足す → (2)
  - `select` と `beginEdit` で、1 つずつ `ignoreEnabled` を逆に渡す → (3)。`mayEdit` が `latest.current` ではなく描画時の値を読む → (3)
  - `cancelEdit` で逆に渡す → (4)
  - `addRelated`（`mayChangeStructure` と `mayEdit` の 2 か所）・`runAddRoot`・`runMove`・`runChangeIndent`・`runDeleteSelected` で、1 か所ずつ逆に渡す → (6) のその操作の行。`addRelated` 以外は (5) の行も落ちる
  - 学習中の確認を `mayEdit` へ移す → 「learningActive 中は構造操作不可だが選択は可能」

## Task 19: 音声入力の状態（項目 22）

**Files:** 変更 `useVoiceInput.ts`、テスト `useVoiceInput.test.tsx`

**Interfaces:** フックの中だけの `updateListening(value: boolean): void`（依存は空）

- [ ] 固定のテストを足す。1〜3 つ目は、`start()` の前に、`act` の中で `refreshVoiceAvailability()` を待つ（ブラウザー音声があると `speechSupported` は最初から `true` なので、それを待っても STT の可否が届いたことにならない）
  - 「可否検査後にブラウザー音声が利用できなくなっても、サーバー STT があれば聞き取り中になる」。`createInstance` が 1 回目だけ認識を返す形と、`createServerSttMocks` を組み合わせる
  - 「ブラウザー音声の開始例外の後、サーバー STT へ切り替えられたら聞き取り中を保つ」
  - 「可否検査後にブラウザー音声が使えず、サーバー音声も始められなければ、聞き取り中にしない」。STT は使えるが、録音手段が無い見本にする
  - 「サーバー音声の文字起こしに失敗したら、聞き取り中をやめて network を通知する」。`createServerSttMocks` の `transcribe` が失敗を返す
- [ ] `listeningRef` と `listening` を一緒に変える所を置き換える。アンマウントのときの、ref だけの更新は残す
- [ ] 壊す確認
  - `updateListening` で ref を変えない → 「listening 中の再 start は no-op」。state を変えない → 「途中結果を表示して消せる。…」
  - 認識を作れないときの `true` を外す → 1 つ目。切り替えの成功の後に `false` に戻す → 2 つ目。最初からサーバーの経路の `true` を外す → 「Web Speech 非対応で STT 利用可なら…」
  - `adapter.start()` の後に `updateListening(true)` を呼ぶ → 2 つ目
  - サーバーの経路で、`await` の前に `true` にする → 認識を作れないときは 3 つ目。最初からサーバーの経路は「サーバー STT が利用可能でもブラウザーに録音手段が無ければ開始を拒否する」
  - `ensureServerSession` の `onFailure` の置き換えを外す → 4 つ目

## Task 20: 配置の補助の設定（項目 23）

**Files:** 変更 `useLayoutSnapPrefs.ts`、テスト `useLayoutSnapPrefs.test.tsx`。変えずに通すもの: `useMapHeaderLayoutControls` を使うテスト

**Interfaces:** 戻り値と引数は変えない。Consumes `subscribeStorageEvent`（`@/services/persistence/storageEventHub`）

- [ ] 固定のテストを足す: 「全消去のイベントで読み直す」（保存値を別の値に替えてから、`key` が `null` のイベントを出す）、「渡すストレージを替えると、その値になる」、「保存値が壊れた後のイベントでは、画面の値を保つ」（最初の保存値は、既定値と違うものにする）
- [ ] 「再描画ではストレージを読まない」を足し、変更前のコードで失敗すること（RED）を確かめる。引数には同じストレージを渡し続ける
- [ ] 初期値の読み取りを `useState` の初期化の関数へ移し、イベントの登録を `subscribeStorageEvent` に替える。ストレージが変わったときに読み直す effect は残す
- [ ] 壊す確認
  - `key` が `null` のときも無視する → 1 つ目。読み直す effect を外す → 2 つ目。読めないときに既定値へ戻す → 3 つ目。初期化の関数に入れない → 「再描画ではストレージを読まない」
  - イベントの登録を外す → 「storage イベントで別タブの変更を再読取する」

## Task 21: 使われていない中継と例外（項目 24）

**Files:** 変更 `aiAssistDialogApply.ts`・`useAiAssistDialog.ts`・`nodeMergePreview.ts`、`client/lint/layer-imports.mjs`・`client/lint/check-layers.mjs`、テスト `aiAssistDialogApply.test.ts`。変えずに通すもの: `useAiAssistDialog.test.ts`・`nodeMergePreview.test.ts`

- [ ] `aiAssistDialogApply.test.ts` の、文言が「置き換え」を含むかの確認を、`AI_NOTE_TOO_LONG_APPLY_MESSAGE` の全文を文字列で比べる確認に替える
- [ ] `aiAssistNoteTooLongApplyMessage` を消し、使う側を `AI_NOTE_TOO_LONG_APPLY_MESSAGE` にする
- [ ] `nodeMergePreview.ts` の `describeMergeTaskAttributes` の再 export を消す。このファイルの中で使っていれば、import は残す
- [ ] `layer-imports.mjs` の `hooks/useMapLibraryDialogState.ts` の例外を消し、`npm run test:layers` で「例外のファイル・シンボル・型指定を限定する」だけが失敗することを確かめる。「本体の実ファイルに適用し、違反・構文エラーがない」が通れば、この例外は使われていない。続けて `check-layers.mjs` の同じ行を消し、全部通ることを確かめる
- [ ] 壊す確認: `useAiAssistDialog.ts` で `AI_APPLY_FAILED_MESSAGE` を使う → `useAiAssistDialog.test.ts` の、`note-too-long` の行と、`applyError` を見るテスト

## Task 22: 文書と検証

**Files:** 変更 `docs/architecture/hooks.md`・`state.md`・`overview.md`・`domain.md`・`cross-map.md`・`sharing.md`・`ai-ideation.md`・`components.md`、`docs/README.md`、`docs/specifications/api.md`・`features.md`・`data-model.md`、`docs/development/developer-guide.md`、`client/README.md`、`ROADMAP.md`、`docs/roadmap-history.md`、古い名前が残る `client/src` のコメントとテストの題名

- [ ] `docs/architecture/hooks.md`
  - `useNodes.ts` の項に、`useNodeSelectionActions.ts`・`useNodePlacementActions.ts`・`useAiProposalActions.ts` を足す。複製と貼り付けは `applyStateChange` と `applySubtreeCopy`、箇条書きと部品は `applySubtreeInsertion` を通る、に直す
  - `useRelationGroupActions.ts` を `selectRelation`・`selectGroup` の正本とする 2 か所を、公開する操作（ノードの選択も空にする側）は `useNodeSelectionActions.ts` が持つ、に直す
  - `useMapLibrary.ts`・`mapLibraryMetaActions.ts` の項に、`useMapLibraryMetaActions.ts` と `mapLibraryMetaPersistence.ts` を足し、操作の列挙を合わせる
  - `mapLibraryDialogState.ts` の項の、関数の列挙を合わせる
  - 自動保存の項に `forcedSaveWatch.ts`、取り込みの項に `exchangeImportState.ts` を足す。`useLazyClient.ts`・`shareLocalMetaPersistence.ts`・`dialogError.ts` の項を足す
  - 並べ替えの Escape の説明を、`MapStage` が進行中のすべてのジェスチャーの判定（`hasActiveGesture`）を渡す事実に合わせる
  - 依存可能レイヤーの項から UI の例を消し、Hooks から UI への参照は無いと書く
- [ ] `docs/architecture/overview.md`: 依存表の Hooks → UI を × にし、脚注から `useMapLibraryDialogState.ts` の例を消す
- [ ] `docs/architecture/state.md`
  - 枝の複製・コピーと貼り付け・箇条書きからの追加の節の、確定と採番の関数の名前を直す
  - 枝の別マップへの移動の節の `protectAfterBranchMove` を `enterProtectedMode` に直す
  - ノードだけの削除の節の「構造確定」: `applyTreeChangeWithOutcome` を `applyStateChangeWithOutcome` に、`applyTreeChange` を `applyStateChange` に直す
  - 関連線とグループ・配置の様式の「責務の分担」に `nodeMapStateLifecycle.ts` と `useNodePlacementActions.ts` を足し、`selectRelation`・`selectGroup` の持ち主を直す
  - 自動保存の説明の、保存の状態の件数を消す
- [ ] `docs/architecture/domain.md` に `nodeMapStateLifecycle.ts`、`sharing.md` に `shareLocalMetaPersistence.ts` を足す。`cross-map.md` の、メタデータの永続化のファイルの列挙と図の `mapLibraryMetaActions` の箱に `mapLibraryMetaPersistence.ts` を足す
- [ ] `client/README.md` の、同じメタデータのファイルの列挙を直し、保存の状態の件数を消す
- [ ] `docs/specifications/api.md` の `deleteNodeOnly` の節: `applyTreeChangeWithOutcome` を `applyStateChangeWithOutcome` に、`applyTreeChange` を `applyStateChange` に直す
- [ ] `docs/specifications/api.md` の 12・15.3・15.4 節: `MapSaveStatus` の列挙に `conflict`・`externallyDeleted` を足し、保護モードを拒む場所とアーカイブの操作の実装の置き場所を `useMapLibraryMetaActions.ts` に直す
- [ ] 前から実際と違う説明を直す: `domain.md`・`features.md`・`data-model.md` の採番の関数（複製・貼り付け・分割・親の挿入）、`state.md` と `features.md` の統合の確定、`hooks.md` の `treeChangeOutcome.ts` を通す操作、`docs/README.md`・`components.md`・`features.md` の保存の状態
- [ ] `ai-ideation.md` の `applyAiStructureProposals` の置き場所と、`docs/development/developer-guide.md` のノードを編集する流れを、今の構成に合わせる
- [ ] 消した・改名した名前を、`docs/architecture/`・`docs/specifications/`・`docs/development/`・`client/README.md`・`client/src`（コメントとテストの題名も）で検索する（`docs/superpowers/` と `docs/roadmap-history.md` の過去の記録は変えない）
  - 単語の全体が一致する検索で 0 件になるもの: `protectAfterBranchMove`・`rejectBranchMutationBeforeFlush`・`prepareBranchMutationAfterFlush`・`validateBeforeFlush`・`guardedFlush`・`nextScreenOnBack`・`nextScreenAfterActiveDeletion`・`shouldCloseScreenAfterBranchMapOperation`・`returnToTrashAfterAction`・`returnToFoldersAfterAction`・`backToTrash`・`backToFolders`・`returnToScreen`・`readingRef`・`localSaveEnabledRef`・`BranchExtractError`・`BranchMoveError`・`LabelReplaceError`・`NodeSplitMergeError`・`showInputError`・`mayEditIgnoringEnabled`・`mayChangeStructureIgnoringEnabled`・`aiAssistNoteTooLongApplyMessage`
  - 名前は残るので、説明している処理が移っていないかを 1 件ずつ見るもの: `useNodes`・`mapLibraryMetaActions`・`useMapLibrary`・`useMapStorageAutoSave`・`useMapEditorShare`・`useExchangeImport`・`useRelationGroupActions`・`applySubtreeInsertion`・`backToList`（`components/layout/` の同じ名前は別のもの）
- [ ] `ROADMAP.md` の「現在地」と「最終更新」を更新する。完了した内容はこの変更（#228）にし、リファクタリングの残りは components にする。今の #227 の内容は `docs/roadmap-history.md` の「改善と検証の記録」の先頭へ移す。履歴に同じ番号の「PR #228」があるので、かんばんの番号には「PR」を付けない
- [ ] `client` で `node ../.claude/dev-flow/unused.cjs` を実行し、始める前と比べて、循環が 0 件のままで、使われない export が増えていないことを確かめる
- [ ] この変更で足した固定のテストの準備をまとめて見直し、同じ準備の写しがあれば、そのファイルの補助にまとめる。`useNodesRelationsGroups.test.ts`（Task 1・2）と `useMapLibraryDialogBackup.test.tsx`（Task 10・11）は、2 つのタスクが続けて足すので必ず見る。期待値と件数は変えない。準備だけを変えたテストも、見本が変わったら、そのタスクの「壊す確認」をやり直す
- [ ] `client` で `npm run verify` を実行し、始める前との件数の違いを、足したテストと置き換えたテストで説明できることを確かめる
