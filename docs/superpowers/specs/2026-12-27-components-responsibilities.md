# components の責務の整理（動作を変えないリファクタリング）

## 目的

`client/src/components` には、同じ規則の写しが離れた場所にあり、片方だけを直すと食い違うところがある。機能を 1 つ変えるときに直す場所を 1 つにする。画面の見た目・文言・操作の結果・保存する内容は変えない。

以下のパスは、断りがなければ `client/src/` からの相対で書く。

## 守ること

項目に書いた条件のほか、すべての項目で次を守る。

- **依存の向き**: `docs/architecture/overview.md` の依存表に従う。hooks と domain は components を参照しない。`components/layout/`・`components/share/` に置く新しいフックを、`hooks/` から使わない。新しいファイルは、型だけの `import` も含めて、移した元のファイルを参照しない。
- **再 export**: 移したものを元の場所から再 export しない。使う側の `import` を新しい場所へ直す。
- **effect**: 項目に書いたもの以外は、種類（`useEffect`・`useLayoutEffect`）・互いの順・依存配列・後始末を変えない。
- **ref**: 描画中に ref を読み書きしない。最新の値を ref に入れる時点は変えない。フックが ref を返すときは、呼び出し側で分割代入して受け取る。
- **コールバックの参照**: 今、再描画しても変わらない関数は、変わらないままにする。
- **イベントの順**: `preventDefault`・`stopPropagation` を呼ぶ条件と、ほかの処理との前後を変えない。
- **画面**: 要素の並び・`role`・`aria-*`・`title`・文言・クラス名・フォーカスの移り先を変えない。
- **遅延読み込み**: `import()` を書く場所と形、開いている間だけマウントする部品を変えない。
- **lint**: `react-hooks` の規則と React Compiler の警告を、新しい無効化のコメントで避けない。今ある無効化のコメントは、対象の effect と一緒に移す。

## 決めたこと

### マップの画面

#### 1. 右クリックメニューの項目を 1 つの一覧にする

- 今の場所: `components/map/NodeContextMenu.tsx` の `NodeContextMenu`、`NodeContextMenuBranchLayout.tsx`、`nodeContextMenuLayout.ts` の `NODE_CONTEXT_MENU_SIZE`。
- 問題: 1 つの項目が、件数（`itemCount`）・最初にフォーカスする項目（`autoFocusTarget`）・描画の 3 か所に別々の条件で書かれている。`NODE_CONTEXT_MENU_SIZE` の高さは、最大の項目数 `13` の直書き。項目を足して 1 か所を忘れると、メニューの高さが足りない、フォーカスが入らない、画面の下からはみ出す、のどれかになる。ボタンのクラス名も 2 つのファイルに同じ写しがある。
- 新しい `components/map/nodeContextMenuItems.ts` に、並びと個数の正本を置く。このファイルが参照するのは型の `types/branchLayout.ts` だけにする。

```ts
export const NODE_CONTEXT_MENU_ITEM_IDS = [
  "illustration", "extract", "relationAdd", "relationConnect",
  "groupCreate", "branchGroup", "layoutPinned",
] as const;
export type NodeContextMenuItemId = (typeof NODE_CONTEXT_MENU_ITEM_IDS)[number];

// NodeContextMenuBranchLayout.tsx から移す
export const BRANCH_DIRECTION_ITEMS: readonly { direction: BranchLayoutDirection; label: string }[];
export const BRANCH_LAYOUT_MENU_ITEM_COUNT = 1 + BRANCH_DIRECTION_ITEMS.length + 1;

export const NODE_CONTEXT_MENU_MAX_ITEM_COUNT =
  NODE_CONTEXT_MENU_ITEM_IDS.length + BRANCH_LAYOUT_MENU_ITEM_COUNT;
export const NODE_CONTEXT_MENU_ITEM_CLASS_NAME: string; // 今の itemClassName と同じ文字列
```

- `NodeContextMenu` は、props を変えずに、中で次の表を作る。

```ts
type NodeContextMenuItem = {
  visible: boolean;
  label: string;
  disabled: boolean;
  onClick: (() => void) | undefined;
  preload?: () => void;
};
const items: Record<NodeContextMenuItemId, NodeContextMenuItem> = { /* 7 項目 */ };
const shownIds = NODE_CONTEXT_MENU_ITEM_IDS.filter(
  (id) => items[id].visible && items[id].onClick !== undefined,
);
const branchLayoutShown = branchLayoutVisible && onSetBranchLayout !== undefined;
```

  件数は `shownIds.length + (branchLayoutShown ? BRANCH_LAYOUT_MENU_ITEM_COUNT : 0)`、フォーカスする項目は `shownIds[0]`、描画は `shownIds` の順。`shownIds` が空で `branchLayoutShown` なら、今と同じく枝の方向の最初のボタンに `autoFocusFirst` を渡す。
- 変えない条件:
  - 項目の並び、`role="menuitem"`、各ボタンの `onMouseDown` の `preventDefault`、メニューの枠の `onDoubleClick`・`onContextMenu`・`onMouseDown`。
  - 先読み（`preloadBranchExtract`・`preloadRelationPartnerPicker`）は、`onPointerEnter` と `onFocus` の両方に付ける。先読みの無い項目には付けない。`preloadDialogs` の 2 行の `import` は 1 行にする。
  - イラストの項目の `visible` は、`onGenerateIllustration` があること。`disabled` は常に `false`（DOM に属性は出ないので、今と同じ）。文言は `getIllustrationActionLabel(hasIllustration)`。
  - `NodeContextMenuBranchLayout` の見出し・`menuitemradio`・`aria-checked` の条件・「文書の既定に戻す」の `disabled` は変えない。
- `nodeContextMenuLayout.ts` は `measureNodeContextMenuHeight(NODE_CONTEXT_MENU_MAX_ITEM_COUNT)` を使う。値は今と同じ。`NODE_CONTEXT_MENU_ITEM_HEIGHT` は、このファイルの中だけで使うので export を外す。
- 残る差: 今は「`visible` が真で、操作の関数が無い」項目を、描画しないのに高さには数える。変更後は数えない。`MapEditor` はすべての操作を常に渡し、`MapStage` が関数を渡さない条件（選んだノードの数や主選択の有無）では domain の `visible` も偽になるので、この組み合わせは画面では起きない。ほかの組み合わせの結果は同じ。

#### 2. MapStage のメニューの配線の写しをまとめる

- 今の場所: `components/map/MapStage.tsx` の `handleContextMenu`・`touchLongPressContextMenuHandler`・`handleDeleteRelation`・`handleDeleteGroup`・`guardInput`・`resizeHandlesEnabled` と、`NodeContextMenu` に渡す操作の関数。
- 問題:
  - 判定の結果（閉じる・選ぶ・開く）を実行する後半が、右クリックと長押しに 2 つある。「選択済みのノードでは選択を畳まない」という規則の説明は、右クリックの側にしか無い。
  - メニューの項目を実行するときの「押した時刻を記録する → メニューを閉じる → 操作する」が、項目ごとに書かれている。新しい項目で記録を忘れると、ダブルクリックの 2 打目でノードが増える。
  - 編集を止める条件の組（保護・競合・外部削除）を、同じ部品の中で 4 回組み立てている。
- 決めた形: `MapStage` の中に、次の 3 つを置く。

```ts
const mapEditGuard = useMemo(() => ({
  viewMode: "map" as const,
  isProtectedMode,
  hasConflict: hasMapConflict,
  isExternallyDeleted,
}), [isProtectedMode, hasMapConflict, isExternallyDeleted]);

const applyContextMenuAction = (action: MapContextMenuAction): void => {
  /* dismiss → contextMenu.close()
     select  → onSelectNode(action.nodeId)
     open    → 未選択なら onSelectNode、続けて contextMenu.open
     suppress・native → 何もしない */
};

const runMenuItem = (operation: () => void): void => {
  menuActivatedAtRef.current = Date.now();
  contextMenu.close();
  operation();
};
```

- 変えない条件:
  - 前半は、それぞれのハンドラに残す。右クリックは、`ctrlKey` かつジェスチャー中なら `cancelActiveGesture()` を先に呼び、`native` なら何もせず返り、それ以外は `event.preventDefault()` を呼んでから結果を実行する。長押しは、`isOverlayFollowUpClick()` なら何もせず返り、`pointerType: "touch"` を渡す。container が無いときの扱い（右クリックは `suppress` として `preventDefault` まで行う、長押しは返るだけ）も変えない。
  - 長押しの関数を ref に入れるのは、今と同じ依存配列の無い `useLayoutEffect`。
  - `runMenuItem` は、クリックの処理の中だけで呼ぶ。`NodeContextMenu` には `() => runMenuItem(() => 操作)` の形で渡し、操作の関数を渡さない条件（`undefined`）は今のまま。
  - 枝のグループ化で `branchGroupMemberIds` が `null` を返したときは、記録も閉じることもせずに返る。`runMenuItem` の前で判定する。
  - `handleDeleteRelation`・`handleDeleteGroup` の依存は、保護の 3 つの値の代わりに `mapEditGuard` にする。`mapEditGuard` は 3 つのどれかが変わったときだけ変わるので、関数の参照が変わる時点は同じ。
  - `resizeHandlesEnabled` の 3 つの否定は `!isDocumentBlocked(mapEditGuard)` にする。どの組み合わせでも結果は同じ。
- メニューの部分を別の部品に切り出すことはしない。理由は「対象外」に書く。
- 長押しの結果は、変更の前後で同じ。今は、長押しが成立した時点でジェスチャーが終わっておらず、判定が `suppress` を返すので、メニューは開かない。仕様（features.md の 38.2 節）と違う不具合だが、直すと動作が変わるので、ここでは直さない。この結果を固定するテストも足さない。

#### 3. 書き出しの配線を 1 つのフックにする

- 今の場所: `components/map/MapEditor.tsx` の書き出しの状態と計算（`exportScope` から `handleExportJson` まで、離れた場所にある `exchangeClosedNodes`・`useExchangeExport`・`useOutlineExport`）、`components/map/MapEditorDockSlots.tsx` の `ExportInput`。
- 問題: 書き出す対象（全件・表示中・選択）の規則が、`MapEditor` の離れた 2 か所にある。対象の種類を足すときに、交換形式の側を直し忘れると、形式によって違うノードが書き出される。`ExportInput` は書き出しの内部の値を 1 つずつ受け取るので、形式を足すたびに 3 か所を直すことになる。
- 決めた形: `hooks/useMapEditorExport.ts` を作る。

```ts
type UseMapEditorExportInput = {
  nodes: Node[];
  visibleNodeIds: ReadonlySet<number>;
  selectionTargetIds: readonly number[];
  relations: readonly MapRelation[] | undefined;
  groups: readonly MapGroup[] | undefined;
  branchLayouts: readonly BranchLayout[] | undefined;
  layoutMode: NodeLayoutMode;
  treeDirection: TreeDirection | undefined;
  layoutSpacing: LayoutSpacing | undefined;
  layoutStyle: LayoutStyle | undefined;
  mapName: string;
  exportJsonAll: () => void; // useMapPersistence の、文書全体の書き出し
};

export function useMapEditorExport(input: UseMapEditorExportInput): {
  exportScope: ExportScope;
  setExportScope: (scope: ExportScope) => void;
  selectionScopeAvailable: boolean;
  handleExportJson: () => void;
  exportFormatControls: ExportFormatControls;
  imageExport: ReturnType<typeof useMapImageExport>;
  exportNodes: Node[];
  printSettingsOpen: boolean;
  setPrintSettingsOpen: (open: boolean) => void;
  print: ReturnType<typeof useMapPrintExport>;
  outlineExport: ReturnType<typeof useOutlineExport>;
  exchangeExport: ReturnType<typeof useExchangeExport>;
  scopedJsonNotice: OperationNotice | null;
};
```

  入力の型は、`MapEditor` が今その値に使っている型と同じにする（`undefined` や読み取り専用の付け方を含む）。
- 移すもの: `exportScope` と `scopedJsonNotice` の状態、`selectionScopeAvailable`、選択が外れたら「全件」に戻す effect、`exportNodes`、`exportDocumentNodes`、`useMapImageExport`、`exportFormatControls`、`useMapPrintExport`、`printSettingsOpen`、`getScopedSnapshot`、`useMapJsonExport`、`handleExportJson`、`exchangeClosedNodes`、`useExchangeExport`、`useOutlineExport`。
- `MapEditor` に残すもの: `selectionTargetIds`（部品の保存も使う）、共同編集による制限を重ねた `effectiveExportFormatControls`、`operationNotices` の並び（選んだ範囲の JSON → 画像 → 印刷 → アウトライン → 交換形式の順）、`MapPrintControls` の静的な `import`、編集を止める判定に渡す `printSettingsOpen`。
- ドックへは、フックの戻り値を `mapExport` として 1 つで渡す（学習・音声と同じ渡し方）。`ExportInput` の項目は 18 から 8（`MapPrintControls`・`editorShortcutsEnabled`・`persistence`・`mapExport`・`exportButtonRef`・`effectiveExportFormatControls`・`collabJsonImportBlocked`・`onPrintMouseClick`）になる。ドックは `mapExport` の `exportFormatControls` を使わず、必ず `effectiveExportFormatControls` を使う。取り違えを型で防ぐため、`ExportInput` の `mapExport` は `Omit<ReturnType<typeof useMapEditorExport>, "exportFormatControls" | "scopedJsonNotice">` にする。
- 変えない条件:
  - フックは、今 `selectionScopeAvailable` を計算している位置で呼ぶ。中の順は、「全件」に戻す effect → 画像 → 印刷 → JSON → 交換形式 → アウトライン。`useExchangeExport` と `useOutlineExport` は effect を持たないので、前へ移しても effect の順は変わらない。
  - 選んだ範囲の JSON は、ボタンを押すまで作らない。「全件」のときは `exportJsonAll` を呼び、それ以外のときは選んだ範囲の書き出しを呼ぶ。
  - 交換形式のノード（`resolveExchangeExportNodes`）は、`exportDocumentNodes` で代用しない。閉じ方の規則が違う。

#### 4. 保護・競合・外部削除の判定を 1 つにする

- 今の場所: `components/map/MapEditor.tsx`（関連線・グループ・固定・ドラッグの判定、名前の付いた 3 つの値、ヘッダーの配置の操作、パレット、`MapStage` の props）、`hooks/useMapEditorLearn.ts`、`hooks/useMapEditorTourAndPresentation.ts`、`hooks/useMapEditorCommandPalette.ts`。
- 問題: 保存の状態（`storageMode` と `conflictState`）から「編集を止める 3 つの理由」への変換を、使う場所ごとに書いている。競合の状態を増やして 1 か所を忘れると、その操作だけが止まらない。
- 決めた形: `domain/map/mapDocumentEditGuards.ts` に足す。

```ts
export function resolveDocumentProtection(
  storageMode: "persistent" | "protected",
  conflictState: ConflictState, // domain/mapLibrary/mapConflict.ts の型
): DocumentEditGuardInput;
```

| storageMode | conflictState | isProtectedMode | hasConflict | isExternallyDeleted |
|---|---|---|---|---|
| `persistent` | `none`・`externalUpdate` | false | false | false |
| `persistent` | `conflict` | false | true | false |
| `persistent` | `externallyDeleted` | false | false | true |
| `protected` | 各状態 | true | 上と同じ | 上と同じ |

- `MapEditor` では、`useMapPersistence` の直後に 1 度だけ求め、同じ場所で `isProtectedMode`・`hasMapConflict`・`isMapExternallyDeleted` に分ける。今 `storageMode` や `conflictState` を直接比べている所と、後ろにある 3 つの宣言を、これに置き換える。判定の関数へ渡す所は、求めた組を展開して渡す。
- `useMapEditorLearn` と `useMapEditorTourAndPresentation` は、引数を変えず、中で同じ関数を使う。
- `useMapEditorCommandPalette` の `edit` は、`conflictState` の代わりに `hasConflict` と `isExternallyDeleted` を受け取る。中ではこの 2 つにしか使っていない。
- 変えない条件: 依存配列には、毎回作られる組ではなく、3 つの真偽値を入れる。パレットの `useMemo` は、`none` と `externalUpdate` の間の変化では計算し直さなくなる。計算の結果はこの 2 つを区別しないので、表示は同じ。
- 含めないもの: `MapConflictNotice.tsx` と `mapSaveStatus.ts`（状態ごとに違う表示を選ぶ）、`useMapConflictController.ts` と自動保存（競合の扱いそのもの）、マップ一覧・横断検索・逆リンクの `storageMode` だけの判定（競合を見ない別の規則）。

### 右パネルとドック

#### 5. 右パネルの節の共通部分

- 今の場所: `components/layout/` の `NodeTagsSection.tsx`・`NodeLinksSection.tsx`・`NodeSourcesSection.tsx`・`NodeMapLinksSection.tsx`・`NodeNoteSection.tsx`・`IllustrationPanel.tsx`。
- 問題: 「対象ノード」の表示が 5 か所、件数と上限の案内が 4 か所、1 つの入力欄を持つ追加フォームの状態と手順が 2 か所に、同じ形で書かれている。フォームには「文書が入れ替わったら下書きを消す」「削除した後は入力欄へフォーカスを移す」という、過去の不具合から決めた規則があり、片方だけを直すと、もう一方で不具合が戻る。
- 次の 3 つを `components/layout/` に置く。

```tsx
// NodeDetailTarget.tsx（タグ・リンク・出典・メモ・イラスト）
export function NodeDetailTarget({ label }: { label: string }): ReactElement;

// NodeItemLimitStatus.tsx（タグ・リンク・出典・マップへのリンク）
export function NodeItemLimitStatus(
  props: { id: string; count: number; max: number },
): ReactElement;
```

```ts
// useSingleInputAttributeForm.ts（タグとリンクだけ）
export function useSingleInputAttributeForm<Reason extends string>(input: {
  nodeId: number | null;
  documentRevision: number;
  onAdd: (nodeId: number, input: string) =>
    { ok: true } | { ok: false; reason: Reason | "empty" };
  onRemove: (nodeId: number, value: string) => boolean;
  formatFailure: (reason: Reason) => string;
}): {
  inputRef: RefObject<HTMLInputElement | null>;
  input: string;
  error: string | null;
  handleInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleRemove: (value: string) => void;
};
```

- 変えない条件:
  - `NodeDetailTarget` は、見出しの「対象ノード」と `getNodeDisplayLabel(label)` を出し、`title` は `label || undefined`。
  - `NodeItemLimitStatus` は、件数の `<p>` に `id` を付ける（入力欄の `aria-describedby` が指す）。`role="status"` の要素は常に描画し、上限に達していないときは中身を空にする。
  - 文書の世代が変わったときの調整は、今と同じく描画中に行い、effect にしない。部品を作り直さない。
  - 送信は、`preventDefault` → ノードが無い・空白だけなら何もしない → 追加 → 成功なら下書きとエラーを消して入力欄へフォーカス → 失敗なら、理由が `empty` でないときだけ文言を出す、の順。失敗では下書きを残し、フォーカスを動かさない。
  - 入力を変えると、下書きを更新してエラーを消す。
  - 削除は、ノードが無ければ何もしない。あれば、成功したときだけエラーを消し、成否にかかわらず入力欄へフォーカスを移す。
  - 入力欄とボタンを `disabled` にしない。`NodeDetailPanel` の `key` の付け方は変えない。
  - コメント: 描画中に調整する理由（L-588）と、削除の後に入力欄へ移す理由（L-155）はフックへ移す。`noValidate` の理由（L-057・L-161）、`disabled` にしない理由（L-155・L-157）、`key` の理由は、各節に残す。
- 出典は 3 つの入力欄を持ち、エラーを理由のまま持つ。マップへのリンクは選択欄で、候補の状態も持つ。どちらも形が違うので、フォームのフックは使わない。

#### 6. ドックの開閉パネル

- 今の場所: `components/layout/` の `LabelTextStyleControl.tsx`・`LayoutSpacingControl.tsx`・`LockControls.tsx`・`SelectionAlignMenu.tsx`・`SnapGridControl.tsx`。
- 問題: 開閉の状態、パネルの ID、「選択が消えたら閉じる」effect（L-214）と lint の無効化が、5 か所に同じ形で書かれている。
- 決めた形: `components/layout/useDisclosurePanel.ts`

```ts
export function useDisclosurePanel(input: {
  available: boolean;
  blocked?: boolean; // 既定は false
}): { open: boolean; panelId: string; toggle: () => void; close: () => void };

// 中の effect
useEffect(() => {
  if (!available || blocked) setOpen(false);
}, [available, blocked]);
```

| 部品 | available | blocked |
|---|---|---|
| `LabelTextStyleControl` | `visible` | 渡さない |
| `LayoutSpacingControl` | `selectionActive` | `disabled` |
| `LockControls`・`SelectionAlignMenu`・`SnapGridControl` | `selectionActive` | 渡さない |

- 変えない条件:
  - 2 つの条件を、呼び出し側で 1 つの真偽値にまとめて渡さない。まとめると、「選択が無いまま開いた後に、無効になった」ときに値が変わらず、effect が動かない。その後に有効へ戻ると、パネルが勝手に開く。選択が無くてもボタンは押せるので、この順は画面で起きる。
  - effect は、値が変わったときだけ動く。選択が無くてもボタンを押せる部品（配置間隔・整列・グリッド）では、押せば今と同じくパネルが開く。`LockControls` のボタンの `disabled` は変えない。
  - `LayoutSpacingControl` は、クリックの中の `disabled` の判定と、描画の `menuOpen && !disabled` を残す。
  - `LabelTextStyleControl` の `return null`（`visible` が偽）と `SnapGridControl` の `return null`（手動配置でない）は、フックの後に置く。サイズの選択欄の ID は、別の `useId` のまま残す。
  - `toggle` と `close` は `useCallback` で作り、参照を変えない。項目を実行した後に閉じる所は、今と同じ順（操作 → 閉じる）で `close` を呼ぶ。
  - L-214 の理由と、lint の無効化の理由は、フックに 1 つ置く。
- `EditorDock` の「その他」のメニューと `ShareNotificationsControl` は含めない。理由は「対象外」に書く。

#### 7. 無効の理由を付けたラベル

- 今の場所: `components/layout/` の `ExchangeExportControls.tsx`（`exportLabel`）・`MapImageExportControls.tsx`・`OutlineExportControls.tsx`・`MapPersistenceControls.tsx`・`MapPrintControls.tsx`・`ExportScopeControl.tsx`・`ShareControl.tsx`・`CommentsControl.tsx`・`NodeCommentsSection.tsx`・`CollabControl.tsx` の開始ボタン。
- 問題: 無効のボタンの読み上げを「名前（理由）」にする規則が、部品ごとに書かれている。書き方を変えて一部を忘れると、並んだボタンで読み上げが食い違う。
- 決めた形: `components/layout/labelWithDisabledReason.ts`

```ts
// 理由が無い（undefined・null・空文字）ときは、label をそのまま返す
export function labelWithDisabledReason(
  label: string,
  reason: string | null | undefined,
): string;
```

- 変えない条件:
  - 有効なときは理由を出さない。書き出しの各ボタンは `enabled ? undefined : 理由`、共有とコメントのボタンは `disabled ? 理由 : undefined` を渡す。`NodeCommentsSection` は `disabledReason` をそのまま渡す（`null` が有効を表す）。
  - `CollabControl` の開始ボタンは、`disabled` かどうかを見ず、`startDisabledReason` をそのまま渡す。
  - `MapPrintControls` は、理由が無いとき `aria-label` を付けない。付けるのは、無効で理由があるときだけ。
  - `title` の付け方は変えない。

#### 8. 設定とドックの設定の、届かないフォーカスの復帰を消す

- 今の場所: `components/layout/AppSettingsDialog.tsx` と `DockCustomizeDialog.tsx` の `wasOpenRef`・`skipRestoreFocusRef` と、`open` が偽なら何も描画しない部分。外側の `components/map/LazyEditorDialogs.tsx` の `useRestoreFocus`。
- 問題: 本体は、開いている間だけマウントされる。閉じるときは本体ごと外れるので、本体の「閉じたら元のボタンへフォーカスを戻す」は、画面では動かない。実際に戻すのは外側だけ。2 つのうち動かない側を直しても何も変わらず、テストも動かない側を試している。
- 決めた形:
  - 本体から、`open` と `initialFocusRef` の props、復帰の ref と effect、`open` の判定を消す。中のモーダルの部品を、今の名前（`AppSettingsDialog`・`DockCustomizeDialog`）でそのまま export する。
  - 外側の props は、本体の props に `open: boolean` と `initialFocusRef: RefObject<HTMLElement | null>` を足した型にする。この 2 つは本体へ渡さない。
  - 設定の「Dock をカスタマイズ」は、外側が「復帰を飛ばす」印を付けてから、親の関数を呼ぶ。本体は受け取った関数を呼ぶだけになり、イベントの中で ref を書く必要が無くなるので、直書きの `event.detail > 1` の判定も 9 の `guardSingleClick` に置き換える。
- 変えない条件: `useRestoreFocus` の中身（`useLayoutEffect`、飛ばす印を 1 回で消すこと）、`import()` の形、開いている間だけのマウント、モーダルの中の `useDialogFocusTrap`・初期フォーカス・クリックの記録。
- 復帰を飛ばす理由のコメント（設定からドックの設定へは、親が閉じてから開く。元のボタンへ一度戻す 2 段の移動を避ける）は、`LazyEditorDialogs.tsx` の印を付ける所へ移す。
- ダイアログのフォーカスを扱った前の設計書には「既存のダイアログの復帰処理は変えない」とあるが、その変更の範囲を述べたもの。共通の枠は作らず、復帰の動作も変えないので、決定には反しない。

### マップ一覧

#### 9. クリックとキーの共通の関数の場所と名前

- 今の場所: `components/layout/mapFolderScreenControls.ts` の `guardSingleClick`、`components/layout/suppressBackupRestoreActionKey.ts`。
- 問題: `guardSingleClick`（ダブルクリックの 2 打目を無視する）は、フォルダーと関係のない設定やドックでも使うのに、フォルダーの画面の部品のファイルにある。そのため同じ判定を直書きした所が残っている。`suppressBackupRestoreActionKey` は、名前はバックアップと復元の専用に見えるが、実際はマップ一覧のほとんどのボタンで、押し続けと変換中の Enter・Space を止める。
- 決めた形:
  - `guardSingleClick` を `components/layout/guardSingleClick.ts` へ移す。型は変えない。`mapFolderScreenControls.ts` にはクラス名だけが残る。
  - `suppressBackupRestoreActionKey` を `suppressRepeatedOrImeActivationKey` に改名し、ファイル名も合わせる。中身は変えない。
  - `if (event.detail > 1) return;` の直書きを `guardSingleClick` に置き換える: `MapLibraryListScreen.tsx`（フォルダー管理・リンク切れを確認・ゴミ箱）、`MapLibraryMetaStatusNotice.tsx`（初期化）、`MapLibraryConfirmActions.tsx`（確定）、`ForestImportPreviewScreen.tsx`（追加）、`AppSettingsDialog.tsx`（Dock の表示をカスタマイズ。8 の後に行う）、`NodeOnlyDeleteControl.tsx`（ノードだけ削除。`event.detail <= 1` のときだけ呼ぶ、同じ判定）。
- 変えない条件: 判定は最初に行い、保護モードの判定はその後のまま。`ForestImportPreviewScreen` の、二重に防ぐ理由のコメントは残す。
- 置き換えないもの:
  - `ShareCommentThreadList` の削除の確定（イベントをほかの判定にも使う）と、`dialogClickCapture.ts`（クリックを止める側の規則）。
  - 「全マップをバックアップ」など、今 `detail` を見ていないボタン（足すと動作が変わる）。
- `preventRepeatedActivationClick` とは統合しない。変換中のキーの扱いが違う。

#### 10. マップ一覧のフォーカス先

- 今の場所: `components/layout/MapLibraryDialog.tsx` の `LIBRARY_ACTION_BY_TARGET`・`queryLibraryAction`・`isEnabledFocusTarget`・`queryEnabled`・`resolveFocusElement`、`mapLibraryListButtons.ts`、属性を文字列で書いている `MapLibraryListScreen.tsx`・`MapLibraryTrashScreen.tsx`・`MapFolderManagerScreen.tsx`。
- 問題: 行とフォルダーのボタンは、付ける属性と探すセレクタを 1 つのファイルで決めている。一方、`data-map-library-action`・`data-trash-id`・`data-trash-action` は、付ける側と探す側が別々に文字列を書く。片方の名前だけを変えても型検査は通り、操作の後のフォーカスが別のボタンへ移る。
- 決めた形:
  - `mapLibraryListButtons.ts` を `mapLibraryFocusTargets.ts` に改名し、次を足す。

```ts
export type MapLibraryActionId =
  | "brokenLinks" | "trash" | "backup" | "restore" | "emptyTrash" | "backToList";
export type MapLibraryTrashRowTarget =
  Extract<MapLibraryDialogFocusTarget, { kind: "trashRow" }>;

export function mapLibraryActionAttributes(
  action: MapLibraryActionId,
): { "data-map-library-action": MapLibraryActionId };
export function mapLibraryActionSelector(action: MapLibraryActionId): string;

export function mapLibraryTrashRowAttributes(
  target: MapLibraryTrashRowTarget,
): { "data-trash-id": string; "data-trash-action": MapLibraryTrashRowAction };
export function mapLibraryTrashRowSelector(target: MapLibraryTrashRowTarget): string;

export const ANY_MAP_OPEN_BUTTON_SELECTOR: string;      // [data-map-action="open"]
export const ANY_TRASH_RESTORE_BUTTON_SELECTOR: string; // [data-trash-action="restore"]
```

  - フォーカス先を探す部分を `components/layout/resolveMapLibraryFocusElement.ts` へ移す。

```ts
export function resolveMapLibraryFocusElement(
  dialog: HTMLElement,
  focusTarget: MapLibraryDialogFocusTarget,
  screenKind: OpenMapLibraryDialogScreen["kind"],
  currentMapId: string,
  refs: { cancelButton: HTMLButtonElement | null; nameInput: HTMLInputElement | null },
): HTMLElement | null;
```

  - 属性を付ける 3 つの画面は、文字列の代わりに上の関数を展開する。`getScreenKey` とフォーカスを当てる layout effect は `MapLibraryDialog` に残す。
- 変えない条件:
  - 探す順と代わりの先。無効のボタンを飛ばすのは、一覧とフォルダーの対象だけ。ゴミ箱の行と `data-map-library-action` のボタンは、無効でも飛ばさない。
  - 見つからないときに、ダイアログの最初のフォーカスできる要素へ移すのは `MapLibraryDialog` の側。
- 残る差は無い。ゴミ箱の行のセレクタは、ID の特殊文字を処理するようになるが、ゴミ箱の ID は読み込むときに英数字・`_`・`-` だけに限っているので、できる文字列は同じ。

### 共有ビュー

#### 11. 共有ビューの折りたたみ

- 今の場所: `components/share/ShareMapView.tsx` と `ShareOutlineView.tsx`。
- 問題: 折りたたみの索引・状態・表示するノードの計算・切り替えが、2 つのビューに同じ形で書かれている。「親子の関係が壊れた文書では、全部を表示する」という代わりの動作も 2 か所にあり、片方だけを直すと、同じ共有リンクでマップとアウトラインのノードの数が食い違う。
- 決めた形: `components/share/useShareNodeCollapse.ts`

```ts
export function useShareNodeCollapse(nodes: readonly Node[]): {
  index: NodeCollapseIndex | null; // createNodeCollapseIndex の戻り値
  derived: {
    collapsedNodeIds: ReadonlySet<number>;
    visibleNodeIds: ReadonlySet<number>;
    hiddenCountById: ReadonlyMap<number, number>;
  };
  toggle: (nodeId: number) => void; // index が null なら何もしない
};
```

- 変えない条件:
  - 状態は、ビューごとに持つ。表示を切り替えると開いた状態に戻ることを変えない。`nodes` が変わっても、折りたたんだ ID を消さない。
  - 切り替えは、今と同じ関数の形の更新（前の値から作る）。
  - どのノードに切り替えのボタンを出すか（`index` があり、`canCollapse` が真）は、各ビューに残す。ボタンの文言・記号・`stopPropagation` の有無も各ビューのまま。
  - マップの表示の合わせ込みや描画の effect の順は変えない。フックは effect を持たない。
- `"（無題）"` の直書きを、`domain/share/normalizeShareCommentNodeLabel.ts` の `SHARE_COMMENT_NODE_LABEL_FALLBACK` に置き換える。使う式は `node.label || 定数` のまま。`normalizeShareCommentNodeLabel` は、空白や長さも直すので使わない。
- 編集画面の `useBranchCollapse` は、文書の世代や選択の扱いを持つ別の規則なので、統合しない。

### 参照の整理

#### 12. 型の再 export と、使われていないもの

- 問題: 型を部品の経由で参照しているので、型の正本がどこか分かりにくい。使われていない props や、届かない条件は、読む人に「意味がある」と誤解させる。
- 再 export を消し、使う側を正本からの `import` に直す。

| 消す再 export | 正本 | 直す側 |
|---|---|---|
| `components/map/MapStage.tsx` の `MapStageViewportHandle` | `@/types/viewport` | `MapEditor.tsx`・`MapEditorDockSlots.tsx`・`MapStage.test.tsx` |
| `components/layout/MapCommentsDialog.tsx` の `MapCommentsDialogFilter` | `@/types/mapCommentsDialog` | `MapEditor.tsx`・`MapEditorDockSlots.tsx`・`MapEditor.dialogs.test.tsx` |
| `components/layout/EditorViewModeControl.tsx` の `EditorViewMode` | `@/domain/view/editorViewMode` | `MapEditor.tsx`・`NodeDetailPanel.tsx` |
| `components/map/useMapStageInteractions.ts` の `TouchLongPressContextRequest` | `@/services/pixi/touchLongPressGesture` | `MapStage.tsx` |
| `components/layout/layoutSpacingClamp.ts` の `clampLayoutSpacing` | `@/domain/persistence/mapDocumentLayoutSpacing` | `LayoutSpacingControl.tsx`・`layoutSpacingClamp.test.ts` |
| `components/layout/MapLibraryNoticeRegion.tsx` の `ShellNotice` | `@/types/operationNotice` | `MapLibraryNoticeRegion.test.tsx` |
| `components/map/pixi/usePixiApplication.ts` の `PixiRuntime` | `@/services/pixi/pixiTypes` | 使う側は無い |

- 使われていないものを消す。
  - `components/outline/OutlineEditor.tsx` の props の `nodes`。型にあるだけで、中で使っていない。
  - `components/collab/CollabJoinShell.tsx` の props の `shareSessionStatus`。受け取らずに、`MapEditor` へ `"ready"` を直接渡している。`CollabEditorPage.tsx` の渡す側も消す。`"ready"` のときだけこの部品を描画する条件は残す。
  - `components/collab/createCollabJoinStorageSession.ts` の `flushes`。登録と削除だけで、読む所が無い。`registerFlush` は、何もしない解除の関数を返す形で残す（型が求める）。`snapshots` は使っているので残す。
  - `components/layout/ShareDialog.tsx` の `mutationsBlocked`。使う所はすべて、`metaReadError` が偽のときだけ描画される側にあるので、常に偽。`metaReadError` の分岐は残す。
  - `components/map/MapEditor.tsx` のミニマップの条件の `viewMode === "map" &&`。マップ表示の分岐の中にある。
  - `components/layout/NodeCustomAttributesSection.tsx` の要約の、日付とそれ以外で同じ文字列を返す分岐。選択の属性だけを分ける。
- 変えない条件: `MapCommentsDialog` を静的に読み込まないこと（型だけの `import` にする）。

## 対象外

調査の候補のうち、採らないもの:

- `useMapEditorDockNodes` の改名（L2）。フックを使わないのに `use` で始まるが、`use` を外すと、描画中に ref を関数へ渡しているとみなされ、`react-hooks/refs` のエラーになる（改名して lint を実行し、確かめた）。名前を残し、理由のコメントを 1 行足す。
- 発表の開始待ちと表示の切り替えの分離（M4）。開始待ちの値を、先に呼ぶ狭い画面の判定が使い、開始の処理はその判定の後の関数を使う。1 つのフックにすると循環し、2 つに分けると、開始の側だけで入力が 10 ほどになり、順の決まりを追う場所が増える。
- 共同編集の配線の分離（M5）。保存のフックより前に作り、後で値を入れる ref が 4 つあるので、前半と後半の 2 つのフックに分かれる。後半の入力は 20 前後になり、値の受け渡しが増えるだけになる。
- 最新の値を ref に入れる書き方の統一（L5）。今の書き方はどれも正しく、書き方が違っても動作は食い違わない。layout effect の位置を動かす危険だけが残る。
- 箇条書きと交換形式の取り込みダイアログの統合（L6）。プレビューの画面を共通にしたときに、入力の画面・枠・2 つのフックは統合しないと決めている。
- ノードの操作のダイアログの初期フォーカス（L7）。数行の同じ形で、対象と「適用した」の知らせ方が引数になるだけ。
- 共有とコメントの通知の段落（L8）。`role` の選び方は同じだが、見た目・通知の種類・テスト用の印が違い、共通にするとほとんどが引数になる。
- ボタンのクラス名の共通化（L9）。似ているが同じでない版が多く、どれが意図した違いかを見た目で確かめる必要がある。部品と見本が同じメニューの中にある 1 だけを行う。
- 2 択の切り替えボタン（L10）。同じ形は木の向きと配置の様式の 2 つだけで、無効の表し方がほかの切り替えと違う。

自分で読んで見つけたが、採らないもの:

- `MapStage` の右クリックメニューを別の部品に切り出すこと。ノード・関連線・選択・配置・保護の状態・操作の関数など、20 を超える値を渡すことになり、受け渡しが増えるだけになる。
- 全ダイアログに共通の枠を作ること、`MapEditor` に残すと決めたダイアログの描画を移すこと、共有ダイアログのフォーカスの復帰を統合すること。前の設計で決めたとおりにする。
- `EditorDock` の「その他」のメニューを `useDisclosurePanel` に寄せること。閉じる条件が選択ではなく、はみ出した項目の数で、パネルの ID も使わない。同じ理由で変わる処理ではない。
- `ShareNotificationsControl` を `useDisclosurePanel` に寄せること。開閉の状態を親が持ち、外側のクリックでも閉じる。
- Enter だけを止める所と、Space も止める所の統合。`NodeSearchBox` や `useDialogFocusTrap` の変換中の判定と、`MapConflictConfirmDialog` の、すべてのキーの押し続けを止める処理も含む。止めるキーが違い、まとめると動作が変わる。
- 分割と統合、字下げと並べ替えの操作ボタンの共通化。形は似ているが、無効の理由と操作が別々に変わる。
- `NodeTaskSection` と `NodeCustomAttributesSection` の、文書の世代が変わったときの下書きの破棄。無効への変化や変換中の扱いが違い、5 のフックとは消す時点が違う。
- 横断検索とコマンドパレットの候補の一覧、共有ビューと編集画面のコメントの投稿欄と一覧。データの取得・状態・フォーカスの戻り先が違う。
- `NodeLabelEditor`・`Minimap`・`OutlineEditor`・`ShareCommentThreadList`・`MapEditorDockSlots` の分割。長いものもあるが、それぞれ 1 つの理由で変わる。
- 自分のファイルの中だけで使う Props の型などの export。使わない export を整理したときの範囲と同じく、触らない。
- `app/page.tsx` の `clearPendingNavigation()` の繰り返し。画面を移る操作の列挙で、まとめても書く量は同じ。
- `app/layout.tsx` のページの題名など、直すと表示が変わるもの。
- 長押しでメニューが開かない不具合（2）。動作の変更なので、別の課題にする。

## テスト

進め方:

- 新しい純関数とフックには、直接のテストを先に足す。
- 下の固定のテストは、変更前のコードで通ることを確かめてから足す。
- 同じ準備の写しを増やさず、`it.each` や、そのファイルに今ある補助を使う。
- まとめた後、使う側を 1 か所ずつ壊し、書いたテストが落ちることを確かめる。落ちなければ、見本を直す。
- 見本は、確かめたい条件だけが結果を変えるものにする。文言は、定数ではなく文字列で比べる。
- 移しただけの関数は、テストの `import` 元とファイル名だけを変える。期待値は変えない。
- 「レビュー」と書いた条件は、壊してもテストで見分けられない。変更の前後のコードを並べ、順と条件が同じことをレビューで確かめる。

今あるテストが守っているもの:

- 1・2: `NodeContextMenu.test.tsx` は、項目が 1 つと 2 つのときの高さ、`mousedown` の抑止、イラストの文言、`dblclick` を親へ伝えないことを試す。項目がすべて出たときの並びと高さ、最初のフォーカスは試していない。`MapStageContextMenu.test.tsx` は、右クリックでの選択・開閉・`preventDefault`、Ctrl を押したクリック、選択を畳まないこと、イラストの項目の直後のダブルクリックを試す。
- 3: `MapEditor.export.test.tsx` は、対象ごとに使える形式、選択が外れたときの「全件」への戻り、選んだ範囲の JSON の中身を試す。`MapEditorExchange`・`MapEditorOutline`・`MapEditorDock` の各テストが、交換形式・箇条書き・印刷設定を開いている間の扱いを試す。
- 4: `mapDocumentEditGuards.test.ts` は `isDocumentBlocked` と `isNonNodeSelection` を試すが、保存の状態から 3 つの理由への変換は試していない。3 つの理由は「どれか」で判定されるので、競合と外部削除を取り違えても、画面のテストでは見分けにくい。
- 5: `NodeTagsSection.test.tsx` は、空の送信、失敗の文言、世代の変化、上限の境目、削除が成功しなかったときにエラーを残してフォーカスを移すことを試す。`NodeLinksSection.test.tsx` には、削除とエラーの組み合わせが無い。対象ノードの `title` は、`NodeNoteSection`・`IllustrationPanel` の各テストが試す。
- 6: 5 つの部品のテストに、それぞれ「選択が消えると閉じる（L-214）」がある。`LayoutSpacingControl` の、無効になったときに閉じる側は試していない。
- 8: `MapEditor.display.test.tsx` が、設定を閉じたときと、設定からドックの設定を経て閉じたときの戻り先を、画面全体で試す。
- 9: `MapLibraryListScreen.test.tsx`（「ゴミ箱」と「リンク切れを確認」）と `MapLibraryTrashScreen.test.tsx` が、ボタンごとに、2 打目のクリック・押し続け・変換中のキーを試す。一覧の「フォルダー管理」は、2 打目も、押し続けと変換中のキーも試していない。`MapFolderManagerScreen.test.tsx` は入力欄のキーだけを、`MapLibraryMetaStatusNotice.test.tsx` は初期化のボタンのダブルクリックだけを試し、どちらもボタンの押し続けと変換中のキーは試していない。
- 10: `MapLibraryDialog.test.tsx` が、画面ごとの既定、行、ゴミ箱、フォルダー、代わりの先を試す。`mapLibraryListButtons.test.ts` が、属性とセレクタの一致を試す。
- 11: `ShareViewer.test.tsx` に、アウトラインで「折りたたみで隠れたノードが選ばれても展開しない」がある。マップの側と、壊れた親子の代わりの動作は試していない。

項目ごとに足すテストと、壊す場所:

| 項目 | 足りないので足すもの | 壊す場所 → 落ちるテスト |
|---|---|---|
| 1 | `NodeContextMenu.test.tsx`: 「すべての項目を出すと、決まった順に並び、高さが最大の高さと同じになる」（並びは、イラストを生成・枝を別マップに切り出す・関連線を追加・関連線で結ぶ・グループ化・この枝をグループ化・位置を固定・右へ（lr）・左へ（rl）・下へ（tb）・上へ（bt）・文書の既定に戻す。高さは `NODE_CONTEXT_MENU_SIZE.height`）。「最初に表示した項目へフォーカスする」（`it.each`: 切り出しと固定 → 切り出し、固定だけ → 固定、枝の方向だけ → 右へ）。「切り出しと関連線の追加だけが、ポインターが入ったときとフォーカスで先読みする」（最初の項目は表示したときにフォーカスされるので、モックの回数を消してから、2 つのイベントを別々に確かめる）。「「%s」は、自分の操作だけを呼び、自分の無効の指定だけで無効になる」（枝の方向のほかの、無効の指定を持つ 6 項目の `it.each`）。`nodeContextMenuLayout.test.ts`: 「最大の高さは 476」（`toBe(476)`） | ID を 1 つ抜く・順を入れ替える → 並び。枝の方向を件数に数えない → 高さ。最初の項目を固定の ID にする → フォーカス。先読みを片方のイベントから外す → 先読み。項目の `onClick` や `disabled` に別の項目の props を渡す → 操作と無効の指定 |
| 2 | `MapStageContextMenu.test.tsx`: 「%s の直後に届いたダブルクリックでは、ノードを作らない」（グループ化・位置を固定の `it.each`）。「%s では、関連線とグループを削除キーで消さない」（保護・競合・外部削除をそれぞれ 1 つだけ真にし、関連線とグループを選んで Delete）。後者は `MapStage.test.tsx` に置く。同じファイルに「%s では、選択中のノードにサイズ変更のハンドルを描かない」（同じ 3 つの理由）。`MapStageContextMenu.test.tsx` の「親のあるノードのメニュー」: 「「%s」を実行してメニューを閉じる」（切り出し・関連線の追加・右へ（lr））、「%s では、文書を変える項目を無効にする」（同じ 3 つの理由） | `runMenuItem` の時刻の記録を消す → 1 つめ。`mapEditGuard` の 1 つの値を抜く・依存から外す → 2 つめ（依存は、描画の後に値だけを変えて試す）。`resizeHandlesEnabled` から `isDocumentBlocked(mapEditGuard)` の判定を外す → ハンドル。`runMenuItem` で閉じない・操作を呼ばない、別の操作や引数を渡す → 実行して閉じる。切り出し・関連線・位置の固定・枝の方向の判定のどれかに `mapEditGuard` を渡さない → 項目を無効にする。長押しの前半と `suppress` の扱い、`branchGroupMemberIds` が `null` のときに閉じないことは、レビュー |
| 3 | `hooks/__tests__/useMapEditorExport.test.tsx`: 「選択が無くなると、対象が全件に戻る」「全件のときだけ、文書全体の JSON の書き出しを呼ぶ」「選んだ範囲の JSON は、書き出すまで作らない」「交換形式には祖先まで足したノードを、箇条書きには対象のノードだけを渡す」（親子 2 つのノードのうち子だけを見える状態にして、対象を「表示中」にする。交換形式には親と子、箇条書きには親を外した子だけが渡る。親だけが見える見本では 2 つが同じになるので使わない）。`MapEditor.export.test.tsx`: 「選択スコープの %s を書き出すと、結果を操作通知バーに出す」（JSON・Markdown）、「選択スコープの JSON に、文書の配置の設定と現在のマップ名を渡す」 | effect を消す → 1 つめ。`handleExportJson` の条件を逆にする → 2 つめ。`encodeMapDocumentJson` を描画中に呼ぶ → 3 つめ。`exchangeClosedNodes` の代わりに `exportDocumentNodes` を渡す → 4 つめ。`operationNotices` から `scopedJsonNotice` か `outlineExport.notice` を外す → 操作通知バー。配置の設定（配置モード・向き・間隔・様式）やマップ名をフックか書き出しに渡さない → 配置の設定とマップ名。通知の並びと effect の順は、レビュー |
| 4 | `mapDocumentEditGuards.test.ts`: 「%s・%s のときの 3 つの理由」（4 の表のすべての組み合わせを `toEqual` で比べる） | 競合と外部削除を入れ替える・`externalUpdate` を競合にする → 直接のテスト。使う側での取り違えは、レビュー |
| 5 | `useSingleInputAttributeForm.test.tsx`: 送信・削除・世代の規則を、偽の `onAdd`・`onRemove` で試す。「`empty` の失敗では、文言を出さず下書きを残す」「削除に失敗したら、エラーを残して入力欄へフォーカスする」「世代が変わると、下書きとエラーを消し、入力欄は同じ要素のまま」。`NodeLinksSection.test.tsx`: 「削除に成功するとエラーを消し、失敗すると残す」「上限の 1 つ前では案内が空で、上限で案内を出す」。件数の説明: `NodeTagsSection.test.tsx`「入力欄の説明に、件数を出す」、`NodeSourcesSection.test.tsx`「タイトルの入力欄の説明に、件数を出す」、`NodeMapLinksSection.test.tsx`「対象マップの選択欄の説明に、件数を出す」 | `reason !== "empty"` を外す、フォーカスを成功のときだけにする、世代の比較を外す → 各テスト。リンクの節に別の `formatFailure` を渡す → 今ある失敗の文言のテスト。`NodeItemLimitStatus` に渡す `id` と、入力欄の `aria-describedby` の対応を崩す → 件数の説明の各テスト |
| 6 | `LayoutSpacingControl.test.tsx`: 「選択が無いまま開いた後に無効になると閉じ、有効に戻しても閉じたまま」「選択があるときに開いた後、無効になって有効に戻しても閉じたまま」。`LockControls.test.tsx`: 「枝のロックとロックの解除の後も、メニューを閉じる」。`SelectionAlignMenu.test.tsx`: 「%s の後に、メニューを閉じる」（左揃えの項目と、等間隔の水平・垂直）。新しい `useDisclosurePanel.test.ts`: 「toggle で開閉し、close で閉じ、再描画しても関数の参照とパネルの ID を変えない」「使えないままでも toggle で開き、使えない理由が増えたときに閉じる」。`LabelTextStyleControl.test.tsx`: 「表示が消えて戻っても、パネルは閉じたまま」 | `blocked` を `available` と 1 つの値にまとめる → 1 つめ。`blocked` を渡さない → 2 つめ。`close` の呼び出しを 1 つずつ消す → `LockControls` と `SelectionAlignMenu` のテスト。`toggle`・`close` を `useCallback` で包まない、`blocked` を effect の条件か依存から外す → `useDisclosurePanel.test.ts`。`LabelTextStyleControl` で `available` に `visible` を渡さない → 表示が消えて戻るテスト |
| 7 | `labelWithDisabledReason.test.ts`: 理由あり・`undefined`・`null`・空文字。各部品のテスト: 「有効なら、理由を渡しても名前に出さない」「無効なら、名前（理由）になる」（形式が並ぶ部品では、1 つだけを無効にし、形式ごとに違う理由を渡す）。`MapPrintControls` は、有効で理由があるときに `aria-label` の属性が無いこと。`CollabControl` は、`startDisabledReason` があれば開始のボタンの名前に出ること | `enabled` の条件を外す・別の形式の理由を渡す → 各部品のテスト |
| 8 | 新しい `components/map/__tests__/LazyEditorDialogs.focus.test.tsx`（本体をモックせず、読み込みを待つ）: 「%s を閉じると、initialFocusRef の要素へフォーカスを戻す」（設定・ドックの設定）、「設定からドックの設定へ移るときは戻さず、次に普通に閉じたときは戻す」、「%s は、閉じている間は描画しない」 | `useRestoreFocus` の呼び出しを 1 つずつ外す・飛ばす印を消さない → 各テスト |
| 9 | `MapLibraryListScreen.test.tsx`: 「フォルダー管理のボタンは、2 打目のクリックでは開かない」「フォルダー管理のボタンは、押し続けと変換中の Enter・Space を抑止し、最初の keydown は妨げない」。`MapFolderManagerScreen.test.tsx`: 「「%s」は押し続けと変換中の Enter・Space を抑止し、最初の keydown は妨げない」（名前の変更・削除・一覧に戻る）。`MapLibraryMetaStatusNotice.test.tsx`: 「初期化ボタンは押し続けと変換中の Enter・Space を抑止し、最初の keydown は妨げない」 | `guardSingleClick` を外す → `MapLibraryListScreen.test.tsx`（ゴミ箱・初期化・リンク切れ・足したフォルダー管理）、`MapLibraryTrashScreen.test.tsx`（確定のボタン）、`importPreviewScreens.test.tsx` と `OutlineImportPreviewScreen.test.tsx`（追加のボタン）、`NodeOnlyDeleteControl.test.tsx`。`MapLibraryBackupRestoreDialog.test.tsx` は枠ごと描画し、枠の `handleDialogClickCapture` が先に止めるので落ちない。`AppSettingsDialog` のボタンも、部品の中の同じ処理が先に止めるので、レビュー。ボタンの `onKeyDown` から `suppressRepeatedOrImeActivationKey` を外す・押し続けか変換中の片方だけを止める → 押し続けと変換中のキーの各テスト |
| 10 | `mapLibraryFocusTargets.test.ts`: 「ゴミ箱の行の属性に、同じ対象のセレクタだけが合う」（同じ ID で操作だけが違う要素、操作が同じで ID だけが違う要素を並べる）、「%s の操作の属性に、同じ操作のセレクタだけが合う」（6 つの操作）。画面のテストは、属性の文字列での確認をそのまま残す。`MapLibraryDialog.test.tsx`: 「開いているマップが一覧に無いときの既定のフォーカス先は、最初の行の「開く」ボタン」「フォルダー管理の画面でも、backToListButton のフォーカス先を「マップ一覧に戻る」に適用する」 | 属性の名前を片方だけ変える → 直接のテスト。画面で別の操作の属性を付ける → 画面のテストと `MapLibraryDialog.test.tsx`。一覧の既定から、どれかの行の「開く」を探す段を抜く → 一覧に無いマップ。フォルダー管理の「マップ一覧に戻る」から `backToList` の属性を外す → フォルダー管理の画面 |
| 11 | `useShareNodeCollapse.test.tsx`: 「切り替えると子孫が隠れ、もう一度で戻る」「親子が壊れた文書では全部を表示し、切り替えても変わらない」（同じ ID が 2 つある見本）。`ShareViewer.test.tsx`: 「マップの折りたたみのボタンで、`aria-expanded` と名前が変わる」「ラベルが空で子を持つノードは、マップとアウトラインで（無題）と表示する」（マップの側は、折りたためるノードにだけボタンが出る）「%s で再描画の前に 2 回切り替えると、開いた状態に戻る」（マップとアウトライン） | 代わりの動作で空の集合を返す → 直接のテスト。`toggle` を呼ばない → 画面のテスト。空のときの文言を消す → 無題のテスト。`toggle` で、更新関数の `current` の代わりに描画したときの `collapsedIds` を使う → 2 回の切り替え |
| 12 | 足さない。型検査と lint で確かめる | `ShareDialog` は、「読み取れないときは作成の導線を出さない」今のテストが残る。`MapEditor.dialogs.test.tsx` の、静的に読み込まないことの確認も残る |

表の項目 1 の高さは、上下の余白と、項目数に 1 項目の高さを掛けた値の合計で、今の値と同じ。

テストの行き先:

- `mapFolderScreenControls.test.ts` は、`guardSingleClick` だけを試しているので、`guardSingleClick.test.ts` に改名する。
- `mapLibraryListButtons.test.ts` は、`mapLibraryFocusTargets.test.ts` に改名する。
- `layoutSpacingClamp.test.ts` の `clampLayoutSpacing` の `describe` は、`domain/persistence/__tests__/mapDocumentLayoutSpacing.test.ts` へ移す。`clampLayoutSpacingValue` の側は残す。
- `AppSettingsDialog.test.tsx`・`DockCustomizeDialog.test.tsx`:
  - 「`open=false` では描画しない」「閉じた後フォーカスが `initialFocusRef` へ戻る」「設定→Dock 遷移では戻さない」は、同じ場面を外側の部品で試す 8 の新しいテストへ移す。
  - ドックの設定の「閉じた後は Escape が `onCancel` を再度呼ばない」は、本体を外した後に Escape を押す形に変えて、元のファイルに残す。
  - 必須の props の一覧（L-060）から `open` と `initialFocusRef` を外す。`@ts-expect-error` を使う `missingFocus` の確認は本体のテストから消し、外側の部品のテストで、この 2 つが必須であることを型で確かめる。残すと、余分な props という別の理由で型エラーになり、何も確かめないテストになる。
  - ドックの設定の「キャンセルで破棄し適用前の visible は不変」は、開いている間だけ本体を描画する形に直す。期待値は変えない。
- `LazyEditorDialogs.test.tsx`（読み込みの失敗）は、本体をモックするので、そのまま別のファイルに残す。
- `MapEditor.dialogs.test.tsx` の、`MapCommentsDialogFilter` の `import` の文字列は、`@/types/mapCommentsDialog` に直す。
- `useMapEditorCommandPalette.test.tsx` の `conflictState` の入力は、`hasConflict` と `isExternallyDeleted` に直す。期待値は変えない。
- `OutlineEditor.test.tsx`・`CollabJoinShell.test.tsx`・`CollabEditorPage.test.tsx` から、消した props を外す。`CollabEditorPage.test.tsx` は、ほかの props とシェルを描画することの確認を残す。

循環の確認は、ファイルを足す・移すタスクの終わりごとに、`client` で `node ../.claude/dev-flow/unused.cjs` を実行し、循環が 0 件のままで、使われない export が増えていないことを前後で比べる。型だけの循環はこの道具では数えられないので、新しいファイルが移す前のファイルを import していないことと、`mapConflict.ts` の側から `mapDocumentEditGuards.ts` に届かないことを、検索で確かめる。最後に `npm run verify` を実行する。

## 文書

`docs/superpowers/` は当時の記録なので変えない。件数は書かない。

- `docs/architecture/components.md`「UI Layer」
  - `MapLibraryDialog.tsx` の項: `mapLibraryListButtons.ts` の名前を直し、`resolveMapLibraryFocusElement.ts` を足す。
  - `MapLibraryListScreen.tsx` などの画面の項: `guardSingleClick` の置き場所を直す。
  - `suppressBackupRestoreActionKey.ts` の項: 新しい名前と、変換中のキーも止めること、マップ一覧のボタンで使うことを書く。
  - `mapLibraryListButtons.ts` の項: 新しい名前にし、ゴミ箱の行と一覧の操作のボタンも扱うことを書く。
  - 右パネルの節の項: `NodeDetailTarget.tsx`・`NodeItemLimitStatus.tsx`・`useSingleInputAttributeForm.ts` を足す。
  - `LabelTextStyleControl.tsx` の項の近く: `useDisclosurePanel.ts` を足す。
  - `NodeContextMenu.tsx` などの項: `nodeContextMenuItems.ts` を足す。前から実際と違うメニューの寸法（`176×44px`）を、幅は固定、高さは項目の最大の数から求める、に直す。
  - 書き出しのボタンの項の近く: `labelWithDisabledReason.ts`（無効の理由を付けた名前の作り方と、使う部品）を足す。
- `docs/architecture/state.md` のタグとリンクの「責務の分担」: フォームの状態は `useSingleInputAttributeForm`、表示は各節、に直す。
- `docs/architecture/sharing.md` の UI の項: 2 つのビューの折りたたみは `useShareNodeCollapse` が持ち、親子の関係が壊れた文書では全部を表示する、と足す。
- `docs/testing/browser-test-cases.md` の H-38: 前から実際と違うメニューの寸法を、幅は 220px、高さは項目の最大の数から求める、に直す。イラストの項目の確認にある「幅 176px」も、220px に直す。
- `docs/architecture/rendering.md` のコンテキストメニューの説明: 同じ古い寸法を直す。
- `docs/specifications/features.md`
  - ノードコンテキストメニューの詳細仕様: 同じ古い寸法と、位置の式の数値を直す。
  - マップ間リンクの検証範囲（28.7 節）: `mapLibraryListButtons.test.ts` の名前を直す。
  - 画面の操作の一覧の書き出しの行、6.3 節の冒頭、10.3 節: 「マップ全体」「正本の全ノード」を書き出すという、前から実際と違う説明を、形式ごとに使える書き出しの対象（全件・表示中・選択）と、対象に入るノードに直す。
- `README.md`・`client/README.md`・`docs/README.md`・`docs/specifications/data-model.md` の、折りたたみと書き出しの説明: 書き出しは常に全件、という同じ古い説明を直す。`features.md` の競合の通知の節では、通知の JSON 書き出しは常に全件、ヘッダーは書き出しの対象に従う、と書き分ける。
- `docs/architecture/state.md` の折りたたみの節と、`docs/architecture/outline.md` の冒頭: JSON と画像は常に全件、という同じ古い説明を直す。
- `docs/testing/browser-test-cases.md` の F-10・N-04・W-01: 隠れたノードも書き出すことを確かめるので、書き出しの対象を「全件」にする条件を足す。
- `docs/specifications/api.md`
  - 14.4 節: `suppressBackupRestoreActionKey` の名前を直す。
  - 11 節: アウトラインの書き出しの引数を、前から実際と違う `outlineModel`・`model` から `nodes` に直す。渡すのは、書き出しの対象で絞り、対象に無い親を外したノード（`useMapEditorExport` の中の `exportDocumentNodes`）。「表示中のノードは入力に使わない」という、前から実際と違う説明も消す。
  - 10.2 節: `OutlineEditor` の必須 props の一覧から `nodes` を外し、前から抜けている `learnDisplay` と `taskProgress` を足す。同じ節の `useOutlineLabelDraft`・`useOutlineEditorActions` の `nodes` は残す。
  - 18.2 節: `resolveExchangeExportNodes` の結果を渡すのは `useMapEditorExport` に直す。
- `docs/architecture/hooks.md` の書き出しのフックの項: `useMapEditorExport.ts` を足す。
- `docs/architecture/exchange.md`・`docs/architecture/outline.md` の書き出しの節: 配線する場所を `useMapEditorExport` に直す。`outline.md` の、行のモデルを渡す、`visibleNodeIds` は使わずに正本の全件を扱う、という前から実際と違う説明は、`api.md` の 11 節と同じ内容に直す。
- `docs/architecture/domain.md` の `mapDocumentEditGuards.ts` の項: `resolveDocumentProtection` を足す。
- コードのコメント: 移した・消した・改名した名前を、`client/src` のコメントとテストの題名でも検索して直す。`LabelTextStyleControl` などの「`LockControls` と同型」というコメントは、フックを使う形になると意味を失うので消す。
- `ROADMAP.md` の現在地と最終更新、`docs/roadmap-history.md`: 実装の最後に更新する。

確かめて、変えないと決めたもの:

- `docs/architecture/overview.md` の依存表（2.2 節）と、`share/` の構成の行。層の決まりと、挙げている部品の名前は変わらない。
- `docs/architecture/state.md` の、出典の節、関連線・グループの節、タグとリンクの「文書の入れ替え」の説明。動作と、挙げている部品の名前は変わらない。
- `docs/architecture/hooks.md` の、コンテキストメニューの開閉とキーの登録の項。
- `docs/specifications/features.md` の、下部 Dock と設定の節（1.2 節）、書き出しの対象の仕様、長押しの仕様（「38.2 タブレット向け操作（091）」。同じ番号の節がもう 1 つある）。長押しは仕様の側が正しい。
- `docs/specifications/api.md` の、関連線・グループと配置の様式の節にある `NodeContextMenu.tsx` の説明、18.3 節の型。
- `docs/specifications/data-model.md` のエクスポートの仕様のうち、形式と、フックの型。どちらも変わらない。
- `docs/development/`。変える名前は出てこない。
