# MapEditor のフォーカス復帰とダイアログの描画をまとめる 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 手書きのフォーカス復帰 4 件とクリックの記録を共通化し、ダイアログの JSX を機能ごとのコンポーネントへ移す。

**設計:** `docs/superpowers/specs/2026-12-24-map-editor-dialogs.md`

## Global Constraints

- 既存のテストは変えずに通す。例外は `MapEditor.dialogs.test.tsx` のソースを調べるテストだけ（Task 2）。
- 変わってよい動作は、取り込みのボタンが無効なときと、4 つのボタンが表示されていないときの戻り先だけ。
- ファイルの取り込みの `dynamic()` は、同じ形（`ssr: false`、`loading: dynamicChunkLoading`）のまま移す。静的な import に変えない。
- ダイアログは根の `<div data-map-id>` の外に描く。
- 新しいコンポーネントの props の型は、フックの戻り値の型から作り、フィールドを書き写さない。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。今あるコメントは、処理と一緒に移す。
- コミットはメインセッションが行う。

## Task 1: フォーカスの復帰とクリックの記録

**Files:**

- Modify: `client/src/components/map/MapEditor.tsx`、`client/src/components/map/MapEditorDockSlots.tsx`
- Test: `client/src/app/__tests__/` と `client/src/components/map/__tests__/` の、対象のダイアログを扱う既存のファイルへ追加。合う場所が無ければ `client/src/components/map/__tests__/` の `MapEditorDialogFocusReturn.test.tsx`（フォーカス）と `MapEditorDialogMouseClick.test.tsx`（クリックの記録）を作る

**Interfaces:**

- `useHeaderFocusReturn({ focusRequest, consumeFocusRequest, buttonRef, fallbackRefs })` は変えない。`fallbackRefs` は `useMemo` で作った配列を渡す（今の `splitFocusFallbacks` と同じ。「JSON書き出し」だけのものは 1 つを使い回す）。
- `MapEditor` の中に `const recordDialogMouseClick = useCallback(() => { dialogMouseClickedAtRef.current = Date.now(); }, [dialogMouseClickedAtRef]);`
- `MapEditorDockSlots` の書き出しの入力は、`dialogMouseClickedAtRef` の代わりに `onPrintMouseClick: () => void` を受け取る。

**テストの手掛かり:**

- 共同編集の状態の差し替え: `MapEditorCollabLock.test.tsx` のモック。ドックの設定: `testing/seedUiPrefsDockSlots.ts` の `seedUiPrefsDockAllVisible(storage, ids)`。
- 開き方が分かりにくいもの: 切り出しと関連線の相手は右クリックメニュー（`pageBranchExtract.test.tsx`、`MapEditorCollabPublishConfirm.test.tsx`）、部品はコマンドパレット、リンク切れは `brokenLinksDialogRequest` を増やして再描画、AI 支援は `MapEditor.dialogs.test.tsx`。
- クリックの記録は `detail > 0` のときだけ動く。`fireEvent.click` なら `{ detail: 1 }` を付ける。

- [x] 4 つのダイアログごとに「閉じたときにボタンが無効なら『JSON書き出し』へ移る」テストを足す（既にあるものは足さない）。「JSON書き出し」をドックに出し、閉じた後も、元のボタンが無効であることを確かめる（開いている間は常に無効なので、閉じる前に見ても意味が無い）。取り込みの 2 つは、開いた後に共同編集の状態を `active` に差し替えて無効にする。取り込みの 2 つが失敗することを確かめる。
- [x] コマンドパレットから開いた一括置換で、ボタンが無いときに「JSON書き出し」へ移るテストを足し、失敗することを確かめる。
- [x] ファイルの取り込みの 4 つの形式それぞれで、元のボタンへ戻るテストが無ければ足す（変更前から通る）。
- [x] クリックの記録を、17 か所と印刷の設定のすべてについて確かめるテストを足す（変更前から通る）。クリックの前に記録を `null` に戻す。既にあるものは足さない。
- [x] 4 つを `useHeaderFocusReturn` に置き換え、記録を `recordDialogMouseClick` にする。
- [x] 次を 1 つずつ壊して、挙げたテストが失敗することを確かめて戻す: 4 つの `fallbackRefs` をそれぞれ空にする（そのダイアログの「無効なら」のテスト）、ファイルの取り込みの ref を常に OPML のものにする（ほかの 3 形式）、`onMouseClick` をダイアログごとに空の関数にする（そのダイアログの記録のテスト）。

## Task 2: ダイアログの描画をコンポーネントへ移す

**Files:**

- Create: `client/src/components/map/MapEditorNodeDialogs.tsx`、`MapEditorImportDialogs.tsx`、`MapEditorLearnDialogs.tsx`、`MapEditorCrossMapDialogs.tsx`、`MapEditorTourDialog.tsx`
- Modify: `client/src/components/map/MapEditor.tsx`、`client/src/components/map/__tests__/MapEditor.dialogs.test.tsx`

**Interfaces:** props は、フックの戻り値をまとめて受け取る（例: `branchMove: ReturnType<typeof useBranchMoveDialog>`）。どれも `onMouseClick: () => void` を受け取る。

| コンポーネント | `onMouseClick` のほかに渡すもの |
| --- | --- |
| `MapEditorNodeDialogs` | 5 つのフックの戻り値、枝の移動用の `mapId`・`mapMoveTargets`・`nodes` |
| `MapEditorImportDialogs` | `outlineImport`・`exchangeImport`・`nodes`（`resolveOutlineParentCandidate` の import も移す） |
| `MapEditorLearnDialogs` | `learning` |
| `MapEditorCrossMapDialogs` | `crossMapDialogs`・`corpus`・`storageMode`・`removeNodeMapLink` |
| `MapEditorTourDialog` | `Pick<UseMapEditorTourAndPresentationReturn, "tourEditor" \| "tourHeaderDisabled" \| "previewTourStep">` の 3 つと `tour` |

`MapEditor.tsx` の `dynamicChunkLoading` の import は、残る 3 つの `dynamic()` が使うので消さない。

- [x] `MapEditor.dialogs.test.tsx` のソースを調べるテストを直す: `ExchangeImportDialog` の `import()` と描画条件は `MapEditorImportDialogs.tsx` で、静的な import が無いことは両方のファイルで確かめる。ほかの 3 つの検査は変えない。移す前は失敗することを確かめる。
- [x] 5 つのコンポーネントを作り、JSX と「開いているときだけ描画する」条件を移す。学習の 2 つは、常にマウントして `open` を渡す。`MapEditor` で使わなくなった import を消す。
- [x] 既存のテストと Task 1 のテストがそのまま通ることを確かめる。
- [x] 各コンポーネントで `onMouseClick` を渡すのを 1 つずつやめ、Task 1 のテストが失敗することを確かめて戻す。学習の 2 つを開いているときだけの描画に変え、閉じた後の復帰のテストが失敗することを確かめて戻す（失敗するテストが無ければ足す）。

## Task 3: 文書と全体の検証

- [x] 設計書の「文書」のとおりに更新する。
- [x] `client` で `npm run verify` を実行する。
