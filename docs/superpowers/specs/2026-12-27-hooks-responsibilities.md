# hooks の規則の重複をまとめ、責務ごとに分ける

## 目的

`client/src/hooks` で、片方だけ直すと食い違う処理の重複をまとめ、変わる理由の違う処理を分ける。画面の動作・文言・保存する値・通信の内容・Undo の単位は変えない。利用者に見える動作の差として許すものは無い。

パスは、特記が無ければ `client/src/hooks/` からの相対。`domain/`・`services/`・`components/` は `client/src/` からの相対。

## 守ること

項目に書いた条件のほか、すべての項目で次を守る。

- **依存の向き**: hooks は services・domain・config・types だけを使う。新しい domain の関数は hooks を参照しない。`import` の循環を作らない。型だけの `import` も含めて、移した先から元のファイルを参照しない。
- **コールバックの参照**: 今、再描画しても変わらない関数は、変わらないままにする。毎回新しく作られるオブジェクト（`MapLibraryActionContext` など）は分割代入で受け取り、依存配列にはその中の安定した値だけを入れる。
- **ref**: 最新の値を ref に入れるのは、今と同じく layout effect かイベントの処理の中だけ。描画中に ref を読み書きしない。
- **updater**: `setState` に渡す関数の中で、外の状態を変えたり、採番や保存を行ったりしない。1 つのイベントの中で続けて呼んでも前の更新が残るよう、今の関数形式を保つ。
- **effect**: 項目に書いたもの以外は、宣言の順・依存配列・後始末を変えない。例外として、新しく作る `useCallback` の関数や、分けたフックが引数で受け取る関数を中で使うときは、依存に足す（eslint は、依存が空の `useCallback` も変わらないとはみなさない）。足してよいのは、参照が変わらないか、置き換える前の依存が変わるときだけ変わる関数だけ。`useCallback` の依存も同じ。
- **Undo の単位**: 1 つの操作で履歴に積む回数を変えない。操作が拒まれたときは、ノード・選択・履歴・Redo を変えない。
- **lint**: `react-hooks` の規則と React Compiler の警告を、無効化のコメントで避けない。

## 決めたこと

### ノードとマップの状態

新しい `domain/map/nodeMapStateLifecycle.ts` に、ノードの増減に合わせて `relations`・`groups`・`branchLayouts` を一緒に直す 3 つの関数（1・2・3 で使う）と、閉じたものだけを選ぶ関数（1 で使う）を置く。中では今の `domain/map/relationGroupLifecycle.ts` と `domain/map/branchLayoutLifecycle.ts` を呼ぶ。どれも入力を書き換えず、返す状態には 3 つのキーを常に書く（空なら `undefined`）。キーを省くと、呼び出し側の展開で古い配列が残るため。

#### 1. 枝の複製と貼り付け

- 今の場所: `useNodeSubtreeActions.ts` の `duplicateSubtree` と `pasteSubtree`、`domain/nodes/nodeBranchMove.ts` の `transferNodeBranch` の移動先の側。
- 問題: 閉じた関連線・グループ・枝の配置を新しい ID で写す手順が 3 か所にある。写す対象を増やすときに、1 か所だけ漏れうる。
- 写す手順は次の関数にまとめ、3 か所から使う。

  ```ts
  appendCopiedSubtree(
    target: NodeMapState,
    source: RelatedEntities,
    nodes: Node[],                              // 写した枝を足した後の全ノード
    nodeIdMapping: ReadonlyMap<number, number>, // 元の ID → 新しい ID
    allocateIds: AllocateEntityIds,
  ): NodeMapState
  ```

- コピー（`domain/clipboard/subtreeClipboardCodec.ts` の `encodeSubtreeClipboard`）と、範囲を選んだ JSON の書き出し（`components/map/MapEditor.tsx` の `getScopedSnapshot`）にも、同じ ID どうしの対応表を作って閉じたものだけを選ぶ写しがある。写す側だけをまとめても、ここで漏れれば貼り付けられないので、次の関数にまとめて 2 か所から使う。

  ```ts
  selectClosedEntities(
    state: RelatedEntities,
    nodeIds: Iterable<number>,
  ): RelatedEntities
  ```

  - 今の 2 か所は、同じ 2 つの関数を同じ対応表で呼ぶ。違いは、コピーでは元の 3 つが無いことがある点だけで、`{}` を渡せば同じ結果になる。空なら、どちらも今と同じく `undefined` になる。
  - 保存・コピーする文字列は 1 文字も変えない。項目を省くかどうかと並びは、今と同じく `encodeSubtreeClipboard` と `encodeMapDocumentJson` が決める。コピーでは、選んだ後の `validateSubtreeClipboardNodes` を残す。書き出しでは、クリックのときに計算することと、`useCallback` の依存を変えない。
- 3 つを表す型は `nodeMapStateLifecycle.ts` の `RelatedEntities`（`Pick<NodeMapState, "relations" | "groups" | "branchLayouts">`）の 1 か所にし、export して、`resolveSource` の戻り値と `encodeSubtreeClipboard` の引数でも使う。`copySubtree` は 3 つを詰め直さず、最新の状態をそのまま渡す。`encodeSubtreeClipboard` が読むのは 3 つだけなので、文字列は変わらない。対象を増やすときに、詰め直しで漏れないようにするため。
- フックの中では、状態の確定と選択を `applySubtreeCopy(insert, resolveSource)` にまとめる。`insert` は最新の状態・間隔・採番の関数から挿入の結果か `null` を返す。`resolveSource` は写す元を返す。複製は最新の状態、貼り付けは `data`。
- 条件:
  - 採番は、ノード → 関連線 → グループの順。関連線・グループの採番には、写した枝を足した後の全ノードと、`target` の関連線・グループを使用中として渡す。ノードの採番には、今と同じく、挿入の関数が渡す `occupied` と、`target` の関連線・グループを使う。`transferNodeBranch` で関連線・グループの採番に渡すのは、リンクの付け替えと配置を終えた後のノード。
  - `applySubtreeCopy` は `nodeIdAllocator.nextAvailableEntityIds` を直接使う。`allocateEntityIds` は、コールバックが受け取る状態ではなく `getCurrentState()` の関連線・グループを読む。写す手順が読む状態を 1 つにするため、置き換えない。
  - 複製で写す元は、`applyStateChange` のコールバックが受け取る状態から取る。描画時の値や `getCurrentState()` を先に読んだ値を使うと、同じイベントの直前の変更が漏れる。
  - 失敗したら `null` を返し、選択も履歴も変えない。使った ID は巻き戻さない。選択は、確定した後に 1 回だけ `selectOnly(新しい根)` にする。
  - `duplicateSubtree` と `pasteSubtree` は `applySubtreeCopy` に依存し、`applySubtreeCopy` の依存は、今の 2 つと同じ `applyStateChange`・`nodeIdAllocator`・`setSelection` だけにする。参照が変わる時点は変わらない。
- `insertSubtree` と `insertForest` が使う `applySubtreeInsertion` とは、まとめない。こちらは `applyTreeChange` を通り、自動配置に確定済みの状態の設定を使う。部品と森には、写す関連線が無い。
- `transferNodeBranch` の移動元の側は、2 の関数を使わない。`pruneSourceAfterBranchMove` は、移す枝と交わるグループを丸ごと消す別の規則である。

#### 2. ノードの削除

- 今の場所: `useNodeStructureActions.ts` の `deleteNode` と `deleteNodeOnly`。
- 問題: 関連線・グループ・枝の配置の掃除と、確定した後の選択の掃除が、2 つに同じ形で書かれている。
- 掃除は `removeNodesFromState(state: NodeMapState, nodes: Node[], removedIds: readonly number[]): NodeMapState` に、選択の掃除はフックの中の `pruneSelectionToRemaining()` にまとめる。`nodes` は削除した後の全ノード。
- 条件: 残すノードの計算とロックの確認は、それぞれの操作に残す。`pruneSelectionToRemaining` は、確定に成功した後だけ呼び、呼ばれた時点の `getCurrentState()` から残ったノードを読み、`setSelection` は関数形式で更新する。既存の `pruneSelectionToVisible` は使わない。計算は同じだが、`useNodeStructureActions` に渡す関数が 1 つ増え、新しく作れば引数は増えない。`deleteNode` は値を返さず、`deleteNodeOnly` は失敗の理由を返す違いを残す。

#### 3. ノードの統合

- 今の場所: `useNodeStructureActions.ts` の `mergeNodes` と、`domain/aiAssist/aiStructureProposalApply.ts` の `applyMergePair`。
- 問題: 統合した後に、関連線・グループ・枝の配置を残る側へ移す手順が、手動の統合と AI の提案の適用の 2 か所にある。
- `applyNodeMergeToState(state: NodeMapState, merged: { nodes: Node[]; survivorId: number; absorbedIds: readonly number[] }): NodeMapState` にまとめる。
- 条件: 計画を作り直して見比べる手順（`planNodeMerge` → `isSameNodeMergePlan` → `computeNodeMerge`）は、それぞれに残す。失敗の理由が違う。手動は、計画か統合の計算の失敗の理由、または `plan-changed` を返し、確定できなければ `placement-failed` を返す。AI は、どの失敗も `placement-failed` を返す。

#### 4. `useNodes.ts` の分割

- 問題: 選択・配置・AI の提案の適用が、ノードの編集と同じ関数にある。変わる理由が違う。
- 次の 3 つのフックへ移す。それぞれ `Return` の型を export し、今ある下位のフックと同じ形で `UseNodesReturn` に加える。
  - `useNodeSelectionActions.ts`: `selectNode`・`selectRelation`・`selectGroup`・`toggleNodeSelection`・`selectNodeRange`・`setSelectionFromMarquee`・`clearSelection`・`pruneSelectionToVisible`・`restoreSelection`。入力は `setSelection`・`clearNonNodeSelection`・`selectRelationOnly`・`selectGroupOnly`・`getCurrentState`。
  - `useNodePlacementActions.ts`: `commitManualNodes`・`moveNode`・`setNodeLayoutPinned`・`setTreeDirection`・`setLayoutSpacing`・`setLayoutStyle`・`setBranchLayout`・`movePinnedNode`・`finalizePinnedNodeMove`。入力は、ガードで包んだ `applyManualMove`・`applyTreeChange`・`applyPinnedCoordinateMove`、`isNodeMutationBlocked`、包まれていない `setTreeDirection`・`setLayoutSpacing`・`setLayoutStyle`・`setBranchLayout`・`relayoutAfterPinnedMove`。
  - `useAiProposalActions.ts`: `applyAiProposals`・`applyAiStructureProposals`。入力は `getCurrentState`・`applyNonStructuralChange`・`applyStateChange`・`allocateEntityIds`。
- 条件:
  - 選択の state は `useNodes` に残す。`useRelationGroupActions` が選択中のノードを使うので、順は「選択の state → `useRelationGroupActions` → 選択の操作」。
  - `useNodeLayoutState` の `apply*` の操作をガードで包む処理は `useNodes` に残し、1 つにまとめない。`applyNonStructuralPreview` だけは、リサイズが自分で使うので、リサイズ中かどうかを見ない。
  - `setLayoutMode` は、リサイズ中だけを拒む別の規則なので `useNodes` に残す。
  - `setNodeLayoutPinned`・`setTreeDirection`・`setLayoutSpacing`・`setLayoutStyle`・`setBranchLayout`・`finalizePinnedNodeMove` の先頭にある `isNodeMutationBlocked()` の確認は、移した先の同じ場所に残す。`setNodeLayoutPinned` と `setBranchLayout` は、この確認で拒んだら `invalid` を返す。`setNodeLayoutPinned` で確認を省き、包んだ `applyTreeChange` に任せると、理由が `placement-failed` に変わる。
  - `setNodeLayoutPinned` は、変化が無ければ成功を返す。
  - AI の提案の照合と確定は、同じ最新の状態で行う。拒まれたら `rejected` を返し、履歴に積まない。
  - `useNodes` の戻り値の名前と型を変えない。
- 引数の型を新しいファイルに書き写さないよう、`useNodeLayoutState.ts` の `NodeChange` を export し、`useNodeAttributeActions.ts` と `useNodeResizeActions.ts` にある写しも、型だけの import に替える。3 つはどれも `(currentNodes: readonly Node[]) => Node[] | null` で、`Node` も同じ `types/node.ts` の型。`useNodeLayoutState.ts` は、この 2 つも `useNodes.ts` も参照していないので、循環しない。
- あわせて、ツアーの操作に付けている、同じ意味の別名を消し、`useMapTourActions` の戻り値を直接受け取る。並べ替えの処理が移った後に残ったコメントも消す。

#### 5. 配置に依存しない確定

`useNodeLayoutState.ts` の `applyNonStructuralPreview` と `applyPinnedCoordinateMove` は本体が同じなので、内部の 1 つの関数を 2 つの名前で返す。名前は、`useNodes` のガードが違うので残す。`applyManualMove` は自動配置を拒む別の規則なので含めない。どちらの参照も、今と同じく変わらない。

#### 6. 属性の追加

`useNodeAttributeActions.ts` の `addNodeLink`・`addNodeTag`・`addNodeSource`・`addNodeMapLink` の、計算の結果を確定する部分を、内部の `commitNodeAddition(result)` にまとめる。

- 計算は、それぞれの操作の中で、呼ばれた時点の `getCurrentState()` から行う。同じイベントで 2 回足したとき、2 回目は 1 回目の結果から判定する。
- 計算の失敗はその理由を、確定の拒否は `locked` を返す。計算に失敗したら `applyNonStructuralChange` を呼ばない。
- 戻り値の型は、操作ごとの型（`AddNodeLinkOutcome` など）のままにする。

### マップ一覧

#### 7. メタデータの操作（`useMapLibrary.ts`）

- 問題: `useMapLibrary` に、起動・切り替えと、お気に入り・フォルダーの操作が同居している。ほかの操作は、削除・枝・バックアップのフックに分かれている。
- 新しい `useMapLibraryMetaActions.ts` へ、`applyMetaAction` と、`toggleFavorite`・`archiveMap`・`unarchiveMap`・`assignFolder`・`createFolder`・`renameFolder`・`deleteFolder`・`resetLibraryMeta` を移す。入力は `MapLibraryActionContext` のうち `depsRef`・`commitLibrary`・`requirePersistent`。
- 条件:
  - 順は「復元中か → 保存できるモードか → 計算と保存 → 次の状態があれば確定」。次の状態が無ければ確定しない。
  - context は描画のたびに新しいので、依存配列に入れない。8 つの関数の参照は、再描画しても変わらない。

#### 8. メタデータの保存（`mapLibraryMetaActions.ts`）

- 問題: 利用者の操作の判定と、マップの操作に伴う保存が同じファイルにある。
- 新しい `mapLibraryMetaPersistence.ts` へ、`loadStartupLibraryMeta`・`persistMapOpenedMeta`・`persistDeletionMeta`・`persistRestoredMeta`・`resolveBackupLibraryMeta`・`readLatestLibraryMeta`・`startupMetaWriteWarningNotice`・`StartupLibraryMetaResult` を移す。`run*` の操作と、`resolveReadyMeta`・`resolveTargetMap`・`saveMetaChange`・`LibraryMetaActionOutcome` は残す。
- 依存は `mapLibraryMetaActions.ts` → `mapLibraryMetaPersistence.ts` の一方向。`metaProtectedUnavailableNotice` の再 export を消し、使う側は `domain/mapLibrary/mapLibraryMessages.ts` から直接 import する。
- 保存の関数どうしはまとめない。`2026-12-25-shared-helpers.md` で、そのまま残すと決めている。

#### 9. 保護モードへの移行

- 今の場所: `useMapLibraryBackupActions.ts` の `confirmRestore` と、`useMapLibraryBranchActions.ts` の `protectAfterBranchMove`。
- 問題: 復旧できない失敗の後に、古いセッションを止めて保護モードへ移す手順が 2 か所にある。古いセッションの書き込みは、番号と、保護モードでは一覧が無いことの 2 つで止めている。片方で番号を進め忘れると、この二重の守りの 1 つが欠ける。
- `useMapLibrary.ts` の `enterProtectedMode(current: PersistentLibraryState, json: string | null, notice: OperationNotice): void` にまとめ、`MapLibraryActionContext` に加える。保護モードへ移った失敗の結果（`protectedModeFailure`）は、今と同じく呼び出し側が作る。
- 条件: 順は「今のマップの項目を取る → セッション番号を進める → 状態を確定する」。復元では、書き込む直前に読んだ最新の本文を渡す。参照は再描画しても変わらない。

#### 10. 枝の移動と切り出しの準備（`mapLibraryBranchMutation.ts`）

- 問題: `rejectBranchMutationBeforeFlush` と `validateBeforeFlush` は、名前とコメントに反して flush の後に呼ばれる。今のセッションの確認も、続けて 2 回行っている。
- `rejectBranchMutation` と `validateTarget` に改名し、コメントを直す。`prepareBranchMutationAfterFlush` は `prepareBranchMutation` に畳み、確認は、保存済みの一覧を読む前の 1 回だけを残す。
- 条件: 判定の順は「flush の前のセッション → `validateTarget` → 競合 → 保存の失敗 → 今のセッション → 保存済みの一覧」。今のセッションが違えば、一覧を読まない。

#### 11. flush の登録（`mapLibrarySession.ts`）

`registerFlush` の中で、受け取った関数を呼んで同じ結果を返すだけの `guardedFlush` を消し、受け取った関数を登録する。解除は、今と同じく登録のオブジェクトが自分のものかで判定する。同じ関数を 2 回登録したとき、1 回目の解除が 2 回目を外さない。

#### 12. ダイアログの画面の遷移

- 今の場所: `useMapLibraryDialogState.ts` と `mapLibraryDialogState.ts`。
- 問題: 次の画面を決める規則が、状態を返す関数と、画面だけを返す写し（`nextScreenOnBack`・`nextScreenAfterActiveDeletion`・`shouldCloseScreenAfterBranchMapOperation` と、フックの `confirmRestore`・`finishTrashTransition` の中の分岐）の 2 組ある。食い違うと、画面と `screenRef` がずれ、古い読み込みの結果を捨てられなくなる。
- 写しを消し、次の形にする。
  - `mapLibraryDialogState.ts` に `screenAfter(screen: MapLibraryDialogScreen, change: (state: DialogState) => DialogState): MapLibraryDialogScreen` を置く。初期の状態の画面だけを差し替えて `change` を呼び、結果の画面を返す。
  - フックの `applyChange(change)` は、`screenAfter(screenRef.current, change)` が今と**同じ参照でないとき**だけ `transition` を呼び、続けて `setState(change)` を呼ぶ。画面を変えうる更新はすべてこれを使う（`openDialogScreen`・`close`・`closeSilently`・`back` も含む）。ほかに `transition` を直接呼ぶのは `downloadBackup` だけ。
  - 復元の結果は `returnAfterRestore(state, result)` にする。保護モードへの移行・失敗・成功の行き先は今と同じ。
- 条件:
  - 同じ種類の画面へ戻る操作は、新しいオブジェクトを返すので、今と同じく世代を進める。画面を変えない結果（`showFailure`・`stayWithResult`・保護モードへ移らない枝の操作の失敗）は、世代を進めない。種類の比較に変えると、前者で進まなくなる。
  - マップの操作は `change` の外で 1 回だけ呼び、その後で `applyChange` を呼ぶ。`downloadBackup` だけは、今と同じく、一覧への `transition` を操作の前に行い、操作の後は `applyChange` を使わずに `setState` だけを呼ぶ。
  - `change` は状態だけから次の状態を作る。画面の結果が、画面以外の状態に依存しないこと。
  - 状態の全体を ref に写す方式（`useExchangeImport.ts` の `stateRef`）にはしない。起動の通知は描画中の `setState` で入るので、写しが追い付く前の操作が通知を消しうる。
  - `readingRef` は消す。`true` の間は、画面が必ず `restoreReading` で、入口の判定は画面が `list` かだけで足りる。`generationRef` は、閉じて読み直したときの古い結果を捨てるので残す。`await` の後の、世代と画面の確認も残す。
- 閉じた画面での `back` は、世代を進めなくなる。待っている読み込みは、閉じたときに無効になっているので、観察できる差は無い。

#### 13. ダイアログの通知と戻り先（`mapLibraryDialogState.ts`）

- 結果から通知を作る処理（`stayWithResult` と `returnToScreen`）を `noticesForResult(state, result)` にまとめる。受け取るのは成功の結果だけ。`stayWithResult` の失敗は、今と同じく `showFailure` へ渡す。
- `returnToTrashAfterAction` と `returnToFoldersAfterAction` を、戻る画面を引数に取る `returnToScreenAfterAction(state, screen, result, focusTarget)` にする。成功の側だけの `returnToScreen` は消し、`returnToList` もこれを使う。
- `backToList`・`backToTrash`・`backToFolders` を `backToScreen(state, screen, focusTarget, alertMessage = "")` にする。`returnToScreenAfterAction` の失敗の側も、これを使う。
- 条件: 1 回の遷移で、通知の `sequence` は 1 だけ進む。`stayWithResult` は、通知も保存の再試行の失敗も無ければ、受け取った状態をそのまま返す。この判定は `stayWithResult` に残し、`noticesForResult` に入れない。戻る操作は、通知が無くても `sequence` を進める。

### 保存・共有・共同編集

16 は対象外にしたので、番号を空けてある。

#### 14. 自動保存（`useMapStorageAutoSave.ts`）

- タイマーを取り消して ref を空にする処理を `cancelPendingTimer`（依存は空）にまとめる。対象は、書き込みの競合・保存の禁止・`flushPendingSave`・`confirmContentRevision`。
  - `cancelPendingTimer` は、使う 2 つの effect と、`flushPendingSave`・`confirmContentRevision` の依存に足す。参照が変わらないので、effect が動く時点と 2 つの関数の参照は変わらない。
  - effect の後始末は含めない。自分の予約のときだけ ref を空にする、別の規則である。
  - 競合では `onWriteConflict` を呼んでから取り消す。`flushPendingSave` の判定の順は「保存の禁止 → 競合か外部の削除 → 外部の更新（ここまでの 3 つは取り消して返る）→ 復元の前（取り消さずに `unchanged` を返す）→ 取り消して保存」。
- 代入されるだけで読まれない `localSaveEnabledRef` を消す。それを同期する layout effect の依存から、使わなくなる `resolveLocalSaveEnabled` も外す。本番では `resolveLocalSaveEnabled` の参照が変わらず、この effect は許可の値をほかで使わないので、動く回数が減っても結果は変わらない。許可は、保存の effect・発火時・flush・保存の要求が、それぞれ読む。
- 強制保存の印の追跡（`ForcedSave`・`ForcedSaveWatch`・`forcedStamp`・`noteForcedRevision`・`observeForcedSave`）を、React に依存しない `forcedSaveWatch.ts` へ移す。どの世代まで同じ文字列を書くかの規則は、タイマーの都合とは別に変わる。入力の印を書き換えず、新しい値を返す形を保つ。
- 戻り値の `hasPendingEdits` は残す。

#### 15. 共有のローカルの記録（`useMapEditorShare.ts`）

- 新しい `shareLocalMetaPersistence.ts` へ、ストレージの読み書きと失敗の変換（`presentMetaValue`・`STORAGE_UNAVAILABLE_PERSIST`・`withShareStorage`・`mapLocalMetaWriteResult`・`readMeta`・`writeMeta`・`clearMeta`）を移す。React に依存しない。画面の状態と通知の形への反映は、使うのが `persistLocalMeta` だけで、ストレージの読み書きとは変わる理由が違うので、移さずに `persistLocalMeta` の中に置く。
- フックの中に次の 2 つを置く。
  - `persistLocalMeta(next)`: 記録を書き、結果を `localMeta` と通知に反映する。使うのは、共有の開始・公開・リンクの発行・失効・再発行。
  - 未共有の拒否: `notShared` を通知し、`{ ok: false, reason: "not-shared" }` を返す。使うのは、公開・リンクの発行・共有の解除。
- 条件:
  - 書き込みは API の `await` の後に行い、そのときの `getStorageRef.current` を使う。`mapId` は、操作を始めた時点の値を使う。待つ間にマップが変わっても、別のマップの記録に書かない。待つ間にマップが変わると、画面の `localMeta` には始めたマップの値が入る。この動作は変えず、テストでも固定しない。
  - 未共有の判定は、ログインの確認より先に行い、`busy` を立てない。
  - 失効と再発行は、未共有でも拒まない。記録が無ければ書かずに成功を返す。
  - 書き込みに失敗したら、API の結果は成功のまま返し、`localMetaWriteFailed` を通知する。`localMeta` は、`write-error` なら変えない。`read-error`（ストレージを使えない、今の記録を読めない）なら `{ status: "read-error", error }` にする。
  - 一覧の取得の effect での書き込みは、失敗しても通知しないので、`persistLocalMeta` を使わない。共有の解除は記録を消す別の経路なので、これも使わない。

#### 17. 既定の API クライアント

- 今の場所: `useMapEditorCollab.ts` の `resolveApi`、`useShareCommentsController.ts` と `useShareNotifications.ts` の `resolveClient`、`useShareMentionCandidates.ts` の effect の中。
- 新しい `useLazyClient.ts` の `useLazyClient<T>(injected: T | undefined, create: () => T): () => T` にまとめる。注入された値があればそれを、無ければ最初に使うときに作って使い回す。
- 条件:
  - 戻り値の関数は、`injected` と `create` が変わらない限り同じ。`create` には、モジュールの関数をそのまま渡す。描画中に作った関数を渡すと、使う側の effect が毎回動く。
  - 描画中にはクライアントを作らない。
  - `useShareMentionCandidates` の effect の依存は、`api` を戻り値の関数に替える。変わる条件は同じ。
  - 戻り値を受ける変数の名前は、今の `resolveApi`・`resolveClient` のままにする。呼ぶ側をすべて書き換えても、差が大きくなるだけで得るものが無い。
- `useMapEditorShare.ts` は含めない。注入された値を ref で読み、関数の参照が変わらない方式で、置き換えると一覧の取得の effect が動く条件が変わる。

### 取り込みと小さな重複

#### 18. ファイルの取り込み（`useExchangeImport.ts`）

- 状態の型・初期値・画面の遷移・解析元の比較・`applyExchangeParseResult` と、画面・入力の誤り・通知・フォーカスの型を、React に依存しない `exchangeImportState.ts` へ移す。画面の部品の型の import 元も変える。
- `requestPreview` は、入力の検証を `validateExchangeSource(state): string | null`（誤りの文言か `null`）に、`await` の後の「マウント中・同じ世代・自分の番号」を `isCurrentPreview()` にまとめる。
- 解析の後の確認と、成功の側の updater の中の確認は消す。解析は同期で、`replaceState` に渡した関数もその場で 1 回だけ実行されるので、`await` の直後の確認から状態は変わらない。
- 条件:
  - XMind の検証は、バイト列の有無だけを見る。文字列の空と長さは見ない。
  - `await` の後は、成功でも失敗でも `isCurrentPreview()` を確かめる。成功の側は、解析の前に、入力の画面のままかと、解析元が同じかも確かめる。
  - 失敗の側の updater の、入力の画面かどうかの確認は残す。外側では確かめていない。
  - 解析中の印は、自分の番号のときだけ下ろす。
  - `parseExchangeContentImporter` は、テストが差し替えるので `useExchangeImport.ts` から export し続ける。`fflate` を静的に読み込まない。
- `changeInputError`・`clearDialogNotices`・`showInsertFailure` は、`useOutlineImport.ts` にも同じ本体がある。過去の決定に従い、それぞれに残す。`useOutlineImport.ts` とは統合しない。`2026-12-24-forest-import-preview-unification.md` で、文言・通知・画面の状態はそれぞれに残すと決めている。

#### 19. ダイアログの誤り

`branchExtractDialogState.ts`・`branchMoveDialogState.ts`・`labelReplaceDialogState.ts`・`nodeSplitMergeDialogState.ts` にある、誤りの型・初期値・次の値を作る関数を、新しい `dialogError.ts` の `DialogError`・`INITIAL_DIALOG_ERROR`・`nextDialogError(previous, message)` にまとめる。

- 4 つの別名の型（`BranchExtractError` など）は消し、使う側（4 つの機能のフックと `components/layout/` のダイアログ）は `DialogError` を使う。
- 同じ文言でも、番号は毎回進める。古くなったときの文言は、機能ごとに残す。
- `useExchangeImport.ts` と `useOutlineImport.ts` の `showInputError` は、常に番号を進める同じ規則なので消し、`nextDialogError(state.inputError, message)` を使う。同じ文言なら番号を進めない `changeInputError` と、2 つのフックの誤りの型は残す。
- 18 より先に行う。18 で移す関数が `nextDialogError` を使う。

#### 20. ツアーの編集（`useMapTourEditor.ts`）

変更の結果を通知にする部分を `reportOutcome(result, successMessage): result is 成功の型` にまとめる。失敗なら警告を出して `false`、成功なら文言を出して `true` を返す。

- 選択と下書きの更新は、成功のときだけ、同じイベントの中で行う。`submitAddStep` は、成功の型に絞った後の `stepId` を使い、`stepId` が無ければ選択を変えない。
- 編集できるか・ステップが選ばれているかの確認は、それぞれの操作の先頭に残す。

#### 21. アウトラインの編集（`useOutlineEditorActions.ts`）

`mayEdit`・`mayEditIgnoringEnabled`・`mayChangeStructure`・`mayChangeStructureIgnoringEnabled` を、`mayEdit(id, ignoreEnabled)` と `mayChangeStructure(ignoreEnabled)` の 2 つにする。`select` に直接書かれた同じ条件も `mayEdit(id, false)` に替える。

- 値は、今と同じく呼ばれた時点の `latest.current` から読む。
- `mayEdit` は、重複した ID と、対象の不在を拒む。壊れた構造は見ない。`mayChangeStructure` は、重複した ID と、壊れた構造を拒む。どちらも `ignoreEnabled` に関わらない。
- 学習中の拒否は `runBeginEdit` に残し、`mayEdit` に入れない。入れると、学習中に選択できなくなる。

#### 22. 音声入力（`useVoiceInput.ts`）

`listeningRef` と `listening` を一緒に変える部分を `updateListening(value)`（依存は空）にまとめる。

- アンマウントのときの、ref だけの更新は含めない。
- ブラウザーの音声認識では、`updateListening(true)` を `adapter.start()` より先に呼ぶ。開始の例外から代替の経路へ切り替えられたら、`true` のまま設定し直さない。切り替えられなければ `false` に戻す。
- 最初からサーバーの経路を使うときは、`startServerSession()` の `await` が成功した後に `true` にする。ブラウザーの認識を作れず（`ensureAdapter()` が `null`）、サーバーの経路へ移るときも同じ。

#### 23. 配置の補助の設定（`useLayoutSnapPrefs.ts`）

- 描画のたびに `localStorage` を読んでいる初期値を、`useState` の初期化の関数へ移す。
- `storage` イベントの登録は、`useUiPrefs.ts` と同じ `subscribeStorageEvent` を使う。
- 条件: 渡されたストレージが変わったときに読み直す effect は残す。全消去（`key` が `null`）でも読み直す。読めないときは画面の値を保つ。

#### 24. 使われていない中継と例外

- `aiAssistDialogApply.ts` の `aiAssistNoteTooLongApplyMessage` を消し、`useAiAssistDialog.ts` とテストは、元の定数 `AI_NOTE_TOO_LONG_APPLY_MESSAGE` を使う。
- `nodeMergePreview.ts` の `describeMergeTaskAttributes` の再 export を消す。使う側は無い。
- 層の検査の例外から、`hooks/useMapLibraryDialogState.ts` → `components/layout/MapLibraryNoticeRegion` の `ShellNotice` を消す（`client/lint/layer-imports.mjs` と、その検査 `client/lint/check-layers.mjs`）。型は `types/operationNotice.ts` から import しているので、使われていない。Hooks から UI への例外は、これが最後の 1 つ。

## 対象外

- 共有の通知のメール設定の分離（`useShareNotifications.ts`）。設定は、通知の枠・世代・切り替え時のリセットを一覧と共有し、`reload` は両方の完了を待つ。分けると、この 4 つを渡し合うことになり、古い応答を捨てる規則を追う場所が増える。設定の仕様を変えるときに行う。
- マップ一覧のバックアップと復元を、別のフックに分けること。画面・世代・遷移・状態の更新・最新の操作をすべて渡すことになり、読み込みの途中で閉じたときの順序を追う場所が分かれる。12 と 13 の整理だけを行う。
- `useNodes.ts` の、操作をガードで包む処理の共通化。拒む条件と戻り値が操作ごとに違い、引数が増えるだけになる。
- `mapLibraryMetaPersistence.ts` へ移す保存の関数どうしの共通化（8）と、`useOutlineImport.ts` との統合（18）。
- `useMapEditorCommandPalette.ts` と `viewportFrameStore.ts` が、`components/map/` のフックを import していること。`components/map/use*.ts` は Hooks の層なので、決まりに反しない。フックの置き場所の整理は別に行う。
- 再接続の処理（`useMapEditorCollab.ts` の、猶予の監視とチケットの取り直しの 2 つの effect）を、別のフックに分けること。渡す値が 9 つになり、戻り値は無い。`reconnectFailures` は接続の開始の側も更新するので元のフックに残り、失敗の回数を追う場所が 2 つになる。

## テスト

進め方:

- 新しい純関数には、直接のテストを先に足す。
- 下の固定のテストは、変更前のコードで通ることを確かめてから足す。
- 同じ準備の写しを増やさず、`it.each` や、そのファイルに今ある補助を使う。関係のない `describe` には足さない。
- まとめた後、使う側を 1 か所ずつ壊し、書いたテストが落ちることを確かめる。落ちなければ、見本を直す。
- 見本は、確かめたい判定だけで拒まれるものにする。文言は、定数ではなく文字列で比べる。
- 移しただけの関数は、テストの import 元だけを変える。テストの期待値は変えない。
- 消す・改名する関数を直接試すテストは、消さずに、同じ場面を残る関数で確かめる形へ移す。期待する結果と画面は変えない。
  - `mapLibraryBranchMutation.test.ts`: `rejectBranchMutationBeforeFlush` は `rejectBranchMutation` に、`prepareBranchMutationAfterFlush` は `prepareBranchMutation` に替える。
  - `mapLibraryDialogState.test.ts`: `nextScreenOnBack`・`nextScreenAfterActiveDeletion`・`shouldCloseScreenAfterBranchMapOperation` は、`screenAfter` に `backFrom`・`returnAfterActiveDeletion`・`nextStateAfterBranchMapOperation` を渡す形にする。「画面を変えない」場面は、結果が渡した画面と同じ参照であることを見る。`backToList`・`returnToTrashAfterAction`・`returnToFoldersAfterAction` は、画面を渡す新しい関数に替える。
- 表に「レビュー」と書いた条件は、壊しても別の判定が同じ結果にするので、テストでは見分けられない。変更の前後のコードを並べ、順と条件が同じことをレビューで確かめる。

項目ごとに足すテストと、壊す場所:

| 項目 | 足りないので足すもの | 壊す場所 → 落ちるテスト |
|---|---|---|
| 1 | `useNodesRelationsGroups.test.ts`: 複製・貼り付けで、閉じた枝の配置を新しい ID で写す。貼り付けは、コピーの後に元の枝を消してから行う（元の枝を残すと、写す元を今の状態に取り違えても同じ結果になる）。`subtreeClipboardCodec.test.ts`: 「閉じたものだけを、決まった並びの文字列にする」。`MapEditor.export.test.tsx`: 「選択スコープの JSON は、閉じた関連線・グループ・枝の配置だけを決まった並びで書き出す」。どちらも、閉じたものと境界をまたぐものを 3 種類とも入れ、文字列の全体を比べる。前者は、3 つとも無いときに項目が無いことも見る。期待値は、変更前の出力をテストに直接書く。`nodeMapStateLifecycle.test.ts`: 4 つの関数の直接のテスト | 複製の `resolveSource` を空にする → 複製の 2 件。貼り付けで今の状態を返す → 上の貼り付け。`transferNodeBranch` の呼び出しを外す → `nodeBranchMove.test.ts` の「閉じた relation/group は…」「閉じた branchLayouts は…」。`encodeSubtreeClipboard` と `getScopedSnapshot` のそれぞれで、選ぶ前の 3 つを渡す、または 3 つのうち 1 つを渡さない → それぞれの文字列のテスト。見本のグループは、内側に 2 つ・外側に 1 つのノードを持つものにする。コピーでは、選ぶ前の値を渡しても、またぐ関連線と外側の枝の配置は後の検証が落とすが、このグループは縮んで残るので見分けられる |
| 2 | 同じファイル: `deleteNodeOnly` で、消したノードの枝の配置だけが消え、残るノードのものは残る | `deleteNodeOnly` の呼び出しを外す → 上のテストと「ノードだけ削除でも同様に GC する」。`deleteNode` の側 → 「枝削除で端点欠損…」「ノード削除で branchLayouts が GC される」。選択の掃除を外す → `useNodesOnlyDeletion.test.ts` と `useNodes.test.ts` の削除のテスト |
| 3 | 同じファイル: 手動の統合で、吸収されるノードの枝の配置が残る側へ移る | 手動の側を外す → 上のテストと「統合で rewriteAfterNodeMerge…」。AI の側を外す → `aiStructureProposalApply.test.ts` の「統合すると、関連線・グループ・枝の配置の参照も残る側へ移す」 |
| 4 | `useNodes.test.ts`: 「選択・配置・AI の提案の操作の参照は、再描画と更新の後も変わらない」。新しい `useNodesPlacementGuards.test.ts`: 配置の 9 操作ごとに、「関連線の選択中とリサイズ中は拒み、状態と履歴を変えない」。`setNodeLayoutPinned` と `setBranchLayout` は理由が `invalid`、真偽を返す操作は `false` であることも見る。見本は、拒まれなければ成功するものにする（`commitManualNodes`・`moveNode` は手動配置、ほかは自動配置で、`movePinnedNode`・`finalizePinnedNodeMove` は固定したノード） | 移した先で依存に毎回新しい値を入れる → 1 つ目。操作の先頭の確認か、`apply*` の包みを外す → 2 つ目。`useNodesEditLock.test.ts` は、下の層も編集ロックを見るので、これらを外しても落ちない。AI の拒否を成功として返す → `useNodesAiProposals.test.ts` と `useNodesAiStructureProposals.test.ts` の「関連線の選択中は…」 |
| 5 | 無し | 編集ロックの確認を外す → `useNodesEditLock.test.ts`（`previewNodeNote` は、`useNodes` のガードが編集ロックを見ないので、この確認だけで `false` になる）。履歴のグループを無視する → `useNodeLayoutState.test.ts` の「グループ中は表示上の現在値だけを更新し…」と、`useNodesLayoutPinned.test.ts` の「ピンドラッグ＋ドロップ後リレイアウトは 1 Undo」 |
| 6 | `useNodeAttributeActions.test.ts`: URL・出典・マップ間リンクでも、計算は通り、確定だけが拒まれたときに `locked` になる（今はタグだけ） | 拒否を成功として返す、または別の理由にする → 操作ごとに上のテスト。描画中に取っておいたノードで計算する → `useNodesLinks.test.ts`・`useNodesTags.test.ts`・`useNodesSources.test.ts` の「同じイベントの中の連続 2 回の追加は…」と、`useNodes.test.ts` の「同じイベント内の連続 2 回の addNodeMapLink は最新 ref から判定する」 |
| 7 | `useMapLibraryActions.test.ts` の「各フックの操作は再描画後も…」と「復元の保存処理中は…」に、8 つの操作を加える。後者は、復元の途中に呼び、`RESTORE_RETRY` の文言で拒まれることと、メタデータを書かないことを見る。見本は、復元中でなければ保存まで進むものにする（実在するマップとフォルダー、`unarchiveMap` はアーカイブ済みのマップ）。`resetLibraryMeta` は、メタデータが正常だと別の理由で拒まれるので、破損した見本で別に見る。`useMapLibrary.metadata.test.tsx`: 「保護モードでは、8 つの操作をすべて同じ文言で拒む」（文言まで比べる。拒否だけなら、確認を外しても後の判定が拒む） | 復元中の確認を外す → 上の拒否。保存できるモードの確認を外す → 「保護モードでは、8 つの操作を…」。次の状態を確定しない → 「お気に入り切替・フォルダー作成…」 |
| 8 | 無し | 移すだけ。`useMapLibrary.metadata.test.tsx` と `mapLibraryMetaActions.test.ts` の今のテストを、期待値を変えずに通す |
| 9 | `useMapLibrary.backup.test.tsx`: 「復元で保護モードへ移った後は、古いセッションの書き込みが inactive になり、保存済みの本文を変えない」。枝の移動と切り出しの側は、今の「復元不能では旧セッションを無効にし…」が同じことを見ているので足さない | `commitLibrary` を外す → 「rollback 不能時は…」と、上の「復元不能では…」。復元で、書き込む直前より前に読んだ本文を渡す → 「復元計画中に editor が変われば…」。番号を進める行は、レビュー |
| 10 | `prepareBranchMutation` で、`validateTarget` の失敗と flush の競合が重なると前者の結果を返すこと。今のセッションが別のセッションなら拒み、一覧を読まないこと（読めば成功する一覧を渡す） | `validateTarget` と競合の順を入れ替える → 前者。今のセッションの確認を外す、または一覧を読んだ後に移す → 後者 |
| 11 | 同じ関数を 2 回登録し、1 回目を解除しても flush が呼ばれること | 登録を関数の同一性で比べる → 上のテスト |
| 12 | `useMapLibraryDialogBackup.test.tsx` に次の 4 つ。(1)「復元の読み込み中に別の画面を開くと、古い結果で画面を変えない」。(2)「閉じて別のファイルを読み直すと、先の読み込みの結果を捨てる」（2 つ目の読み込みも待たせ、画面の種類が同じ間に 1 つ目を終える。世代だけで見分ける形）。(3)「読み込み中にお気に入りの保存が失敗しても、読み込みの結果で確認の画面へ進む」。(4)「マップの操作は、1 回の実行で 1 回だけ呼ぶ」（画面を変えうる操作ごと）。`mapLibraryDialogState.test.ts`: `returnAfterRestore` の、保護モード・失敗・成功の 3 つ。`useMapLibraryDialogState.test.tsx` の「操作の関数は、再描画や…」の一覧に、今は無い 8 つの操作（アーカイブと解除・バックアップと復元の 4 つ・枝の移動と切り出し）を加える | `applyChange` で `transition` を呼ばない → (1) と「同じ読込中の連続選択を拒否し…」。世代の確認を外す → (2)。画面が同じでも `transition` を呼ぶ → (3)。`screenRef` に違う画面を入れる → 「バックアップ確認では空本体の名前を保持し…」（確認の画面でなければ、ダウンロードが動かない）。操作を `change` の中で呼ぶ → (4)。`applyChange` の依存に、描画ごとに変わりうる値を入れる → 「操作の関数は、再描画や…」。`downloadBackup` の `transition` の順は、レビュー |
| 13 | `mapLibraryDialogState.test.ts`: 「stayWithResult は、通知も再試行の失敗も無ければ同じ状態を返す」「stayWithResult は、警告と再試行の失敗を alert に並べ、画面とフォーカス先を変えない」「フォルダーの操作の失敗は、フォルダー管理の画面へ戻して alert に出す」「returnToList は、通知が無くても sequence を 1 進め、前の alert を空にする」。今の `nextScreenOnBack` の表で、`backFrom` の結果の画面も比べる。`useMapLibraryDialogBackup.test.tsx`: 「バックアップのダウンロード・復元の読み込み・復元の失敗の後は、一覧へ戻る」 | 画面を取り違える → `backFrom` は上の表、3 つの失敗は一覧へ戻るテスト、ゴミ箱・フォルダーは今の戻り先のテスト。`noticesForResult` が、通知が無いときに今の値を返す → 「returnToList は…」。`stayWithResult` が常に番号を進める → 1 つ目。再試行の失敗を落とす → 2 つ目と「status 成功時は status に、…」 |
| 14 | `useMapStorageAutoSave.test.tsx`: 「confirmContentRevision の後は、待っていた予約で書かない」（今の「confirmContentRevision で confirmed を合わせ…」は、時間を進めていない） | `confirmContentRevision` の取り消しを外す → 上のテスト。`flushPendingSave` の、保存の禁止での取り消しを外す → 「保存禁止中の flush は unchanged を返し、再許可後も旧予約で書かない」。保存の直前の取り消しを外す → 「デバウンス未満の保存待ちを同期で 1 回だけ書き…」。ほかの取り消し（書き込みの競合、effect の保存の禁止、flush の競合・外部の削除・外部の更新）は、effect の後始末か、発火した側が先に取り消しているので、レビュー |
| 15 | `useMapEditorShare.test.tsx`: 共有の開始・リンクの発行・失効・再発行のそれぞれで、「保存が容量超過なら、既存の記録を保持して警告する」（`write-error` の形。今は公開と解除だけ）。開始・発行・再発行では、発行したリンクが出ることも見る。「公開を待つ間にストレージが使えなくなると、localMeta が present から read-error に変わる」。「公開を待つ間に渡すストレージを替えると、新しいストレージに書く」。「公開を待つ間にマップを切り替えても、始めたマップの記録だけを書く」（見るのはストレージで、切り替えた先のキーが変わらないこと）。「未共有で未ログインなら not-shared を返す」 | 操作ごとに `persistLocalMeta` を外す → それぞれの警告のテストと、公開は「公開後の保存が %s なら…」。`mapId` を最新の値にする → 切り替えのテスト。判定の順を入れ替える → 最後のテスト。`read-error` を `localMeta` に反映しない → 「公開を待つ間にストレージが使えなくなると…」。`getStorageRef` を `await` の前に読む → 「公開を待つ間に渡すストレージを替えると…」 |
| 17 | `useLazyClient.test.ts`: 注入した値を優先する・1 回だけ作る・描画だけでは作らない・再描画で参照が変わらない。`useMapEditorCollab.session.test.tsx`: 「チケットを待つ間に再描画しても、取り直さない」（ほかの 3 つのフックには、取得の回数を見るテストが今ある） | 使う側で、描画のたびに新しい `create` を渡す（再描画が止まらなくなるのを避け、最初の数回だけにする） → 上の共同編集のテスト、`useShareNotifications.test.tsx` の「enabled と scope が揃うと 1 回取得する」、`useShareMentionCandidates.test.tsx` の「reload で参加者を取り直す…」、`useShareViewerComments.test.tsx` の一覧の取得の回数。注入した値を使うテストでも、`create` は依存に入るので落ちる |
| 18 | `useExchangeImport.test.tsx`: 「差し替えた後に、古い番号の読み込みだけが失敗しても、誤りを出さない」（新しい読み込みは待たせておく）。`exchangeImportState.test.ts`: `validateExchangeSource` が、XMind では文字列の長さを見ないこと（フックでは、`setFileBytes` が文字列を空にするので作れない形） | `isCurrentPreview` から、マウント中の確認を外す → 「import 完了前に unmount しても…」。世代を外す → 「import() が reject しても、世代が変わっていれば…」。番号を外す → 上のテスト。解析元の確認を外す → 「await 中の setFile で…」「await 中に delimiter が…」。解析中の印を、いつも下ろす → 「import 待ちにファイルを差し替えて…」。成功の側の「入力の画面のまま」は、ほかの確認と重なるので、レビュー |
| 19 | `dialogError.test.ts`: 同じ文言でも番号が 1 進むこと、入力を変えないこと。4 つの状態の関数が誤りの文言と番号を変えることは、今のテストに抜けがあるので、同じファイルの `describe`「ダイアログの状態の誤り」で確かめる。`useExchangeImport.test.tsx`: 「同じ誤りが続いても、そのたびに sequence を進める」（文字列の空の入力・XMind のファイルなし・上限超過・解析の失敗・パーサの読み込みの失敗・`reportInputError` を、2 回ずつ） | `nextDialogError` で番号を進めない → 上のテストと、`branchMoveDialogState.test.ts` の「同じ誤りでも読み上げ直せるように…」、`branchExtractDialogState.test.ts` の「失敗メッセージを蓄積する」、`labelReplaceDialogState.test.ts`・`nodeSplitMergeDialogState.test.ts` の「…変更はエラーを空にして sequence を進める」。状態の関数で 1 か所ずつ、誤りを消さない、または番号を進めない → 足した `describe` のその操作の行か、今の状態のテスト。取り込みの 2 つの使う側で、1 か所ずつ `nextDialogError` を `changeInputError` に替える → 上のテストと、`useOutlineImport.test.tsx` の「同じ解析のエラーが続いても、そのたびに sequence を進める」 |
| 20 | `useMapTourEditor.test.ts`: 「ツアーの作成に失敗したら、focusRequest を変えない」（9 つの操作の成功の文言と失敗の警告は、すべて今のテストが見ている） | 成功の文言を変える → `useMapTourEditor.test.ts` の、操作ごとの成功のテスト。失敗で選択や下書きを変える、警告を出さない → 「%s の %s が %s を返すと下書きを保ち警告する」。作成で `reportOutcome` の戻り値を見ない → 「ツアーの作成に失敗したら…」。`stepId` が無いときに選択を変える → 「追加したステップを選択し、ID が返らなければ…」 |
| 21 | `useOutlineEditorActions.test.tsx`: 「重複した ID のときは選択しない」「孤立したノードがあっても、選択とラベルの編集を始められる」「有効なときに受け取った select と beginEdit を、無効になった後に呼んでも、selectNode を呼ばない」「無効の間に beginEditCore で始めた編集を取り消しても、有効に戻ったときにフォーカスを要求しない」「無効のときは、%s は API を呼ばない」「無効でも、%s は API を呼ぶ」（最後の 2 つは、構造の 6 つの操作と、その Core の操作の表） | `mayEdit` から重複の確認を外す → 1 つ目。`mayEdit` に壊れた構造の確認を足す → 2 つ目。`select` か `beginEdit` で `ignoreEnabled` を逆に渡す、または描画時の値を読む → 3 つ目。`cancelEdit` で逆に渡す → 4 つ目。`addRelated` の 2 か所と、`runAddRoot`・`runMove`・`runChangeIndent`・`runDeleteSelected` で、1 か所ずつ逆に渡す → 最後の表のその操作の行。学習中の確認を `mayEdit` へ移す → 「learningActive 中は構造操作不可だが選択は可能」 |
| 22 | `useVoiceInput.test.tsx`: 「可否検査後にブラウザー音声が利用できなくなっても、サーバー STT があれば聞き取り中になる」「ブラウザー音声の開始例外の後、サーバー STT へ切り替えられたら聞き取り中を保つ」「可否検査後にブラウザー音声が使えず、サーバー音声も始められなければ、聞き取り中にしない」「サーバー音声の文字起こしに失敗したら、聞き取り中をやめて network を通知する」 | `updateListening` で ref を変えない → 「listening 中の再 start は no-op」。state を変えない → 「途中結果を表示して消せる。…」。認識を作れないときの `true` を外す → 1 つ目。切り替えの成功で `false` に戻す → 2 つ目。最初からサーバーの経路の `true` を外す → 「Web Speech 非対応で STT 利用可なら…」。`adapter.start()` の後に `true` にする → 2 つ目。サーバーの経路で `await` の前に `true` にする → 認識を作れないときは 3 つ目、最初からサーバーの経路は「サーバー STT が利用可能でもブラウザーに録音手段が無ければ…」。文字起こしの失敗で `false` にしない → 4 つ目 |
| 23 | `useLayoutSnapPrefs.test.tsx`: 「全消去のイベントで読み直す」（保存値を別の値に替えてから、`key` が `null` のイベントを出す）「渡すストレージを替えると、その値になる」「保存値が壊れた後のイベントでは、画面の値を保つ」（最初の保存値は、既定値と違うもの）「再描画ではストレージを読まない」（最後だけは、変更の前に落ちることを確かめる） | `key` が `null` の分岐を外す → 1 つ目。読み直す effect を外す → 2 つ目。読めないときに既定値へ戻す → 3 つ目。初期化の関数に入れない → 4 つ目。イベントの登録を外す → 「storage イベントで別タブの変更を再読取する」 |
| 24 | `aiAssistDialogApply.test.ts`: 今の「置き換え」を含むかの確認を、`AI_NOTE_TOO_LONG_APPLY_MESSAGE` の全文を文字列で比べる確認に替える | `useAiAssistDialog.ts` で別の文言を使う → `useAiAssistDialog.test.ts` の、`note-too-long` のテスト。`nodeMergePreview` は型検査。層の例外は、`layer-imports.mjs` だけを先に消すと `npm run test:layers` が落ち、`check-layers.mjs` の行も消すと通る。通れば、実際のファイルがこの例外を使っていないことも確かめられる（検査は `src` の全ファイルを見る） |

循環は `npm run verify` では調べられないので、次の 2 つで確かめる。

- ファイルを移すタスクの終わりごとに、`client` で `node ../.claude/dev-flow/unused.cjs`（git 管理外の調査用）を実行し、循環が 0 件のままで、使われない export が増えていないことを前後で比べる。
- 型だけの循環は数えられないので、新しいファイルが、移す前のファイルを import していないことを検索で確かめる。

最後に `client` で `npm run verify` を通す。

## 文書

`docs/superpowers/` は当時の記録なので変えない。件数は書かない。

- `docs/architecture/hooks.md`
  - `useNodes.ts` の項: 分けた 3 つのフックを足す。複製・貼り付け・森の追加が `applySubtreeInsertion` を共有するという、前から実際と違う説明を直す。複製と貼り付けは `applyStateChange` を通る。
  - `useMapLibrary.ts`・`mapLibraryMetaActions.ts` の項: 操作の列挙を 7・8 に合わせ、`useMapLibraryMetaActions.ts` と `mapLibraryMetaPersistence.ts` を足す。
  - `mapLibraryDialogState.ts` の項: 関数の列挙（`backFrom`・`returnToTrashAfterAction` など）を 12・13 に合わせる。
  - 自動保存の項: `forcedSaveWatch.ts` を足す。
  - 取り込みの項: `exchangeImportState.ts` を足す。
  - `useRelationGroupActions.ts` を `selectRelation`・`selectGroup` の正本とする 2 か所: 公開する 2 つの操作（ノードの選択も空にする側）は、`useNodeSelectionActions.ts` が持つ、に直す。`docs/architecture/state.md` の関連線とグループの「責務の分担」も同じ。
  - 新しい項: `useLazyClient.ts`・`shareLocalMetaPersistence.ts`・`dialogError.ts`。
  - 並べ替えの Escape の説明: `MapStage` は、並べ替えだけでなく、進行中のすべてのジェスチャーの判定（`hasActiveGesture`）を渡している。引数の名前 `isSiblingReorderActive` は変えない。
  - `treeChangeOutcome.ts` の項: 通す操作の列挙に、枝の移動と分割を足す。
  - 依存可能レイヤーの項: UI への `import type` の例を消し、Hooks から UI への参照は無いと書く。`docs/architecture/overview.md` の依存表も、Hooks → UI を × にし、脚注から `useMapLibraryDialogState.ts` の例を消す。
- `docs/architecture/state.md`
  - 枝の複製・コピーと貼り付け・箇条書きからの追加の節: 複製と貼り付けは `applyStateChange` と `applySubtreeCopy`、箇条書きと部品は `applyTreeChange` と `applySubtreeInsertion`。採番の関数の名前も直す。
  - 枝の別マップへの移動の節: `protectAfterBranchMove` を `enterProtectedMode` に直す。
  - ノードだけの削除の節の「構造確定」: `applyTreeChangeWithOutcome`・`applyTreeChange` を、`applyStateChangeWithOutcome`・`applyStateChange` に直す。
  - 関連線とグループ・配置の様式の「責務の分担」: `nodeMapStateLifecycle.ts` と `useNodePlacementActions.ts` を足す。
  - ノードの分割・統合の節の「確定」: 統合は `applyStateChangeWithOutcome` を通る、に直す。
  - 自動保存の説明の、保存の状態の件数: 前から実際と違うので、件数を消す。`client/README.md` の同じ件数も消す。
- `docs/architecture/domain.md`: `relationGroupLifecycle.ts` の近くに `nodeMapStateLifecycle.ts` を足す。採番の関数と `insertNodeSubtree` の説明も、実際に使う関数に合わせる。
- `docs/architecture/cross-map.md`: メタデータの永続化のファイルの列挙に `mapLibraryMetaPersistence.ts` を足す。図の `mapLibraryMetaActions` の箱にも足す。`client/README.md` にある同じ列挙も直す。
- `docs/specifications/api.md` の `deleteNodeOnly` の節: `applyTreeChangeWithOutcome`・`applyTreeChange` を、実際に通る `applyStateChangeWithOutcome`・`applyStateChange` に直す。
- `docs/specifications/api.md` のほかの節: 保護モードを拒むのは呼び出し元の `useMapLibraryMetaActions` であること（15.3 節）、アーカイブの操作の実装の置き場所（15.4 節）、`MapSaveStatus` の列挙に足りない 2 つ（12 節）。
- `docs/README.md` の保存の状態の件数を消す。`docs/architecture/components.md` と `docs/specifications/features.md` の保存の状態の表示は、実際の文言に合わせる。
- コードのコメント: 移した・消した・改名した名前を、`client/src` のコメントとテストの題名でも検索して直す。
  - `useNodeSubtreeActions.ts` の「pasteSubtree と同型」は、まとめた後は意味を失うので消す。
  - `useShareCommentsController.ts` の、呼ぶ時まで既定のクライアントを作らない理由（描画だけのテスト環境に `fetch` が無い）は、`useLazyClient.ts` へ移す。「一度だけ作る値は `useState` で作る」という開発者向けガイドの決まりに合わせて、後で描画中に作る形へ直されるのを防ぐ。
- `docs/architecture/ai-ideation.md`: `applyAiStructureProposals` の実装の置き場所を `useAiProposalActions.ts` にする。
- `docs/specifications/features.md`・`data-model.md`: 複製・貼り付け・分割・親の挿入の採番を、実際に使う `nextAvailableEntityIds` に直す。統合の確定は `applyStateChangeWithOutcome`、Escape は進行中のすべてのジェスチャーを中止する、に直す。
- `docs/development/developer-guide.md` のノードを編集する流れ: 関連線やグループも変える操作は `applyStateChange` を通ることを足す。
- `docs/architecture/sharing.md`: ローカルの記録を読み書きする `shareLocalMetaPersistence.ts` を足す。
- `ROADMAP.md`・`docs/roadmap-history.md`: 実装の最後に更新する。

確かめて、変えないと決めたもの:

- `docs/specifications/features.md` の部品の挿入（`applySubtreeInsertion` を通る説明は正しい）と、各節の検証範囲のテストの列挙（既存のテストのファイルを移さない）。
- `docs/specifications/api.md` の `useExchangeImport`・`useMapTourEditor`・`useOutlineEditorActions` の節（書いてある名前と型は変わらない）。
- `docs/specifications/data-model.md` の、関連線の掃除と自動保存の節。
- `docs/architecture/` の `comments.md`・`exchange.md`・`outline.md`・`presentation.md`・`voice-mobile.md`・`ai-review.md`・`services.md`・`types.md`。
