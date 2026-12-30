# 4. 状態管理とデータフロー

[設計概要と依存関係に戻る](overview.md)

## 4.1 トップレベルの状態管理構造

アプリケーションの状態は2段に分かれます。最上位のシェル（`client/src/app/page.tsx` の `Home`）は、マップの一覧と切り替えの状態を `useMapLibrary` と `useMapLibraryDialogState` で持ちます（後述「複数マップと切り替えの流れ」）。1つのマップの編集状態は、シェルが `key={現在のマップの id}:{storageMode}` で描画する `client/src/components/map/MapEditor.tsx` において以下のカスタムフックにより集約・調停されます：

1. **`useNodes`**:
   - アプリケーションの基本データ構造であるノード配列（`Node[]`）、現在選択中のノード ID（`selectedNodeId`）、現在のレイアウトモード（`manual` / `auto`）を保持。
   - `useNodeLayoutState` を内部で利用し、非構造的変更（ラベル・重要度）と構造的変更（追加・削除・親子接続・枝の複製・枝の貼り付け・箇条書きからの追加・兄弟の順序変更・階層の上げ下げ・親の挿入・ノードの分割・統合）を適切に分離して更新。
   - `useNodeLayoutState` 経由で `useMapHistory` を保持し、ノード編集・移動・レイアウトモード変更の履歴（最大100操作）と `undo` / `redo` / `canUndo` / `canRedo` を `useNodes` が公開。履歴の呼び出し元は `useNodeLayoutState` で、画面側（ヘッダーのボタンとショートカット）は公開された関数を呼ぶだけ。
   - `documentRevision` を保持し、成功した Undo / Redo と `replaceMap` で増加させる。
2. **`useNodeLayoutState`**:
   - 配置モードに依存しない途中反映 `applyNonStructuralPreview`（`useMapHistory.preview` を呼ぶ。詳細メモの入力の途中反映が使う）を公開。
   - `layoutMode: "auto"` の場合、ノードの追加・削除・親子付け替え・イラスト追加などの構造変更時に、ドメイン関数の `layoutNodeForest(nodes)` を自動実行して全ノードの座標を再配置。
   - 手動レイアウト（`manual`）時は、自由なドラッグ移動を許可。
3. **`useMapResolutionFilter`**:
   - ビューポートの `scale` に連動して、解像度フィルターで表示すべきノード ID のセット（`visibleNodeIds`。全 `nodes` に適用した解像度可視集合 R）を算出。MapStage へ渡す最終的な可視集合は、9 番の `useMapDisplayState` が折りたたみと統合して作る。
   - 閾値付近での微小なズーム往復によるノードのチラつきを防ぐヒステリシス制御ロジックを内包。
4. **`useMapPersistence`**:
   - マップ状態の変更を検知し、シェルから渡された `storageSession` の `writeBody` で、開いているマップの本体へデバウンス自動保存を実施。切り替えなどの前にシェルが呼ぶ `flushPendingSave` をセッションへ登録する。
   - 文書 JSON は、自動保存の発火・履歴の確定・明示の保存や書き出し・共同編集の開始など、要求されたときだけ `serializeMapDocument` で作る。未保存（`hasPendingEdits`）は全文の文字列比較ではなく、`contentRevision` と確認済みの content revision の一致で見る。
   - `Home` の `storageMode` と復元由来（`restored` / `empty` / `failed`）、確認済みの content revision、強制要求、書き込み結果を `useMapStorageAutoSave` に集め、純粋関数 `deriveMapSaveStatus` で保存の状態を導く。`MapEditor` から `AppHeader` の常設 `MapSaveStatus` に渡す。状態はマップ本体だけを対象にし、既存の9系統の操作通知を増やさない。失敗の alert と JSON 救出案内は既存通知が担当する。
   - JSON ファイルのエクスポート（ダウンロード）およびインポート（ファイル読み込み・スキーママイグレーション検証・マップ置換）を提供。
5. **`useIllustrationGeneration`**:
   - ノードごとのイラスト生成状態（`idle` | `generating` | `succeeded` | `failed`）を管理。
   - 生成中のキャンセル用 `AbortController` を保持し、マップ置換（リセット）時や Undo / Redo の成功時（`documentRevision` の増加時）には進行中のリクエストと既存のプレビューを失効させる。
6. **`useNodeDuplicationAction`**:
   - 選択ノードの枝の複製を呼び、結果の通知を `useRevisionScopedNotice` で保持する。`documentRevision` が変わると古い通知を隠す。
7. **`useRevisionScopedNotice`**:
   - 操作結果の通知を、通知を出した時点の `documentRevision` と組にして保持し、`documentRevision` が変わると古い通知を隠す。`useNodeDuplicationAction` が複製の通知に、`MapEditor.tsx` が `MapStage` の `useMapClipboardEvents` からのコピー／貼り付けの通知に、`useOutlineImport` が箇条書きからの追加の成功の通知に、`MapEditor.tsx` が枝の構造の変更の通知（兄弟の順序変更・階層の上げ下げ・親の挿入・ノードだけ削除・同じマップ内の枝の移動・ラベルの一括置換・ノードの分割・統合の成功で共有し、`publishNotice` を `useSiblingReorderAction`・`useNodeIndentAction`・`useNodeParentInsertionAction`・`useNodeOnlyDeletionAction`・`useBranchMoveDialog`・`useLabelReplaceDialog`・`useNodeSplitDialog`・`useNodeMergeDialog` へ、`clearNotice` を `useNodeParentInsertionAction` へ渡す）に、それぞれ別の枠として使う。
8. **`useNodeLabelSearch` / `useNodeSearchNavigation`**:
   - `nodes` から作った索引を入力のたびに同期検索し、最終可視集合（折りたたみと解像度フィルターの積集合）と合わせて候補を構成する。
   - 候補選択時はノードIDの実在を確認し、閉じた祖先だけを展開し、必要なら表示モードを切り替えてから選択と `NodeFocusRequest` を発行する。検索、祖先の展開、表示切り替え、選択、viewport移動は編集履歴へ記録せず、`documentRevision` も増やさない。
9. **`useBranchCollapse` / `useMapDisplayState`**:
   - `useBranchCollapse` は表示専用の折りたたみ集合を `documentRevision` と組にして保持し、折りたたみによる可視集合 C、閉じたノードごとの全子孫数、`toggle` / `expandNodes` を返す。`documentRevision` が変わると全展開へ戻す。閉じた親へ `Tab` で子を追加できたときは、`MapEditor.tsx` が `expandNodes` でその親を展開する。閉じた兄弟の下へ階層を下げられたときは、`useNodeIndentAction` が `expandNodes` で新しい親を展開する。
   - `useMapDisplayState` は C と 3 番の解像度可視集合 R から最終可視集合 V = C ∩ R を作り、自動配置で折りたたみ中だけ表示用座標の `displayNodes` を返す。MapStage はこの `displayNodes` と V を受け取る。正本 `nodes` は変更しない。
10. **`useOutlineImport`**:
   - 箇条書きからの追加のダイアログの画面・テキスト・解析の結果・追加先の候補・ダイアログ内の通知・フォーカスの要求を持ち、成功の通知を `useRevisionScopedNotice` で保持する。`MapEditor.tsx` は `outlineImport.screen` などから `editorShortcutsEnabled` を作り、エディタの入口をまとめて止める（後述「箇条書きからの追加の流れ」）。
11. **`useSiblingReorderAction`**:
   - ヘッダーの「上へ」「下へ」の有効・無効、選択中のノードの移動、`MapStage` からのショートカット・ドラッグの要求を受け、`useNodes.reorderSibling` を呼んで結果の通知を、`MapEditor` から受け取った `publishNotice`（枝の構造の変更の通知の枠）へ出す（後述「兄弟の順序変更の流れ」）。
12. **`useNodeIndentAction`**:
   - ヘッダーの「階層を上げる」「階層を下げる」の有効・無効、選択中のノードの上げ下げ、`MapStage` からのショートカットの要求を受け、`useNodes.changeNodeIndent` を呼ぶ。成功した下げのときだけ新しい親を `expandNodes` で展開し、結果の通知を並べ替えと同じ `publishNotice` へ出す（後述「階層の上げ下げの流れ」）。
13. **`useNodeParentInsertionAction`**:
   - ヘッダーの「親を挿入」の有効・無効、選択中のノードへの挿入、`MapStage` からのショートカットの要求を受け、`useNodes.insertParentNode` を呼ぶ。成功したときだけ枠を空にして（`clearNotice`）ラベルの編集の要求を出し、失敗したときだけ通知を `publishNotice` へ出す（後述「親の挿入の流れ」）。

### 複数マップと切り替えの流れ

- **一括バックアップと追加復元（候補007）**: `domain/mapLibrary/libraryBackupCodec.ts` が V3 専用の一括 JSON、件数・UTF-8 32 MiB 上限を検証する。`domain/persistence/mapBackupSnapshot.ts` は書き出しと追加復元に共通する editor snapshot の資格を副作用なしで判定する。`services/persistence/libraryBackupExport.ts` は保存中一覧と editor snapshot を突き合わせ、別マップ本体を読み、欠損名と孤立本体数を集める。`libraryBackupFile.ts` はファイルサイズの先行検査、読込と Blob ダウンロードを行う。`libraryRestoreJournal.ts` は専用ジャーナルを厳格に検証し、`libraryRestoreTransaction.ts` は新 ID の計画、書込・ロールバック・起動時復旧を担当する。`mapLibraryStartupRunner.ts` は通常の一覧修復より先に専用・枝移動の両ジャーナルを判定する。両方ある、記録不正、他者変更、復旧失敗では保存内容を上書きせず保護モードにする。
- **一括操作の状態と UI**: `useMapPersistence` は layout effect で最新 document とこの mount の保存成功証拠を `MapStorageSession` に登録する。`mapLibrarySession.ts` は旧 session の登録を拒み、保護 session は snapshot を返さない。`useMapLibrary` が `prepareBackup`・`downloadBackup`・`previewRestore`・`confirmRestore` と世代・session 照合を担う。`useMapLibraryDialogState` は確認・読込画面、通知とフォーカスを管理し、`Home` (`page.tsx`) が `MapLibraryListScreen`・`MapLibraryBackupConfirm`・`MapLibraryRestoreConfirm`・`MapLibraryDialog` へ4操作を配線する。通常の追加復元は新 ID を一覧に追加し、現在の editor/session を維持する。復旧不能時だけ最新有効 document を保護 session の `initialJson` に渡して再マウントし、選択・履歴・viewport をリセットする。通知はダイアログ内と既存の `MapLibraryNoticeRegion` を使い、`MapEditor` の9系統や常設 `MapSaveStatus` を増やさない。
- **責務の分担**: インデックスの解析・正規化・更新・起動の計画・名前とファイル名の規則は純関数（`domain/mapLibrary/`）、通常の `localStorage` 読み書きは `services/persistence/mapLibraryStorage.ts` が担当し（新しいマップの保存と失敗時の後始末は、それを使う `newMapTransaction.ts`）、枝の移動は `branchMoveTransaction.ts` と `readBranchMoveIndex`、一括追加復元は `libraryRestoreTransaction.ts` と `libraryBackupExport.ts`、ジャーナルが残っているかの判定は `pendingJournal.ts`、原本への復元は `journalRollback.ts` が注入された storage を直接扱う、状態と操作の順序は `useMapLibrary`（セッションの照合の規則は `hooks/mapLibrarySession.ts`、表示用の値と操作の結果は `hooks/mapLibraryState.ts`）、ダイアログの画面とフォーカスは `useMapLibraryDialogState`、配線はシェル（`Home`）、表示と操作は部品（`MapLibraryControls`、`MapLibraryDialog` ほか）が受け持つ。
- **起動**: シェルは起動の判定が終わるまで `MapEditor` を描画せず、「マップを読み込んでいます…」を表示する。`useMapLibrary` の effect が `runMapLibraryStartup` を1回だけ実行し（`startupRef` で StrictMode の2回目を防ぐ）、結果から状態を作る。
- **書き込みと状態の更新**: 各操作は、最新のインデックスを持つ ref を基準に次のインデックスを計算し、`localStorage` へ書けたときだけ ref と React の状態を更新する。結果は `MapLibraryOperationResult`（`remounted` と通知）で返し、`useMapLibraryDialogState` がダイアログ内の通知かシェルの通知かに振り分ける。
- **セッション番号による照合**: `useMapLibrary` は、現在のマップが変わるたび（作成・切り替え・開いているマップの削除）にセッション番号を進め、その番号と `mapId` を閉じ込めた `MapStorageSession` を作って `MapEditor` へ渡す。`writeBody` は呼ばれた時点のシェルのセッション番号と一致し、`mapId` がインデックスにあるときだけ書き、そうでなければ `inactive` を返す。マップ id や `documentRevision` の値ではなくセッション番号で照合するため、A → B → A と切り替えても、最初の A のエディタの保存待ちが2回目の A へ書き込まれない。開いているマップの削除では、インデックスを書いた後、本体を消す前に番号を進め、旧エディタの保存が消した本体を書き戻さないようにする。
- **flush**: `MapEditor` の `useMapPersistence` が `registerFlush(flushPendingSave)` を `useLayoutEffect` で登録し、`useMapLibrary` は登録したセッション番号と組で持つ。切り替えと新規作成の前に現在のセッションの登録だけを同期で呼び、`failed` なら操作を中止する。開いていない別のマップの削除では、削除の後に呼んで、空いた容量へ保存待ちを書き直す。
- **再マウント**: `MapEditor` は `key={マップの id}:{createdAt}:{storageMode}` で描画されるため、切り替えや保護モードへの移行（`mapId` が同じままでも `storageMode` が変わる）で作り直され、`useNodes`（ノード・選択・編集履歴）、`documentRevision` と `resetRevision`（どちらも 0 から始まる）、ビューポート、解像度フィルター、折りたたみ、検索、エディタ内の通知、保存待ちのタイマーがすべて破棄される。新しいエディタの revision は旧エディタの値と一致しうるため、エディタの外へ結果を出す処理（保存、ダウンロード、シェルへの通知）は revision で照合しない。保存はセッション番号、JSON 読み込み（`useMapJsonImport`）と画像・単体 HTML・交換形式・アウトラインの書き出し（`useExportMountedRef`）はアンマウントの有無で判定し、イラスト生成は既存のアンマウント時の `abort` で止まる。
- **ダイアログ中のエディタ**: シェルはダイアログを開いている間、`MapEditor` へ `shortcutsEnabled={false}` を渡す。`MapEditor` は根に `inert` を付け、`window` にイベントを登録するショートカットのフックへ `enabled: false` を渡す。`MapStage` は `shortcutsEnabled` が false になった layout effect で `cancelActiveGesture()` を呼び、進行中のドラッグ（移動・接続・兄弟の並べ替え）とピンチを中止する。キーボードや2本目の指でダイアログを開いても、タッチの暗黙のポインタキャプチャで届く `pointerup` で操作が確定しない。シェルの通知（`MapLibraryNoticeRegion`）とダイアログは `MapEditor` の外にあるため、`inert` の影響を受けない。
- **他タブとの編集競合検出（Phase 16 候補008）**: 同一ブラウザの複数タブで同じマップを開いた際のデータ破壊を防ぐため、`services/persistence/storageEventHub.ts` が window の `storage` イベントを購読し、`hooks/useStorageConflictMonitor.ts` がセッション番号（`sessionNumber`）を照合した上で `domain/mapLibrary/mapConflict.ts`（`classifyStorageChange`）を用いて別タブでの本体更新・削除・一覧からの削除を早期検知する。さらに `createPersistentMapSession` 内で `lastPersistedSnapshotRef` を保持し、`writeBody` 実行直前にもストレージ上の最新値と照合する楽観ロック二重防御を敷く。競合検知時は自動保存タイマーおよび flush を即座にブロックし、未保存データを保護したまま、`MapSaveStatus` の警告バッジ（`"conflict"` / `"externallyDeleted"`）と操作通知バー10系統目（`MapConflictNotice`）を表示する。解決手段として「別名で保存」（旧マップへの flush をバイパスして新規マップへ直接退避）、「最新の内容を読み込む」（未保存がある場合は `MapConflictConfirmDialog` による破棄確認付き、クリーン時は即座に最新読込）、「JSON書き出し」を提供する。競合中における既存の切り替え（`switchMap`）・枝移動（`moveBranchToMap`）・一括復元（`confirmRestore`）は安全に中断・拒否し、新規作成（`createMap`）は旧マップ flush を安全にバイパスして遷移を継続する。

### 編集履歴の所有とリビジョン

- **所有者**: 編集履歴は `useNodeLayoutState` が呼ぶ `useMapHistory`（純粋な遷移は `domain/history/mapHistory.ts`）が所有する。ref を正とし、同じ結果を React state へ反映するため、同一イベント内の連続操作（追加→削除→Undo など）でも最新の状態を使える。`NodeMapState`（`nodes`・`layoutMode` および任意の `treeDirection` / `layoutSpacing` / `layoutStyle` / `branchLayouts` / `relations` / `groups`。ノード任意属性 `layoutPinned` を含む）を記録し、選択・viewport・表示フィルターは含めない。
- **ドラッグのグループ**: Pixi 側はドラッグの閾値を越えた最初の有効な移動を通知する直前に `onBeginNodeMove` を呼んで履歴グループのリースを受け取り（クリックだけでは履歴を開始しない）、移動のたびに有効かを確認する。ドラッグ全体が1操作になり、Undo / Redo / 別編集 / マップ置換でリースは失効し、遅れて届いた古い移動通知は無視される。自動配置の並べ替えのドラッグはグループを開かず、離したときの `reorderSibling` の1回の commit だけが履歴になる。
- **二種類のリビジョン**:
  - `resetRevision`: JSON 読み込みと初回復元による**マップ置換**で増加する（マップの切り替えでは増やさず、`MapEditor` ごと作り直す）。ステージの viewport 初期化、解像度フィルターのリセットなど、マップを開き直したときの初期化に使う。
  - `documentRevision`: マップ置換に加えて、**成功した Undo / Redo** でも増加する。編集中の状態・ジェスチャー・コンテキストメニューを閉じ、進行中のイラスト生成と既存プレビュー、枝の複製の通知、枝のコピー／貼り付けの通知、ノード検索の通知と中央移動要求、箇条書きからの追加の成功の通知、枝の構造の変更の通知（兄弟の順序変更・階層の上げ下げ・親の挿入・同じマップ内の枝の移動・ラベルの一括置換・ノードの分割・統合の成功）とまだ処理していないラベルの編集の要求を失効させ、枝の折りたたみを全展開へ戻す。箇条書きからの追加のダイアログは、開いた時点の `documentRevision` と比べて、控えた追加先の親が古くなったかを判定する。viewport と表示フィルターは維持する。
- **保存**: 復元後のマップは通常の 300ms デバウンス自動保存に流れる。履歴は保存しない。

### 枝の複製の流れ

- ヘッダーの `NodeDuplicateControl` が `useNodeDuplicationAction.duplicateSelected` を呼び、`useNodes.duplicateSubtree(sourceId)` へ渡す。
- `useNodes` は内部関数 `applySubtreeCopy`（貼り付けと共通）を通じて `applyStateChange` を 1 回だけ呼ぶ。コールバックは、最新の状態を受け取って `duplicateNodeSubtree` を実行し（ID は `nextAvailableEntityIds` で一括採番）、枝の中で閉じた関連線・グループ・枝の配置を `appendCopiedSubtree`（`domain/map/nodeMapStateLifecycle.ts`）で新しい ID に写す。追加と自動配置が 1 回の履歴になる。失敗時（`null`）はマップ・選択・履歴を変えない。成功時は複製根の ID を返し、選択する。
- `documentRevision` は増やさない。成功 / 失敗の通知は、`documentRevision` が変わる（Undo / Redo・マップ置換）と隠れる。

### 枝のコピー＆ペーストの流れ

- `MapStage` が `useMapClipboardEvents` を 1 回呼び、`window` の `copy` / `paste` イベントを受ける（`keydown` で C / V を捕まえず、`navigator.clipboard` も使わない）。`MapEditor` は `useNodes` の `copySubtree` / `pasteSubtree` と通知の発行関数を `MapStage` の props（`onCopySubtree` / `onPasteSubtree` / `onClipboardNotice`）として渡す。
- コピー: `copySubtree(sourceId)` が最新のノード配列から `encodeSubtreeClipboard` で専用形式の文字列を作る（ノード・選択・履歴は変えない）。hook が `clipboardData.setData("text/plain", ...)` して `preventDefault` する。失敗時は `preventDefault` せず、エラー通知だけを出す。
- 貼り付け: hook が `preventDefault` し、`getData("text/plain")` を `decodeSubtreeClipboard` で検証して `pasteSubtree(data)` に渡す。`useNodes` は複製と共通の内部関数 `applySubtreeCopy` を通じて `applyStateChange` を 1 回だけ呼び、最新の `layoutMode` で `insertNodeSubtree`（親は `null`、新しい根として追加）を実行する。`data` にある関連線・グループ・枝の配置も、複製と同じく新しい ID で写す。追加と自動配置が 1 回の履歴になる。失敗時（`null`）はマップ・選択・履歴・Redo を変えない。成功時は新しい根を選択し、`documentRevision` は増やさない。
- 同期のイベント処理なので、非同期のクリップボード要求の世代管理は持たない。

### 箇条書きからの追加の流れ

- **責務の分担**: 解析とプレビュー用の木は純関数（`domain/outline/`）、森の挿入は純関数 `insertNodeForest`（`domain/nodes/nodeForestInsertion.ts`）、手動配置の共通の規則は `domain/nodes/nodeManualPlacement.ts`、1回の commit は `useNodes.insertForest`、ダイアログの状態と操作の順序は `useOutlineImport`、配線は `MapEditor`、表示と操作は部品（`OutlineImportControl`、`OutlineImportDialog` ほか）が受け持つ。
- **開く**: ヘッダーの `OutlineImportControl` が `useOutlineImport.open` を呼ぶ。`open` はその時点の `selectedNodeId`（追加先の候補）と `documentRevision` を控え、画面を `input`、追加する位置を `"root"` にする。`MapEditor` は `editorShortcutsEnabled`（`shortcutsEnabled && outlineImport.screen === "closed" && branchMove.screen === "closed" && labelReplace.screen === "closed" && nodeSplit.screen === "closed" && nodeMerge.screen === "closed" && !persistence.isConfirmOpen`）が `false` になるので、根に `inert` を付け、`useMapHistoryShortcuts` と `MapStage`（その先の `useNodeKeyboardShortcuts`・`useMapViewportShortcut`・`useMapClipboardEvents`・`useNodeContextMenuDismissal`）を止める。ダイアログは根の兄弟に描くので操作できる。
- **プレビュー**: 「プレビュー」で `requestPreview` が `parseOutlineText(text)` を1回だけ呼ぶ（上限の判定 → BOM の除去と行の分割・行数の判定 → ラベルの取り出し → `W` の決定と階層の決定 → 警告の集計）。失敗（`too-long`・`too-many-lines`・`no-items`）なら `formatOutlineParseError` の文言を入力のエラーに出し、画面を変えない。成功なら解析の結果を状態に当て、画面を `preview` にしてプレビューの領域へフォーカスを当てる。プレビューの木（先頭の最大200件）は、`useOutlineImport` が解析の結果から `buildOutlinePreview` で作る（解析の結果が変わったときだけ作り直す）。
- **追加**: 「マップに追加」で `submit` が追加先を決める。子として追加する場合に、開いた時点から `documentRevision` が変わっていれば（JSON 読み込みでマップが置き換わった）、`insertForest` を呼ばずに「親が見つからない」の失敗にする。それ以外は `useNodes.insertForest(outline.items, target)` を1回呼ぶ。`insertForest` は部品の挿入と共通の内部関数 `applySubtreeInsertion` を通じて `applyTreeChange` を1回だけ呼び、そのコールバックで最新の `layoutMode` と採番の関数（allocator の `nextAvailableEntityIds` を使う）を渡して `insertNodeForest` を実行する。全ノードの追加と自動配置の再配置が1回の履歴になる。失敗（`parent-missing`・`invalid-items`・`placement-failed`。自動配置の失敗は `placement-failed`）ではノード・選択・履歴・Redo を変えない。成功したら先頭のルートを選択し、`{ ok: true, rootId, count }` を返す。`documentRevision` は増やさない。
- **通知とフォーカス**: 成功したら、`submit` は子として追加した場合だけ `expandNodes([parentId])` で親を展開し、成功の通知（`formatOutlineImportSuccess`）を操作通知バーの8系統目へ出し、テキストを空にして閉じ、`focusRequest` を `"header"` にする。`MapEditor` は閉じた描画（根の `inert` が外れた後）に、`useHeaderFocusReturn` でヘッダーのボタンへフォーカスを当てる（ボタンが無効か、表示されていないときは「JSON書き出し」（ドックに表示されているとき））。失敗したら、ダイアログ内の通知（`role="alert"`）に理由（`formatOutlineInsertFailure`）を出し、画面とフォーカスを変えない。
- **ダブルクリックの続き**: ダイアログの `onClickCapture` が `detail > 0` のクリックごとに、シェルから受け取った `dialogMouseClickedAtRef` へ時刻を控える。`MapStage` はその時刻から 500ms 以内の `dblclick` を無視する（マップのダイアログと同じ仕組み）。

### 兄弟の順序変更の流れ

- **責務の分担**: 並べ替えの規則は純関数（入口は `domain/nodes/nodeSiblingOrder.ts`、移動先の解決は `nodeSiblingReorderTarget.ts`、配列の組み替えは `nodeSiblingReorderSequence.ts`、手動配置の縦位置の入れ替えは `domain/nodes/nodeSiblingSwapPlacement.ts`、通知の文言は `domain/nodes/nodeSiblingOrderMessages.ts`）、ショートカットとドロップ位置の判定は純関数（`hooks/siblingReorderShortcut.ts`、`domain/map/siblingReorderDropSlot.ts`）、1回の commit は `useNodes.reorderSibling`、ボタンの状態と通知は `useSiblingReorderAction`、配線は `MapEditor`、表示と操作は部品（`NodeSiblingOrderControl`）と Pixi のジェスチャー（`createSiblingReorderGesture`）・描画（`renderSiblingReorderIndicator`）が受け持つ。domain は hooks・components を import しない（`ReorderSiblingResult` は domain に置く）。
- **入口**: ヘッダーの「上へ」「下へ」は `useSiblingReorderAction.moveSelected(direction)`、`Alt`（`Option`）+ `↑` / `↓` は `useSiblingReorderShortcut` から、自動配置のドラッグは `createSiblingReorderGesture` の解放から、それぞれ `MapStage` の `onReorderSibling` を通じて `useSiblingReorderAction.reorder(nodeId, request)` に届く。ボタンとショートカットは `{ kind: "step", direction }`、ドラッグは `{ kind: "drop", target }`（anchor の ID と前後）を渡し、配列の添字は渡さない。
- **commit**: `reorder` は `useNodes.reorderSibling(nodeId, request, visibleNodeIds)` を呼ぶ。`reorderSibling` は `applyTreeChange` を1回だけ呼び、そのコールバックの中で最新の `currentNodes` と `mode` を使って、`reorderSiblingByRequest` を実行する（`step` なら `findSiblingReorderTarget` で挿入先へ解決してから `reorderSiblingNodes`、`drop` なら受け取った挿入先のまま `reorderSiblingNodes`）。並べ替えは正本の全 `nodes` に対して行い、隠れた兄弟を消さない。自動配置では、この後に `applyTreeChange` が `layoutNodeForest` で全体を配置し直す。配列の順・手動配置の平行移動・自動配置の再配置が1回の履歴になる。端・失敗（`node-missing`・`node-hidden`・`invalid-target`・`placement-failed`。自動配置の失敗も `placement-failed`）ではノード・選択・履歴・Redo を変えない。成功しても選択と `documentRevision` は変えない（折りたたみを保つ）。
- **通知**: `reorder` は結果を `formatSiblingReorderNotice` で文言にし、`MapEditor` から受け取った `publishNotice` へ必ず1回出す。`MapEditor` は `useRevisionScopedNotice(documentRevision)` の1つの枠（枝の構造の変更の通知）を持ち、操作通知バーの9系統目として表示する。この枠は階層の上げ下げ・親の挿入・同じマップ内の枝の移動と共有する。ドラッグで元の位置へ落とした・中止した場合は `reorder` を呼ばないので、通知も変わらない。
- **止める場面**: ダイアログを開いている間は、根の `inert` でボタンとキャンバスが押せず、ショートカットは `MapStage` の `shortcutsEnabled`（`editorShortcutsEnabled`）で止まる。開いた時点で進行中の並べ替えのドラッグは、`shortcutsEnabled` が false になったことを受けて中止する。ドラッグ中の Escape は `shortcutsEnabled` によらず中止だけを行う。

### 階層の上げ下げの流れ

- **責務の分担**: 上げ下げの規則は純関数（`domain/nodes/nodeIndent.ts`。兄弟の走査は並べ替えと共通の `domain/nodes/nodeSiblingNeighbors.ts`、手動配置の平行移動は `domain/nodes/nodeIndentPlacement.ts`、通知の文言は `domain/nodes/nodeIndentMessages.ts`）、ショートカットの判定は純関数（`hooks/nodeIndentShortcut.ts`。共通の条件は `hooks/treeEditShortcutGuard.ts`）、1回の commit は `useNodes.changeNodeIndent`、ボタンの状態・新しい親の展開・通知の発行は `useNodeIndentAction`、通知の枠と配線は `MapEditor`、表示と操作は部品（`NodeIndentControl`。フォーカスの引き継ぎは `usePairedButtonFocusHandover`）が受け持つ。domain は hooks・components を import しない（`ChangeNodeIndentResult` は domain に置く）。
- **入口**: ヘッダーの「階層を上げる」「階層を下げる」は `useNodeIndentAction.changeSelected(direction)`、`Alt`（`Option`）+ `←` / `→` は `useNodeIndentShortcut` から `MapStage` の `onChangeNodeIndent` を通じて `useNodeIndentAction.change(nodeId, direction)` に届く。どちらも対象はノードの ID と向き（`"indent"` / `"outdent"`）で渡し、配列の添字や新しい親の ID は渡さない。ドラッグの入口は無い。
- **commit**: `change` は `useNodes.changeNodeIndent(nodeId, direction, visibleNodeIds)` を呼ぶ。`changeNodeIndent` は `applyTreeChange` を1回だけ呼び、そのコールバックの中で最新の `currentNodes` と `mode` を使って、domain の `changeNodeIndent` を実行する（新しい親はこの時点の配列で解決する）。上げ下げは正本の全 `nodes` に対して行い、隠れた兄弟を消さない・並びを変えない。自動配置では、この後に `applyTreeChange` が `layoutNodeForest` で全体を配置し直す（先頭のルートは変わらないので座標の引き継ぎは無い）。`parentId` の変更・配列の位置・手動配置の平行移動・自動配置の再配置が1回の履歴になる。端・失敗（`node-missing`・`node-hidden`・`invalid-structure`・`placement-failed`。自動配置の失敗も `placement-failed`）ではノード・選択・履歴・Redo を変えない。成功しても選択と `documentRevision` は変えない（折りたたみを保つ）。
- **展開**: `change` は、結果が成功した下げ（`ok` かつ `direction: "indent"`）のときだけ `expandNodes([newParentId])` を呼び、閉じていた新しい親を開く。commit と同じイベントの中で行うので、T が隠れた状態は描画されない。上げたとき・端・失敗では展開しない。
- **通知**: `change` は結果を `formatNodeIndentNotice` で文言にし、`MapEditor` から受け取った `publishNotice` へ必ず1回出す。兄弟の順序変更と同じ枠（操作通知バーの9系統目「枝の構造の変更の通知」）なので、並べ替えの通知の後に上げ下げをすると置き換わり、逆も同じ。親の挿入の失敗の通知も同じ枠に出し、成功したときは枠を空にする（次の「親の挿入の流れ」）。`documentRevision` が変わると消える。
- **止める場面**: ダイアログを開いている間は、根の `inert` でボタンが押せず、ショートカットは `MapStage` の `shortcutsEnabled`（`editorShortcutsEnabled`）で止まる。このときは「戻る」「進む」の抑止も行わない（既知の制限）。上げ下げにドラッグは無いので、ダイアログを開いたときに中止するジェスチャーは増えない。

### 親の挿入の流れ

- **責務の分担**: 挿入の規則は純関数（`domain/nodes/nodeParentInsertion.ts`。新しいノードの値は `domain/nodes/nodePlacement.ts` の `createParentNode`、手動配置の平行移動は上げ下げと共通の `domain/nodes/nodeIndentPlacement.ts`、失敗の通知の文言は `domain/nodes/nodeParentInsertionMessages.ts`）、ショートカットの判定は純関数（`hooks/nodeParentInsertionShortcut.ts`。共通の条件は `hooks/treeEditShortcutGuard.ts`）、1回の commit と新しいノードの選択は `useNodes.insertParentNode`、ボタンの状態・通知・ラベルの編集の要求は `useNodeParentInsertionAction`、通知の枠と配線は `MapEditor`、ラベルの編集の開始は `MapStage` の `useNodeLabelEditRequest`、表示と操作は部品（`NodeParentInsertControl`）が受け持つ。domain は hooks・components を import しない（`InsertParentNodeResult` は domain に置く）。
- **入口**: ヘッダーの「親を挿入」は `useNodeParentInsertionAction.insertSelected`、`Alt`（`Option`）+ `Enter` は `useNodeParentInsertionShortcut` から `MapStage` の `onInsertParentNode` を通じて `useNodeParentInsertionAction.insert(nodeId)` に届く。対象はノードの ID で渡し、配列の添字や新しいノードの ID は渡さない。
- **commit**: `insert` は `useNodes.insertParentNode(nodeId, visibleNodeIds)` を呼ぶ。`insertParentNode` は `applyTreeChange` を1回だけ呼び、そのコールバックの中で最新の `currentNodes` と `mode` を使って、対象の解決と新しい ID の採番（`nodeIdAllocator`）を行い、domain の `insertParentNode` を実行する。挿入は正本の全 `nodes` に対して行い、隠れた兄弟を消さない・並びを変えない。自動配置では、この後に `applyTreeChange` が `layoutNodeForest` で全体を配置し直す。新しいノードの追加・`parentId` の変更・配列の位置・手動配置の平行移動・自動配置の再配置が1回の履歴になる（続くラベルの確定は別の1操作）。成功すると新しいノードを選択する（`documentRevision` は変えない。折りたたみを保つ）。失敗（`node-missing`・`node-hidden`・`invalid-structure`・`id-conflict`・`placement-failed`。自動配置の失敗も `placement-failed`）ではノード・選択・履歴・Redo を変えない。
- **成功のとき**: `insert` は `clearNotice` で枝の構造の変更の通知の枠を空にし（成功の通知は出さない）、`documentRevision` と組にした `NodeLabelEditRequest` を `labelEditRequest` として出す。`MapEditor` が `MapStage` へ渡し、`useNodeLabelEditRequest` が `useLayoutEffect` で `startEditing(nodeId, "")` を呼び、`NodeLabelEditor` の入力欄が描かれて `autoFocus` でフォーカスが移る。要求の `documentRevision` が違う・ノードが無い・処理済みの `sequence` のときは編集を始めない。
- **失敗のとき**: `insert` は `formatNodeParentInsertionFailureNotice` の文言（理由によらず「親ノードを挿入できませんでした。」）を、`MapEditor` から受け取った `publishNotice` へ1回出す。ラベルの編集の要求は出さず、枠も空にしない。同じ文言の失敗が続くと、2回目以降は読み上げられないことがある（既知の制限）。
- **押し続け**: ボタンの `Enter` の押し続けは、ボタンの `keydown`（`event.repeat` の `Enter` を `preventDefault()`）で止め、フォーカスが移った先の入力欄へ届くリピートの `Enter` は `NodeLabelEditor` が確定しない。この2つの対策は組で働く。`Alt` + `Enter` の押し続けは、ショートカットの判定（`repeat` は `"suppress"`）で止める。`useNodeKeyboardShortcuts` は `Alt` を含む `Enter` で兄弟を足さない。
- **止める場面**: ダイアログを開いている間は、根の `inert` でボタンが押せず、ショートカットは `MapStage` の `shortcutsEnabled`（`editorShortcutsEnabled`）で止まる。ラベル編集中・ジェスチャー中・IME 変換中・対話要素（目印のある5つのボタン以外）にフォーカスがあるときも止まる。

### ノードだけ削除の流れ

- **ドメイン**: `domain/nodes/nodeOnlyDeletion.ts` の `canDeleteNodeOnly` が選択・実在・可視を判定し、`deleteNodeOnly` が全ノード配列から純粋な候補を作る。対象実在→可視→geometry→`indexNodeForest` の検証後、全配列順の直下の子だけを対象位置へ移し `parentId` を付け替える。孫以降は保持し、表示配列は使わない。最終layoutは呼ばない。
- **構造確定**: `useNodes.deleteNodeOnly` は `applyStateChangeWithOutcome` の最新の状態で候補を作り `applyStateChange` に1回渡す。関連線・グループ・枝の配置の掃除（`removeNodesFromState`）も同じ候補に含める。`layoutNodeForest` 成功時だけ確定し、1回のUndo / Redoにする。manualでは全座標維持、autoで先頭根が変わる場合は旧先頭の座標を新先頭へ渡して再配置する。失敗は入力・選択・履歴・保存対象を変えない。成功後だけ対象選択を解除し、他の選択を保持する。ID allocator・通常成功時のdocumentRevision・V3 codecは変更しない。
- **action**: `useNodeOnlyDeletionAction` は `canDelete` と `deleteSelected` を返す。`MapEditor` から全ノード・選択・最終可視集合・削除API・`publishTreeEditNotice` を受け、成功statusまたは `nodeOnlyDeletionMessages.ts` の失敗errorを既存9系統目の枠へ1回発行する。通知状態や独自レイアウトは持たない。
- **Control**: `NodeOnlyDeleteControl` は必須の `canDelete` / `onDelete` を受け、「親を挿入」の直後へ置く。`aria-label="選択中のノードだけ削除"`、`title="子孫を残して、選択中のノードだけ削除"`、`disabled={!canDelete}`。clickのdetail 0/1を許し2以上を無視、既存 `preventRepeatedActivationClick` でEnter / Spaceのrepeatを抑止する。pointerdownやフォーカス移動は扱わない。
- **境界**: MapStageのpropsと既存 `onDeleteNode` による枝削除、入力欄の文字削除は変更しない。残る子の折りたたみを保持し、表示レベルで隠れた子を強制表示しない。disabled後のactiveElementは実ブラウザのU節で別途確認する（未実施）。

### 枝の移動の流れ

- **責務の分担**: 枝の変換は純関数（`domain/nodes/nodeBranchMove.ts`）、ジャーナルの永続化と復旧は `services/persistence/` の `branchMoveJournal.ts`・`branchMoveTransaction.ts`・`mapBranchTransfer.ts`、セッションの調整は `useMapLibrary.moveBranchToMap`、シェルの通知とフォーカスは `useMapLibraryDialogState.moveBranchToMap`、ダイアログの操作の状態は `useBranchMoveDialog`、表示は `BranchMoveDialog` が持つ。
- **開く**: `BranchMoveControl` が `useBranchMoveDialog.open` を呼び、その時点の選択と `documentRevision` を固定する。候補は描画ごとに最新の `nodes` から導く。`submit` は `useLatestRef` の最新の値で再判定する。
- **同一マップ**: `useNodes.moveBranch` は `applyTreeChangeWithOutcome` で `moveNodeBranch` を1回の commit にする。成功の後に移動先の祖先を `expandNodes` で開き、移動元が表示レベルで隠れているときだけ全表示にし、操作通知バーへ通知する。
- **別マップ**: `Home` は現在の `storageSession` を束ねた callback を `MapEditor` へ渡す。`useMapLibrary.moveBranchToMap` は flush の後に保存済みのインデックスを読み直して `transferStoredBranch` を呼び、確定の後にだけ `commitNewSession` する。古いセッションの呼び出しと再入は `session` の同一性で拒否する。
- **失敗**: 原本へ戻せれば結果の `notice` をダイアログに表示する。戻せなければ `moveBranchToMap` が `enterProtectedMode` で保護モードへ移し、`enteredProtectedMode` 付きの失敗を返す。`MapEditor` の `key` が変わって作り直されるので、シェルの通知だけが残る。
- **フォーカス**: 閉じるときの戻し先は「枝を移動」。ボタンが無効か、表示されていないときは「JSON書き出し」（ドックに表示されているとき）へ送る。再マウントで旧 `MapEditor` の状態は失われるため、別マップの成功と保護モードの移行は `headerFocusRequest` を通して `Home` の `useLayoutEffect` で戻す。保護モードの戻し先は `MapEditor` の prop `exportButtonRef` が指す「JSON書き出し」。

### 枝の別マップへの切り出しの流れ（Phase 27・058）

- **責務の分担**: 枝の変換とスタブ挿入は純関数（`domain/nodes/extractBranchToMap.ts` の `extractBranchToNewMap`）、永続化 TX は `services/persistence/mapBranchExtract.ts`（枝移動ジャーナルと同系統）、セッション調整は `useMapLibrary.extractBranchToNewMap`、ダイアログ状態は `useBranchExtractDialog` / `branchExtractDialogState.ts`、表示は `BranchExtractDialog.tsx`、入口は `NodeContextMenu` と `MapStage` が持つ。
- **開く**: コンテキストメニューから `useBranchExtractDialog.open` を呼び、選択 ID と `documentRevision` を固定する。可用性は `nodeBranchExtractAvailability.ts`（meta 非関与・locked は枝内 ∪ 離脱元親。ルート直下の枝は親を検査しない）。
- **確定**: `submit` は `onExtractBranchToNewMap`（`useMapLibrary.extractBranchToNewMap`）を呼び、成功でダイアログを閉じて新マップへ切り替え（履歴リセット・Undo 不可）。失敗はダイアログ内エラー。`documentRevision` の変化は stale として確定を止める。
- **フォーカス**: 成功後は枝の別マップ移動と同様にヘッダー「マップ一覧」へ。保護モード移行時は「JSON書き出し」へ。

### マップのアーカイブの流れ（Phase 27・060）

- **永続化**: `MapUserMeta.archivedAt`（厳密 ISO）。`mapLibraryMetaCodec.ts` の `MAP_USER_META_KEYS` に含める。`toggleMapFavorite` 等の既存更新は `archivedAt` を保持する。
- **一覧**: `filterAndSortMapsForList` が `all` / `favorites` / `recent` からアーカイブ済みを除外し、`archived` タブで `archivedAt` 降順に並べる。UI は `MapLibraryListFilters.tsx`（第 4 タブ）と `MapLibraryListRow.tsx`（アーカイブ／解除ボタン）。
- **操作**: `useMapLibrary.archiveMap` / `unarchiveMap` が `runArchiveMap` / `runUnarchiveMap` を経由してメタのみ更新（本体非タッチ）。`libraryMetaStatus !== "ready"` または保護モードでは拒否。

### 関連線・グループ枠の流れ（Phase 28・061/062/063）

- **責務の分担**: 正規化・重複・比較・プロジェクションは純関数（`domain/map/relationGroupModel.ts`）。重複判定は `relationConflict.ts`、削除／マージ／枝移動時の GC・ID 書換は `relationGroupLifecycle.ts`。ノードの増減に合わせて関連線・グループ・枝の配置を一緒に直す手順は `nodeMapStateLifecycle.ts`。追加／削除／更新の計画は `mapRelationMutation.ts` / `mapGroupMutation.ts`。可用性は `mapRelationAvailability.ts` / `mapGroupAvailability.ts`。コンテキストメニュー項目の解決は `mapRelationGroupContextMenus.ts`。選択ガードは `mapCanvasSelectionGuards.ts`。キャンバス選択・CRUD・`isNodeOpBlocked` の正本は `useRelationGroupActions`（`addRelation` / `removeRelation` / `updateRelation` / `addGroup` / `removeGroup` / `updateGroupLabel` / `canvasSelection`）。公開する `selectRelation` / `selectGroup`（ノードの選択も空にする側）は `useNodeSelectionActions.ts`。`useNodes` は同 API の再公開と、ノード操作へのガード配線のファサード。描画は `renderMapRelations.ts` / `renderMapGroups.ts`。入口は `NodeContextMenu`（「関連線を追加」「関連線で結ぶ」「グループ化」「この枝をグループ化」）、相手ピッカーは `RelationPartnerPickerDialog.tsx`、意味／ラベル編集は右パネル `RelationDetailSection.tsx` / `GroupDetailSection.tsx`（`NodeDetailPanel`）。Delete 振替は `useNodeKeyboardShortcuts`。
- **選択**: `MapCanvasSelection`。relation / group 選択時はノード主選択をクリアし、既存のノード対象操作を無効化する（inventory 正本）。
- **永続化**: MapDocument V3 の文書級任意キー。不正要素はエントリ除去。エンコード時の空配列はキー省略（`mapDocumentEncoder` / `mapDocumentState`）。

### 自動配置の拡張の流れ（Phase 29・064/065/066）

- **責務の分担**: 様式・枝方向の型と正規化は `types/layoutStyle.ts` / `types/branchLayout.ts`。配置コンテキストは `nodeMapLayoutContext.ts`（`NodeMapLayoutContext` / `resolveLayoutNodeForestOptions`）。配置は `layoutNodeForest`（`nodeAutoLayout.ts`）が `layoutStyle` で分岐し、放射は `nodeRadialLayout.ts`、orthogonal の枝方向は `nodeBranchLayoutEngine.ts` / `nodeBranchLayout.ts`。ピン対応配置は `nodeLayoutPinnedAwarePlacement.ts` / `nodeLayoutPlacementShared.ts`。`nodeLayoutPinned.ts` は属性の付与／解除・座標更新のみ。純計画は `planLayoutFieldUpdate.ts` / `planBranchLayoutUpdate.ts`。枝方向の lifecycle は `branchLayoutLifecycle.ts`（関連線・グループと一緒に直す手順は `nodeMapStateLifecycle.ts`）。可用性は `mapLayoutStyleAvailability.ts` / `mapBranchLayoutAvailability.ts` / `mapLayoutPinnedAvailability.ts`（共有型は `mapHeaderLayoutControlTypes.ts`）。ピンドラッグの MapEditor→stage 配線は `resolvePinnedNodeDragCallbacks.ts`。公開操作は `useNodes.setLayoutStyle` / `setBranchLayout` / `setNodeLayoutPinned` / `movePinnedNode` / `finalizePinnedNodeMove`（操作は `useNodePlacementActions.ts`、状態の更新は `useNodeLayoutState`）。ヘッダーは `LayoutStyleControl.tsx` / `MapHeaderLayoutControls.tsx` / `useMapHeaderLayoutControls.ts`。コンテキスト／詳細パネルは `NodeContextMenu.tsx` / `NodeDetailPanel.tsx`。ピンドラッグを始める判定は `nodeGestureFactory.ts`。
- **即時再配置**: `layoutStyle` 切替・`layoutPinned` 付与／解除は `auto` なら 1 Undo でリレイアウト。`branchLayouts` は `auto` かつ orthogonal のときのみ。radial 中は `treeDirection`／枝方向 UI を disabled（値保持）、`layoutSpacing` は有効。
- **ガード**: 関連線／グループ選択・保護／競合・アウトラインでは入口無効。locked はピン操作・ピンドラッグ拒否（inventory 正本: `docs/superpowers/specs/2026-11-24-phase29-auto-layout-extensions-inventory.md`）。
- **永続化**: MapDocument V3 の文書級任意キーとノード `layoutPinned`。未知様式は orthogonal 扱い、不正枝方向エントリは除去。エンコード時の `orthogonal`／空配列はキー省略。

### 一括置換の流れ

- **責務の分担**: 一致の判定・位置の対応づけ・置換後のラベルの計算は純関数（`domain/search/nodeLabelReplace.ts` の `planLabelReplace`）、ラベルの適用は純関数（`domain/nodes/nodeLabelUpdate.ts` の `replaceNodeLabels`）、ダイアログの状態遷移は純関数（`hooks/labelReplaceDialogState.ts`）、プレビューの行の選別・状態文言は純関数（`hooks/labelReplacePreview.ts`。stale の文言と表示用のラベルの整形は、分割・統合と共有する `hooks/dialogPreviewText.ts`）、プレビューと確定の調整は `useLabelReplaceDialog`、履歴への 1 操作としての記録は `useNodes.updateNodeLabels`、表示は `LabelReplaceDialog` が持つ。`BranchMove` の構成（状態の純関数・フック・表示・ヘッダーのボタン）に倣う。
- **開く**: `LabelReplaceControl` が `useLabelReplaceDialog.open` を呼び、その時点の `selectedNodeIds`・`documentRevision`・`mapId` を固定する。範囲の既定は選択が 2 件以上のときだけ「選択のみ」。ボタンはマップ表示でだけ描くので、アウトラインで残った見えない複数選択を見えないまま変えない。`MapEditor` は `editorShortcutsEnabled`（`labelReplace.screen === "closed"` を含む）が `false` になるので、根に `inert` を付けてショートカットを止める。ダイアログは根の兄弟（`inert` の外）に描く。
- **プレビュー**: 最新の `nodes` と遅延させた入力から `planLabelReplace` を `useMemo` で作る。表示は `emptied`（常に）と `replace`（先頭 200 件）で、`unchanged` は出さない。状態文言のライブリージョンは常に描画する。
- **確定**: `submit` は `useLatestRef` の最新の値で、開いているか・確定できるか（対象あり・検索語あり・stale でない・入力に追いついている）を再判定し、計画を作り直して `replace` 行の `Map` を `updateNodeLabels` へ 1 回だけ渡す。`false` ならダイアログを閉じずにエラーを表示し、成功なら `publishNotice`（枝の構造の変更の通知の枠）へ成功の通知を出して閉じる。二重の確定は、確定を押した同じ処理で閉じることと `submittedRef` で防ぐ。
- **外から閉じる**: マップの切り替えは `mapId` の不一致で検出し、フォーカスを奪わずに閉じる。開いた後の `documentRevision` の変化は stale として確定を止め、状態には残さず表示するエラーに替える。
- **フォーカス**: 開くと検索語へ、閉じるとヘッダーの「一括置換」へ戻す。ボタンが無効か、表示されていないときは「JSON書き出し」（ドックに表示されているとき）へ戻す。

### ノードの分割・統合の流れ

- **責務の分担**: 分割の規則（断片への分け方・計画・差し込み）は純関数（`domain/nodes/nodeSplit.ts`）、統合の規則（計画・ラベルの連結・重要度・イラストの引き継ぎ・メモ・URL・タグ・出典の連結（上限超過は `note-too-long`・`links-too-many`・`tags-too-many`・`sources-too-many`）・子の付け替え）は純関数（`domain/nodes/nodeMerge.ts`）、区切り文字の定義は `domain/nodes/nodeSeparator.ts`、失敗の文言は `nodeSplitMessages.ts` / `nodeMergeMessages.ts`、ダイアログの状態遷移は純関数（`hooks/nodeSplitMergeDialogState.ts`）、状態文言とプレビューの組み立ては純関数（`hooks/nodeSplitPreview.ts` / `hooks/nodeMergePreview.ts`）、開閉・区切り文字・フォーカスの要求・stale の誤りといった状態の共通部分は `useNodeSplitMergeDialogState`、プレビューと確定の調整は `useNodeSplitDialog` / `useNodeMergeDialog`、履歴への 1 操作としての記録は `useNodes.splitNode` / `useNodes.mergeNodes`、表示は `NodeSplitDialog` / `NodeMergeDialog`（区切り文字の入力は共有の `NodeSeparatorField`）が持つ。一括置換と同じ構成（状態の純関数・フック・表示・ヘッダーのボタン）に倣い、ダイアログの枠は共通部品にしない。
- **開く**: `NodeSplitControl` / `NodeMergeControl` が `open` を呼び、その時点の対象（分割は主選択、統合は選択集合と主選択）・`documentRevision`・`mapId` を固定する。ボタンはマップ表示でだけ描くので、アウトラインで残った見えない複数選択を見えないまま変えない。ボタンの有効判定は、分割が「主選択が存在し可視」、統合が「選択が 2 件以上」だけで、親が違うなどの理由は開いたあとのプレビューの状態文言で示す。`MapEditor` は `editorShortcutsEnabled`（`nodeSplit.screen === "closed"`・`nodeMerge.screen === "closed"` を含む）が `false` になるので、根に `inert` を付けてショートカットを止める。ダイアログは根の兄弟（`inert` の外）に描く。区切り文字は開くたびに既定（分割は `、`、統合は半角スペース）へ戻す。
- **プレビュー**: 最新の `nodes` から `planNodeSplit` / `planNodeMerge` を `useMemo` で作り、`useDeferredValue` では遅らせない（入力直後の古いプレビューを確定できる隙間と、追いつくまでの保留の管理をなくすため）。状態文言のライブリージョンは常に描画し、中身だけを替える。統合の「統合されて消えるノード」は先頭の 200 件だけを出し、超えた件数を注記するが、確定の対象には全件を含める。
- **確定**: `submit` は `useLatestRef` の最新の値で、開いているか・確定できるか（計画が成功・stale でない）を再判定し、現在の計画を `expected` として `splitNode` / `mergeNodes` を 1 回だけ呼ぶ。`useNodes` は、分割は `applyTreeChangeWithOutcome`、統合は `applyStateChangeWithOutcome` の中で最新の配列から計画を作り直し、`isSameNodeSplitPlan` / `isSameNodeMergePlan` で `expected` と照合して、違えば何も変えず `plan-changed` を返す（再計画そのものが失敗したときは、その失敗の理由を返す）。どちらも一致したときだけ 1 回の変更として確定するので、確定全体が 1 操作の Undo / Redo になる。分割の新しい ID は、計画が通った後に `nextAvailableEntityIds` で 1 回だけ採番する（計画の失敗では採番が進まず、自動配置の失敗では欠番が出る）。分割は選択を変えず、統合は成功したときだけ `selectOnly(残したノード)` で選択を置き換える。どちらも構造編集なので `documentRevision` は上げない。結果が `{ ok: false; reason }` の失敗ならダイアログを閉じずに `role="alert"` へ文言を出し、成功なら `publishNotice`（枝の構造の変更の通知の枠）へ成功の通知を出して閉じる。二重の確定は、確定を押した同じ処理で閉じることと `submittedRef` で防ぐ。
- **外から閉じる**: マップの切り替えは `mapId` の不一致で検出し、フォーカスを奪わずに閉じる。開いた後の `documentRevision` の変化は stale として確定を止め、状態文言とエラーに共有の文言（`STALE_DIALOG_MESSAGE`）を出す。
- **フォーカス**: 開くと区切り文字のプルダウンへ、閉じるとヘッダーのボタンへ戻す。戻す処理は `useHeaderFocusReturn` が行い、統合の成功後のように確定でボタンが無効になったときは、押しても無害な「ノードを分割」（統合の成功後は有効）へ、それも無効なら「JSON書き出し」へ移す。`Enter` は、「その他」の入力欄でだけ（IME 変換中・リピートを除いて）確定し、プルダウンでは確定しない。

### 詳細メモ・Markdownメモ（候補011・候補053）の流れ

- **責務の分担**: 規則（上限・正規化・更新）は `domain/nodes/nodeNote.ts`、Markdown 内のリンク・画像 URL の検証と画像ラベル整形は `domain/nodes/nodeNoteMarkdownUrl.ts`、保存形式の検証は `domain/persistence/mapDocumentNodeNote.ts`（`mapDocumentNode.ts` から呼ぶ。`mapDocumentNodeProjection.ts` は `note` があるときだけ項目を出す。複数タブの競合の比較は `mapConflict.ts`）、更新経路は `useNodes.previewNodeNote` → `useNodeLayoutState.applyNonStructuralPreview` → `useMapHistory.preview`、テキスト欄の下書き・途中反映・確定は `useNodeNoteEditing`（途中反映の待ち時間の規則は `hooks/nodeNotePreviewDelay.ts`）、表示と表示切替は `NodeNoteSection` / `NodeNoteEditor` / `NodeNoteMarkdown` / `NodeDetailPanel` が持つ。
- **履歴と表示切替**: フォーカスで `beginMoveHistory` を呼んで履歴のグループを始め、入力の途中反映はグループの中で `preview` するため履歴に積まない。`blur` で残りを反映して `finish` し、フォーカスしてから外すまでを 1 回の履歴にする（内容が変わらなければ積まない）。`Escape` はフォーカスを入れた時点の内容へ戻して欄から出る（履歴を積まない）。ノード選択時のみ「編集」「プレビュー」タブを表示し、「プレビュー」へ切り替える際は `<textarea>` にフォーカスが残っていれば先に `blur()` して未反映の下書きを即時確定する（`activeMode === "preview"` のときだけ `<NodeNoteMarkdown>` を描画し、両 `role="tabpanel"` は DOM に残して `hidden` で切り替える）。
- **文書の入れ替え**: `NodeNoteEditor` は `key={`${id}:${documentRevision}`}` で作り直し、Undo / Redo・JSON 読み込み・マップの切り替えのあとに古い下書きを新しい文書へ書かないと同時に、表示モード `mode` も初期値 `"edit"` へ戻す。アンマウントでの反映は、グループが有効なとき（キャンバスで別のノードを選んだ場合）だけ行い、失効したグループ（文書の入れ替え）では書かない。

### URLの添付（候補012）の流れ

- **責務の分担**: 規則（検証・正規化・追加・削除・文言）は `domain/nodes/nodeLink.ts`、保存形式の検証は `domain/persistence/mapDocumentNodeLinks.ts`（`mapDocumentNode.ts` から呼ぶ。`mapDocumentNodeProjection.ts` は `links` があるときだけ項目を出す。クリップボードの貼り付けも同じ検証を通る）、複数タブの競合と履歴の比較は `mapConflict.ts`・`mapHistory.ts`（要素ごと）、統合は `nodeMerge.ts`、検索は `nodeLabelSearch.ts`、キャンバスの印は `renderNodeMarkers.ts`、更新経路は `useNodes.addNodeLink` / `removeNodeLink` → `useNodeLayoutState.applyNonStructuralChange`、フォームの状態は `useSingleInputAttributeForm`、表示は `NodeLinksSection`、配置は `NodeDetailPanel`、配線は `MapEditor` が持つ。
- **単一の解釈**: 検証・保存・「開く」は同じ `new URL(...).href` を使う。描画では `toSafeLinkHref` でもう一度確かめ、正規化済みの http / https でない値は `<a>` にしない。
- **履歴**: 追加・削除はそれぞれ即時に 1 回の履歴（途中反映・履歴グループは使わない）。`mapHistory.areNodesEqual` は配列を要素ごとに比べるので、内容が同じ `links` では履歴を積まない。
- **文書の入れ替え**: `NodeLinksSection` はノードの ID だけの `key={`links:${id}`}` で作り直し（別のノードの下書きを引き継がない）、`documentRevision` の変化（Undo / Redo・JSON 読み込み・マップの切り替え）では作り直さずに、描画中に前回の世代と比べて下書きとエラーだけを消す（作り直すとリンクや削除ボタンのフォーカスが `body` へ落ちるため。L-155・L-588）。

### タグ（候補023）の流れ

- **責務の分担**: 規則（正規化・同じタグとみなすものの除去（`uniqueNodeTags`）・追加・削除・文言）は `domain/nodes/nodeTag.ts`、保存形式の検証は `domain/persistence/mapDocumentNodeTags.ts`（`mapDocumentNode.ts` から呼ぶ。`mapDocumentNodeProjection.ts` は `tags` があるときだけ項目を出す。クリップボードの貼り付けも同じ検証を通る）、複数タブの競合と履歴の比較は `mapConflict.ts`・`mapHistory.ts`（要素ごと）、統合は `nodeMerge.ts`（`nodeTag.ts` の `uniqueNodeTags` で同じタグとみなすものを除き、上限超過は `tags-too-many`）、更新経路は `useNodes.addNodeTag` / `removeNodeTag` → `useNodeLayoutState.applyNonStructuralChange`、フォームの状態は `useSingleInputAttributeForm`、表示は `NodeTagsSection`。検索・キャンバス・アウトライン書き出し・画像書き出しは使わない（JSON の書き出し・クリップボードは `tags` を出力する）。
- **単一の解釈**: 検証・保存・表示は同じ `normalizeNodeTagName` の結果（まとめた名前）を使う。同じタグかどうかは `domain/shared/nameComparisonKey.ts` の `nameComparisonKey`（`U+200D`・`U+FE0E`・`U+FE0F` の除去 → NFKC → 空白のまとめと trim → 小文字化 → NFKC）だけで決め、保存と表示は最初の表記のまま。
- **履歴**: 追加・削除はそれぞれ即時に 1 回の履歴（途中反映・履歴グループは使わない）。
- **文書の入れ替え**: `NodeTagsSection` はノードの ID だけの `key={`tags:${id}`}` で作り直し、`documentRevision` の変化では作り直さずに、描画中に前回の世代と比べて下書きとエラーだけを消す（`NodeLinksSection` と同じ。L-155・L-588）。
- **属性の表**: 任意の属性の分割・統合・親の挿入での扱いは `nodeAttributePolicy.ts` の表に宣言し、`nodeAttributePolicy.test.ts` で実装との一致と全属性の往復・比較を検査する。

### 出典情報（候補054）の流れ

- **責務の分担**: 規則（正規化・同じ出典とみなす鍵と重複の除去（`uniqueNodeSources`）・追加・削除・文言）は `domain/nodes/nodeSource.ts`、保存形式の検証は `domain/persistence/mapDocumentNodeSources.ts`（`mapDocumentNode.ts` から呼ぶ。`mapDocumentNodeProjection.ts` は `sources` があるときだけ項目を出す。クリップボードの貼り付けも同じ検証を通る）、複数タブの競合と履歴の比較は `mapConflict.ts`・`mapHistory.ts`（`areNodeSourcesEqual`。要素がオブジェクトのため参照が違っても中身が同じなら同値）、統合は `nodeMerge.ts`（`uniqueNodeSources` で同じ出典とみなすものを除き、上限超過は `sources-too-many`）、更新経路は `useNodes.addNodeSource` / `removeNodeSource` → `useNodeLayoutState.applyNonStructuralChange`、表示とフォームの状態は `NodeSourcesSection`。検索・キャンバス・アウトライン書き出し・画像書き出しは使わない（JSON の書き出し・クリップボードは `sources` を出力する）。
- **単一の解釈**: 検証・保存・表示は同じ `normalizeNodeSource` の結果を使う。同じ出典かどうかは `nodeSourceKey` だけで決め、URL は links と同じ `normalizeNodeLinkUrl` / `toSafeLinkHref`。
- **履歴**: 追加・削除はそれぞれ即時に 1 回の履歴（途中反映・履歴グループは使わない）。
- **文書の入れ替え**: `NodeSourcesSection` はノードの ID だけの `key={`sources:${id}`}` で作り直し、`documentRevision` の変化では作り直さずに、描画中に前回の世代と比べて下書きとエラーだけを消す（`NodeLinksSection` / `NodeTagsSection` と同じ。L-155・L-588）。
- **属性の表**: 任意の属性の分割・統合・親の挿入での扱いは `nodeAttributePolicy.ts` の表に宣言し、`nodeAttributePolicy.test.ts` で実装との一致と全属性の往復・比較を検査する。

### ノード検索と移動の流れ

- `NodeSearchBox` の入力を `useNodeLabelSearch` が受け、`domain/search/nodeLabelSearch.ts` で正規化済み索引（ラベルと URL）を同期走査する。表示候補は現在の `nodes` 配列順の先頭50件で、総一致数は別に保持する。
- 検索候補の共有契約 `NodeSearchListItem` は `types/nodeSearch.ts` が所有し、検索結果の `NodeSearchMatch` に現在の表示状態 `hidden` を加えた型として、生成hookとUIの双方が依存する。
- 候補はノードIDで識別する。クリックまたは Enter の時点で `useNodeSearchNavigation` が最新の `nodes` を再検索し、削除済みならエラー通知を出して終了する。
- 対象の祖先に閉じた枝があれば、閉じた祖先だけを展開する（詳細は次の「枝の折りたたみと表示座標の流れ」）。対象が解像度フィルターで隠れていれば、重要度を表示できる最小レベルへ切り替える。両方を行ったときは通知文を半角空白で連結する。その後、ノードを選択し、`documentRevision` 付きの `NodeFocusRequest` を `MapStage` へ渡して、その描画の表示用座標で現在倍率のまま中央へ移動する。
- 検索状態とviewportは永続化対象ではなく、検索の一連の処理は `NodeMapState` を変更しない。したがって編集履歴、V3 JSON、`localStorage` の形式に影響しない。

### 枝の折りたたみと表示座標の流れ

- `useBranchCollapse` は正本の全 `nodes` を一度索引化し、子を持つ実在ノードの折りたたみ指定と各ノードの全子孫数を管理する。ヘッダーの件数は、選択中の親が閉じている間はその全子孫数（解像度フィルターで既に非表示の子孫も含む）で、未選択・葉・展開中は 0件。折りたたみ集合は `NodeMapState` に含めず、操作によって `documentRevision` や履歴を変更しない。
- 折りたたみによる集合を C、全 `nodes` から計算した解像度可視集合を R とし、MapStage、接続線、hit test、メニュー、編集、選択解除は V = C ∩ R を共通利用する。高重要度の子孫も閉じた祖先を越えて表示されない。
- 自動配置では `nodeCollapseLayout` が C のノードだけを配置して表示用 `displayNodes` へ座標を合成する。保存（`localStorage`）、コピー、複製、削除、イラスト生成は正本 `nodes` を使うため、隠れたノードと元座標を保つ。JSON・PNG・SVG などの書き出しも正本の座標を使い、どのノードを書き出すかは、書き出しの対象（全件・表示中・選択）で決まる。手動配置では正本座標をそのまま表示する。
- 検索結果を選ぶと `useNodeSearchNavigation` が対象の厳密な祖先だけを展開し、必要な場合だけ解像度表示も変更する。その描画の最新 `displayNodes` 座標へフォーカスする。無関係な閉じた枝と対象自身の指定は維持する。
- 閉じた親へ `Tab` で子を追加できたときだけ、`MapEditor.tsx` がその親を展開し、新規ノードの編集が見える状態にする。閉じた親への接続では折りたたみ指定を変えないため、接続した子は V から外れる。
- 手動配置で閉じた親をドラッグすると、`moveNodeSubtree` が正本 `nodes` の部分木全体を動かすため、隠れた子孫も同じ量だけ移動する。複製・貼り付けで発行した新しいIDは折りたたみ集合に含まれないため、新しい枝は展開した状態で表示され、元の枝の指定は維持される。各操作の利用者向けの説明は features.md の 10.4 節にまとめる。折りたたみや構造変更で選択中・編集中のノードが V から外れた場合は、`useHiddenNodeInteractionReset` が選択解除・編集取消・ジェスチャー取消を行う。
- import、自動復元、成功した Undo / Redo で文書世代が変わると全展開へ戻る。同じIDが再利用されても旧指定や旧フォーカス要求を持ち越さない。

---

## 4.2 単一方向データフローとシーケンス

### ノード作成・移動・レンダリングフロー

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Stage as MapStage (DOM/Pixi)
    participant UseNodes as useNodes
    participant LayoutState as useNodeLayoutState
    participant Domain as domain/nodes (Pure Logic)
    participant PixiScene as useRenderedMapScene / Pixi

    User->>Stage: キャンバス上をダブルクリック
    Stage->>UseNodes: addNode(x, y)
    UseNodes->>LayoutState: applyTreeChange(...)
    LayoutState->>Domain: createRootNode(id, x, y)
    alt layoutMode === "auto"
        LayoutState->>Domain: layoutNodeForest(candidateNodes)
        Domain-->>LayoutState: 整列済み Node[]
    else layoutMode === "manual"
        LayoutState-->>LayoutState: candidateNodes
    end
    LayoutState-->>UseNodes: setNodes(nextNodes)
    UseNodes-->>Stage: 新しい nodes プロパティを渡す
    Stage->>PixiScene: 依存配列 (nodes) の変化を検知
    PixiScene->>PixiScene: renderer.update(options)（createMapSceneRenderer で実行時ごとに 1 回作った保持レンダラー）
    PixiScene->>User: WebGL Canvas に新ノードを描画反映
```

### AIイラスト生成・サムネイル反映フロー

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Menu as NodeContextMenu
    participant GenHook as useIllustrationGeneration
    participant Service as services/illustration
    participant Route as Route Handler (Next.js)
    participant CF as Cloudflare Workers AI
    participant UseNodes as useNodes

    User->>Menu: "イラストを生成" クリック
    Menu->>GenHook: generateIllustration(nodeId)
    GenHook->>GenHook: setGeneration({ status: "generating" })
    GenHook->>Service: generateIllustrationThumbnail(label)
    Service->>Route: POST /api/illustrations { label }
    Route->>CF: 翻訳 (@cf/meta/m2m100-1.2b)
    CF-->>Route: 英語プロンプト
    Route->>CF: 画像生成 (@cf/black-forest-labs/flux-1-schnell)
    CF-->>Route: PNG/JPEG バイナリ
    Route-->>Service: 200 OK { image: base64 }
    Service->>Service: オフスクリーン Canvas で 128px 正方形にトリミング & JPEG 圧縮
    Service-->>GenHook: data:image/jpeg;base64,...
    GenHook->>GenHook: setGeneration({ status: "succeeded", dataUrl })
    User->>GenHook: "ノードに設定" をクリック
    GenHook->>UseNodes: attachIllustration(nodeId, dataUrl)
    UseNodes->>UseNodes: nodes ステート更新
    UseNodes->>User: Pixi キャンバスおよびサイドパネルにイラスト表示
```
