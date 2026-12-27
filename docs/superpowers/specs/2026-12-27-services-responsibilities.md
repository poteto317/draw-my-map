# services の規則の重複をまとめ、責務ごとに分ける（#226）

## 目的

`client/src/services` で、片方だけ直すと食い違う処理の重複をまとめ、変わる理由の違う処理を分ける。画面の動作・文言・保存する値・通信の内容は変えない。

パスは、特記が無ければ `client/src/services/` からの相対。

## 決めたこと

### 1. ステージ操作（`pixi/stageInteractions.ts`）

- ノードとリサイズハンドルの pointerdown は、「binding と composedPath の確認 → 座標の確認 → タッチの記録 → 操作できるノードか → ピンチの判定 → 今のジェスチャーの取り消し → 再確認」が同じ。同じファイルの `acceptNodePointerDown(binding, nodeId, event): PointerSample | null` にまとめる。
  - ボタンと `shouldIgnorePointerDownRef` の確認は、今と同じく最初に行う。ハンドルは、その後・binding の確認の前に、編集できるかとコールバックの有無を確かめる今の順を変えない。
- `pointerupoutside` と `pointercancel` の処理は同じなので、1 つの関数にする。
- 修飾キー・ポインターの種類・配置のモードからジェスチャーを選ぶ処理（`createPlainNodeGesture`・`createNodeGesture`・`createTouchNodeGesture`）と、並べ替えの lease の記録を `pixi/nodeGestureFactory.ts` へ移す。ref は、今と同じく使うときに読む。イベントの配線は元のファイルに残す。
  - 分ける理由: どの操作でどのジェスチャーを始めるかは、操作の仕様で変わる。元のファイルに残る配線と再確認は、解除や再入の競合を防ぐために変わる。選ぶ処理は `await` も再確認も持たないので、順序を追う場所は分かれない（この点が、対象外にした `collabSessionRuntime.ts` と違う）。
  - 入力の型と `ModifierKeys` は `nodeGestureFactory.ts` に置く。`StageInteractionOptions` はその入力の型を含む形で定義し、依存は元のファイルからファクトリーへの一方向にする。
  - タッチの長押しから始めた並べ替えでは、記録するのが並べ替え本体で、今の lease は長押しの外側になるため、`isSiblingReorderActive` は `false` を返す。この動作は変えない。
  - 修飾キーの判定（`isToggleModifier`）と編集できるかの判定（`structureEditEnabled`）は両方のファイルが使う。1 か所に置いて渡し、複製しない。
  - ファクトリーは、今の lease のジェスチャーを読む関数を受け取り、記録した並べ替えのジェスチャーを読む口を返す。`isSiblingReorderActive` は元のファイルに残し、その口を使う。

### 2. 保留のジェスチャー

`shiftNodePendingGesture.ts`・`toggleNodePendingGesture.ts`・`touchLongPressGesture.ts` の「しきい値を超えるまで保留し、超えたら内側のジェスチャーへ任せる」状態を、`pixi/pendingDragGesture.ts` の `createPendingDragGesture({ nodeId, startSample, dragThreshold, onActivate, onEndWithoutDrag })` にまとめる。

- しきい値を超えたら、`isActivated` を `true` にしてから `onActivate` を呼ぶ。`onActivate` は内側のジェスチャーか `null` を返す。`null` なら、続く有限な座標の `move` のたびに `onActivate` を呼び直す（しきい値は判定し直さない）。
- `onEndWithoutDrag` は、しきい値を超えた後でも、内側が無ければ呼ぶ。Shift は範囲選択、トグルは選択の切り替えを行い、長押しは何もしない。
- Shift の `onSelectNode` は、`onActivate` の中で、接続のジェスチャーを作る前に呼ぶ。
- 長押しは、タイマーの登録と解除を外側に残す。解除は、しきい値を超えたとき・終了・取り消し・長押しの成立で行う。長押しが成立したら、メニューを開く前に終わった状態にする。

### 3. ノードの描画（`pixi/renderMapNodes.ts`）

- `pixi/renderNodeMarkers.ts`: リンク・ピン・ロックの角の印とコメントの件数。角の印は、円と白い縁の描き方を 1 つの関数にする。
- `pixi/renderNodeLabel.ts`: ラベル・アイコン・下線。
- 新しい 2 ファイルは `renderMapNodes.ts` を import しない。枠・印・ラベル・進捗で共有する色は `pixi/nodeColors.ts` に置く。元のファイルに残すと循環し、読み込みの順によって未初期化の値になる。
- 公開している `COMMENT_BADGE_RADIUS`・`EMPTY_COMMENT_NODE_COUNTS`・`formatCommentBadgeText` は `renderNodeMarkers.ts` へ移し、使う側の import を直す。再 export は残さない。
- 元のファイルには、状態の解決、ノードの形、組み立て、保持描画を残す。重なりの順（`addChild` の順）と、`nodeDrawingInputs` が描画の入力をすべて並べることは変えない。

### 4. 描画の補助

- 「同じ ID は先に出たノードを使う」表の作成が、線・関連線・在席の印の 3 か所にある。どれも `domain/nodes/nodeTree.ts` の `indexFirstNodes` と同じなので、新しい関数は作らずに置き換える。`domain/imageExport/mapSvgEdges.ts` にある同じ写しも、一緒に置き換える。
- 線の濃さ（強調の集合が空なら 1、両端が強調の対象なら 1、そうでなければ `HIGHLIGHT_DIM_ALPHA`）が線と関連線にある。`pixi/resolveHighlightAlpha.ts` にまとめる。線の側の、いつも `true` を渡している引数は消す。

### 5. 保存とジャーナル（`persistence/`）

- 枝の移動とライブラリの追加復元のジャーナルのどちらかが残っているかの判定を、`persistence/pendingJournal.ts` の `hasPendingJournal(storage)` にまとめる。読み取りの例外はそのまま投げる。
  - 置き換えるのは 5 か所: `mapLibraryStorage.ts` の `hasActiveJournal`、`libraryBackupExport.ts` の `hasJournal`、`libraryRestoreTransaction.ts` の `prerequisitesUnchanged` と `planLibraryRestore`、`branchMoveTransaction.ts` の `checkWritable`。
  - `hasActiveJournal` は、例外なら `true` にする今の規則の包みにする。ほかの呼び出し側の、例外の扱いは変えない。
  - 起動時の復旧の選択（`mapLibraryStartupRunner.ts`）と、復元の復旧（`libraryRestoreTransaction.ts` の後半）は変えない。どちらが残っているかや、記録の値そのものを使うため。
  - 読む順は、枝の移動、ライブラリの追加復元の順にそろえる。`libraryRestoreTransaction.ts` の 2 か所は今は逆の順なので、復元の記録が残っていて、かつ枝の移動のキーだけ読み取りが例外になる場合に限り、失敗の文言が変わる。`localStorage` の読み取りの例外はキーごとに変わらないので、この差は許す。
- 保存済みの一覧が期待と一致し、補正も要らないことの判定（3 か所）を、`mapLibraryStorage.ts` の純関数 `rawMatchesMapIndex(raw, index)` にまとめる。補正待ちの一覧も受け入れる `mapBranchExtract.ts` と `mapBranchTransfer.ts` は変えない。
- 復旧を止めたときの型 2 つ（`BlockedBranchMoveRecovery` と `BlockedLibraryRestoreRecovery`。同じ項目）を `persistence/blockedJournalRecovery.ts` の `BlockedJournalRecovery` 1 つにし、`mapLibraryStartupRunner.ts` の同じ中身の関数 2 つも 1 つにする。
- `mapTrashTransaction.ts` の復元（`restoreMapFromTrash` と、その入力・結果・計画の型、本文の検証、計画、書き込みと巻き戻し）を `mapTrashRestoreTransaction.ts` へ移す。
  - 元のファイルには、完全な削除、空にする処理、`refreshTrashState` と、両方が使う `persistRemainingTrashIndex`・`resolveTrashEntryForAction`・`TrashTransactionFailure`・`ResolvedTrashActionTarget` を残す。両方が使うもののうち、復元の側が名前で使う関数と型だけを元のファイルから export し、依存は復元の側から元のファイルへの一方向にする。
  - `restoreMapFromTrash` の再 export は残さず、使う側の import を直す。

### 6. AI の通信（`aiAssist/aiAssistClient.ts`）

6 つの要求の「送る → 失敗なら例外 → 検証 → 不正なら `invalid-output`」を、同じファイルの 1 つの関数にする。送る URL・本文・検証と、検証に要る値を計算する時点（成功を確かめた後、検証の前）は変えない。状態の取得（`fetchAiAssistStatus`）は、不正な応答を別の種類の失敗にするので含めない。

### 7. 要らない再 export

`collab/index.ts` と `collab/collabConnectionTypes.ts` は再 export だけなので消し、使う側（テストを含む）が元のファイルを直接 import する。`pixi/stageInteractions.ts` の `LatestValue`・`MarqueeRect`・`MarqueeSelectionMode` と、`pixi/renderMapNodes.ts` の `RESIZE_HANDLE_SIZE`、`aiAssist/aiAssistClient.ts` の `classifyReorderSimLayoutFromState`・`ClassifyReorderSimLayout` の再 export も同じく消す。`collabApiClient.test.ts` の、`index.ts` が再 export していることを確かめる 1 件は、対象と一緒に消す。

### 8. 実装の後の責務の確認で足したこと

- 「1 つ失敗しても残りを戻す。1 つでも失敗したらジャーナルを残す。全部戻せたら最後にジャーナルを消す」という規則が、枝の移動の `restore`、追加復元の `rollback`、起動時の `recoverLibraryRestore` の後半の 3 か所にある。`persistence/journalRollback.ts` の `restoreOriginals(storage, entries, journalKey): boolean` にまとめる。戻す順は呼び出し側が配列で決め、今の順（枝の移動は移動先・移動元・一覧、追加復元は一覧・本体の逆順）を変えない。書き込みの側、文言、結果の型、`blockedRecovery` はまとめない。項目 5 の「復元の復旧は変えない」は、ジャーナルが残っているかの判定についての決定で、この変更とは別。
- `renderMapNodes.ts` の、見えているときだけ進捗とコメントの件数を使う条件が、描画と再描画の判定（`nodeDrawingInputs`）の 2 か所にある。`resolveNodeRenderState` の結果に含め、両方がそれを読む。進捗の表示を作る処理は、同じファイルの関数に分ける。
- `stageInteractions.ts` の、イベントから `ModifierKeys` を作る 2 か所を、同じファイルの関数にまとめる。`TouchLongPressContextRequest` の再 export も消し、使う側が `touchLongPressGesture.ts` から import する。
- `hasActiveJournal` も `pendingJournal.ts` へ移す。保存の土台の `mapLibraryStorage.ts` が、上位のジャーナルに依存しないようにするため。
- `mapDeleteTransaction.test.ts` の見本の写しを、`client/src/testing/mapTrashFixtures.ts` に置き換える。

## 対象外

- `collab/collabSessionRuntime.ts` の、接続していないセッションの記録の切り出し。今の接続・開始の世代・マップの世代・生存の状態を読みながら、`await` の後の確認の順で競合を防いでいる。別ファイルにすると、状態を読む関数を 5 つほど渡すことになり、順序を追う場所が 2 つに分かれるだけで、独立して変えられる部分にならない。
- 容量超過の判定のうち、返す文言だけが違う所。判定の関数はすでに共有している。

## テスト

- 新しい関数には、直接のテストを先に足す。
- まとめる前に、次の動作のテストが既存にあるかを確かめ、無ければ変更前のコードで通るものを足す: ハンドルの確認の順、内側のジェスチャーが `null` のとき、長押しの成立後の終了と取り消し、`addChild` の順、ジャーナルの読み取りが例外のとき（呼び出し側ごと）、ゴミ箱からの復元の失敗と巻き戻し、6 つの要求の失敗の種類。加えて次も確かめる。
  - 補正の要る一覧と、一致しない一覧を、3 か所それぞれが拒むこと。補正の要る見本は、同じ ID を 2 つ持つ `maps` など、`decodeMapIndex` が `ok` かつ `repaired` を返すものにする。`mapLibraryStorage.test.ts` の今の見本は `maps` を持たず、壊れた一覧として拒まれているので、補正の判定を確かめていない。
  - 拒む理由が重なるときの優先順: `checkWritable` はジャーナルと元の値の不一致が重なればジャーナルを優先し、`prepareLibraryBackup` は一覧の不一致をジャーナルより先に見る。
  - ハンドルの、取り消しの後の再確認（取り消しの中でノードが消える・隠れる・解除される）と、1 本目の指でハンドルを押した後に 2 本目でピンチへ移ること。
  - タッチの長押しから始めた並べ替えで、`isSiblingReorderActive` が `false` のままであること。
- 移すだけの関数は、既存のテストを新しい import 先で通し、件数を前後で比べる。
- まとめた関数の使う側を 1 か所ずつ壊し、テストが失敗することを確かめる。

## 文書

`docs/architecture/` と `docs/specifications/` の、移したファイルと関数に触れている記述を直す。使う所や役割を列挙している記述も見直す。
