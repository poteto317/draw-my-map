# 同じ処理の写しをまとめる（#196）

## 目的

同じ判定・同じ手順の写しが、入力欄のキー操作、マップのお気に入り・フォルダーの操作、サーバーの設定、マップツアー、値の検証、テストの補助にある。直すときに一部を直し忘れるので、1 か所にまとめる。画面の動作・文言・保存する値・API の応答は変えない。

## 決めたこと

コミットは項目ごとに分ける。

### 1. Enter・Space の抑止

`components/layout/imeKeyboard.ts` に置く。

- `isImeKeyEvent(event)`: 変換中か（`nativeEvent.isComposing` または `keyCode === 229`）。
- `suppressFormInputEnterKey(event)`: `mapFolderScreenControls.ts` から移す。変換中か押し続けの Enter だけ既定動作を止める。フォームの `onKeyDown` でも使うので、引数の型は `KeyboardEvent<HTMLElement>` に広げる。
- 使う所: `mapFolderScreenControls.ts` を import している画面、`NodeTagsSection`・`NodeSourcesSection`・`NodeLinksSection`・`NodeMapLinksSection`・`MapLibraryNameForm`・`NodeCustomAttributesSection`・`NodeTaskSection`。後ろの 2 つと、`OutlineEditor`・`suppressBackupRestoreActionKey` は `nativeEvent.keyCode` を読んでいるが、React の `keyCode` は keydown では同じ値になる。後ろの 2 つは、先に変換中・押し続けのテストを足す。
- `isImeKeyEvent` は、`components/` の React のイベントで変換中を判定している所（`NodeSeparatorField`・`LabelReplaceDialog`・`TourEditorDialog`・`CommandPaletteDialog`・`CrossMapSearchDialog`・`PartsLibraryDialog`・`OutlineImportInputScreen`・`OutlineEditor`・`ShareCommentComposer`・`suppressBackupRestoreActionKey`）でも使う。DOM のイベントを受け取る所（`useDialogFocusTrap`・`useSiblingReorderDragEscape`・`mapHistoryShortcut`）と、値を分けて渡す所（`treeEditShortcutGuard`・`nodeIndentShortcut`・`nodeSearchKeyAction`）は、受け取る形が違うので変えない。`useNodeNoteEditing` は、層の規則で `hooks/` から `components/` を import できないので変えない。

ボタンの押し続けは、既存の `repeatedEnterClick.ts` の `preventRepeatedActivationClick` を使う。使う所: `ExchangeImportInputScreen`・`OutlineImportInputScreen`・`ForestImportPreviewScreen`・`OutlineImportControl`・`ExchangeImportControl`・`MapLibraryControls`・`AppSettingsDialog`・`DockCustomizeDialog`・`MapConflictConfirmDialog`・`OutlineToolbar`。`MapConflictConfirmDialog` で置き換えるのは、外側の `handleKeyDown` だけ。確定ボタンは、キーを問わず押し続けを止めていて条件が違うので変えない。

`MapLibraryTrashScreen` と `MapLibraryDeleteConfirm` の `guardSingleClick` は、`mapFolderScreenControls.ts` のものを使う。後者は処理が渡されないことがあるので、共有の関数の引数を `(() => void) | undefined` に広げる。取り消せない削除で二重に防いでいる理由のコメントは残す。

### 2. お気に入り・フォルダー・アーカイブの操作

`hooks/mapLibraryMetaActions.ts` の中に、次の 2 つを足し、`runArchiveMap`・`runUnarchiveMap`・`runToggleFavorite`・`runAssignFolder`・`runCreateFolder`・`runRenameFolder`・`runDeleteFolder` で使う。

- 対象のマップを探し、無ければ「対象のマップが見つかりませんでした。」の失敗を返す関数。
- メタデータを書き込み、失敗なら書き込み失敗の結果を、成功なら次の状態と成功の結果を返す関数。

確かめる順（ready → 対象 → 内容 → 変更なし → 書き込み）は、今のままにする。起動時・開いたとき・削除・復元の保存と、初期化は、失敗したときの扱いが違うので変えない。

### 3. サーバーの環境変数と OpenAI の設定

- `server/common/readEnv.ts` に `readEnv(env, name)` を置き、`aiAssistConfig.ts`・`sttConfig.ts`・`trustedClientIp.ts`・`cloudflareImageGenerator.ts` で使う（どれも、空白だけの値を未設定とみなす）。`checkMutationRequest.ts` の 2 つの変数の `||` は、読み方が 1 行で済むので変えない。
- `server/common/openaiClientOptions.ts` に `OPENAI_BASE_URL`・`OpenAIClientOptions`・`createOpenAIClientOptions(apiKey, timeout)` を置き、`openaiTextGenerator.ts`・`openaiWhisperTranscriber.ts` で使う。環境変数を SDK に読ませない理由のコメントも移す。時間の上限（AI 支援の定数と、文字起こしの 120 秒）は、呼び出し側が渡す。元の場所からの再 export はしない。
- Anthropic の設定は項目が違うので変えない。

### 4. 表示の状態（`MapViewSnapshot`）の検証と、文字数

- `domain/nodes/mapViewSnapshotShape.ts` に `isMapViewSnapshot(value)` を置き、`mapTour.ts` と `mapViewBookmarkStorage.ts` で使う。判定の条件は、今の 2 つで同じ。
- ツアーは、決まった項目だけを写した値を返す（余分な項目を保存しない）。この写しは `mapTour.ts` に残す。ブックマークは今のまま、受け取った値をそのまま使う。
- `mapTour.ts` の `normalizeSnapshot` と `mapTourMutation.ts` の `normalizeSnapshotForTour` に共通する、`resolveRestoredMapView` で正規化して ID がすべて存在するかを見る部分だけを、`mapTour.ts` の `normalizeTourSnapshot(snapshot: MapViewSnapshot, nodes, nodeIdSet): MapViewSnapshot | null` にまとめる。形の検証と項目の写しは、保存した値を読む経路だけで行い、ステップの追加・上書きには足さない（足すと、新しい拒否と項目の除去が加わる）。
- `domain/shared/codePointLength.ts` に `codePointLength` を置き、`mapReviewCards.ts`・`mapTour.ts`・`mapTourMutation.ts`・`mapLearn.ts` の写しを消す。`mapName.ts` の `countMapNameLength` は、名前の長さの数え方として公開している関数なので残し、中身だけ `codePointLength` を使う。式の中に `Array.from(…).length` を直接書いている所は変えない。

### 5. マップツアーと学習の操作

`hooks/useMapTourActions.ts` の 8 つの操作に共通する「計画を立てる → 失敗なら理由を残す → 成功なら反映する → 反映できなければ `placement-failed`」は、既にある `hooks/stateChangeOutcome.ts` の `applyStateChangeWithOutcome` とほぼ同じなので、これを使う。違いは、更新の関数が呼ばれなかったときの結果で、今の関数は `placement-failed`、ツアーは作成が `invalid-title`、ほかが `missing-tour` を返す。そこで、呼ばれなかったときの結果を省略できる引数で受け取れるようにする。省略したときの動作は変えない。

`hooks/useMapLearnActions.ts` の 3 つの操作も同じ手順なので、同じ関数を使う。呼ばれなかったときの結果は、`revealLearnNode` は `already-revealed`、ほかの 2 つは今も `placement-failed` になるので省略する。`useRelationGroupActions.ts` は、反映できないときの理由が操作ごとに違うので変えない。

返す関数の参照が変わる条件（`applyStateChangeRaw`・`newStepId`）は変えない。

### 6. `isRecord`・`hasOnlyKeys`

`domain/shared/unknownRecord.ts` のものを使い、`mapSnapshot.ts`・`redactCspReport.ts`・`nodeTaskAttributes.ts`・`libraryRestoreJournal.ts`・`useShareCommentsController.ts`・`shareNotificationListState.ts` の写しを消す。`xmindCodec.ts` に直接書かれた同じ条件 6 か所と、`parseShareViewDocument.ts` の 1 か所も置き換える。`xmindCodec.ts` の `extractSheets` は、配列を先に処理していて条件の書き方が違うので変えない。`types/branchLayout.ts` は、`types/` から `domain/` を import しないので変えない。

- `useShareCommentsController.ts` と `shareNotificationListState.ts` の写しは配列も通すが、続けて必須の項目を確かめるので、JSON から来る配列はどちらでも拒まれる。
- `hasOnlyKeys` は `ReadonlySet` を受け取るので、呼び出し側で許すキーを定数の集合にする。

### 7. テストの補助

- `Blob` を文字列で読む写し（`pageCollapse`・`pageHistory`・`useMapSvgExport`・`useMapHtmlExport`・`outlineTextDownload`・`printMapSvg` の各テスト）は、既にある `src/testing/readBlobText.ts` を使う。
- 共有のコメント・スレッド・通知の見本（`ShareCommentView`・`ShareCommentThreadView`・`ShareNotificationView` を作る関数）は、`src/testing/shareCommentFixtures.ts` に置く。既定値がテストごとに違う場合は、既定値が同じものだけを置き換え、違うものは、その差を引数で渡して読める場合に限って置き換える。`components/share/testing/shareCommentWriteCases.ts` の `OPEN_THREAD` も、見本の既定値と同じなので置き換える。サーバーの記録（`…Record`・D1 の行）の見本は対象にしない。

## 対象外

- 使われていないコードの削除。
- 動作が変わる修正（メモの切り詰めが絵文字の途中で切れること、部品のダイアログの Enter の押し続け）。
- 押し続けの Enter だけを止める所（`GroupDetailSection`・`NodeLabelEditor`・`preventRepeatedEnterClick` を使う所）。Space は止めない仕様なので、まとめない。

## テスト

- 移した関数には、直接のテストを足す（変換中・`keyCode` 229・押し続け・ほかのキー、`readEnv` の空白だけの値、`isMapViewSnapshot` の項目ごとの不正な値、`codePointLength` の絵文字、`applyStateChangeWithOutcome` の呼ばれなかったときの結果）。
- OpenAI の設定の直接のテストは、送信先・`organization`・`project`・`maxRetries`・`logLevel` を、定数ではなく文字どおりの値で比べる。今の 2 つのテストは実装と同じ定数で比べているので、送信先の書き間違いを見つけられない。
- 項目 1 の `NodeTaskSection`・`NodeCustomAttributesSection` は、変更前のコードで通るテストを先に足す。
- 項目 2・5 は、操作ごとに、失敗の理由・確かめる順・書き込みの回数を守るテストがあるかを見て、無い所を先に足す。
- ほかは今のテストがそのまま通ることを確かめ（移した定数・関数の import 先だけは変える）、まとめた関数を 1 か所ずつ壊して、使う側のテストが検出することを確かめる。
