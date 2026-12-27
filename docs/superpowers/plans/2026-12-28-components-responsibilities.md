# components の規則の重複をまとめ、責務ごとに分ける 実装プラン（#229）

> **For agentic workers:** `AGENTS.md` のとおり、タスクごとに新しいサブエージェントを 1 つずつ起動して進める。各タスクの後に、実装者とは別のサブエージェントがレビューする。

**Goal:** `client/src/components` の、片方だけ直すと食い違う規則の写しをまとめ、使われていないものを消す。動作は変えない。

**設計:** `docs/superpowers/specs/2026-12-27-components-responsibilities.md`（以下「設計」。項目の番号は設計の「決めたこと」の番号）

パスは、特記が無ければ `client/src/` からの相対。テストは、特記が無ければ対象と同じディレクトリの `__tests__/` にある。

## Global Constraints

- 始める前に、設計の「守ること」、該当する項目、「テスト」の節を読む。設計とプランが食い違うときは、止めて報告する。
- 画面の見た目・文言・要素の並び・`role`・`aria-*`・`title`・フォーカスの移り先・保存する内容を変えない。effect の種類・順・依存配列・後始末、ref を書く時点、コールバックの参照の安定、`preventDefault`・`stopPropagation` を呼ぶ条件と順、`import()` の場所と形を変えない。`react-hooks` の規則と React Compiler の警告を、新しい無効化のコメントで避けない。
- `hooks/` と `domain/` から `components/` の新しいファイルを参照しない。`components/` の中に置く新しいフックを `hooks/` から使わない。
- 設計の「対象外」に触らない。設計に無い整理は足さず、気づいたことは報告に書く。
- 最初に、`unused.cjs` の出力と、触るテストファイルの件数を記録する。終わりに同じものを取り、前後を報告に書く。
- 各タスクで、まず「固定のテスト」を足し、変更前のコードで通ることを確かめる。通らなければ、期待値を合わせず、止めて報告する。その後、新しい関数の直接のテストを書いて失敗（RED）を確かめてから実装する。
- 置き換えたら、「壊す確認」に書いた所を 1 か所ずつ壊し、書いたテストが失敗することを確かめ、必ず元に戻す。戻すのは編集で行い、`git checkout`・`git restore`・`git stash` は使わない（前のタスクの未コミットの変更まで消えるため）。戻した後に対象のテストを通す。壊しても失敗しなければ、変更前の書き方でも通る見本に直してから、もう一度壊す。描画中の `setState` や effect の条件を壊すときは、書いてある壊し方だけを使う（条件を常に真にすると、描画が終わらなくなる）。
- 「レビューで確かめる」と書いた条件は、壊してもテストは落ちない。変更の前後のコードを並べ、順と条件が同じことを報告に書く。レビュアーも同じ所を見る。
- 見本は、確かめたい条件だけで結果が変わるものにする。文言は、定数ではなく文字列で比べる。同じ準備の写しを増やさず、`it.each` や、そのファイルに今ある補助を使う。
- 既存のテストの期待値を変えない。変えてよいのは import 先と、プランに書いた削除・置き換えだけ。
- 新しいファイルから export するのは、ほかの本番のファイルかテストが名前で使うものだけ。移したものを、元の場所から再 export しない。新しいファイルは、型だけの `import` も含めて、移す前のファイルを参照しない。`unused.cjs` は型だけの循環を数えないので、検索でも確かめる。
- コメントは日本語で、理由だけを書く。規則の理由を書いた既存のコメントは、規則と一緒に移す。
- 差分のコードブロックは、`-` が消す行、`+` が足す行、印の無い行が前後の目印。`@@` の後ろは、その場所を囲む関数の名前。長く続く消す行は途中を省いてある。場所は行番号ではなく、目印の文字列で探す。
- 各タスクの終わりの検証（`client` で実行）: `npx tsc --noEmit`、触ったファイルの `npx eslint --max-warnings 0`、タスクに書いたテストの `npx jest <パス>`、`node ../.claude/dev-flow/unused.cjs`（git 管理外の調査用）。循環が 0 件のままで、使われない export が増えていないこと。`unused.txt` は上書きしない。全体の `npm run verify` は Task 16 で 1 回だけ行う。
- タスクの「変えずに通すもの」に「画面全体のテスト」とあるときは、`components/map/__tests__/MapEditor*.test.tsx`、`components/collab/CollabJoinShell.test.tsx`、`components/collab/__tests__/CollabEditorPage.test.tsx`、`app/__tests__/page*.test.tsx` を指す。どれも `MapEditor` を通して、変えた部品の実物を動かす。
- コミットはしない。前のタスクの変更は未コミットのまま積む。文書は Task 16 で直す。報告には、扱った設計の項目の番号を書く。後でコミットするときは、1 つのコミットに入る項目の番号を、件名か本文にすべて書く。

## タスクの順

- 項目 4 → 3（Task 3 → 4）: 4 は `MapEditor` の判定の置き換えだけで、書き出しの行に触れない。先に済ませると、3 の `MapEditor` の差分が書き出しの移動だけになる。
- 項目 5 は、表示の 2 部品（Task 5）とフォームの状態（Task 6）に分ける。変わる理由が違い、表示を先にすると、フォームの差分が状態の移動だけになる。
- 項目 8 → 9（Task 9 → 10・11）: 設定の「Dock の表示をカスタマイズ」は、今はクリックの中で ref を書いている。8 で書き込みが消えて、初めて `guardSingleClick` に置き換えられる。9 は、置き場所の移動（Task 10）と改名（Task 11）に分ける。
- 項目 9 → 10（Task 10・11 → 12）: 同じマップ一覧の画面に触るので続ける。
- 項目 12（Task 14・15）は、`MapEditor`・`MapEditorDockSlots`・`LayoutSpacingControl` の `import` に触るので、1〜11 の後にする。型の参照の整理と、使われていないものの削除は、理由が違うので分ける。

## Task 1: 右クリックメニューの項目を 1 つの一覧にする（項目 1）

**Files:**
- 新規 `components/map/nodeContextMenuItems.ts`
- 変更 `components/map/NodeContextMenu.tsx`・`NodeContextMenuBranchLayout.tsx`・`nodeContextMenuLayout.ts`
- テスト `components/map/__tests__/NodeContextMenu.test.tsx`・`nodeContextMenuLayout.test.ts`。変えずに通すもの: `components/map/__tests__/MapStage.test.tsx`・`MapStageContextMenu.test.tsx`・`MapStageHistory.test.tsx`・`MapStageVisibility.test.tsx`・`mapContextMenuAction.test.ts`・`nodeBranchExtractContextMenu.test.tsx`、画面全体のテスト

**Interfaces:** Produces（すべて `nodeContextMenuItems.ts`）

```ts
NODE_CONTEXT_MENU_ITEM_IDS; // 7 つの ID の as const の配列
type NodeContextMenuItemId;
BRANCH_DIRECTION_ITEMS: readonly { direction: BranchLayoutDirection; label: string }[];
BRANCH_LAYOUT_MENU_ITEM_COUNT: number;
NODE_CONTEXT_MENU_MAX_ITEM_COUNT: number;
NODE_CONTEXT_MENU_ITEM_CLASS_NAME: string;
```

- [ ] 固定のテストを足し、変更前のコードで通す

`components/map/__tests__/NodeContextMenu.test.tsx`

```diff
@@ import { fireEvent, render, screen } from "@testing-library/react";
 import userEvent from "@testing-library/user-event";
+import * as loaders from "@/components/layout/preloadDialogs";
 import { NodeContextMenu } from "@/components/map/NodeContextMenu";
 import { isInsideNodeContextMenu } from "@/hooks/nodeContextMenuDom";
-import { measureNodeContextMenuHeight, NODE_CONTEXT_MENU_WIDTH } from "@/components/map/nodeContextMenuLayout";
+import {
+  measureNodeContextMenuHeight,
+  NODE_CONTEXT_MENU_SIZE,
+  NODE_CONTEXT_MENU_WIDTH,
+} from "@/components/map/nodeContextMenuLayout";
+
+jest.mock("@/components/layout/preloadDialogs", () => ({
+  preloadBranchExtract: jest.fn(),
+  preloadRelationPartnerPicker: jest.fn(),
+}));
+
+type MenuProps = Parameters<typeof NodeContextMenu>[0];
+
+const position = { x: 0, y: 0 };
+const allItemProps: MenuProps = {
+  position,
+  onGenerateIllustration: jest.fn(),
+  extractVisible: true,
+  onBeginBranchExtract: jest.fn(),
+  relationAddVisible: true,
+  onBeginRelationAdd: jest.fn(),
+  relationConnectVisible: true,
+  onConnectRelation: jest.fn(),
+  groupCreateVisible: true,
+  onCreateGroup: jest.fn(),
+  branchGroupVisible: true,
+  onCreateBranchGroup: jest.fn(),
+  layoutPinnedVisible: true,
+  onToggleLayoutPinned: jest.fn(),
+  branchLayoutVisible: true,
+  onSetBranchLayout: jest.fn(),
+};
 
@@ describe("NodeContextMenu", () => {
   });
+
+  it("すべての項目を出すと、決まった順に並び、高さが最大の高さと同じになる", () => {
+    render(<NodeContextMenu {...allItemProps} />);
+
+    const menu = screen.getByRole("menu");
+    expect(Array.from(menu.querySelectorAll("button"), (button) => button.textContent)).toEqual([
+      "イラストを生成",
+      "枝を別マップに切り出す",
+      "関連線を追加",
+      "関連線で結ぶ",
+      "グループ化",
+      "この枝をグループ化",
+      "位置を固定",
+      "右へ（lr）",
+      "左へ（rl）",
+      "下へ（tb）",
+      "上へ（bt）",
+      "文書の既定に戻す",
+    ]);
+    expect(menu).toHaveStyle({ height: `${NODE_CONTEXT_MENU_SIZE.height}px` });
+  });
+
+  it.each<[string, string, MenuProps]>([
+    ["切り出しと固定", "枝を別マップに切り出す", {
+      position,
+      extractVisible: true,
+      onBeginBranchExtract: jest.fn(),
+      layoutPinnedVisible: true,
+      onToggleLayoutPinned: jest.fn(),
+    }],
+    ["固定だけ", "位置を固定", {
+      position,
+      layoutPinnedVisible: true,
+      onToggleLayoutPinned: jest.fn(),
+    }],
+    ["枝の方向だけ", "右へ（lr）", {
+      position,
+      branchLayoutVisible: true,
+      onSetBranchLayout: jest.fn(),
+    }],
+  ])("最初に表示した項目へフォーカスする（%s → %s）", (_shown, focusedLabel, props) => {
+    render(<NodeContextMenu {...props} />);
+
+    expect(screen.getByText(focusedLabel)).toHaveFocus();
+  });
+
+  it("切り出しと関連線の追加だけが、ポインターが入ったときとフォーカスで先読みする", () => {
+    render(<NodeContextMenu {...allItemProps} />);
+    const preloadCounts = () => ({
+      extract: jest.mocked(loaders.preloadBranchExtract).mock.calls.length,
+      relation: jest.mocked(loaders.preloadRelationPartnerPicker).mock.calls.length,
+    });
+
+    for (const button of screen.getByRole("menu").querySelectorAll("button")) {
+      const expected = {
+        extract: button.textContent === "枝を別マップに切り出す" ? 1 : 0,
+        relation: button.textContent === "関連線を追加" ? 1 : 0,
+      };
+      // 最初の項目は表示したときにフォーカスされるので、イベントごとに回数を消してから確かめる
+      jest.clearAllMocks();
+      fireEvent.pointerEnter(button);
+      expect(preloadCounts()).toEqual(expected);
+      jest.clearAllMocks();
+      fireEvent.focus(button);
+      expect(preloadCounts()).toEqual(expected);
+    }
+  });
 });
```

`components/map/__tests__/nodeContextMenuLayout.test.ts`

```diff
@@ const container = { width: 800, height: 600 };
 
+describe("NODE_CONTEXT_MENU_SIZE", () => {
+  it("最大の高さは 476", () => {
+    expect(NODE_CONTEXT_MENU_SIZE.height).toBe(476);
+  });
+});
+
 describe("clampNodeContextMenuPosition", () => {
```

- [ ] 新しいファイルを作る。`BRANCH_DIRECTION_ITEMS` と `BRANCH_LAYOUT_MENU_ITEM_COUNT` は `NodeContextMenuBranchLayout.tsx` からコメントごと移す。純粋な定数だけなので、直接のテストは足さない（並びと高さの固定のテストが守る）

`components/map/nodeContextMenuItems.ts`

```ts
import type { BranchLayoutDirection } from "@/types/branchLayout";

// 右クリックメニューの項目の並び。件数・最初のフォーカス・描画・最大の高さは、すべてここから求める
export const NODE_CONTEXT_MENU_ITEM_IDS = [
  "illustration",
  "extract",
  "relationAdd",
  "relationConnect",
  "groupCreate",
  "branchGroup",
  "layoutPinned",
] as const;

export type NodeContextMenuItemId = (typeof NODE_CONTEXT_MENU_ITEM_IDS)[number];

export const BRANCH_DIRECTION_ITEMS: readonly {
  direction: BranchLayoutDirection;
  label: string;
}[] = [
  { direction: "lr", label: "右へ（lr）" },
  { direction: "rl", label: "左へ（rl）" },
  { direction: "tb", label: "下へ（tb）" },
  { direction: "bt", label: "上へ（bt）" },
];

/** 見出し + 4 方向 + 「文書の既定に戻す」 */
export const BRANCH_LAYOUT_MENU_ITEM_COUNT = 1 + BRANCH_DIRECTION_ITEMS.length + 1;

export const NODE_CONTEXT_MENU_MAX_ITEM_COUNT =
  NODE_CONTEXT_MENU_ITEM_IDS.length + BRANCH_LAYOUT_MENU_ITEM_COUNT;

export const NODE_CONTEXT_MENU_ITEM_CLASS_NAME = "w-full rounded px-3 py-2 text-left text-sm text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-zinc-100 dark:hover:bg-zinc-700 dark:focus:bg-zinc-700";
```

- [ ] 使う側を置き換える。`NODE_CONTEXT_MENU_ITEM_HEIGHT` の export を外す

`components/map/NodeContextMenu.tsx`

```diff
@@
 
-import { preloadRelationPartnerPicker } from "@/components/layout/preloadDialogs";
-import { preloadBranchExtract } from "@/components/layout/preloadDialogs";
+import { preloadBranchExtract, preloadRelationPartnerPicker } from "@/components/layout/preloadDialogs";
 import { getIllustrationActionLabel } from "@/domain/illustration/illustrationActionLabel";
@@ import {
 } from "@/components/map/nodeContextMenuLayout";
+import { NodeContextMenuBranchLayout } from "@/components/map/NodeContextMenuBranchLayout";
 import {
   BRANCH_LAYOUT_MENU_ITEM_COUNT,
-  NodeContextMenuBranchLayout,
-} from "@/components/map/NodeContextMenuBranchLayout";
+  NODE_CONTEXT_MENU_ITEM_CLASS_NAME,
+  NODE_CONTEXT_MENU_ITEM_IDS,
+  type NodeContextMenuItemId,
+} from "@/components/map/nodeContextMenuItems";
 import type { BranchLayoutDirection } from "@/types/branchLayout";
 
-const itemClassName = "w-full rounded px-3 py-2 text-left text-sm text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-zinc-100 dark:hover:bg-zinc-700 dark:focus:bg-zinc-700";
+type NodeContextMenuItem = {
+  visible: boolean;
+  label: string;
+  disabled: boolean;
+  onClick: (() => void) | undefined;
+  preload?: () => void;
+};
 
@@ export function NodeContextMenu({
 }: NodeContextMenuProps) {
-  const illustrationVisible = onGenerateIllustration !== undefined;
-  const branchLayoutItemCount = branchLayoutVisible && onSetBranchLayout !== undefined
-    ? BRANCH_LAYOUT_MENU_ITEM_COUNT
-    : 0;
…（この間も消す。最後の 2 行は次のとおり）
-    { id: "branchLayout" as const, visible: branchLayoutVisible && onSetBranchLayout !== undefined },
-  ]).find((candidate) => candidate.visible)?.id ?? null;
+  const items: Record<NodeContextMenuItemId, NodeContextMenuItem> = {
+    illustration: {
+      visible: onGenerateIllustration !== undefined,
+      label: getIllustrationActionLabel(hasIllustration),
+      disabled: false,
+      onClick: onGenerateIllustration,
+    },
+    extract: {
+      visible: extractVisible,
+      label: "枝を別マップに切り出す",
+      disabled: extractDisabled,
+      onClick: onBeginBranchExtract,
+      preload: preloadBranchExtract,
+    },
+    relationAdd: {
+      visible: relationAddVisible,
+      label: "関連線を追加",
+      disabled: relationAddDisabled,
+      onClick: onBeginRelationAdd,
+      preload: preloadRelationPartnerPicker,
+    },
+    relationConnect: {
+      visible: relationConnectVisible,
+      label: "関連線で結ぶ",
+      disabled: relationConnectDisabled,
+      onClick: onConnectRelation,
+    },
+    groupCreate: {
+      visible: groupCreateVisible,
+      label: "グループ化",
+      disabled: groupCreateDisabled,
+      onClick: onCreateGroup,
+    },
+    branchGroup: {
+      visible: branchGroupVisible,
+      label: "この枝をグループ化",
+      disabled: branchGroupDisabled,
+      onClick: onCreateBranchGroup,
+    },
+    layoutPinned: {
+      visible: layoutPinnedVisible,
+      label: layoutPinnedAction === "unpin" ? "固定を解除" : "位置を固定",
+      disabled: layoutPinnedDisabled,
+      onClick: onToggleLayoutPinned,
+    },
+  };
+  const shownIds = NODE_CONTEXT_MENU_ITEM_IDS.filter(
+    (id) => items[id].visible && items[id].onClick !== undefined,
+  );
+  const branchLayoutShown = branchLayoutVisible && onSetBranchLayout !== undefined;
+  const height = measureNodeContextMenuHeight(
+    shownIds.length + (branchLayoutShown ? BRANCH_LAYOUT_MENU_ITEM_COUNT : 0),
+  );
 
@@ export function NodeContextMenu({
     >
-      {illustrationVisible && (
-        <button
-          type="button"
-          role="menuitem"
…（この間も消す。最後の 2 行は次のとおり）
-      )}
-      {branchLayoutVisible && onSetBranchLayout !== undefined && (
+      {shownIds.map((id, index) => {
+        const item = items[id];
+        return (
+          <button
+            key={id}
+            type="button"
+            role="menuitem"
+            autoFocus={index === 0}
+            disabled={item.disabled}
+            onPointerEnter={item.preload}
+            onFocus={item.preload}
+            onClick={item.onClick}
+            className={NODE_CONTEXT_MENU_ITEM_CLASS_NAME}
+            onMouseDown={(event) => event.preventDefault()}
+          >
+            {item.label}
+          </button>
+        );
+      })}
+      {branchLayoutShown && (
         <NodeContextMenuBranchLayout
@@ export function NodeContextMenu({
           hasExplicit={branchLayoutHasExplicit}
-          autoFocusFirst={autoFocusTarget === "branchLayout"}
+          autoFocusFirst={shownIds.length === 0}
           onSetBranchLayout={onSetBranchLayout}
```

`components/map/NodeContextMenuBranchLayout.tsx`

```diff
@@
 
+import {
+  BRANCH_DIRECTION_ITEMS,
+  NODE_CONTEXT_MENU_ITEM_CLASS_NAME,
+} from "@/components/map/nodeContextMenuItems";
 import type { BranchLayoutDirection } from "@/types/branchLayout";
 
-const itemClassName = "w-full rounded px-3 py-2 text-left text-sm text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-zinc-100 dark:hover:bg-zinc-700 dark:focus:bg-zinc-700";
-
-export const BRANCH_DIRECTION_ITEMS: readonly {
-  direction: BranchLayoutDirection;
…（この間も消す。最後の 2 行は次のとおり）
-export const BRANCH_LAYOUT_MENU_ITEM_COUNT = 1 + BRANCH_DIRECTION_ITEMS.length + 1;
-
 type NodeContextMenuBranchLayoutProps = {
@@ export function NodeContextMenuBranchLayout({
           onClick={() => onSetBranchLayout(item.direction)}
-          className={itemClassName}
+          className={NODE_CONTEXT_MENU_ITEM_CLASS_NAME}
           onMouseDown={(event) => event.preventDefault()}
@@ export function NodeContextMenuBranchLayout({
         onClick={() => onSetBranchLayout(null)}
-        className={itemClassName}
+        className={NODE_CONTEXT_MENU_ITEM_CLASS_NAME}
         onMouseDown={(event) => event.preventDefault()}
```

`components/map/nodeContextMenuLayout.ts`

```diff
@@
+import { NODE_CONTEXT_MENU_MAX_ITEM_COUNT } from "@/components/map/nodeContextMenuItems";
 import type { Point } from "@/domain/map/mapGeometry";
 
-export const NODE_CONTEXT_MENU_ITEM_HEIGHT = 36;
+const NODE_CONTEXT_MENU_ITEM_HEIGHT = 36;
 export const NODE_CONTEXT_MENU_WIDTH = 220;
@@ export function measureNodeContextMenuHeight(visibleItemCount: number): number {
 
-/** クリップ用の最大高さ（イラスト＋切り出し＋関連線＋グループ＋ピン＋枝方向見出し/4方向/既定） */
+/** クリップ用の最大高さ（すべての項目が出たときの高さ） */
 export const NODE_CONTEXT_MENU_SIZE = {
   width: NODE_CONTEXT_MENU_WIDTH,
-  height: measureNodeContextMenuHeight(13),
+  height: measureNodeContextMenuHeight(NODE_CONTEXT_MENU_MAX_ITEM_COUNT),
 } as const;
```

- [ ] 壊す確認
  - `NODE_CONTEXT_MENU_ITEM_IDS` から `"branchGroup"` を消す、`"extract"` と `"relationAdd"` を入れ替える → 「すべての項目を出すと、決まった順に並び、高さが最大の高さと同じになる」。ID を消したときは「最大の高さは 476」も落ちる
  - `NodeContextMenu` の件数から枝の方向の分を外す → 同じ並びと高さのテスト
  - `autoFocus={index === 0}` を `autoFocus={id === "illustration"}` にする、`autoFocusFirst` を `false` にする → 「最初に表示した項目へフォーカスする」
  - `onPointerEnter` と `onFocus` の先読みを片方ずつ外す → 「切り出しと関連線の追加だけが、ポインターが入ったときとフォーカスで先読みする」
- [ ] レビューで確かめる: `components/map/nodeContextMenuItems.ts` の `import` が `types/branchLayout.ts` の型だけであること。メニューの枠の `onDoubleClick`・`onContextMenu`・`onMouseDown`、`NodeContextMenuBranchLayout` の見出し・`aria-checked`・`disabled` が変わっていないこと
- [ ] 終わりの検証

## Task 2: MapStage のメニューの配線の写しをまとめる（項目 2）

**Files:**
- 変更 `components/map/MapStage.tsx`
- テスト `components/map/__tests__/MapStage.test.tsx`・`MapStageContextMenu.test.tsx`。変えずに通すもの: `components/map/__tests__/MapStageHistory.test.tsx`・`MapStageVisibility.test.tsx`・`NodeContextMenu.test.tsx`・`mapContextMenuAction.test.ts`、画面全体のテスト

**Interfaces:** Consumes `isDocumentBlocked`（`domain/map/mapDocumentEditGuards.ts`）、`MapContextMenuAction`。Produces（`MapStage` の中だけ。export しない）

```ts
const mapEditGuard: { viewMode: "map"; isProtectedMode: boolean; hasConflict: boolean; isExternallyDeleted: boolean };
const applyContextMenuAction: (action: MapContextMenuAction) => void;
const runMenuItem: (operation: () => void) => void;
```

- [ ] 固定のテストを足し、変更前のコードで通す

`components/map/__tests__/MapStage.test.tsx`

```diff
@@ describe("MapStage boundary", () => {
 
+  it.each([
+    ["保護", { isProtectedMode: true }],
+    ["競合", { hasMapConflict: true }],
+    ["外部削除", { isExternallyDeleted: true }],
+  ])("%s では、関連線とグループを削除キーで消さない", async (_reason, blocked) => {
+    const onDeleteRelation = jest.fn();
+    const onDeleteGroup = jest.fn();
+    const props = {
+      ...defaultProps,
+      learnDisplay: inactiveLearnDisplay,
+      taskProgress: new Map(),
+      nodes: sampleNodes,
+      relations: [{ id: 10, fromId: 1, toId: 2, kind: "related" as const, directed: false }],
+      groups: [{ id: 20, nodeIds: [1, 2], label: "束" }],
+      onDeleteRelation,
+      onDeleteGroup,
+    };
+    const pressDelete = () => fireEvent.keyDown(window, { key: "Delete" });
+
+    // 止める理由が無ければ消える
+    const { rerender } = await renderReady(
+      <MapStage {...props} canvasSelection={relationSelection(10)} />,
+    );
+    pressDelete();
+    expect(onDeleteRelation.mock.calls).toEqual([[10]]);
+    rerender(<MapStage {...props} canvasSelection={groupSelection(20)} />);
+    pressDelete();
+    expect(onDeleteGroup.mock.calls).toEqual([[20]]);
+
+    // 描画の後に理由だけが変わっても、新しい値で止める
+    rerender(<MapStage {...props} {...blocked} canvasSelection={groupSelection(20)} />);
+    pressDelete();
+    expect(onDeleteGroup).toHaveBeenCalledTimes(1);
+    rerender(<MapStage {...props} {...blocked} canvasSelection={relationSelection(10)} />);
+    pressDelete();
+    expect(onDeleteRelation).toHaveBeenCalledTimes(1);
+  });
+
   describe("ドラッグ中に shortcutsEnabled が false になったとき", () => {
```

`components/map/__tests__/MapStageContextMenu.test.tsx`

```diff
@@ describe("MapStage context menu double-click activation", () => {
 
+  it.each([
+    ["グループ化", { selectedNodeIds: [1, 2], onCreateGroup: jest.fn() }],
+    ["位置を固定", { onGenerateIllustration: jest.fn(), onSetNodeLayoutPinned: jest.fn() }],
+  ])("%s の直後に届いたダブルクリックでは、ノードを作らない", async (label, menuProps) => {
+    const onDoubleClick = jest.fn();
+    const { getByLabelText, getByRole } = await renderReady(
+      <MapStage
+        {...defaultProps}
+        learnDisplay={inactiveLearnDisplay}
+        taskProgress={new Map()}
+        nodes={sampleNodes}
+        selectedNodeId={1}
+        onDoubleClick={onDoubleClick}
+        {...menuProps}
+      />,
+    );
+    const container = getByLabelText("マップキャンバス");
+    mockStageBounds(container);
+    fireEvent.contextMenu(container, { clientX: 100, clientY: 60 });
+    fireEvent.click(getByRole("menuitem", { name: label }));
+
+    fireEvent.doubleClick(container, { clientX: 700, clientY: 500 });
+
+    expect(onDoubleClick).not.toHaveBeenCalled();
+  });
+
   it("ウィンドウ経過後の空白ダブルクリックはノードを追加する", async () => {
```

- [ ] `MapStage` を置き換える。「選択を畳み込まない」のコメントは `applyContextMenuAction` へ移し、長押しも同じ規則になる言い方にする。長押しの関数を ref に入れる `useLayoutEffect` には触らない

`components/map/MapStage.tsx`

```diff
@@ import {
 } from "@/domain/map/mapGroupAvailability";
+import { isDocumentBlocked } from "@/domain/map/mapDocumentEditGuards";
 import { resolveMapRelationGroupContextMenus } from "@/domain/map/mapRelationGroupContextMenus";
@@ export function MapStage({
 
+  const mapEditGuard = useMemo(() => ({
+    viewMode: "map" as const,
+    isProtectedMode,
+    hasConflict: hasMapConflict,
+    isExternallyDeleted,
+  }), [isProtectedMode, hasMapConflict, isExternallyDeleted]);
+
   // 編集不可（ダイアログ中など）はハンドル非表示。開始不可は structureEditEnabled でも担保。
   const resizeHandlesEnabled = shortcutsEnabled
-    && !isProtectedMode
-    && !hasMapConflict
-    && !isExternallyDeleted
+    && !isDocumentBlocked(mapEditGuard)
     && onBeginNodeResize !== undefined
@@ export function MapStage({
     const canDelete = resolveRelationDeleteAvailability({
-      viewMode: "map",
-      isProtectedMode,
-      hasConflict: hasMapConflict,
-      isExternallyDeleted,
+      ...mapEditGuard,
       nodes,
@@ export function MapStage({
     relations,
-    isProtectedMode,
-    hasMapConflict,
-    isExternallyDeleted,
+    mapEditGuard,
     nodes,
@@ export function MapStage({
     const canDelete = resolveGroupDeleteAvailability({
-      viewMode: "map",
-      isProtectedMode,
-      hasConflict: hasMapConflict,
-      isExternallyDeleted,
+      ...mapEditGuard,
       nodes,
@@ export function MapStage({
     groups,
-    isProtectedMode,
-    hasMapConflict,
-    isExternallyDeleted,
+    mapEditGuard,
     nodes,
@@ export function MapStage({
 
+  const applyContextMenuAction = (action: MapContextMenuAction): void => {
+    if (action.type === "dismiss") contextMenu.close();
+    else if (action.type === "select") onSelectNode(action.nodeId);
+    else if (action.type === "open") {
+      // 複数選択中に選択済みノードのメニューを開いても選択を畳み込まない（「関連線で結ぶ」用）
+      if (!resolvedSelectedNodeIds.includes(action.nodeId)) {
+        onSelectNode(action.nodeId);
+      }
+      contextMenu.open({ nodeId: action.nodeId, position: action.position });
+    }
+  };
+
   const touchLongPressContextMenuHandler = (request: TouchLongPressContextRequest) => {
@@ export function MapStage({
 
-    const action: MapContextMenuAction = resolveMapContextMenuAction({
+    applyContextMenuAction(resolveMapContextMenuAction({
       isEditing: editing.editingNodeId !== null,
@@ export function MapStage({
       pointerType: "touch",
-    });
-
-    if (action.type === "dismiss") contextMenu.close();
-    else if (action.type === "select") onSelectNode(action.nodeId);
-    else if (action.type === "open") {
-      if (!resolvedSelectedNodeIds.includes(action.nodeId)) {
-        onSelectNode(action.nodeId);
-      }
-      contextMenu.open({ nodeId: action.nodeId, position: action.position });
-    }
+    }));
   };
@@ export function MapStage({
     event.preventDefault();
+    applyContextMenuAction(action);
+  };
 
-    if (action.type === "dismiss") contextMenu.close();
-    else if (action.type === "select") onSelectNode(action.nodeId);
-    else if (action.type === "open") {
-      // 複数選択中に選択済みノードを右クリックしても選択を畳み込まない（「関連線で結ぶ」用）
-      if (!resolvedSelectedNodeIds.includes(action.nodeId)) {
-        onSelectNode(action.nodeId);
-      }
-      contextMenu.open({ nodeId: action.nodeId, position: action.position });
-    }
+  // 押した時刻を残し、ダブルクリックの 2 打目でノードを増やさない
+  const runMenuItem = (operation: () => void): void => {
+    menuActivatedAtRef.current = Date.now();
+    contextMenu.close();
+    operation();
   };
@@ export function MapStage({
   const menuNode = menu === null ? undefined : nodes.find((node) => node.id === menu.nodeId);
-  const guardInput = {
-    viewMode: "map" as const,
-    isProtectedMode,
-    hasConflict: hasMapConflict,
-    isExternallyDeleted,
-  };
   const branchExtractMenu = menu === null
@@ export function MapStage({
     : resolveBranchExtractContextMenu({
-      ...guardInput,
+      ...mapEditGuard,
       selectedNodeId,
@@ export function MapStage({
   } = resolveMapRelationGroupContextMenus({
-    ...guardInput,
+    ...mapEditGuard,
     menuNodeId: menu?.nodeId ?? null,
@@ export function MapStage({
     : resolveLayoutPinnedContextMenu({
-      ...guardInput,
+      ...mapEditGuard,
       selectedNodeId,
@@ export function MapStage({
     : resolveBranchLayoutContextMenu({
-      ...guardInput,
+      ...mapEditGuard,
       selectedNodeId,
@@ export function MapStage({
             ? undefined
-            : () => {
-              menuActivatedAtRef.current = Date.now();
-              contextMenu.close();
-              onGenerateIllustration(menu.nodeId);
-            }}
+            : () => runMenuItem(() => onGenerateIllustration(menu.nodeId))}
           extractVisible={branchExtractMenu.visible}
           extractDisabled={branchExtractMenu.disabled}
-          onBeginBranchExtract={onBeginBranchExtract === undefined ? undefined : () => {
-            menuActivatedAtRef.current = Date.now();
-            contextMenu.close();
-            onBeginBranchExtract();
-          }}
+          onBeginBranchExtract={onBeginBranchExtract === undefined
+            ? undefined
+            : () => runMenuItem(() => onBeginBranchExtract())}
           relationAddVisible={relationAddMenu.visible}
           relationAddDisabled={relationAddMenu.disabled}
-          onBeginRelationAdd={onBeginRelationAdd === undefined ? undefined : () => {
-            menuActivatedAtRef.current = Date.now();
-            contextMenu.close();
-            onBeginRelationAdd(menu.nodeId);
-          }}
+          onBeginRelationAdd={onBeginRelationAdd === undefined
+            ? undefined
+            : () => runMenuItem(() => onBeginRelationAdd(menu.nodeId))}
           relationConnectVisible={relationConnectMenu.visible}
@@ export function MapStage({
             ? undefined
-            : () => {
-              menuActivatedAtRef.current = Date.now();
-              contextMenu.close();
-              onConnectRelation(resolvedSelectedNodeIds[0]!, resolvedSelectedNodeIds[1]!);
-            }}
+            : () => runMenuItem(
+              () => onConnectRelation(resolvedSelectedNodeIds[0]!, resolvedSelectedNodeIds[1]!),
+            )}
           groupCreateVisible={groupCreateMenu.visible}
@@ export function MapStage({
             ? undefined
-            : () => {
-              menuActivatedAtRef.current = Date.now();
-              contextMenu.close();
-              onCreateGroup(resolvedSelectedNodeIds);
-            }}
+            : () => runMenuItem(() => onCreateGroup(resolvedSelectedNodeIds))}
           branchGroupVisible={branchGroupMenu.visible}
@@ export function MapStage({
               if (memberIds === null) return;
-              menuActivatedAtRef.current = Date.now();
-              contextMenu.close();
-              onCreateGroup(memberIds);
+              runMenuItem(() => onCreateGroup(memberIds));
             }}
@@ export function MapStage({
             ? undefined
-            : () => {
-              menuActivatedAtRef.current = Date.now();
-              contextMenu.close();
-              onSetNodeLayoutPinned(selectedNodeId, layoutPinnedMenu.action === "pin");
-            }}
+            : () => runMenuItem(
+              () => onSetNodeLayoutPinned(selectedNodeId, layoutPinnedMenu.action === "pin"),
+            )}
           branchLayoutVisible={branchLayoutMenu.visible}
@@ export function MapStage({
             ? undefined
-            : (direction) => {
-              menuActivatedAtRef.current = Date.now();
-              contextMenu.close();
-              onSetBranchLayout(selectedNodeId, direction);
-            }}
+            : (direction) => runMenuItem(() => onSetBranchLayout(selectedNodeId, direction))}
         />
```

- [ ] 壊す確認
  - `runMenuItem` の `menuActivatedAtRef.current = Date.now()` を消す → 「グループ化 の直後に届いたダブルクリックでは、ノードを作らない」「位置を固定 の直後に…」
  - `mapEditGuard` の 3 つの値を 1 つずつ `false` にする、依存配列から 1 つずつ外す → 「保護 では、関連線とグループを削除キーで消さない」「競合 では、…」「外部削除 では、…」のうち、壊した理由のもの
  - `handleDeleteRelation`・`handleDeleteGroup` の依存から `mapEditGuard` を 1 つずつ外す → 同じ 3 つのテスト
  - `applyContextMenuAction` の `includes` の判定を外し、必ず選び直す → `MapStageContextMenu.test.tsx` の、複数選択を畳まないことの今あるテスト
- [ ] レビューで確かめる
  - `resizeHandlesEnabled` の `!isDocumentBlocked(mapEditGuard)` が、前の 3 つの否定と同じ条件であること（外してもテストは落ちない）
  - 長押しの前半（`isOverlayFollowUpClick()`、container が無いときに返る、`pointerType: "touch"`）と、右クリックの前半（`cancelActiveGesture()`、`native` で返る、`suppress` でも `preventDefault` を呼ぶ）
  - `branchGroupMemberIds` が `null` のとき、`runMenuItem` を呼ばずに返ること。操作の関数を渡さない条件（`undefined`）が 8 項目とも前と同じこと
- [ ] 終わりの検証

## Task 3: 保護・競合・外部削除の判定を 1 つにする（項目 4）

**Files:**
- 変更 `domain/map/mapDocumentEditGuards.ts`・`components/map/MapEditor.tsx`・`hooks/useMapEditorLearn.ts`・`hooks/useMapEditorTourAndPresentation.ts`・`hooks/useMapEditorCommandPalette.ts`
- テスト `domain/map/__tests__/mapDocumentEditGuards.test.ts`・`hooks/__tests__/useMapEditorCommandPalette.test.tsx`。変えずに通すもの: `hooks/__tests__/useMapEditorLearn.test.ts`・`useMapEditorTourAndPresentation.test.ts`、`domain/map/__tests__/mapEditorCrossFeatureLocks.test.ts`、画面全体のテスト

**Interfaces:** Produces

```ts
// domain/map/mapDocumentEditGuards.ts（ConflictState は domain/mapLibrary/mapConflict.ts の型）
resolveDocumentProtection(
  storageMode: "persistent" | "protected",
  conflictState: ConflictState,
): DocumentEditGuardInput

// hooks/useMapEditorCommandPalette.ts の edit: conflictState の代わりに
hasConflict: boolean;
isExternallyDeleted: boolean;
```

- [ ] 直接のテストを足し、RED を確かめる

`domain/map/__tests__/mapDocumentEditGuards.test.ts`

```diff
@@ import {
   isNonNodeSelection,
+  resolveDocumentProtection,
 } from "@/domain/map/mapDocumentEditGuards";
@@ describe("isDocumentBlocked", () => {
 
+describe("resolveDocumentProtection", () => {
+  it.each([
+    ["persistent", "none", { isProtectedMode: false, hasConflict: false, isExternallyDeleted: false }],
+    ["persistent", "externalUpdate", { isProtectedMode: false, hasConflict: false, isExternallyDeleted: false }],
+    ["persistent", "conflict", { isProtectedMode: false, hasConflict: true, isExternallyDeleted: false }],
+    ["persistent", "externallyDeleted", { isProtectedMode: false, hasConflict: false, isExternallyDeleted: true }],
+    ["protected", "none", { isProtectedMode: true, hasConflict: false, isExternallyDeleted: false }],
+    ["protected", "externalUpdate", { isProtectedMode: true, hasConflict: false, isExternallyDeleted: false }],
+    ["protected", "conflict", { isProtectedMode: true, hasConflict: true, isExternallyDeleted: false }],
+    ["protected", "externallyDeleted", { isProtectedMode: true, hasConflict: false, isExternallyDeleted: true }],
+  ] as const)("%s・%s のときの 3 つの理由", (storageMode, conflictState, expected) => {
+    expect(resolveDocumentProtection(storageMode, conflictState)).toEqual(expected);
+  });
+});
+
 describe("isNonNodeSelection", () => {
```

- [ ] 関数を足す

`domain/map/mapDocumentEditGuards.ts`

```diff
@@
+import type { ConflictState } from "@/domain/mapLibrary/mapConflict";
 import type { MapCanvasSelection } from "@/types/mapCanvasSelection";
@@ export function isDocumentBlocked(input: DocumentEditGuardInput): boolean {
 
+/** 保存の状態から、文書編集を止める 3 つの理由を求める */
+export function resolveDocumentProtection(
+  storageMode: "persistent" | "protected",
+  conflictState: ConflictState,
+): DocumentEditGuardInput {
+  return {
+    isProtectedMode: storageMode === "protected",
+    hasConflict: conflictState === "conflict",
+    isExternallyDeleted: conflictState === "externallyDeleted",
+  };
+}
+
 /** 関連線／グループ選択中はノード対象操作を無効にする */
```

- [ ] `MapEditor` を置き換える。求めるのは `useMapPersistence` の直後の 1 度だけ

`components/map/MapEditor.tsx`

```diff
@@ import { useNarrowViewport } from "@/hooks/useNarrowViewport";
 import { usePointerCoarse } from "@/hooks/usePointerCoarse";
-import { isDocumentBlocked } from "@/domain/map/mapDocumentEditGuards";
+import { isDocumentBlocked, resolveDocumentProtection } from "@/domain/map/mapDocumentEditGuards";
 import { shouldShowTouchFloatingToolbar } from "@/domain/map/touchFloatingToolbarVisibility";
@@ export function MapEditor({
   });
+  const documentProtection = resolveDocumentProtection(storageMode, persistence.conflictState);
+  const {
+    isProtectedMode,
+    hasConflict: hasMapConflict,
+    isExternallyDeleted: isMapExternallyDeleted,
+  } = documentProtection;
   const relationEditDisabled = !resolveRelationMeaningEditAvailability({
     viewMode,
-    isProtectedMode: storageMode === "protected",
-    hasConflict: persistence.conflictState === "conflict",
-    isExternallyDeleted: persistence.conflictState === "externallyDeleted",
+    ...documentProtection,
     nodes,
@@ export function MapEditor({
     viewMode,
-    isProtectedMode: storageMode === "protected",
-    hasConflict: persistence.conflictState === "conflict",
-    isExternallyDeleted: persistence.conflictState === "externallyDeleted",
+    ...documentProtection,
     nodes,
@@ export function MapEditor({
     viewMode,
-    isProtectedMode: storageMode === "protected",
-    hasConflict: persistence.conflictState === "conflict",
-    isExternallyDeleted: persistence.conflictState === "externallyDeleted",
+    ...documentProtection,
     selectedNodeId,
@@ export function MapEditor({
     viewMode,
-    isProtectedMode: storageMode === "protected",
-    hasConflict: persistence.conflictState === "conflict",
-    isExternallyDeleted: persistence.conflictState === "externallyDeleted",
+    ...documentProtection,
     canvasSelection,
@@ export function MapEditor({
   });
-  const isProtectedMode = storageMode === "protected";
-  const hasMapConflict = persistence.conflictState === "conflict";
-  const isMapExternallyDeleted = persistence.conflictState === "externallyDeleted";
   // useMapEditorLearn / Tour が useMapEditorVoice より先に走るため、排他は listening のミラー state で渡す
@@ export function MapEditor({
     viewMode,
-    isProtectedMode: storageMode === "protected",
-    hasConflict: persistence.conflictState === "conflict",
-    isExternallyDeleted: persistence.conflictState === "externallyDeleted",
+    ...documentProtection,
     canvasSelection,
@@ export function MapEditor({
       selectedNodeId, hasSelectedNode: selectedNode !== null, hasNodes: nodes.length > 0, nodeOpsBlockedByCanvasSelection,
-      isProtectedMode: storageMode === "protected", conflictState: persistence.conflictState, collabBulkBlocked,
+      ...documentProtection, collabBulkBlocked,
       effectiveCanUndo, effectiveCanRedo, effectiveUndo, effectiveRedo,
@@ export function MapEditor({
                 onBeginBranchExtract={branchExtract.open}
-                isProtectedMode={storageMode === "protected"}
-                hasMapConflict={persistence.conflictState === "conflict"}
-                isExternallyDeleted={persistence.conflictState === "externallyDeleted"}
+                isProtectedMode={isProtectedMode}
+                hasMapConflict={hasMapConflict}
+                isExternallyDeleted={isMapExternallyDeleted}
                 resetRevision={resetRevision}
```

- [ ] 3 つのフックを置き換える。`useMapEditorLearn` と `useMapEditorTourAndPresentation` の引数は変えない

`hooks/useMapEditorLearn.ts`

```diff
@@ import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } fro
 import type { LearnLabelDisplayContext } from "@/domain/map/mapLearnMode";
+import { resolveDocumentProtection } from "@/domain/map/mapDocumentEditGuards";
 import {
@@ export function useMapEditorLearn({
 }: UseMapEditorLearnOptions): UseMapEditorLearnReturn {
-  const isProtectedMode = storageMode === "protected";
-  const hasMapConflict = conflictState === "conflict";
-  const isMapExternallyDeleted = conflictState === "externallyDeleted";
+  const {
+    isProtectedMode,
+    hasConflict: hasMapConflict,
+    isExternallyDeleted: isMapExternallyDeleted,
+  } = resolveDocumentProtection(storageMode, conflictState);
   const learnMode = useMapLearnMode({
```

`hooks/useMapEditorTourAndPresentation.ts`

```diff
@@
 import { useCallback, useMemo, useRef, type RefObject } from "react";
+import { resolveDocumentProtection } from "@/domain/map/mapDocumentEditGuards";
 import { resolveTourPresentationGuards } from "@/domain/map/mapTourPresentationAvailability";
@@ export function useMapEditorTourAndPresentation({
 }: UseMapEditorTourAndPresentationOptions): UseMapEditorTourAndPresentationReturn {
-  const { tourEditDisabled, presentationStartBlocked } = resolveTourPresentationGuards({
-    isProtectedMode: storageMode === "protected",
-    hasConflict: conflictState === "conflict",
-    isExternallyDeleted: conflictState === "externallyDeleted",
-  });
+  const { tourEditDisabled, presentationStartBlocked } = resolveTourPresentationGuards(
+    resolveDocumentProtection(storageMode, conflictState),
+  );
   const presentationPlayback = usePresentationPlayback({
```

`hooks/useMapEditorCommandPalette.ts`

```diff
@@ import type { Node } from "@/types/node";
 import type { OperationNotice } from "@/types/operationNotice";
-import type { ConflictState } from "@/domain/mapLibrary/mapConflict";
 import type { MapStageViewportHandle } from "@/types/viewport";
@@ type Options = {
     isProtectedMode: boolean;
-    conflictState: ConflictState;
+    hasConflict: boolean;
+    isExternallyDeleted: boolean;
     collabBulkBlocked: string | null;
@@ export function useMapEditorCommandPalette({
     selectedNodeId, hasSelectedNode, hasNodes, nodeOpsBlockedByCanvasSelection,
-    isProtectedMode, conflictState, collabBulkBlocked,
+    isProtectedMode, hasConflict, isExternallyDeleted, collabBulkBlocked,
     effectiveCanUndo, effectiveCanRedo, effectiveUndo, effectiveRedo,
@@ export function useMapEditorCommandPalette({
         isProtectedMode,
-        hasConflict: conflictState === "conflict",
-        isExternallyDeleted: conflictState === "externallyDeleted",
+        hasConflict,
+        isExternallyDeleted,
         canUndo: effectiveCanUndo,
@@ export function useMapEditorCommandPalette({
     [
-      viewMode, selectedNodeId, focusing, isProtectedMode, conflictState,
+      viewMode, selectedNodeId, focusing, isProtectedMode, hasConflict, isExternallyDeleted,
       learningActive, playingPresentation, listening, learnStartBlockedReason, learnResetBlockedReason,
```

`hooks/__tests__/useMapEditorCommandPalette.test.tsx`

```diff
@@ function createOptions(query: string, effectiveCanUndo = true) {
       nodeOpsBlockedByCanvasSelection: false, isProtectedMode: false,
-      conflictState: "none", collabBulkBlocked: null,
+      hasConflict: false, isExternallyDeleted: false, collabBulkBlocked: null,
       effectiveCanUndo, effectiveCanRedo: false, effectiveUndo: jest.fn(), effectiveRedo: jest.fn(),
```

- [ ] 壊す確認: `resolveDocumentProtection` の `"conflict"` と `"externallyDeleted"` を入れ替える → 「%s・%s のときの 3 つの理由」の、競合と外部削除の行。`externalUpdate` も競合にする → 同じテストの `externalUpdate` の行
- [ ] レビューで確かめる: 使う側で 3 つの値を取り違えていないこと。依存配列に `documentProtection` を入れず、真偽値を入れていること。`rg "storageMode === \"protected\"|conflictState ===" src/components/map/MapEditor.tsx` が 0 件であること。設計の「含めないもの」（`MapConflictNotice.tsx`・`mapSaveStatus.ts`・`useMapConflictController.ts`・自動保存・マップ一覧・横断検索・逆リンク）に触っていないこと
- [ ] `domain/mapLibrary/mapConflict.ts` の `import` をたどり、`mapDocumentEditGuards.ts` に届かないことを検索で確かめる
- [ ] 終わりの検証

## Task 4: 書き出しの配線を 1 つのフックにする（項目 3）

**Files:**
- 新規 `hooks/useMapEditorExport.ts`・`hooks/__tests__/useMapEditorExport.test.tsx`
- 変更 `components/map/MapEditor.tsx`・`components/map/MapEditorDockSlots.tsx`
- 変えずに通すもの: `hooks/__tests__/` の `useMapImageExport.test.tsx`・`useMapPrintExport.test.tsx`・`useMapJsonExport.test.tsx`・`useExchangeExport.test.tsx`・`useOutlineExport.test.tsx`、画面全体のテスト。特に `MapEditor.export`・`MapEditorExchange`・`MapEditorOutline`・`MapEditorDock`・`MapEditorCollab` の各テスト

**Interfaces:** Produces

```ts
export function useMapEditorExport(input: UseMapEditorExportInput): {
  exportScope; setExportScope; selectionScopeAvailable; handleExportJson; exportFormatControls;
  imageExport; exportNodes; printSettingsOpen; setPrintSettingsOpen; print;
  outlineExport; exchangeExport; scopedJsonNotice;
}; // それぞれの型は下のコードのとおり

// MapEditorDockSlots.tsx の ExportInput の mapExport
Omit<ReturnType<typeof useMapEditorExport>, "exportFormatControls" | "scopedJsonNotice">
```

入力の型は設計のとおり（`MapEditor` が今その値に使っている型と同じ）。

- [ ] 直接のテストを書き、RED を確かめる

`hooks/__tests__/useMapEditorExport.test.tsx`

```tsx
import { act, renderHook } from "@testing-library/react";
import { encodeCsv } from "@/domain/exchange/csvTsvCodec";
import * as codec from "@/domain/persistence/mapDocumentCodec";
import { useMapEditorExport } from "@/hooks/useMapEditorExport";
import { downloadExchangeText } from "@/services/exchange/exchangeTextDownload";
import { downloadOutlineText } from "@/services/outlineExport/outlineTextDownload";
import { downloadMapJson } from "@/services/persistence/mapJsonDownload";
import { createTestNode } from "@/testing/createTestNode";

jest.mock("@/domain/persistence/mapDocumentCodec", () => {
  const actual = jest.requireActual<typeof import("@/domain/persistence/mapDocumentCodec")>(
    "@/domain/persistence/mapDocumentCodec",
  );
  return { ...actual, encodeMapDocumentJson: jest.fn(actual.encodeMapDocumentJson) };
});
jest.mock("@/services/exchange/exchangeTextDownload", () => ({ downloadExchangeText: jest.fn() }));
jest.mock("@/services/outlineExport/outlineTextDownload", () => ({ downloadOutlineText: jest.fn() }));
jest.mock("@/services/persistence/mapJsonDownload", () => ({ downloadMapJson: jest.fn() }));

type Input = Parameters<typeof useMapEditorExport>[0];

const parent = createTestNode({ id: 1, parentId: null, label: "親" });
const child = createTestNode({ id: 2, parentId: 1, label: "子" });

function renderExport(overrides: Partial<Input> = {}) {
  const input: Input = {
    nodes: [parent, child],
    visibleNodeIds: new Set([1, 2]),
    selectionTargetIds: [1],
    relations: undefined,
    groups: undefined,
    branchLayouts: undefined,
    layoutMode: "manual",
    treeDirection: "lr",
    layoutSpacing: undefined,
    layoutStyle: "orthogonal",
    mapName: "旅行",
    exportJsonAll: jest.fn(),
    ...overrides,
  };
  return { input, ...renderHook((props: Input) => useMapEditorExport(props), { initialProps: input }) };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("useMapEditorExport", () => {
  it("選択が無くなると、対象が全件に戻る", () => {
    const { input, result, rerender } = renderExport();
    act(() => result.current.setExportScope("selection"));
    expect(result.current.exportScope).toBe("selection");

    rerender({ ...input, selectionTargetIds: [] });

    expect(result.current.exportScope).toBe("all");
  });

  it("全件のときだけ、文書全体の JSON の書き出しを呼ぶ", () => {
    const { input, result } = renderExport();

    act(() => result.current.handleExportJson());
    expect(input.exportJsonAll).toHaveBeenCalledTimes(1);
    expect(downloadMapJson).not.toHaveBeenCalled();

    act(() => result.current.setExportScope("selection"));
    act(() => result.current.handleExportJson());
    expect(input.exportJsonAll).toHaveBeenCalledTimes(1);
    expect(downloadMapJson).toHaveBeenCalledTimes(1);
  });

  it("選んだ範囲の JSON は、書き出すまで作らない", () => {
    const { result } = renderExport();
    act(() => result.current.setExportScope("selection"));
    expect(codec.encodeMapDocumentJson).not.toHaveBeenCalled();

    act(() => result.current.handleExportJson());

    expect(codec.encodeMapDocumentJson).toHaveBeenCalledTimes(1);
  });

  it("交換形式には祖先まで足したノードを、箇条書きには対象のノードだけを渡す", () => {
    const { result } = renderExport({ visibleNodeIds: new Set([2]) });
    act(() => result.current.setExportScope("visible"));

    act(() => result.current.exchangeExport.exportCsv());
    act(() => result.current.outlineExport.exportPlainText());

    expect(downloadExchangeText).toHaveBeenCalledWith(encodeCsv([parent, child], ","), "旅行", "csv");
    expect(downloadOutlineText).toHaveBeenCalledWith("・子\n", "旅行", "txt");
  });
});
```

- [ ] フックを作る。中の順は、「全件」に戻す effect → 画像 → 印刷 → JSON → 交換形式 → アウトライン。effect の lint の無効化と「書き出しクリックまで全文 JSON を作らない」のコメントも移す

`hooks/useMapEditorExport.ts`

```ts
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  canUseSelectionScope,
  resolveExportFormatControls,
  type ExportFormatControls,
} from "@/domain/exportScope/exportFormatAvailability";
import type { ExportScope } from "@/domain/exportScope/exportScope";
import { normalizeExportForestParents } from "@/domain/exportScope/normalizeExportForestParents";
import { resolveExchangeExportNodes } from "@/domain/exportScope/resolveExchangeExportNodes";
import { resolveExportNodes } from "@/domain/exportScope/resolveExportNodes";
import { selectClosedEntities } from "@/domain/map/nodeMapStateLifecycle";
import { encodeMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
import { mapDocumentOptionsFromState } from "@/domain/persistence/mapDocumentState";
import { useExchangeExport } from "@/hooks/useExchangeExport";
import { useMapImageExport } from "@/hooks/useMapImageExport";
import { useMapJsonExport } from "@/hooks/useMapJsonExport";
import { useMapPrintExport } from "@/hooks/useMapPrintExport";
import { useOutlineExport } from "@/hooks/useOutlineExport";
import type { BranchLayout } from "@/types/branchLayout";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { LayoutStyle } from "@/types/layoutStyle";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { OperationNotice } from "@/types/operationNotice";
import type { TreeDirection } from "@/types/treeDirection";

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
  /** 文書全体の JSON の書き出し（useMapPersistence） */
  exportJsonAll: () => void;
};

type UseMapEditorExportResult = {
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

/** 書き出す対象（全件・表示中・選択）の規則と、形式ごとの書き出しの配線 */
export function useMapEditorExport({
  nodes,
  visibleNodeIds,
  selectionTargetIds,
  relations,
  groups,
  branchLayouts,
  layoutMode,
  treeDirection,
  layoutSpacing,
  layoutStyle,
  mapName,
  exportJsonAll,
}: UseMapEditorExportInput): UseMapEditorExportResult {
  const [exportScope, setExportScope] = useState<ExportScope>("all");
  const [scopedJsonNotice, setScopedJsonNotice] = useState<OperationNotice | null>(null);
  const selectionScopeAvailable = canUseSelectionScope(selectionTargetIds);
  /* eslint-disable react-hooks/set-state-in-effect -- 選択が外れたときの書き出し対象フォールバック */
  useEffect(() => {
    if (exportScope === "selection" && !selectionScopeAvailable) {
      setExportScope("all");
    }
  }, [exportScope, selectionScopeAvailable]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const exportNodes = useMemo(
    () => resolveExportNodes(exportScope, nodes, visibleNodeIds, selectionTargetIds),
    [exportScope, nodes, visibleNodeIds, selectionTargetIds],
  );
  const exportDocumentNodes = useMemo(
    () => (exportScope === "all"
      ? exportNodes
      : normalizeExportForestParents(exportNodes)),
    [exportScope, exportNodes],
  );
  const imageExport = useMapImageExport({
    nodes: exportNodes,
    mapName,
  });
  const exportFormatControls = useMemo(
    () => resolveExportFormatControls(exportScope, exportNodes.length),
    [exportScope, exportNodes.length],
  );
  const print = useMapPrintExport({
    nodes: exportNodes,
    mapName,
    ...exportFormatControls.print,
  });
  const [printSettingsOpen, setPrintSettingsOpen] = useState(false);
  // 書き出しクリックまで全文 JSON を作らない
  const getScopedSnapshot = useCallback(() => {
    const closed = selectClosedEntities(
      { relations, groups, branchLayouts },
      exportDocumentNodes.map((node) => node.id),
    );
    return encodeMapDocumentJson(exportDocumentNodes, layoutMode, {
      ...mapDocumentOptionsFromState({ treeDirection, layoutSpacing, layoutStyle }),
      relations: closed.relations,
      groups: closed.groups,
      branchLayouts: closed.branchLayouts,
    });
  }, [
    exportDocumentNodes,
    layoutMode,
    treeDirection,
    layoutSpacing,
    layoutStyle,
    branchLayouts,
    relations,
    groups,
  ]);
  const exportScopedJson = useMapJsonExport({
    getSnapshot: getScopedSnapshot,
    mapName,
    publishNotice: setScopedJsonNotice,
  });
  const handleExportJson = useCallback(() => {
    if (exportScope === "all") {
      exportJsonAll();
      return;
    }
    exportScopedJson();
  }, [exportScope, exportJsonAll, exportScopedJson]);
  // 交換形式は祖先まで足した集合を渡す。親を外す exportDocumentNodes とは閉じ方が違う
  const exchangeClosedNodes = useMemo(
    () => resolveExchangeExportNodes(exportScope, nodes, visibleNodeIds, selectionTargetIds),
    [exportScope, nodes, visibleNodeIds, selectionTargetIds],
  );
  const exchangeExport = useExchangeExport({
    closedNodes: exchangeClosedNodes,
    mapName,
  });
  const outlineExport = useOutlineExport({ nodes: exportDocumentNodes, mapName });

  return {
    exportScope,
    setExportScope,
    selectionScopeAvailable,
    handleExportJson,
    exportFormatControls,
    imageExport,
    exportNodes,
    printSettingsOpen,
    setPrintSettingsOpen,
    print,
    outlineExport,
    exchangeExport,
    scopedJsonNotice,
  };
}
```

- [ ] `MapEditor` を置き換える。フックは、今 `selectionScopeAvailable` を計算している位置で呼ぶ。`selectionTargetIds`・`effectiveExportFormatControls`・`operationNotices`・`MapPrintControls` の静的な `import` は残す

`components/map/MapEditor.tsx`

```diff
@@ import type { MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
 import type { MapLibraryMetaV1 } from "@/domain/mapLibrary/mapLibraryMeta";
-import {
-  canUseSelectionScope,
-  resolveExportFormatControls,
-} from "@/domain/exportScope/exportFormatAvailability";
-import type { ExportScope } from "@/domain/exportScope/exportScope";
-import { normalizeExportForestParents } from "@/domain/exportScope/normalizeExportForestParents";
-import { resolveExchangeExportNodes } from "@/domain/exportScope/resolveExchangeExportNodes";
-import { resolveExportNodes } from "@/domain/exportScope/resolveExportNodes";
 import { resolveSelectionTargetIds } from "@/domain/exportScope/resolveSelectionTargetIds";
@@ import { summarizeSelectionImportance } from "@/domain/nodes/selectionImportance
 import { buildOutlineRows, EMPTY_OUTLINE_ROWS } from "@/domain/outline/outlineRows";
-import { selectClosedEntities } from "@/domain/map/nodeMapStateLifecycle";
-import { encodeMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
-import { mapDocumentOptionsFromState } from "@/domain/persistence/mapDocumentState";
 import { useCrossMapCorpus } from "@/hooks/useCrossMapCorpus";
@@ import { useUiPrefs } from "@/hooks/useUiPrefs";
 import { useMapHistoryShortcuts } from "@/components/map/useMapHistoryShortcuts";
-import { useMapImageExport } from "@/hooks/useMapImageExport";
-import { useMapPrintExport } from "@/hooks/useMapPrintExport";
-import { useMapJsonExport } from "@/hooks/useMapJsonExport";
-import { useExchangeExport } from "@/hooks/useExchangeExport";
-import { useOutlineExport } from "@/hooks/useOutlineExport";
+import { useMapEditorExport } from "@/hooks/useMapEditorExport";
 import { useMapDepthLimit } from "@/hooks/useMapDepthLimit";
@@ export function MapEditor({
   const [viewMode, setViewMode] = useState<EditorViewMode>("map");
-  const [exportScope, setExportScope] = useState<ExportScope>("all");
-  const [scopedJsonNotice, setScopedJsonNotice] = useState<OperationNotice | null>(null);
   const { maxDepth, setMaxDepth, depthVisibleNodeIds } = useMapDepthLimit(nodes);
@@ export function MapEditor({
   );
-  const selectionScopeAvailable = canUseSelectionScope(selectionTargetIds);
-  /* eslint-disable react-hooks/set-state-in-effect -- 選択が外れたときの書き出し対象フォールバック */
-  useEffect(() => {
-    if (exportScope === "selection" && !selectionScopeAvailable) {
…（この間も消す。最後の 2 行は次のとおり）
-  }, [
-    exportDocumentNodes,
+  const mapExport = useMapEditorExport({
+    nodes,
+    visibleNodeIds: displayState.visibleNodeIds,
+    selectionTargetIds,
+    relations,
+    groups,
+    branchLayouts,
     layoutMode,
@@ export function MapEditor({
     layoutStyle,
-    branchLayouts,
-    relations,
-    groups,
-  ]);
-  const exportScopedJson = useMapJsonExport({
-    getSnapshot: getScopedSnapshot,
     mapName,
-    publishNotice: setScopedJsonNotice,
+    exportJsonAll: persistence.exportJson,
   });
-  const exportJsonAll = persistence.exportJson;
-  const handleExportJson = useCallback(() => {
-    if (exportScope === "all") {
-      exportJsonAll();
-      return;
-    }
-    exportScopedJson();
-  }, [exportScope, exportJsonAll, exportScopedJson]);
   const { generation, generateIllustration, dismissGeneration } = useIllustrationGeneration(nodes, documentRevision);
@@ export function MapEditor({
     commandPaletteOpen: commandPalette.screen !== "closed",
-    printSettingsOpen,
+    printSettingsOpen: mapExport.printSettingsOpen,
     outlineImportOpen: outlineImport.screen !== "closed",
@@ export function MapEditor({
   const effectiveExportFormatControls = useMemo(
-    () => applyCollabOutlineExportBlock(exportFormatControls, collabOutlineExportBlocked),
-    [collabOutlineExportBlocked, exportFormatControls],
+    () => applyCollabOutlineExportBlock(mapExport.exportFormatControls, collabOutlineExportBlocked),
+    [collabOutlineExportBlocked, mapExport.exportFormatControls],
   );
@@ export function MapEditor({
   );
-  const exchangeClosedNodes = useMemo(
-    () => resolveExchangeExportNodes(
-      exportScope,
-      nodes,
-      displayState.visibleNodeIds,
-      selectionTargetIds,
-    ),
-    [exportScope, nodes, displayState.visibleNodeIds, selectionTargetIds],
-  );
-  const exchangeExport = useExchangeExport({
-    closedNodes: exchangeClosedNodes,
-    mapName,
-  });
-  const outlineExport = useOutlineExport({ nodes: exportDocumentNodes, mapName });
   const outlineActions = useOutlineEditorActions({
@@ export function MapEditor({
     persistence.notice,
-    scopedJsonNotice,
-    imageExport.notice,
-    print.notice,
-    outlineExport.notice,
-    exchangeExport.notice,
+    mapExport.scopedJsonNotice,
+    mapExport.imageExport.notice,
+    mapExport.print.notice,
+    mapExport.outlineExport.notice,
+    mapExport.exchangeExport.notice,
     duplication.notice,
@@ export function MapEditor({
       MapPrintControls,
-      editorShortcutsEnabled, persistence, exportScope, setExportScope, selectionScopeAvailable, handleExportJson,
-      exportButtonRef, effectiveExportFormatControls, collabJsonImportBlocked, imageExport, exportNodes,
-      printSettingsOpen, setPrintSettingsOpen, print, onPrintMouseClick: recordDialogMouseClick, outlineExport, exchangeExport,
+      editorShortcutsEnabled, persistence, mapExport, exportButtonRef, effectiveExportFormatControls,
+      collabJsonImportBlocked, onPrintMouseClick: recordDialogMouseClick,
     },
```

- [ ] ドックを置き換える。`useMapEditorDockNodes` は改名せず、理由のコメントを 1 行足す（設計の「対象外」の L2）

`components/map/MapEditorDockSlots.tsx`

```diff
@@ import type { useBranchMoveDialog } from "@/hooks/useBranchMoveDialog";
 import type { useCommandPalette } from "@/hooks/useCommandPalette";
-import type { useExchangeExport } from "@/hooks/useExchangeExport";
 import type { useExchangeImport } from "@/hooks/useExchangeImport";
@@ import type { useMapEditorCollab } from "@/hooks/useMapEditorCollab";
 import type { useMapEditorCommentsDialog } from "@/hooks/useMapEditorCommentsDialog";
+import type { useMapEditorExport } from "@/hooks/useMapEditorExport";
 import type { useMapEditorLearn } from "@/hooks/useMapEditorLearn";
@@ import type { useMapEditorNotifications } from "@/hooks/useMapEditorNotification
 import type { useMapEditorVoice } from "@/hooks/useMapEditorVoice";
-import type { useMapImageExport } from "@/hooks/useMapImageExport";
 import type { useMapPersistence } from "@/hooks/useMapPersistence";
-import type { useMapPrintExport } from "@/hooks/useMapPrintExport";
 import type { useMapResolutionFilter } from "@/hooks/useMapResolutionFilter";
@@ import type { useNodePins } from "@/hooks/useNodePins";
 import type { useNodeSplitDialog } from "@/hooks/useNodeSplitDialog";
-import type { useOutlineExport } from "@/hooks/useOutlineExport";
 import type { useOutlineImport } from "@/hooks/useOutlineImport";
@@ import type { NodeSearchNavigationResult } from "@/hooks/useNodeSearchNavigation
 import type { HighlightMode } from "@/domain/nodes/highlightSets";
-import type { ExportScope } from "@/domain/exportScope/exportScope";
 import type { ExportFormatControls } from "@/domain/exportScope/exportFormatAvailability";
@@ type ExportInput = {
   persistence: ReturnType<typeof useMapPersistence>;
-  exportScope: ExportScope;
-  setExportScope: (scope: ExportScope) => void;
-  selectionScopeAvailable: boolean;
-  handleExportJson: () => void;
+  /** 形式の可否は、共同編集の制限を重ねた effectiveExportFormatControls だけを使う */
+  mapExport: Omit<ReturnType<typeof useMapEditorExport>, "exportFormatControls" | "scopedJsonNotice">;
   exportButtonRef: RefObject<HTMLButtonElement | null>;
@@ type ExportInput = {
   collabJsonImportBlocked: string | null;
-  imageExport: ReturnType<typeof useMapImageExport>;
-  exportNodes: Node[];
-  printSettingsOpen: boolean;
-  setPrintSettingsOpen: (open: boolean) => void;
-  print: ReturnType<typeof useMapPrintExport>;
   onPrintMouseClick: () => void;
-  outlineExport: ReturnType<typeof useOutlineExport>;
-  exchangeExport: ReturnType<typeof useExchangeExport>;
 };
@@ function buildExportSlots({
   MapPrintControls,
-  editorShortcutsEnabled, persistence, exportScope, setExportScope, selectionScopeAvailable,
-  handleExportJson, exportButtonRef, effectiveExportFormatControls, collabJsonImportBlocked,
-  imageExport, exportNodes, printSettingsOpen, setPrintSettingsOpen, print, onPrintMouseClick,
-  outlineExport, exchangeExport,
+  editorShortcutsEnabled, persistence, mapExport, exportButtonRef, effectiveExportFormatControls,
+  collabJsonImportBlocked, onPrintMouseClick,
 }: ExportInput) {
+  const { imageExport, outlineExport, exchangeExport } = mapExport;
   return {
@@ function buildExportSlots({
       <ExportScopeControl
-        scope={exportScope}
-        onChange={setExportScope}
-        selectionAvailable={selectionScopeAvailable}
+        scope={mapExport.exportScope}
+        onChange={mapExport.setExportScope}
+        selectionAvailable={mapExport.selectionScopeAvailable}
       />
@@ function buildExportSlots({
       <MapPersistenceControls
-        onExport={handleExportJson}
+        onExport={mapExport.handleExportJson}
         onImport={persistence.importJsonFile}
@@ function buildExportSlots({
       <MapPrintControls
-        nodes={exportNodes}
+        nodes={mapExport.exportNodes}
         {...effectiveExportFormatControls.print}
         canOpen={editorShortcutsEnabled && effectiveExportFormatControls.print.enabled}
-        open={printSettingsOpen}
-        onOpen={() => setPrintSettingsOpen(true)}
-        onClose={() => setPrintSettingsOpen(false)}
-        print={print}
+        open={mapExport.printSettingsOpen}
+        onOpen={() => mapExport.setPrintSettingsOpen(true)}
+        onClose={() => mapExport.setPrintSettingsOpen(false)}
+        print={mapExport.print}
         onMouseClick={onPrintMouseClick}
@@ type MapEditorDockInput = {
 
+// フックは使わないが、use を外すと描画中に ref を関数へ渡す扱いになり、react-hooks/refs のエラーになる
 export function useMapEditorDockNodes(input: MapEditorDockInput) {
```

- [ ] 壊す確認
  - effect の中の `setExportScope("all")` を消す → 「選択が無くなると、対象が全件に戻る」
  - `handleExportJson` の `exportScope === "all"` を `!==` にする → 「全件のときだけ、文書全体の JSON の書き出しを呼ぶ」
  - `useMapJsonExport` の前で `getScopedSnapshot()` を呼ぶ → 「選んだ範囲の JSON は、書き出すまで作らない」
  - `useExchangeExport` に `exportDocumentNodes` を渡す、`useOutlineExport` に `exchangeClosedNodes` を渡す、`useOutlineExport` に `exportNodes` を渡す → 「交換形式には祖先まで足したノードを、箇条書きには対象のノードだけを渡す」
- [ ] レビューで確かめる: `operationNotices` の並び（選んだ範囲の JSON → 画像 → 印刷 → アウトライン → 交換形式）と effect の順。`applyCollabOutlineExportBlock` に `collabOutlineExportBlocked` を渡していること（`null` に変えてもテストは落ちない）。`hooks/useMapEditorExport.ts` が `components/` を参照していないこと
- [ ] 終わりの検証

## Task 5: 右パネルの対象ノードと件数の表示（項目 5 の表示）

**Files:**
- 新規 `components/layout/NodeDetailTarget.tsx`・`NodeItemLimitStatus.tsx`
- 変更 `components/layout/NodeTagsSection.tsx`・`NodeLinksSection.tsx`・`NodeSourcesSection.tsx`・`NodeMapLinksSection.tsx`・`NodeNoteSection.tsx`・`IllustrationPanel.tsx`
- テスト `components/layout/__tests__/NodeLinksSection.test.tsx`。変えずに通すもの: 同じ場所の `NodeTagsSection`・`NodeSourcesSection`・`NodeMapLinksSection`・`NodeNoteSection`・`NodeNoteEditor`・`IllustrationPanel`・`NodeDetailPanel` の各テスト、画面全体のテスト

**Interfaces:** Produces

```tsx
export function NodeDetailTarget({ label }: { label: string }): ReactElement;
export function NodeItemLimitStatus(props: { id: string; count: number; max: number }): ReactElement;
```

- [ ] 固定のテストを足し、変更前のコードで通す

`components/layout/__tests__/NodeLinksSection.test.tsx`

```diff
@@ describe("NodeLinksSection", () => {
 
+  it("上限の 1 つ前では案内が空で、上限で案内を出す", () => {
+    const props = { documentRevision: 0, onAddLink: jest.fn(), onRemoveLink: jest.fn() };
+    const { rerender } = render(
+      <NodeLinksSection node={{ id: 1, label: "りんご", links: linksOf(9) }} {...props} />,
+    );
+    const status = screen.getByRole("status");
+    expect(status).toHaveTextContent("");
+    expect(urlInput()).toHaveAccessibleDescription("9 / 10 件");
+
+    rerender(<NodeLinksSection node={{ id: 1, label: "りんご", links: linksOf(10) }} {...props} />);
+
+    expect(screen.getByRole("status")).toBe(status);
+    expect(status).toHaveTextContent("上限（10 件）に達しました");
+  });
+
   it("9 件から 10 件目を追加した直後も、フォーカスは入力欄にある", async () => {
```

- [ ] 2 つの部品を作る。どちらも表示だけなので、各節のテストで確かめる。「ライブリージョンは常に描画し…」のコメントは `NodeItemLimitStatus` へ移す

`components/layout/NodeDetailTarget.tsx`

```tsx
import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";

type NodeDetailTargetProps = {
  // 対象ノードのラベル（正規化する前の値）
  label: string;
};

// 右パネルの各節で、どのノードを編集しているかを示す
export function NodeDetailTarget({ label }: NodeDetailTargetProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
      <p
        className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
        title={label || undefined}
      >
        {getNodeDisplayLabel(label)}
      </p>
    </div>
  );
}
```

`components/layout/NodeItemLimitStatus.tsx`

```tsx
type NodeItemLimitStatusProps = {
  // 件数の要素の id（入力欄の aria-describedby が指す）
  id: string;
  count: number;
  max: number;
};

// 右パネルの各節の、件数と上限の案内
export function NodeItemLimitStatus({ id, count, max }: NodeItemLimitStatusProps) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <p id={id} className="text-xs text-zinc-500 dark:text-zinc-400">
        {`${count} / ${max} 件`}
      </p>
      {/* ライブリージョンは常に描画し、中身だけを替える */}
      <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
        {count >= max ? `上限（${max} 件）に達しました` : ""}
      </p>
    </div>
  );
}
```

- [ ] 使う側を置き換える。各節の `isAtLimit` を消す。`IllustrationPanel` は `getNodeDisplayLabel` をほかでも使うので、`import` を残す

`components/layout/NodeTagsSection.tsx`

```diff
@@ import { useId, useRef, useState, type FormEvent } from "react";
 import { suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";
-import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";
+import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
+import { NodeItemLimitStatus } from "@/components/layout/NodeItemLimitStatus";
 import { NODE_TAGS_MAX_COUNT, formatNodeTagFailure, type AddNodeTagOutcome } from "@/domain/nodes/nodeTag";
@@ export function NodeTagsSection({ node, documentRevision, onAddTag, onRemoveTag
   const tags = node?.tags ?? NO_TAGS;
-  const isAtLimit = tags.length >= NODE_TAGS_MAX_COUNT;
 
@@ export function NodeTagsSection({ node, documentRevision, onAddTag, onRemoveTag
         <>
-          <div className="flex flex-col gap-1">
-            <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
-            <p
-              className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
-              title={node.label || undefined}
-            >
-              {getNodeDisplayLabel(node.label)}
-            </p>
-          </div>
+          <NodeDetailTarget label={node.label} />
           {tags.length === 0 ? (
@@ export function NodeTagsSection({ node, documentRevision, onAddTag, onRemoveTag
           )}
-          <div className="flex flex-wrap items-baseline gap-x-2">
-            <p id={countId} className="text-xs text-zinc-500 dark:text-zinc-400">
-              {`${tags.length} / ${NODE_TAGS_MAX_COUNT} 件`}
-            </p>
-            {/* ライブリージョンは常に描画し、中身だけを替える */}
-            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
-              {isAtLimit ? `上限（${NODE_TAGS_MAX_COUNT} 件）に達しました` : ""}
-            </p>
-          </div>
+          <NodeItemLimitStatus id={countId} count={tags.length} max={NODE_TAGS_MAX_COUNT} />
           <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-1">
```

`components/layout/NodeLinksSection.tsx`

```diff
@@ import { useId, useRef, useState, type FormEvent } from "react";
 import { suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";
-import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";
+import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
+import { NodeItemLimitStatus } from "@/components/layout/NodeItemLimitStatus";
 import {
@@ export function NodeLinksSection({ node, documentRevision, onAddLink, onRemoveLi
   const links = node?.links ?? NO_LINKS;
-  const isAtLimit = links.length >= NODE_LINKS_MAX_COUNT;
 
@@ export function NodeLinksSection({ node, documentRevision, onAddLink, onRemoveLi
         <>
-          <div className="flex flex-col gap-1">
-            <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
-            <p
-              className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
-              title={node.label || undefined}
-            >
-              {getNodeDisplayLabel(node.label)}
-            </p>
-          </div>
+          <NodeDetailTarget label={node.label} />
           {links.length === 0 ? (
@@ export function NodeLinksSection({ node, documentRevision, onAddLink, onRemoveLi
           )}
-          <div className="flex flex-wrap items-baseline gap-x-2">
-            <p id={countId} className="text-xs text-zinc-500 dark:text-zinc-400">
-              {`${links.length} / ${NODE_LINKS_MAX_COUNT} 件`}
-            </p>
-            {/* ライブリージョンは常に描画し、中身だけを替える */}
-            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
-              {isAtLimit ? `上限（${NODE_LINKS_MAX_COUNT} 件）に達しました` : ""}
-            </p>
-          </div>
+          <NodeItemLimitStatus id={countId} count={links.length} max={NODE_LINKS_MAX_COUNT} />
           <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-1">
```

`components/layout/NodeSourcesSection.tsx`

```diff
@@ import { useId, useRef, useState, type FormEvent } from "react";
 import { suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";
-import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";
+import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
+import { NodeItemLimitStatus } from "@/components/layout/NodeItemLimitStatus";
 import { toSafeLinkHref } from "@/domain/nodes/nodeLink";
@@ export function NodeSourcesSection({
   const sources = node?.sources ?? NO_SOURCES;
-  const isAtLimit = sources.length >= NODE_SOURCES_MAX_COUNT;
   const invalidField = errorReason === null ? null : invalidFieldFor(errorReason);
@@ export function NodeSourcesSection({
         <>
-          <div className="flex flex-col gap-1">
-            <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
-            <p
-              className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
-              title={node.label || undefined}
-            >
-              {getNodeDisplayLabel(node.label)}
-            </p>
-          </div>
+          <NodeDetailTarget label={node.label} />
           {sources.length === 0 ? (
@@ export function NodeSourcesSection({
           )}
-          <div className="flex flex-wrap items-baseline gap-x-2">
-            <p id={countId} className="text-xs text-zinc-500 dark:text-zinc-400">
-              {`${sources.length} / ${NODE_SOURCES_MAX_COUNT} 件`}
-            </p>
-            {/* ライブリージョンは常に描画し、中身だけを替える */}
-            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
-              {isAtLimit ? `上限（${NODE_SOURCES_MAX_COUNT} 件）に達しました` : ""}
-            </p>
-          </div>
+          <NodeItemLimitStatus id={countId} count={sources.length} max={NODE_SOURCES_MAX_COUNT} />
           <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-2">
```

`components/layout/NodeMapLinksSection.tsx`

```diff
@@ import { useId, useRef, useState, type FormEvent } from "react";
 import { suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";
+import { NodeItemLimitStatus } from "@/components/layout/NodeItemLimitStatus";
 import { resolveNodeMapLinkDraftTargets } from "@/components/layout/nodeMapLinkDraftTargets";
@@ function NodeMapLinksSectionContent({
   const mapLinks = selectedNode?.mapLinks ?? NO_MAP_LINKS;
-  const isAtLimit = mapLinks.length >= NODE_MAP_LINKS_MAX_COUNT;
 
@@ function NodeMapLinksSectionContent({
           )}
-          <div className="flex flex-wrap items-baseline gap-x-2">
-            <p id={countId} className="text-xs text-zinc-500 dark:text-zinc-400">
-              {`${mapLinks.length} / ${NODE_MAP_LINKS_MAX_COUNT} 件`}
-            </p>
-            {/* ライブリージョンは常に描画し、中身だけを替える */}
-            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
-              {isAtLimit ? `上限（${NODE_MAP_LINKS_MAX_COUNT} 件）に達しました` : ""}
-            </p>
-          </div>
+          <NodeItemLimitStatus
+            id={countId}
+            count={mapLinks.length}
+            max={NODE_MAP_LINKS_MAX_COUNT}
+          />
           <form
```

`components/layout/NodeNoteSection.tsx`

```diff
@@ import { useId, useRef, type KeyboardEvent } from "react";
 import { dynamicChunkLoading } from "@/components/layout/dynamicChunkLoading";
+import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
 import { useNoteFocusRequestToken } from "@/hooks/useNoteFocusRequestToken";
-import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";
 import { NODE_NOTE_MAX_LENGTH, formatNodeNoteLength } from "@/domain/nodes/nodeNote";
@@ export function NodeNoteSection({
       ) : (
-        <div className="flex flex-col gap-1">
-          <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
-          <p
-            className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
-            title={targetLabel || undefined}
-          >
-            {getNodeDisplayLabel(targetLabel)}
-          </p>
-        </div>
+        <NodeDetailTarget label={targetLabel} />
       )}
```

`components/layout/IllustrationPanel.tsx`

```diff
@@ import { IllustrationImage } from "@/components/layout/IllustrationImage";
 import { getIllustrationPanelView } from "@/components/layout/illustrationPanelView";
+import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
 import {
@@ export function IllustrationPanel({
       ) : (
-        <div className="flex flex-col gap-1">
-          <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
-          <p
-            className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
-            title={selectedNode.label || undefined}
-          >
-            {getNodeDisplayLabel(selectedNode.label)}
-          </p>
-        </div>
+        <NodeDetailTarget label={selectedNode.label} />
       )}
```

- [ ] 壊す確認
  - `NodeDetailTarget` の `title` を消す、`getNodeDisplayLabel(label)` を `label` にする → `NodeNoteSection.test.tsx`・`IllustrationPanel.test.tsx` の対象ノードのテスト
  - `NodeItemLimitStatus` の `count >= max` を `count > max` にする、`<p id={id}` の `id` を消す、`role="status"` を上限のときだけ描画する → 「上限の 1 つ前では案内が空で、上限で案内を出す」
  - 使う側ごとに、`NodeDetailTarget` の `label` を空文字にする（5 か所）、`NodeItemLimitStatus` の `count` を 0 にする（4 か所） → それぞれの節のテスト
- [ ] 終わりの検証

## Task 6: タグとリンクの追加フォームの状態（項目 5 のフォーム）

**Files:**
- 新規 `components/layout/useSingleInputAttributeForm.ts`・`components/layout/__tests__/useSingleInputAttributeForm.test.tsx`
- 変更 `components/layout/NodeTagsSection.tsx`・`NodeLinksSection.tsx`
- テスト `components/layout/__tests__/NodeLinksSection.test.tsx`。変えずに通すもの: `components/layout/__tests__/NodeTagsSection.test.tsx`・`NodeDetailPanel.test.tsx`、画面全体のテスト（特に `app/__tests__/pageNodeTags.test.tsx`・`pageNodeLinks.test.tsx`）

**Interfaces:** Produces

```ts
export function useSingleInputAttributeForm<Reason extends string>(input: {
  nodeId: number | null;
  documentRevision: number;
  onAdd: (nodeId: number, input: string) => { ok: true } | { ok: false; reason: Reason | "empty" };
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

- [ ] 固定のテストを足し、変更前のコードで通す

`components/layout/__tests__/NodeLinksSection.test.tsx`

```diff
@@ describe("NodeLinksSection", () => {
   });
+
+  it("削除に成功するとエラーを消し、失敗すると残す", async () => {
+    const user = userEvent.setup();
+    const onRemoveLink = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
+    render(
+      <NodeLinksSection
+        node={{ id: 1, label: "りんご", links: [A] }}
+        documentRevision={0}
+        onAddLink={() => ({ ok: false, reason: "too-many" })}
+        onRemoveLink={onRemoveLink}
+      />,
+    );
+    await user.type(urlInput(), `${B}{Enter}`);
+    const removeButton = screen.getByRole("button", { name: `リンクを削除: ${A}` });
+
+    await user.click(removeButton);
+    expect(screen.getByRole("alert")).toBeInTheDocument();
+    expect(urlInput()).toHaveFocus();
+
+    await user.click(removeButton);
+    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
+    expect(urlInput()).toHaveFocus();
+  });
+
   it("documentRevision が変わると、作り直さずに入力欄の下書きとエラーを消す（フォーカスと要素はそのまま。L-588・L-155）", async () => {
```

- [ ] 直接のテストを書き、RED を確かめる

`components/layout/__tests__/useSingleInputAttributeForm.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSingleInputAttributeForm } from "@/components/layout/useSingleInputAttributeForm";

type Input = Parameters<typeof useSingleInputAttributeForm<"duplicate">>[0];

function Harness(props: Partial<Input>) {
  const { inputRef, input, error, handleInputChange, handleSubmit, handleRemove } =
    useSingleInputAttributeForm<"duplicate">({
      nodeId: 1,
      documentRevision: 0,
      onAdd: () => ({ ok: true }),
      onRemove: () => true,
      formatFailure: (reason) => `失敗: ${reason}`,
      ...props,
    });
  return (
    <form onSubmit={handleSubmit}>
      <input aria-label="値" ref={inputRef} value={input} onChange={handleInputChange} />
      <button type="submit">追加</button>
      <button type="button" onClick={() => handleRemove("古い値")}>削除</button>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

const field = () => screen.getByRole("textbox", { name: "値" });
const addButton = () => screen.getByRole("button", { name: "追加" });
const removeButton = () => screen.getByRole("button", { name: "削除" });
const fail = () => ({ ok: false, reason: "duplicate" }) as const;

describe("useSingleInputAttributeForm", () => {
  it("追加に成功すると下書きを消して入力欄へフォーカスし、失敗すると文言を出して下書きとフォーカスを変えない", async () => {
    const user = userEvent.setup();
    const onAdd = jest.fn()
      .mockReturnValueOnce({ ok: false, reason: "duplicate" })
      .mockReturnValueOnce({ ok: true });
    render(<Harness onAdd={onAdd} />);
    await user.type(field(), "新しい値");

    await user.click(addButton());
    expect(onAdd).toHaveBeenLastCalledWith(1, "新しい値");
    expect(screen.getByRole("alert")).toHaveTextContent("失敗: duplicate");
    expect(field()).toHaveValue("新しい値");
    expect(addButton()).toHaveFocus();

    await user.click(addButton());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
  });

  it.each<[string, Partial<Input>, string]>([
    ["空白だけの入力", {}, "   "],
    ["ノードが無いとき", { nodeId: null }, "新しい値"],
  ])("%sでは、追加を呼ばない", async (_name, props, value) => {
    const user = userEvent.setup();
    const onAdd = jest.fn(() => ({ ok: true as const }));
    render(<Harness {...props} onAdd={onAdd} />);
    await user.type(field(), value);

    await user.click(addButton());

    expect(onAdd).not.toHaveBeenCalled();
    expect(field()).toHaveValue(value);
  });

  it("`empty` の失敗では、文言を出さず下書きを残す", async () => {
    const user = userEvent.setup();
    render(<Harness onAdd={() => ({ ok: false, reason: "empty" })} />);
    await user.type(field(), "新しい値");

    await user.click(addButton());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).toHaveValue("新しい値");
  });

  it("入力を変えると、エラーを消す", async () => {
    const user = userEvent.setup();
    render(<Harness onAdd={fail} />);
    await user.type(field(), "新しい値{Enter}");
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.type(field(), "2");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).toHaveValue("新しい値2");
  });

  it("削除に失敗したら、エラーを残して入力欄へフォーカスする", async () => {
    const user = userEvent.setup();
    const onRemove = jest.fn(() => false);
    render(<Harness onAdd={fail} onRemove={onRemove} />);
    await user.type(field(), "新しい値{Enter}");

    await user.click(removeButton());

    expect(onRemove).toHaveBeenCalledWith(1, "古い値");
    expect(screen.getByRole("alert")).toHaveTextContent("失敗: duplicate");
    expect(field()).toHaveFocus();
  });

  it("ノードが無いときの削除では、何も呼ばずフォーカスも移さない", async () => {
    const user = userEvent.setup();
    const onRemove = jest.fn(() => true);
    render(<Harness nodeId={null} onRemove={onRemove} />);

    await user.click(removeButton());

    expect(onRemove).not.toHaveBeenCalled();
    expect(removeButton()).toHaveFocus();
  });

  it("世代が変わると、下書きとエラーを消し、入力欄は同じ要素のまま", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness onAdd={fail} />);
    await user.type(field(), "新しい値{Enter}");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const before = field();

    rerender(<Harness onAdd={fail} documentRevision={1} />);

    expect(field()).toBe(before);
    expect(field()).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
```

- [ ] フックを作る。描画中に調整する理由（L-588）と、削除の後に入力欄へ移す理由（L-155）のコメントは、ここへ移す

`components/layout/useSingleInputAttributeForm.ts`

```ts
"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type RefObject,
} from "react";

type UseSingleInputAttributeFormInput<Reason extends string> = {
  // 対象のノード。未選択のときは null
  nodeId: number | null;
  // 文書の世代（useNodes の documentRevision）
  documentRevision: number;
  onAdd: (nodeId: number, input: string) => { ok: true } | { ok: false; reason: Reason | "empty" };
  onRemove: (nodeId: number, value: string) => boolean;
  formatFailure: (reason: Reason) => string;
};

type UseSingleInputAttributeFormResult = {
  inputRef: RefObject<HTMLInputElement | null>;
  input: string;
  error: string | null;
  handleInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleRemove: (value: string) => void;
};

// 1 つの入力欄で値を足す節（タグ・リンク）の、下書き・エラーの文言・フォーカスの規則。
// documentRevision（Undo / Redo・JSON 読み込み・マップの切り替えで増える）では部品を作り直さず、描画中に前回の世代と
// 比べて下書きとエラーだけを消す（L-588）。作り直すと、節の中にあったフォーカスが body へ落ち、続けて押した
// Delete などのキーがマップの操作になる（L-155）
export function useSingleInputAttributeForm<Reason extends string>({
  nodeId,
  documentRevision,
  onAdd,
  onRemove,
  formatFailure,
}: UseSingleInputAttributeFormInput<Reason>): UseSingleInputAttributeFormResult {
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [seenRevision, setSeenRevision] = useState(documentRevision);

  // 文書が入れ替わったら、古い下書きとエラーを新しい文書へ残さない（レンダー中に調整し、effect 内の同期 setState を避ける）
  if (documentRevision !== seenRevision) {
    setSeenRevision(documentRevision);
    setInput("");
    setError(null);
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    setInput(event.target.value);
    setError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (nodeId === null || input.trim() === "") return;
    const outcome = onAdd(nodeId, input);
    if (outcome.ok) {
      setInput("");
      setError(null);
      inputRef.current?.focus();
      return;
    }
    if (outcome.reason !== "empty") setError(formatFailure(outcome.reason));
  };

  // 押した削除ボタンは消えるので、フォーカスを常に有効な入力欄へ移す（L-155）
  const handleRemove = (value: string) => {
    if (nodeId === null) return;
    if (onRemove(nodeId, value)) setError(null);
    inputRef.current?.focus();
  };

  return { inputRef, input, error, handleInputChange, handleSubmit, handleRemove };
}
```

- [ ] 2 つの節を置き換える。`noValidate` の理由（L-057・L-161）、`disabled` にしない理由（L-155・L-157）、`key` の理由は、各節に残す

`components/layout/NodeTagsSection.tsx`

```diff
@@
 
-import { useId, useRef, useState, type FormEvent } from "react";
+import { useId } from "react";
 import { suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";
@@ import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
 import { NodeItemLimitStatus } from "@/components/layout/NodeItemLimitStatus";
+import { useSingleInputAttributeForm } from "@/components/layout/useSingleInputAttributeForm";
 import { NODE_TAGS_MAX_COUNT, formatNodeTagFailure, type AddNodeTagOutcome } from "@/domain/nodes/nodeTag";
@@ const buttonClassName = "shrink-0 rounded-md bg-zinc-100 px-2 py-1 text-xs text-
 
-// 右パネルの「タグ」節。一覧（削除）と追加のフォームを持ち、入力欄の下書き・エラーの文言・フォーカスを受け持つ。
+// 右パネルの「タグ」節。一覧（削除）と追加のフォームを持つ。下書き・エラーの文言・フォーカスの規則は useSingleInputAttributeForm。
 // NodeDetailPanel が対象のノードの ID だけを key にして作り直す（別のノードの下書きを引き継がない）。
-// documentRevision（Undo / Redo・JSON 読み込み・マップの切り替えで増える）では作り直さず、描画中に前回の世代と比べて
-// 下書きとエラーだけを消す（L-588）。作り直すと、削除ボタンにあったフォーカスが body へ落ち、続けて押した
-// Delete などのキーがマップの操作になるため（L-155）。入力欄とボタンは disabled にしない（L-155・L-157）
+// 入力欄とボタンは disabled にしない（L-155・L-157）
 export function NodeTagsSection({ node, documentRevision, onAddTag, onRemoveTag }: NodeTagsSectionProps) {
@@ export function NodeTagsSection({ node, documentRevision, onAddTag, onRemoveTag
   const errorId = useId();
-  const inputRef = useRef<HTMLInputElement>(null);
-  const [input, setInput] = useState("");
-  const [error, setError] = useState<string | null>(null);
-  const [seenRevision, setSeenRevision] = useState(documentRevision);
-
-  // 文書が入れ替わったら、古い下書きとエラーを新しい文書へ残さない（レンダー中に調整し、effect 内の同期 setState を避ける）
-  if (documentRevision !== seenRevision) {
-    setSeenRevision(documentRevision);
-    setInput("");
-    setError(null);
-  }
-  const tags = node?.tags ?? NO_TAGS;
-
   // 確定は送信の 1 か所だけ（noValidate でブラウザの検証を止め、独自の文言を出す。L-057・L-161）
-  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
-    event.preventDefault();
-    if (node === null || input.trim() === "") return;
-    const outcome = onAddTag(node.id, input);
…（この間も消す。最後の 2 行は次のとおり）
-    inputRef.current?.focus();
-  };
+  const { inputRef, input, error, handleInputChange, handleSubmit, handleRemove } = useSingleInputAttributeForm({
+    nodeId: node?.id ?? null,
+    documentRevision,
+    onAdd: onAddTag,
+    onRemove: onRemoveTag,
+    formatFailure: formatNodeTagFailure,
+  });
+  const tags = node?.tags ?? NO_TAGS;
 
@@ export function NodeTagsSection({ node, documentRevision, onAddTag, onRemoveTag
                 aria-describedby={error === null ? countId : `${countId} ${errorId}`}
-                onChange={(event) => {
-                  setInput(event.target.value);
-                  setError(null);
-                }}
+                onChange={handleInputChange}
                 onKeyDown={suppressFormInputEnterKey}
```

`components/layout/NodeLinksSection.tsx`

```diff
@@
 
-import { useId, useRef, useState, type FormEvent } from "react";
+import { useId } from "react";
 import { suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";
@@ import { NodeDetailTarget } from "@/components/layout/NodeDetailTarget";
 import { NodeItemLimitStatus } from "@/components/layout/NodeItemLimitStatus";
+import { useSingleInputAttributeForm } from "@/components/layout/useSingleInputAttributeForm";
 import {
@@ const buttonClassName = "shrink-0 rounded-md bg-zinc-100 px-2 py-1 text-xs text-
 
-// 右パネルの「リンク」節。一覧（開く・削除）と追加のフォームを持ち、入力欄の下書き・エラーの文言・フォーカスを受け持つ。
+// 右パネルの「リンク」節。一覧（開く・削除）と追加のフォームを持つ。下書き・エラーの文言・フォーカスの規則は useSingleInputAttributeForm。
 // NodeDetailPanel が対象のノードの ID だけを key にして作り直す（別のノードの下書きを引き継がない）。
-// documentRevision（Undo / Redo・JSON 読み込み・マップの切り替えで増える）では作り直さず、描画中に前回の世代と比べて
-// 下書きとエラーだけを消す（L-588）。作り直すと、リンクや削除ボタンにあったフォーカスが body へ落ち、続けて押した
-// Delete などのキーがマップの操作になるため（L-155）。入力欄とボタンは disabled にしない（L-155・L-157）
+// 入力欄とボタンは disabled にしない（L-155・L-157）
 export function NodeLinksSection({ node, documentRevision, onAddLink, onRemoveLink }: NodeLinksSectionProps) {
@@ export function NodeLinksSection({ node, documentRevision, onAddLink, onRemoveLi
   const errorId = useId();
-  const inputRef = useRef<HTMLInputElement>(null);
-  const [input, setInput] = useState("");
-  const [error, setError] = useState<string | null>(null);
-  const [seenRevision, setSeenRevision] = useState(documentRevision);
-
-  // 文書が入れ替わったら、古い下書きとエラーを新しい文書へ残さない（レンダー中に調整し、effect 内の同期 setState を避ける）
-  if (documentRevision !== seenRevision) {
-    setSeenRevision(documentRevision);
-    setInput("");
-    setError(null);
-  }
-  const links = node?.links ?? NO_LINKS;
-
   // 確定は送信の 1 か所だけ（type="url" のブラウザの検証は noValidate で止め、独自の文言を出す。L-057・L-161）
-  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
-    event.preventDefault();
-    if (node === null || input.trim() === "") return;
-    const outcome = onAddLink(node.id, input);
…（この間も消す。最後の 2 行は次のとおり）
-    inputRef.current?.focus();
-  };
+  const { inputRef, input, error, handleInputChange, handleSubmit, handleRemove } = useSingleInputAttributeForm({
+    nodeId: node?.id ?? null,
+    documentRevision,
+    onAdd: onAddLink,
+    onRemove: onRemoveLink,
+    formatFailure: formatNodeLinkFailure,
+  });
+  const links = node?.links ?? NO_LINKS;
 
@@ export function NodeLinksSection({ node, documentRevision, onAddLink, onRemoveLi
                 aria-describedby={error === null ? countId : `${countId} ${errorId}`}
-                onChange={(event) => {
-                  setInput(event.target.value);
-                  setError(null);
-                }}
+                onChange={handleInputChange}
                 onKeyDown={suppressFormInputEnterKey}
```

- [ ] 壊す確認
  - `outcome.reason !== "empty"` の条件を外す → 「`empty` の失敗では、文言を出さず下書きを残す」
  - 削除のフォーカスを、成功のときだけにする → 「削除に失敗したら、エラーを残して入力欄へフォーカスする」
  - 世代の比較を `if (false)` にする（`true` にすると描画が終わらない） → 「世代が変わると、下書きとエラーを消し、入力欄は同じ要素のまま」
  - `handleInputChange` の `setError(null)` を消す → 「入力を変えると、エラーを消す」
  - 送信の `nodeId === null` と `input.trim() === ""` を 1 つずつ外す → 「ノードが無いときでは、追加を呼ばない」「空白だけの入力では、追加を呼ばない」
  - 追加の成功の後の `focus()` を消す → 「追加に成功すると下書きを消して入力欄へフォーカスし、…」
  - 削除の `nodeId === null` の判定を外す → 「ノードが無いときの削除では、何も呼ばずフォーカスも移さない」
  - 2 つの節の `formatFailure` を 1 つずつ、理由をそのまま返す関数にする → それぞれの節の、失敗の文言の今あるテスト
  - `NodeLinksSection` の `documentRevision` に `0` を渡す → `NodeLinksSection.test.tsx` の「documentRevision が変わると、…」
- [ ] レビューで確かめる: 出典（`NodeSourcesSection`）とマップへのリンク（`NodeMapLinksSection`）に、このフックを使っていないこと
- [ ] 終わりの検証

## Task 7: ドックの開閉パネル（項目 6）

**Files:**
- 新規 `components/layout/useDisclosurePanel.ts`・`components/layout/__tests__/useDisclosurePanel.test.ts`
- 変更 `components/layout/LabelTextStyleControl.tsx`・`LayoutSpacingControl.tsx`・`LockControls.tsx`・`SelectionAlignMenu.tsx`・`SnapGridControl.tsx`
- テスト 同じ場所の `LabelTextStyleControl`・`LayoutSpacingControl`・`LockControls`・`SelectionAlignMenu` の各テスト。変えずに通すもの: `SnapGridControl.test.tsx`、画面全体のテスト

**Interfaces:** Produces

```ts
export function useDisclosurePanel(input: { available: boolean; blocked?: boolean }): {
  open: boolean; panelId: string; toggle: () => void; close: () => void;
};
```

- [ ] 固定のテストを足し、変更前のコードで通す。`LabelTextStyleControl` の 1 件は設計の表に無いが、これが無いと `available` の渡し間違いを見つけられない

`components/layout/__tests__/LayoutSpacingControl.test.tsx`

```diff
@@ describe("LayoutSpacingControl", () => {
   });
+
+  it.each([
+    ["選択が無いまま開いた後に無効になると閉じ、有効に戻しても閉じたまま", false],
+    ["選択があるときに開いた後、無効になって有効に戻しても閉じたまま", true],
+  ])("%s", async (_title, selectionActive) => {
+    const user = userEvent.setup();
+    const props = {
+      layoutMode: "auto",
+      layoutSpacing: DEFAULT_LAYOUT_SPACING,
+      selectionActive,
+      onChange: jest.fn(),
+    } as const;
+    const { rerender } = render(<LayoutSpacingControl {...props} disabled={false} />);
+    await user.click(screen.getByRole("button", { name: "配置間隔" }));
+    expect(screen.getByRole("menu")).toBeInTheDocument();
+
+    rerender(<LayoutSpacingControl {...props} disabled />);
+    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
+
+    rerender(<LayoutSpacingControl {...props} disabled={false} />);
+    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
+    expect(screen.getByRole("button", { name: "配置間隔" })).toHaveAttribute("aria-expanded", "false");
+  });
 });
```

`components/layout/__tests__/LockControls.test.tsx`

```diff
@@ describe("LockControls", () => {
   });
+
+  it("枝のロックとロックの解除の後も、メニューを閉じる", async () => {
+    const user = userEvent.setup();
+    render(
+      <LockControls
+        selectionActive
+        nodeLocked={false}
+        onToggleLock={jest.fn()}
+        onLockSubtree={jest.fn()}
+        onUnlockSubtree={jest.fn()}
+      />,
+    );
+
+    for (const name of ["枝をロック", "枝のロックを解除"]) {
+      await user.click(screen.getByRole("button", { name: "編集ロック" }));
+      await user.click(screen.getByRole("menuitem", { name }));
+      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
+    }
+  });
 });
```

`components/layout/__tests__/SelectionAlignMenu.test.tsx`

```diff
@@ describe("SelectionAlignMenu", () => {
   });
+
+  it.each(["左揃え", "水平", "垂直"])("%s の後に、メニューを閉じる", async (name) => {
+    const user = userEvent.setup();
+    render(
+      <SelectionAlignMenu
+        layoutMode="manual"
+        selectionActive
+        disabled={false}
+        onAlign={jest.fn()}
+        onDistribute={jest.fn()}
+      />,
+    );
+    await user.click(screen.getByRole("button", { name: "整列・等間隔" }));
+
+    await user.click(screen.getByRole("menuitem", { name }));
+
+    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
+  });
 });
```

`components/layout/__tests__/LabelTextStyleControl.test.tsx`

```diff
@@ describe("LabelTextStyleControl", () => {
   });
+
+  it("表示が消えて戻っても、パネルは閉じたまま", async () => {
+    const user = userEvent.setup();
+    const { rerender } = render(<LabelTextStyleControl {...defaultProps} />);
+    await user.click(screen.getByRole("button", { name: "文字" }));
+    expect(screen.getByRole("group", { name: "文字" })).toBeInTheDocument();
+
+    rerender(<LabelTextStyleControl {...defaultProps} visible={false} />);
+    rerender(<LabelTextStyleControl {...defaultProps} />);
+
+    expect(screen.queryByRole("group", { name: "文字" })).not.toBeInTheDocument();
+  });
 });
```

- [ ] 直接のテストを書き、RED を確かめる

`components/layout/__tests__/useDisclosurePanel.test.ts`

```ts
import { act, renderHook } from "@testing-library/react";
import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";

describe("useDisclosurePanel", () => {
  it("toggle で開閉し、close で閉じ、再描画しても関数の参照とパネルの ID を変えない", () => {
    const { result, rerender } = renderHook(() => useDisclosurePanel({ available: true }));
    const first = result.current;
    expect(first.open).toBe(false);

    act(() => first.toggle());
    expect(result.current.open).toBe(true);
    act(() => first.toggle());
    expect(result.current.open).toBe(false);
    act(() => first.toggle());
    act(() => first.close());
    expect(result.current.open).toBe(false);

    rerender();
    expect(result.current.toggle).toBe(first.toggle);
    expect(result.current.close).toBe(first.close);
    expect(result.current.panelId).toBe(first.panelId);
  });

  it("使えないままでも toggle で開き、使えない理由が増えたときに閉じる", () => {
    const { result, rerender } = renderHook(
      (props: { available: boolean; blocked: boolean }) => useDisclosurePanel(props),
      { initialProps: { available: false, blocked: false } },
    );
    act(() => result.current.toggle());
    expect(result.current.open).toBe(true);

    rerender({ available: false, blocked: true });
    expect(result.current.open).toBe(false);
  });
});
```

- [ ] フックを作る。L-214 の理由と lint の無効化の理由は、ここに 1 つだけ置く

`components/layout/useDisclosurePanel.ts`

```ts
"use client";

import { useCallback, useEffect, useId, useState } from "react";

type UseDisclosurePanelInput = {
  // パネルの対象（選択など）があるか
  available: boolean;
  // 対象とは別の理由で使えないか。available と 1 つの値にまとめると、対象が無いまま開いた後に使えなくなっても
  // 値が変わらず、使えるように戻ったときにパネルが勝手に開く
  blocked?: boolean;
};

type UseDisclosurePanelResult = {
  open: boolean;
  panelId: string;
  toggle: () => void;
  close: () => void;
};

// ドックのボタンで開閉するパネルの状態
export function useDisclosurePanel({
  available,
  blocked = false,
}: UseDisclosurePanelInput): UseDisclosurePanelResult {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  // L-214: 選択消失や無効化で開状態を閉じる
  /* eslint-disable react-hooks/set-state-in-effect -- available・blocked の外部同期 */
  useEffect(() => {
    if (!available || blocked) setOpen(false);
  }, [available, blocked]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const toggle = useCallback(() => setOpen((current) => !current), []);
  const close = useCallback(() => setOpen(false), []);

  return { open, panelId, toggle, close };
}
```

- [ ] 5 つの部品を置き換える。「`LockControls` と同型」「Phase 24 オーバーレイ同期と同型」のコメントは、effect と一緒に消す。`return null` はフックの後に置いたままにする

`components/layout/LabelTextStyleControl.tsx`

```diff
@@
 
-import { useEffect, useId, useState } from "react";
+import { useId } from "react";
+import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";
 import { LABEL_FONT_SIZES, type LabelFontSize } from "@/types/labelFontSize";
@@ export function LabelTextStyleControl({
 }: LabelTextStyleControlProps) {
-  const [panelOpen, setPanelOpen] = useState(false);
-  const panelId = useId();
+  const { open: panelOpen, panelId, toggle } = useDisclosurePanel({ available: visible });
   const selectId = useId();
 
-  // L-214: visible 消失で開状態を閉じる（LockControls と同型）
-  /* eslint-disable react-hooks/set-state-in-effect -- visible の外部同期 */
-  useEffect(() => {
-    if (!visible) setPanelOpen(false);
-  }, [visible]);
-  /* eslint-enable react-hooks/set-state-in-effect */
-
   if (!visible) return null;
@@ export function LabelTextStyleControl({
         disabled={disabled}
-        onClick={() => setPanelOpen((open) => !open)}
+        onClick={toggle}
       >
```

`components/layout/LayoutSpacingControl.tsx`

```diff
@@
 
-import { useEffect, useId, useState } from "react";
 import {
@@ import {
 } from "@/components/layout/layoutSpacingClamp";
+import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";
 import { resolveLayoutSpacing } from "@/domain/nodes/nodeMapLayoutContext";
@@ export function LayoutSpacingControl({
 }: LayoutSpacingControlProps) {
-  const [menuOpen, setMenuOpen] = useState(false);
-  const menuId = useId();
   const resolved = resolveLayoutSpacing({ layoutSpacing });
   const disabled = disabledProp ?? layoutMode === "manual";
+  const { open: menuOpen, panelId: menuId, toggle } = useDisclosurePanel({
+    available: selectionActive,
+    blocked: disabled,
+  });
   const showManualTooltip = disabled && layoutMode === "manual";
 
-  // L-214: 選択消失で開状態を閉じる（Phase 24 オーバーレイ同期と同型）
-  /* eslint-disable react-hooks/set-state-in-effect -- selectionActive の外部同期 */
-  useEffect(() => {
-    if (!selectionActive || disabled) setMenuOpen(false);
-  }, [selectionActive, disabled]);
-  /* eslint-enable react-hooks/set-state-in-effect */
-
   function commitField(field: keyof LayoutSpacing, raw: string) {
@@ export function LayoutSpacingControl({
           if (disabled) return;
-          setMenuOpen((open) => !open);
+          toggle();
         }}
```

`components/layout/LockControls.tsx`

```diff
@@
 
-import { useEffect, useId, useState } from "react";
+import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";
 
@@ export function LockControls({
 }: LockControlsProps) {
-  const [menuOpen, setMenuOpen] = useState(false);
-  const menuId = useId();
-
-  // L-214: 選択消失で開状態を閉じる（Phase 24 オーバーレイ同期と同型）
-  /* eslint-disable react-hooks/set-state-in-effect -- selectionActive の外部同期 */
-  useEffect(() => {
-    if (!selectionActive) setMenuOpen(false);
-  }, [selectionActive]);
-  /* eslint-enable react-hooks/set-state-in-effect */
+  const { open: menuOpen, panelId: menuId, toggle, close } = useDisclosurePanel({ available: selectionActive });
 
@@ export function LockControls({
         disabled={!selectionActive || disabled}
-        onClick={() => setMenuOpen((open) => !open)}
+        onClick={toggle}
       >
@@ export function LockControls({
               onToggleLock();
-              setMenuOpen(false);
+              close();
             }}
@@ export function LockControls({
               onLockSubtree();
-              setMenuOpen(false);
+              close();
             }}
@@ export function LockControls({
               onUnlockSubtree();
-              setMenuOpen(false);
+              close();
             }}
```

`components/layout/SelectionAlignMenu.tsx`

```diff
@@
 
-import { useEffect, useId, useState } from "react";
+import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";
 import type { SelectionAlignOp } from "@/domain/nodes/selectionAlign";
@@ export function SelectionAlignMenu({
 }: SelectionAlignMenuProps) {
-  const [menuOpen, setMenuOpen] = useState(false);
-  const menuId = useId();
+  const { open: menuOpen, panelId: menuId, toggle, close } = useDisclosurePanel({ available: selectionActive });
   const showManualTooltip = layoutMode !== "manual";
@@ export function SelectionAlignMenu({
 
-  // L-214: 選択消失で開状態を閉じる（Phase 24 オーバーレイ同期と同型）
-  /* eslint-disable react-hooks/set-state-in-effect -- selectionActive の外部同期 */
-  useEffect(() => {
-    if (!selectionActive) setMenuOpen(false);
-  }, [selectionActive]);
-  /* eslint-enable react-hooks/set-state-in-effect */
-
   const tooltip = showManualTooltip
@@ export function SelectionAlignMenu({
         disabled={layoutMode !== "manual" || disabled}
-        onClick={() => setMenuOpen((open) => !open)}
+        onClick={toggle}
       >
@@ export function SelectionAlignMenu({
                 onAlign(op);
-                setMenuOpen(false);
+                close();
               }}
@@ export function SelectionAlignMenu({
               onDistribute("x");
-              setMenuOpen(false);
+              close();
             }}
@@ export function SelectionAlignMenu({
               onDistribute("y");
-              setMenuOpen(false);
+              close();
             }}
```

`components/layout/SnapGridControl.tsx`

```diff
@@
 
-import { useEffect, useId, useState } from "react";
+import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";
 import { clampGridStep } from "@/domain/nodes/snapGrid";
@@ export function SnapGridControl({
 }: SnapGridControlProps) {
-  const [menuOpen, setMenuOpen] = useState(false);
-  const menuId = useId();
-
-  // L-214: 選択消失で開状態を閉じる（Phase 24 オーバーレイ同期と同型）
-  /* eslint-disable react-hooks/set-state-in-effect -- selectionActive の外部同期 */
-  useEffect(() => {
-    if (!selectionActive) setMenuOpen(false);
-  }, [selectionActive]);
-  /* eslint-enable react-hooks/set-state-in-effect */
+  const { open: menuOpen, panelId: menuId, toggle } = useDisclosurePanel({ available: selectionActive });
 
@@ export function SnapGridControl({
         disabled={disabled}
-        onClick={() => setMenuOpen((open) => !open)}
+        onClick={toggle}
         title={MANUAL_MODE_TOOLTIP}
```

- [ ] 壊す確認
  - `LayoutSpacingControl` で `available: selectionActive && !disabled` にまとめる → 「選択が無いまま開いた後に無効になると閉じ、有効に戻しても閉じたまま」
  - `blocked` を渡さない → 上のテストと「選択があるときに開いた後、無効になって有効に戻しても閉じたまま」
  - 5 つの部品の `available` を 1 つずつ `true` にする → 4 つは「選択が消えると開いていたメニューを閉じる（L-214）」、`LabelTextStyleControl` は「表示が消えて戻っても、パネルは閉じたまま」
  - `close()` を 1 つずつ消す → `LockControls` は「単一選択トグルで onToggleLock を呼ぶ」と「枝のロックとロックの解除の後も、メニューを閉じる」、`SelectionAlignMenu` は「%s の後に、メニューを閉じる」
- [ ] レビューで確かめる: `LayoutSpacingControl` のクリックの中の `disabled` の判定と、描画の `menuOpen && !disabled` が残っていること。操作 → 閉じる、の順。`EditorDock` と `ShareNotificationsControl` に触っていないこと
- [ ] 終わりの検証

## Task 8: 無効の理由を付けたラベル（項目 7）

**Files:**
- 新規 `components/layout/labelWithDisabledReason.ts`・`components/layout/__tests__/labelWithDisabledReason.test.ts`・`ShareControl.test.tsx`・`CommentsControl.test.tsx`・`NodeCommentsSection.test.tsx`（後の 3 つは今は無い）
- 変更 `components/layout/ExchangeExportControls.tsx`・`MapImageExportControls.tsx`・`OutlineExportControls.tsx`・`MapPersistenceControls.tsx`・`MapPrintControls.tsx`・`ExportScopeControl.tsx`・`ShareControl.tsx`・`CommentsControl.tsx`・`NodeCommentsSection.tsx`・`CollabControl.tsx`
- テスト 同じ場所の、書き出しの 6 部品と `CollabControl` の各テスト。変えずに通すもの: `NodeDetailPanel.test.tsx`、画面全体のテスト

**Interfaces:** Produces

```ts
export function labelWithDisabledReason(label: string, reason: string | null | undefined): string;
```

- [ ] 固定のテストを足し、変更前のコードで通す

`components/layout/__tests__/ShareControl.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { ShareControl } from "@/components/layout/ShareControl";

describe("ShareControl", () => {
  it.each([
    ["有効なら、理由を渡しても名前に出さない", false, "共有"],
    ["無効なら、名前（理由）になる", true, "共有（学習中は使えません）"],
  ])("%s", (_title, disabled, name) => {
    render(
      <ShareControl expanded={false} disabled={disabled} disabledReason="学習中は使えません" onOpen={jest.fn()} />,
    );

    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });
});
```

`components/layout/__tests__/CommentsControl.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { CommentsControl } from "@/components/layout/CommentsControl";

describe("CommentsControl", () => {
  it.each([
    ["有効なら、理由を渡しても名前に出さない", false, "コメント"],
    ["無効なら、名前（理由）になる", true, "コメント（学習中は使えません）"],
  ])("%s", (_title, disabled, name) => {
    render(
      <CommentsControl expanded={false} disabled={disabled} disabledReason="学習中は使えません" onOpen={jest.fn()} />,
    );

    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });
});
```

`components/layout/__tests__/NodeCommentsSection.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { NodeCommentsSection } from "@/components/layout/NodeCommentsSection";

describe("NodeCommentsSection", () => {
  it.each([
    ["理由が無ければ有効で、名前だけにする", null, "コメントを開く"],
    ["無効なら、名前（理由）になる", "学習中は使えません", "コメントを開く（学習中は使えません）"],
  ])("%s", (_title, disabledReason, name) => {
    render(
      <NodeCommentsSection
        summary={{ open: 1, resolved: 2 }}
        onOpen={jest.fn()}
        disabledReason={disabledReason}
      />,
    );

    const button = screen.getByRole("button", { name });
    expect(button.hasAttribute("disabled")).toBe(disabledReason !== null);
  });
});
```

`components/layout/__tests__/ExchangeExportControls.test.tsx`

```diff
@@ it("形式別ボタンから対応する書き出しだけを実行する", asyn
   expect(onExportTsv).toHaveBeenCalledTimes(1);
-});
+});
+
+describe("ExchangeExportControlsの名前", () => {
+  const props = {
+    onExportOpml: jest.fn(),
+    onExportCsv: jest.fn(),
+    onExportTsv: jest.fn(),
+    opmlDisabledReason: "OPMLの理由",
+    csvDisabledReason: "CSVの理由",
+    tsvDisabledReason: "TSVの理由",
+  };
+
+  it("有効なら、理由を渡しても名前に出さない", () => {
+    render(<ExchangeExportControls {...props} />);
+
+    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
+      "OPML書き出し",
+      "CSV書き出し",
+      "TSV書き出し",
+    ]);
+  });
+
+  it.each([
+    ["OPML", { opmlEnabled: false }],
+    ["CSV", { csvEnabled: false }],
+    ["TSV", { tsvEnabled: false }],
+  ])("%sが無効なら、名前（理由）になる", (format, disabled) => {
+    render(<ExchangeExportControls {...props} {...disabled} />);
+
+    expect(screen.getByRole("button", { name: `${format}書き出し（${format}の理由）` })).toBeDisabled();
+    expect(screen.getAllByRole("button", { name: /（/ })).toHaveLength(1);
+  });
+});
```

`components/layout/__tests__/MapImageExportControls.test.tsx`

```diff
@@ describe("MapImageExportControls", () => {
 });
+
+describe("MapImageExportControlsの名前", () => {
+  const props = {
+    onExportPng: jest.fn(),
+    onExportSvg: jest.fn(),
+    onExportHtml: jest.fn(),
+    isExportingPng: false,
+    pngDisabledReason: "PNGの理由",
+    svgDisabledReason: "SVGの理由",
+    htmlDisabledReason: "HTMLの理由",
+  };
+
+  it("有効なら、理由を渡しても名前に出さない", () => {
+    render(<MapImageExportControls {...props} />);
+
+    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
+      "PNG書き出し",
+      "SVG書き出し",
+      "HTML書き出し",
+    ]);
+  });
+
+  it.each([
+    ["PNG", { pngEnabled: false }],
+    ["SVG", { svgEnabled: false }],
+    ["HTML", { htmlEnabled: false }],
+  ])("%sが無効なら、名前（理由）になる", (format, disabled) => {
+    render(<MapImageExportControls {...props} {...disabled} />);
+
+    expect(screen.getByRole("button", { name: `${format}書き出し（${format}の理由）` })).toBeDisabled();
+    expect(screen.getAllByRole("button", { name: /（/ })).toHaveLength(1);
+  });
+});
```

`components/layout/__tests__/OutlineExportControls.test.tsx`

```diff
@@ it("形式別ボタンから対応する書き出しだけを実行する", asyn
 });
+
+describe("OutlineExportControlsの名前", () => {
+  const props = {
+    onExportMarkdown: jest.fn(),
+    onExportPlainText: jest.fn(),
+    markdownDisabledReason: "Markdownの理由",
+    plainTextDisabledReason: "箇条書きの理由",
+  };
+
+  it("有効なら、理由を渡しても名前に出さない", () => {
+    render(<OutlineExportControls {...props} />);
+
+    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
+      "Markdown書き出し",
+      "箇条書き書き出し",
+    ]);
+  });
+
+  it.each([
+    ["Markdown", { markdownEnabled: false }],
+    ["箇条書き", { plainTextEnabled: false }],
+  ])("%sが無効なら、名前（理由）になる", (format, disabled) => {
+    render(<OutlineExportControls {...props} {...disabled} />);
+
+    expect(screen.getByRole("button", { name: `${format}書き出し（${format}の理由）` })).toBeDisabled();
+    expect(screen.getAllByRole("button", { name: /（/ })).toHaveLength(1);
+  });
+});
```

`components/layout/__tests__/MapPersistenceControls.test.tsx`

```diff
@@ describe("MapPersistenceControls", () => {
   });
+
+  it("有効なら、理由を渡しても名前に出さない", () => {
+    render(
+      <MapPersistenceControls onExport={jest.fn()} onImport={jest.fn()} jsonExportDisabledReason="JSONの理由" />,
+    );
+
+    expect(screen.getByRole("button", { name: "JSON書き出し" })).toBeEnabled();
+  });
+
+  it("無効なら、名前（理由）になる", () => {
+    render(
+      <MapPersistenceControls
+        onExport={jest.fn()}
+        onImport={jest.fn()}
+        jsonExportEnabled={false}
+        jsonExportDisabledReason="JSONの理由"
+      />,
+    );
+
+    expect(screen.getByRole("button", { name: "JSON書き出し（JSONの理由）" })).toBeDisabled();
+  });
 });
```

`components/layout/__tests__/MapPrintControls.test.tsx`

```diff
@@ function Harness({
   exportNodes = nodes,
+  enabled = true,
+  disabledReason,
 }: {
@@ function Harness({
   exportNodes?: typeof nodes;
+  enabled?: boolean;
+  disabledReason?: string;
 }) {
   const [open, setOpen] = useState(false);
-  const print = useMapPrintExport({ nodes: exportNodes, mapName: "テストのマップ", enabled: true, startPrint });
+  const print = useMapPrintExport({ nodes: exportNodes, mapName: "テストのマップ", enabled, startPrint });
   return (
@@ function Harness({
         nodes={exportNodes}
-        enabled
+        enabled={enabled}
+        disabledReason={disabledReason}
         canOpen={!open}
@@ describe("MapPrintControls", () => {
   });
+
+  it.each([
+    ["有効なら、理由を渡しても aria-label を付けない", true, null],
+    ["無効なら、名前（理由）になる", false, "PDF・印刷設定（印刷の理由）"],
+  ])("%s", (_title, enabled, expected) => {
+    const { start } = createPrintService();
+    render(<Harness startPrint={start} enabled={enabled} disabledReason="印刷の理由" />);
+
+    expect(screen.getByRole("button", { name: /PDF・印刷設定/ }).getAttribute("aria-label")).toBe(expected);
+  });
 });
```

`components/layout/__tests__/ExportScopeControl.test.tsx`

```diff
@@ describe("ExportScopeControl", () => {
   });
+
+  it.each([
+    ["有効なら、理由を名前に出さない", true, "選択"],
+    ["無効なら、名前（理由）になる", false, "選択（ノードを1つ選んでください）"],
+  ])("%s", (_title, selectionAvailable, selectionName) => {
+    render(<ExportScopeControl scope="all" onChange={jest.fn()} selectionAvailable={selectionAvailable} />);
+
+    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
+      "全件",
+      "表示中",
+      selectionName,
+    ]);
+  });
 });
```

`components/layout/__tests__/CollabControl.test.tsx`

```diff
@@ describe("CollabControl", () => {
   });
+
+  it("開始できない理由があれば、開始のボタンの名前に出す", () => {
+    render(<CollabControl {...createProps({ startDisabledReason: "共有していません" })} />);
+
+    expect(screen.getByRole("button", { name: "共同編集を開始（共有していません）" })).toBeInTheDocument();
+  });
 });
```

- [ ] 直接のテストを書き、RED を確かめる

`components/layout/__tests__/labelWithDisabledReason.test.ts`

```ts
import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";

describe("labelWithDisabledReason", () => {
  it.each<[string, string | null | undefined, string]>([
    ["理由あり", "書き出し中です", "共有（書き出し中です）"],
    ["undefined", undefined, "共有"],
    ["null", null, "共有"],
    ["空文字", "", "共有"],
  ])("%s", (_name, reason, expected) => {
    expect(labelWithDisabledReason("共有", reason)).toBe(expected);
  });
});
```

- [ ] 関数を作る

`components/layout/labelWithDisabledReason.ts`

```ts
// 無効のボタンの読み上げを「名前（理由）」にする。理由が無い（undefined・null・空文字）ときは、label をそのまま返す
export function labelWithDisabledReason(label: string, reason: string | null | undefined): string {
  return reason ? `${label}（${reason}）` : label;
}
```

- [ ] 10 の部品を置き換える

`components/layout/ExchangeExportControls.tsx`

```diff
@@
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
+
 type ExchangeExportControlsProps = {
@@ const buttonClassName =
 
-function exportLabel(
-  defaultLabel: string,
-  enabled: boolean,
-  disabledReason: string | undefined,
-): string {
-  return !enabled && disabledReason ? `${defaultLabel}（${disabledReason}）` : defaultLabel;
-}
-
 export function ExchangeExportControls({
@@ export function ExchangeExportControls({
 }: ExchangeExportControlsProps) {
-  const opmlLabel = exportLabel("OPML書き出し", opmlEnabled, opmlDisabledReason);
-  const csvLabel = exportLabel("CSV書き出し", csvEnabled, csvDisabledReason);
-  const tsvLabel = exportLabel("TSV書き出し", tsvEnabled, tsvDisabledReason);
+  const opmlLabel = labelWithDisabledReason("OPML書き出し", opmlEnabled ? undefined : opmlDisabledReason);
+  const csvLabel = labelWithDisabledReason("CSV書き出し", csvEnabled ? undefined : csvDisabledReason);
+  const tsvLabel = labelWithDisabledReason("TSV書き出し", tsvEnabled ? undefined : tsvDisabledReason);
 
```

`components/layout/MapImageExportControls.tsx`

```diff
@@
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
+
 type MapImageExportControlsProps = {
@@ export function MapImageExportControls({
   const pngDisabled = !pngEnabled || isExportingPng;
-  const pngLabel = !pngEnabled && pngDisabledReason
-    ? `PNG書き出し（${pngDisabledReason}）`
-    : "PNG書き出し";
-  const svgLabel = !svgEnabled && svgDisabledReason
-    ? `SVG書き出し（${svgDisabledReason}）`
-    : "SVG書き出し";
-  const htmlLabel = !htmlEnabled && htmlDisabledReason
-    ? `HTML書き出し（${htmlDisabledReason}）`
-    : "HTML書き出し";
+  const pngLabel = labelWithDisabledReason("PNG書き出し", pngEnabled ? undefined : pngDisabledReason);
+  const svgLabel = labelWithDisabledReason("SVG書き出し", svgEnabled ? undefined : svgDisabledReason);
+  const htmlLabel = labelWithDisabledReason("HTML書き出し", htmlEnabled ? undefined : htmlDisabledReason);
 
```

`components/layout/OutlineExportControls.tsx`

```diff
@@
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
+
 type OutlineExportControlsProps = {
@@ export function OutlineExportControls({
 }: OutlineExportControlsProps) {
-  const markdownLabel = !markdownEnabled && markdownDisabledReason
-    ? `Markdown書き出し（${markdownDisabledReason}）`
-    : "Markdown書き出し";
-  const plainTextLabel = !plainTextEnabled && plainTextDisabledReason
-    ? `箇条書き書き出し（${plainTextDisabledReason}）`
-    : "箇条書き書き出し";
+  const markdownLabel = labelWithDisabledReason(
+    "Markdown書き出し",
+    markdownEnabled ? undefined : markdownDisabledReason,
+  );
+  const plainTextLabel = labelWithDisabledReason(
+    "箇条書き書き出し",
+    plainTextEnabled ? undefined : plainTextDisabledReason,
+  );
 
```

`components/layout/MapPersistenceControls.tsx`

```diff
@@
 import { useRef, type ChangeEvent, type Ref } from "react";
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
@@ export function MapPersistenceControls({
 
-  const jsonLabel = !jsonExportEnabled && jsonExportDisabledReason
-    ? `JSON書き出し（${jsonExportDisabledReason}）`
-    : "JSON書き出し";
+  const jsonLabel = labelWithDisabledReason(
+    "JSON書き出し",
+    jsonExportEnabled ? undefined : jsonExportDisabledReason,
+  );
 
```

`components/layout/MapPrintControls.tsx`

```diff
@@ import { DynamicFailedDialog } from "@/components/layout/DynamicFailedDialog";
 import { dynamicChunkLoading } from "@/components/layout/dynamicChunkLoading";
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import type { MapPrintDraft } from "@/components/layout/MapPrintDialog";
@@ export function MapPrintControls({
         disabled={!enabled || !canOpen}
-        aria-label={!enabled && disabledReason ? `PDF・印刷設定（${disabledReason}）` : undefined}
+        aria-label={!enabled && disabledReason ? labelWithDisabledReason("PDF・印刷設定", disabledReason) : undefined}
         title={!enabled ? disabledReason : undefined}
```

`components/layout/ExportScopeControl.tsx`

```diff
@@
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import type { ExportScope } from "@/domain/exportScope/exportScope";
@@ export function ExportScopeControl({
         const available = option !== "selection" || selectionAvailable;
-        const accessibleName = available
-          ? label
-          : `${label}（${SELECTION_UNAVAILABLE_REASON}）`;
+        const unavailableReason = available ? undefined : SELECTION_UNAVAILABLE_REASON;
         return (
@@ export function ExportScopeControl({
             aria-pressed={scope === option}
-            aria-label={accessibleName}
-            title={available ? undefined : SELECTION_UNAVAILABLE_REASON}
+            aria-label={labelWithDisabledReason(label, unavailableReason)}
+            title={unavailableReason}
             disabled={!available}
```

`components/layout/ShareControl.tsx`

```diff
@@
 import type { Ref } from "react";
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
@@ export function ShareControl({
 }: ShareControlProps) {
-  const label = disabled && disabledReason
-    ? `共有（${disabledReason}）`
-    : "共有";
+  const label = labelWithDisabledReason("共有", disabled ? disabledReason : undefined);
 
```

`components/layout/CommentsControl.tsx`

```diff
@@
 import type { ReactNode, Ref } from "react";
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
@@ export function CommentsControl({
 }: CommentsControlProps) {
-  const label = disabled && disabledReason
-    ? `${SHARE_COMMENT_MESSAGES.title}（${disabledReason}）`
-    : SHARE_COMMENT_MESSAGES.title;
+  const label = labelWithDisabledReason(
+    SHARE_COMMENT_MESSAGES.title,
+    disabled ? disabledReason : undefined,
+  );
 
```

`components/layout/NodeCommentsSection.tsx`

```diff
@@
 import { useId } from "react";
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
@@ export function NodeCommentsSection({ summary, onOpen, disabledReason }: NodeCom
   const disabled = disabledReason !== null;
-  const label = disabled
-    ? `${SHARE_COMMENT_MESSAGES.openComments}（${disabledReason}）`
-    : SHARE_COMMENT_MESSAGES.openComments;
+  const label = labelWithDisabledReason(SHARE_COMMENT_MESSAGES.openComments, disabledReason);
 
```

`components/layout/CollabControl.tsx`

```diff
@@ import type { ShareResult } from "@/domain/share/shareResult";
 import type { ShareSession } from "@/domain/share/shareSession";
+import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
 import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
@@ export function CollabControl({
           className={buttonClassName}
-          aria-label={
-            startDisabledReason
-              ? `${COLLAB_MESSAGES.start}（${startDisabledReason}）`
-              : COLLAB_MESSAGES.start
-          }
+          aria-label={labelWithDisabledReason(COLLAB_MESSAGES.start, startDisabledReason)}
           title={startDisabledReason ?? undefined}
```

- [ ] 壊す確認
  - 書き出しの形式ごとに、`〜Enabled ? undefined :` を外して理由をそのまま渡す（OPML・CSV・TSV・PNG・SVG・HTML・Markdown・箇条書き・JSON） → その部品の「有効なら、理由を渡しても名前に出さない」
  - CSV に OPML の理由を渡す → 「CSVが無効なら、名前（理由）になる」
  - `ShareControl`・`CommentsControl` の `disabled ?` の条件を外す → それぞれの「有効なら、理由を渡しても名前に出さない」
  - `NodeCommentsSection` に `null` を渡す → 「無効なら、名前（理由）になる」
  - `MapPrintControls` の `!enabled` を外す、いつも `aria-label` を付ける → 「有効なら、理由を渡しても aria-label を付けない」
  - `ExportScopeControl` の `aria-label` を `label` にする → 「無効なら、名前（理由）になる」
  - `CollabControl` の `aria-label` を開始の文言だけにする → 「開始できない理由があれば、開始のボタンの名前に出す」
- [ ] レビューで確かめる: `title` の付け方が 10 の部品とも変わっていないこと。`CollabControl` は `disabled` を見ずに理由を渡していること
- [ ] 終わりの検証

## Task 9: 設定とドックの設定の、届かないフォーカスの復帰を消す（項目 8）

**Files:**
- 新規 `components/map/__tests__/LazyEditorDialogs.focus.test.tsx`
- 変更 `components/layout/AppSettingsDialog.tsx`・`DockCustomizeDialog.tsx`・`components/map/LazyEditorDialogs.tsx`
- テスト `components/layout/__tests__/AppSettingsDialog.test.tsx`・`DockCustomizeDialog.test.tsx`。変えずに通すもの: `components/map/__tests__/LazyEditorDialogs.test.tsx`、`components/layout/__tests__/EditorDock.test.tsx`・`DialogPreloadControls.test.tsx`、画面全体のテスト（特に `MapEditor.display.test.tsx`）

**Interfaces:** Produces

```tsx
// AppSettingsDialog.tsx・DockCustomizeDialog.tsx の props から open と initialFocusRef が無くなる
// LazyEditorDialogs.tsx の外側の props（MapEditor の渡し方は変わらない）
ComponentProps<typeof LazyAppSettingsDialog> & { open: boolean; initialFocusRef: RefObject<HTMLElement | null> }
ComponentProps<typeof LazyDockCustomizeDialog> & { open: boolean; initialFocusRef: RefObject<HTMLElement | null> }
```

- [ ] 固定のテストを書き、変更前のコードで通す（型のテストも `tsc` で通る）。本体をモックせず、`next/dynamic` は実物を使って読み込みを待つ

`components/map/__tests__/LazyEditorDialogs.focus.test.tsx`

```tsx
import { useRef, useState, type ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { AppSettingsDialog, DockCustomizeDialog } from "@/components/map/LazyEditorDialogs";

jest.mock("next/dynamic", () => jest.requireActual("next/dist/shared/lib/app-dynamic"));

type Opened = "settings" | "dock" | null;

const settingsProps = {
  showMinimap: true,
  onShowMinimapChange: jest.fn(),
  wheelZoomSensitivity: 1,
  onWheelZoomSensitivityChange: jest.fn(),
  dialogMouseClickedAtRef: { current: null },
};
const dockProps = {
  draftVisibleSlotIds: [],
  onDraftChange: jest.fn(),
  onApply: jest.fn(),
  onResetDefault: jest.fn(),
  dialogMouseClickedAtRef: { current: null },
};

// MapEditor と同じく、2 つの外側の部品を常に描画する。戻り先は、どちらも設定のボタンにする
function Harness() {
  const [opened, setOpened] = useState<Opened>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpened("settings")}>設定を開く</button>
      <button type="button" onClick={() => setOpened("dock")}>Dock を開く</button>
      <AppSettingsDialog
        {...settingsProps}
        open={opened === "settings"}
        initialFocusRef={triggerRef}
        onOpenDockCustomize={() => setOpened("dock")}
        onClose={() => setOpened(null)}
      />
      <DockCustomizeDialog
        {...dockProps}
        open={opened === "dock"}
        initialFocusRef={triggerRef}
        onCancel={() => setOpened(null)}
      />
    </>
  );
}

const trigger = () => screen.getByRole("button", { name: "設定を開く" });
const dialogs = [
  ["設定", "設定を開く", "閉じる"],
  ["Dock のカスタマイズ", "Dock を開く", "キャンセル"],
] as const;

describe("LazyEditorDialogs のフォーカス", () => {
  it.each(dialogs)("%s を閉じると、initialFocusRef の要素へフォーカスを戻す", async (name, openLabel, closeLabel) => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: openLabel }));
    await screen.findByRole("dialog", { name });
    expect(trigger()).not.toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: closeLabel }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it("設定からドックの設定へ移るときは戻さず、次に普通に閉じたときは戻す", async () => {
    render(<Harness />);
    const focus = jest.spyOn(trigger(), "focus");
    fireEvent.click(trigger());
    await screen.findByRole("dialog", { name: "設定" });

    fireEvent.click(screen.getByRole("button", { name: "Dock の表示をカスタマイズ…" }));
    await screen.findByRole("dialog", { name: "Dock のカスタマイズ" });
    expect(focus).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(focus).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger());
    await screen.findByRole("dialog", { name: "設定" });
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it.each(dialogs)("%s は、閉じている間は描画しない", async (name, openLabel, closeLabel) => {
    render(<Harness />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: openLabel }));
    await screen.findByRole("dialog", { name });
    fireEvent.click(screen.getByRole("button", { name: closeLabel }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("L-060: open と initialFocusRef は型の上で必須", () => {
    type Settings = ComponentProps<typeof AppSettingsDialog>;
    type Dock = ComponentProps<typeof DockCustomizeDialog>;
    const settings = { ...settingsProps, onOpenDockCustomize: jest.fn(), onClose: jest.fn() };
    const dock = { ...dockProps, onCancel: jest.fn() };
    const initialFocusRef = { current: null };
    // @ts-expect-error L-060: open は必須
    const settingsWithoutOpen: Settings = { ...settings, initialFocusRef };
    // @ts-expect-error L-060: initialFocusRef は必須
    const settingsWithoutFocus: Settings = { ...settings, open: false };
    // @ts-expect-error L-060: open は必須
    const dockWithoutOpen: Dock = { ...dock, initialFocusRef };
    // @ts-expect-error L-060: initialFocusRef は必須
    const dockWithoutFocus: Dock = { ...dock, open: false };
    const complete: [Settings, Dock] = [
      { ...settings, open: false, initialFocusRef },
      { ...dock, open: false, initialFocusRef },
    ];

    expect([settingsWithoutOpen, settingsWithoutFocus, dockWithoutOpen, dockWithoutFocus]).toHaveLength(4);
    expect(complete).toHaveLength(2);
  });
});
```

- [ ] 外側を変える。`useRestoreFocus` の中身、`import()` の形、読み込みの失敗の扱いには触らない。本体にあった 2 つの理由のコメントは、ここへ移す

`components/map/LazyEditorDialogs.tsx`

```diff
@@ function useRestoreFocus(open: boolean, target: RefObject<HTMLElement | null>) {
 
-export function AppSettingsDialog(props: ComponentProps<typeof LazyAppSettingsDialog>) {
-  const skipRestore = useRestoreFocus(props.open, props.initialFocusRef);
-  if (!props.open) return null;
+type RestoreFocusProps = {
+  open: boolean;
+  // 閉じた後にフォーカスを戻す要素
+  initialFocusRef: RefObject<HTMLElement | null>;
+};
+
+export function AppSettingsDialog({
+  open,
+  initialFocusRef,
+  ...dialogProps
+}: ComponentProps<typeof LazyAppSettingsDialog> & RestoreFocusProps) {
+  const skipRestore = useRestoreFocus(open, initialFocusRef);
+  if (!open) return null;
   return (
     <LazyAppSettingsDialog
-      {...props}
+      {...dialogProps}
       onOpenDockCustomize={() => {
+        // 設定→Dock は親が close→open する。トリガーへ戻す二段 focus を避ける
         skipRestore();
-        props.onOpenDockCustomize();
+        dialogProps.onOpenDockCustomize();
       }}
@@ export function AppSettingsDialog(props: ComponentProps<typeof LazyAppSettingsDi
 
-export function DockCustomizeDialog(props: ComponentProps<typeof LazyDockCustomizeDialog>) {
-  useRestoreFocus(props.open, props.initialFocusRef);
-  return props.open ? <LazyDockCustomizeDialog {...props} /> : null;
+export function DockCustomizeDialog({
+  open,
+  initialFocusRef,
+  ...dialogProps
+}: ComponentProps<typeof LazyDockCustomizeDialog> & RestoreFocusProps) {
+  useRestoreFocus(open, initialFocusRef);
+  // 閉じたら unmount して Escape リスナを外す
+  return open ? <LazyDockCustomizeDialog {...dialogProps} /> : null;
 }
```

- [ ] 本体を変える。中のモーダルの部品を、今の名前でそのまま export する。使わなくなった `useRef`・`useLayoutEffect` の `import` は、ほかで使っているときだけ残す。設定の「Dock の表示をカスタマイズ」は、すでに `import` している `guardSingleClick` に置き換える

`components/layout/AppSettingsDialog.tsx`

```diff
@@ import { WheelZoomSensitivityControl } from "@/components/layout/WheelZoomSensit
 export type AppSettingsDialogProps = {
-  open: boolean;
   showMinimap: boolean;
@@ export type AppSettingsDialogProps = {
   dialogMouseClickedAtRef: RefObject<number | null>;
-  initialFocusRef: RefObject<HTMLElement | null>;
 };
 
-type AppSettingsDialogModalProps = Omit<
-  AppSettingsDialogProps,
-  "open" | "initialFocusRef"
-> & {
-  skipRestoreFocusRef: RefObject<boolean>;
-};
-
-function AppSettingsDialogModal({
+export function AppSettingsDialog({
   showMinimap,
@@ function AppSettingsDialogModal({
   dialogMouseClickedAtRef,
-  skipRestoreFocusRef,
-}: AppSettingsDialogModalProps) {
+}: AppSettingsDialogProps) {
   const headingId = useId();
@@ function AppSettingsDialogModal({
             onFocus={preloadDockCustomize}
-            onClick={(event) => {
-              // detail>1 は無視（guardSingleClick と同型）。ref 更新はイベント内のみ（render 時に通さない）
-              if (event.detail > 1) return;
-              // 設定→Dock は親が close→open する。トリガーへ戻す二段 focus を避ける
-              skipRestoreFocusRef.current = true;
-              onOpenDockCustomize();
-            }}
+            onClick={guardSingleClick(onOpenDockCustomize)}
           >
@@ function AppSettingsDialogModal({
 }
-
-export function AppSettingsDialog({
-  open,
-  showMinimap,
…（この間も消す。最後の 2 行は次のとおり）
-  );
-}
```

`components/layout/DockCustomizeDialog.tsx`

```diff
@@ export type DockApplyResult =
 export type DockCustomizeDialogProps = {
-  open: boolean;
   draftVisibleSlotIds: readonly DockSlotId[];
@@ export type DockCustomizeDialogProps = {
   dialogMouseClickedAtRef: RefObject<number | null>;
-  /** 閉じた後にフォーカスを戻す要素（カスタマイズボタン） */
-  initialFocusRef: RefObject<HTMLElement | null>;
 };
@@ const GROUP_LABELS: Record<DockSlotGroup, string> = {
 
-type DockCustomizeDialogModalProps = Omit<
-  DockCustomizeDialogProps,
-  "open" | "initialFocusRef"
->;
-
-function DockCustomizeDialogModal({
+export function DockCustomizeDialog({
   draftVisibleSlotIds,
@@ function DockCustomizeDialogModal({
   dialogMouseClickedAtRef,
-}: DockCustomizeDialogModalProps) {
+}: DockCustomizeDialogProps) {
   const headingId = useId();
@@ function DockCustomizeDialogModal({
 }
-
-export function DockCustomizeDialog({
-  open,
-  draftVisibleSlotIds,
…（この間も消す。最後の 2 行は次のとおり）
-  );
-}
```

- [ ] 本体のテストを直す。「`open=false` では描画しない」「閉じた後フォーカスが `initialFocusRef` へ戻る」「設定→Dock 遷移では戻さない」と `missingFocus` は、上の新しいテストが同じ場面を外側で試すので消す。`DockCustomizeDialog` の「閉じた後は Escape が onCancel を再度呼ばない（フォーカストラップ解除）」は、本体を外した後に Escape を押す形にして残す。「キャンセルで破棄し適用前の visible は不変」のテストは、開いている間だけ本体を描画する形にする。必須の props の一覧（L-060）から `open` と `initialFocusRef` を外す。残すテストの期待値は変えない

`components/layout/__tests__/AppSettingsDialog.test.tsx`

```diff
@@
-import { createRef } from "react";
 import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
@@ import { DEFAULT_WHEEL_ZOOM_SENSITIVITY } from "@/domain/uiPrefs/uiPrefs";
 const REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS = [
-  "open",
   "showMinimap",
@@ const REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS = [
   "dialogMouseClickedAtRef",
-  "initialFocusRef",
 ] as const satisfies ReadonlyArray<keyof AppSettingsDialogProps>;
@@ function createProps(
   return {
-    open: true,
     showMinimap: true,
@@ function createProps(
     dialogMouseClickedAtRef: { current: null },
-    initialFocusRef: createRef<HTMLElement>(),
     ...overrides,
@@ describe("AppSettingsDialog", () => {
     const missingMouse: AppSettingsDialogProps = {
-      open: full.open,
       showMinimap: full.showMinimap,
@@ describe("AppSettingsDialog", () => {
       onClose: full.onClose,
-      initialFocusRef: full.initialFocusRef,
-    };
-    // @ts-expect-error L-060: initialFocusRef は必須
-    const missingFocus: AppSettingsDialogProps = {
-      open: full.open,
-      showMinimap: full.showMinimap,
-      onShowMinimapChange: full.onShowMinimapChange,
-      wheelZoomSensitivity: full.wheelZoomSensitivity,
-      onWheelZoomSensitivityChange: full.onWheelZoomSensitivityChange,
-      onOpenDockCustomize: full.onOpenDockCustomize,
-      onClose: full.onClose,
-      dialogMouseClickedAtRef: full.dialogMouseClickedAtRef,
     };
     void missingMouse;
-    void missingFocus;
     expect(REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS).toContain(
@@ describe("AppSettingsDialog", () => {
     );
-    expect(REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS).toContain("initialFocusRef");
-  });
-
-  it("open=false では描画しない", () => {
-    render(<AppSettingsDialog {...createProps({ open: false })} />);
-    expect(screen.queryByRole("dialog", { name: "設定" })).not.toBeInTheDocument();
   });
@@ describe("AppSettingsDialog", () => {
 
-  it("閉じた後フォーカスが initialFocusRef へ戻る", async () => {
-    const user = userEvent.setup();
-    const triggerRef = createRef<HTMLButtonElement>();
-    const onClose = jest.fn();
…（この間も消す。最後の 2 行は次のとおり）
-  });
-
   it("ダイアログ内のマウスのクリックを dialogMouseClickedAtRef に記録する（L-408）", () => {
```

`components/layout/__tests__/DockCustomizeDialog.test.tsx`

```diff
@@
-import { createRef, useState } from "react";
+import { useState } from "react";
 import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
@@ import { listDockSlotDefs } from "@/domain/dock/dockSlotCatalog";
 const REQUIRED_DOCK_CUSTOMIZE_DIALOG_PROP_KEYS = [
-  "open",
   "draftVisibleSlotIds",
@@ const REQUIRED_DOCK_CUSTOMIZE_DIALOG_PROP_KEYS = [
   "dialogMouseClickedAtRef",
-  "initialFocusRef",
 ] as const satisfies ReadonlyArray<keyof DockCustomizeDialogProps>;
@@ function createProps(
   return {
-    open: true,
     draftVisibleSlotIds: createDefaultDockVisibleSlotIds(),
@@ function createProps(
     dialogMouseClickedAtRef: { current: null },
-    initialFocusRef: createRef<HTMLElement>(),
     ...overrides,
@@ describe("DockCustomizeDialog", () => {
     const missingMouse: DockCustomizeDialogProps = {
-      open: full.open,
       draftVisibleSlotIds: full.draftVisibleSlotIds,
@@ describe("DockCustomizeDialog", () => {
       onResetDefault: full.onResetDefault,
-      initialFocusRef: full.initialFocusRef,
-    };
-    // @ts-expect-error L-060: initialFocusRef は必須
-    const missingFocus: DockCustomizeDialogProps = {
-      open: full.open,
-      draftVisibleSlotIds: full.draftVisibleSlotIds,
-      onDraftChange: full.onDraftChange,
-      onApply: full.onApply,
-      onCancel: full.onCancel,
-      onResetDefault: full.onResetDefault,
-      dialogMouseClickedAtRef: full.dialogMouseClickedAtRef,
     };
     void missingMouse;
-    void missingFocus;
     expect(REQUIRED_DOCK_CUSTOMIZE_DIALOG_PROP_KEYS).toContain(
@@ describe("DockCustomizeDialog", () => {
     );
-    expect(REQUIRED_DOCK_CUSTOMIZE_DIALOG_PROP_KEYS).toContain("initialFocusRef");
-  });
-
-  it("open=false では描画しない", () => {
-    render(<DockCustomizeDialog {...createProps({ open: false })} />);
-    expect(screen.queryByTestId("dock-customize-dialog")).not.toBeInTheDocument();
   });
@@ describe("DockCustomizeDialog", () => {
       draft = ids;
-      return (
+      return open && (
         <DockCustomizeDialog
-          open={open}
           draftVisibleSlotIds={ids}
@@ describe("DockCustomizeDialog", () => {
           dialogMouseClickedAtRef={{ current: null }}
-          initialFocusRef={createRef<HTMLElement>()}
         />
@@ describe("DockCustomizeDialog", () => {
 
-  it("閉じた後フォーカスが initialFocusRef（カスタマイズボタン）へ戻る", async () => {
-    const user = userEvent.setup();
-    const customizeRef = createRef<HTMLButtonElement>();
-    const onCancel = jest.fn();
…（この間も消す。最後の 2 行は次のとおり）
-  });
-
   it("閉じた後は Escape が onCancel を再度呼ばない（フォーカストラップ解除）", async () => {
@@ describe("DockCustomizeDialog", () => {
     const onCancel = jest.fn();
-
-    function Harness({ open }: { open: boolean }) {
-      return (
-        <DockCustomizeDialog
-          {...createProps({
-            open,
-            onCancel,
-          })}
-        />
-      );
-    }
-
-    const { rerender } = render(<Harness open />);
+    const { unmount } = render(<DockCustomizeDialog {...createProps({ onCancel })} />);
     await waitFor(() => {
@@ describe("DockCustomizeDialog", () => {
 
-    rerender(<Harness open={false} />);
+    unmount();
     expect(screen.queryByTestId("dock-customize-dialog")).not.toBeInTheDocument();
```

- [ ] 壊す確認
  - 設定とドックの設定の `useRestoreFocus` の呼び出しを 1 つずつ外す → 「設定 を閉じると、initialFocusRef の要素へフォーカスを戻す」「Dock のカスタマイズ を閉じると、…」
  - `useRestoreFocus` の、飛ばす印を消す行を外す → 「設定からドックの設定へ移るときは戻さず、次に普通に閉じたときは戻す」
  - `skipRestore()` の呼び出しを消す → 同じテスト
  - 2 つの外側の `open` の判定を 1 つずつ外す → 「%s は、閉じている間は描画しない」
- [ ] レビューで確かめる: `open` と `initialFocusRef` を本体へ渡していないこと。モーダルの中の `useDialogFocusTrap`・初期フォーカス・クリックの記録が変わっていないこと。「Dock の表示をカスタマイズ」の 2 打目は、部品の中のクリックを止める処理が先に効くので、`guardSingleClick` を外してもテストは落ちない
- [ ] 終わりの検証

## Task 10: `guardSingleClick` の置き場所と、直書きの置き換え（項目 9 の前半）

**Files:**
- 新規 `components/layout/guardSingleClick.ts`
- 改名 `components/layout/__tests__/mapFolderScreenControls.test.ts` → `guardSingleClick.test.ts`
- 変更 `components/layout/mapFolderScreenControls.ts`・`AppSettingsDialog.tsx`・`DockCustomizeDialog.tsx`・`EditorDock.tsx`・`ForestImportPreviewScreen.tsx`・`MapFolderDeleteConfirmScreen.tsx`・`MapFolderManagerScreen.tsx`・`MapLibraryConfirmActions.tsx`・`MapLibraryDeleteConfirm.tsx`・`MapLibraryListScreen.tsx`・`MapLibraryMetaStatusNotice.tsx`・`MapLibraryTrashScreen.tsx`・`NodeOnlyDeleteControl.tsx`
- テスト `components/layout/__tests__/MapLibraryListScreen.test.tsx`。変えずに通すもの: 同じ場所の `MapLibrary*`・`MapFolder*`・`importPreviewScreens`・`OutlineImport*`・`ExchangeImport*`・`NodeOnlyDeleteControl`・`EditorDock*`・`AppSettingsDialog`・`DockCustomizeDialog` の各テスト、`hooks/__tests__/useMapLibraryDialogState.test.tsx`、画面全体のテスト

**Interfaces:** Produces

```ts
// components/layout/guardSingleClick.ts（型は変えない）
export function guardSingleClick(
  handler: (() => void) | undefined,
): (event: MouseEvent<HTMLButtonElement>) => void;
```

- [ ] 固定のテストを足し、変更前のコードで通す

`components/layout/__tests__/MapLibraryListScreen.test.tsx`

```diff
@@ describe("MapLibraryListScreen", () => {
 
+  it("フォルダー管理のボタンは、2 打目のクリックでは開かない", () => {
+    const props = renderList();
+    const button = screen.getByRole("button", { name: "フォルダー管理" });
+
+    fireEvent.click(button, { detail: 2 });
+    expect(props.onOpenFolders).not.toHaveBeenCalled();
+
+    fireEvent.click(button, { detail: 1 });
+    expect(props.onOpenFolders).toHaveBeenCalledTimes(1);
+  });
+
   it("corrupt 時は初期化ボタン付き alert、unavailable（非保護）時は初期化ボタンなし alert、非ready/保護時は書込UIを disabled にする（L-002, L-057, L-061）", async () => {
```

- [ ] 関数を移し、テストのファイル名と `import` 元だけを変える（期待値と件数は変えない）。使う画面を並べたコメントの 2 行目は、使う所が増えると古くなるので消す

`components/layout/guardSingleClick.ts`

```ts
import type { MouseEvent } from "react";

// ダブルクリックの 2 回目（detail > 1）では実行しない
export function guardSingleClick(handler: (() => void) | undefined) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail > 1) return;
    handler?.();
  };
}
```

`components/layout/mapFolderScreenControls.ts`

```diff
@@
-import type { MouseEvent } from "react";
-
 // フォルダー管理の画面（一覧・名前変更・削除確認）で共有するボタンと入力欄の見た目
@@ export const folderScreenInputClassName =
   "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100";
-
-// ダブルクリックの 2 回目（detail > 1）では実行しない。
-// フォルダー管理のほか、ゴミ箱・マップの削除確認・設定・ドックなどの画面のボタンでも使う
-export function guardSingleClick(handler: (() => void) | undefined) {
-  return (event: MouseEvent<HTMLButtonElement>) => {
-    if (event.detail > 1) return;
-    handler?.();
-  };
-}
```

- [ ] `import` だけを変える 7 ファイル: `DockCustomizeDialog.tsx`・`EditorDock.tsx`・`MapLibraryDeleteConfirm.tsx`・`MapLibraryTrashScreen.tsx`・`AppSettingsDialog.tsx`（Task 9 で置き換え済み）は `import` 元のパスを変える。`MapFolderDeleteConfirmScreen.tsx`・`MapFolderManagerScreen.tsx` は、クラス名と一緒の `import` から `guardSingleClick` を外し、クラス名の `import {` の直前に次の行を足す（直後に置くと、Task 12 の差分の目印と合わなくなる）

```ts
import { guardSingleClick } from "@/components/layout/guardSingleClick";
```

- [ ] 直書きの残り 5 ファイルを置き換える（`AppSettingsDialog` は Task 9 で済んでいる）。`ForestImportPreviewScreen` の L-150 と二重の防御のコメントは、`onClick` の所へ移す

`components/layout/MapLibraryListScreen.tsx`

```diff
@@ import { MapLibraryListRow } from "@/components/layout/MapLibraryListRow";
 import { MapLibraryMetaStatusNotice } from "@/components/layout/MapLibraryMetaStatusNotice";
+import { guardSingleClick } from "@/components/layout/guardSingleClick";
 import { suppressBackupRestoreActionKey } from "@/components/layout/suppressBackupRestoreActionKey";
@@ export function MapLibraryListScreen({
             onKeyDown={suppressBackupRestoreActionKey}
-            onClick={(event) => {
-              if (event.detail > 1) return;
+            onClick={guardSingleClick(() => {
               if (isMetaWriteDisabled) return;
               onOpenFolders();
-            }}
+            })}
           >
@@ export function MapLibraryListScreen({
           onKeyDown={suppressBackupRestoreActionKey}
-          onClick={(event) => {
-            if (event.detail > 1) return;
+          onClick={guardSingleClick(() => {
             if (isProtected) {
@@ export function MapLibraryListScreen({
             onOpenBrokenLinks();
-          }}
+          })}
         >
@@ export function MapLibraryListScreen({
           onKeyDown={suppressBackupRestoreActionKey}
-          onClick={(event) => {
-            if (event.detail > 1) return;
+          onClick={guardSingleClick(() => {
             if (isProtected) {
@@ export function MapLibraryListScreen({
             onOpenTrash();
-          }}
+          })}
         >
```

`components/layout/MapLibraryMetaStatusNotice.tsx`

```diff
@@
 
+import { guardSingleClick } from "@/components/layout/guardSingleClick";
 import { suppressBackupRestoreActionKey } from "@/components/layout/suppressBackupRestoreActionKey";
@@ export function MapLibraryMetaStatusNotice({
             onKeyDown={suppressBackupRestoreActionKey}
-            onClick={(event) => {
-              if (event.detail > 1) return;
-              onReset();
-            }}
+            onClick={guardSingleClick(onReset)}
           >
```

`components/layout/MapLibraryConfirmActions.tsx`

```diff
@@
 
-import { type MouseEvent, type Ref } from "react";
+import type { Ref } from "react";
+import { guardSingleClick } from "@/components/layout/guardSingleClick";
 import { suppressBackupRestoreActionKey } from "@/components/layout/suppressBackupRestoreActionKey";
@@ export function MapLibraryConfirmActions({
 }: Props) {
-  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
-    if (event.detail > 1) return;
-    onConfirm();
-  };
   const confirmClassName = confirmVariant === "danger" ? dangerButtonClassName : buttonClassName;
@@ export function MapLibraryConfirmActions({
       <button ref={cancelButtonRef} type="button" className={buttonClassName} onKeyDown={suppressBackupRestoreActionKey} onClick={onCancel}>キャンセル</button>
-      <button type="button" className={confirmClassName} onKeyDown={suppressBackupRestoreActionKey} onClick={onClick}>{confirmText}</button>
+      <button type="button" className={confirmClassName} onKeyDown={suppressBackupRestoreActionKey} onClick={guardSingleClick(onConfirm)}>{confirmText}</button>
     </div>
```

`components/layout/ForestImportPreviewScreen.tsx`

```diff
@@
-import { useId, type MouseEvent, type Ref } from "react";
+import { useId, type Ref } from "react";
+import { guardSingleClick } from "@/components/layout/guardSingleClick";
 import { OutlinePreviewTree } from "@/components/layout/OutlinePreviewTree";
@@ export function ForestImportPreviewScreen({
 
-  // ダブルクリックの続きの click（detail > 1）では、続けて追加しない（L-150）。
-  // ダイアログのオーバーレイも detail > 1 の click を止めるが、二重の防御として残す
-  const handleSubmitClick = (event: MouseEvent<HTMLButtonElement>) => {
-    if (event.detail > 1) return;
-    onSubmit();
-  };
-
   return (
@@ export function ForestImportPreviewScreen({
           className={buttonClassName}
-          onClick={handleSubmitClick}
-          // 押し続けの Enter・Space で、続けて追加しない（L-408）。ダブルクリックの続きは handleSubmitClick が無視する
+          // ダブルクリックの続きの click（detail > 1）では、続けて追加しない（L-150）。
+          // ダイアログのオーバーレイも detail > 1 の click を止めるが、二重の防御として残す
+          onClick={guardSingleClick(onSubmit)}
+          // 押し続けの Enter・Space で、続けて追加しない（L-408）
           onKeyDown={preventRepeatedActivationClick}
```

`components/layout/NodeOnlyDeleteControl.tsx`

```diff
@@
+import { guardSingleClick } from "@/components/layout/guardSingleClick";
 import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
@@ export function NodeOnlyDeleteControl({ canDelete, onDelete }: NodeOnlyDeleteCon
       disabled={!canDelete}
-      onClick={(event) => { if (event.detail <= 1) onDelete(); }}
+      onClick={guardSingleClick(onDelete)}
       onKeyDown={preventRepeatedActivationClick}
```

- [ ] 壊す確認（`guardSingleClick` を 1 か所ずつ外す）
  - `MapLibraryListScreen` のフォルダー管理 → 「フォルダー管理のボタンは、2 打目のクリックでは開かない」。リンク切れ・ゴミ箱 → 「リンク切れを確認ボタンは通常クリックで…」「ゴミ箱ボタンは保護モードでは拒否し、…」
  - `MapLibraryMetaStatusNotice` → 「corrupt では初期化ボタン付きの alert を出し、1回のクリックだけで初期化する」
  - `MapLibraryConfirmActions` → `MapLibraryTrashScreen.test.tsx` の、完全な削除と空にする確認の 2 件
  - `ForestImportPreviewScreen` → `importPreviewScreens.test.tsx` と `OutlineImportPreviewScreen.test.tsx` の「「マップに追加」はダブルクリックの続きの…」
  - `NodeOnlyDeleteControl` → 「detail 0/1を許し2を無視し、repeat Enter/Spaceだけ既定動作を止める」
- [ ] レビューで確かめる: 2 打目の判定が最初で、保護モードの判定がその後のままであること。`ShareCommentThreadList`・`dialogClickCapture.ts`・「全マップをバックアップ」など、設計の「置き換えないもの」に触っていないこと。`preventRepeatedActivationClick` と統合していないこと
- [ ] 終わりの検証

## Task 11: 押し続けと変換中のキーを止める関数の改名（項目 9 の後半）

**Files:**
- 改名 `components/layout/suppressBackupRestoreActionKey.ts` → `suppressRepeatedOrImeActivationKey.ts`
- 変更 `components/layout/MapFolderDeleteConfirmScreen.tsx`・`MapFolderManagerScreen.tsx`・`MapLibraryConfirmActions.tsx`・`MapLibraryDeleteConfirm.tsx`・`MapLibraryDialog.tsx`・`MapLibraryListScreen.tsx`・`MapLibraryMetaStatusNotice.tsx`・`MapLibraryTrashScreen.tsx`
- 変えずに通すもの: `components/layout/__tests__/` の `MapLibrary*`・`MapFolder*` の各テスト、`hooks/__tests__/useMapLibraryDialogState.test.tsx`、`app/__tests__/page*.test.tsx`

**Interfaces:** Produces

```ts
export function suppressRepeatedOrImeActivationKey(event: KeyboardEvent<HTMLButtonElement>): void;
```

- [ ] 固定のテストは足さない。ボタンごとの押し続けと変換中のキーは、`MapLibraryListScreen.test.tsx` と `MapLibraryTrashScreen.test.tsx` が試している。変更前に通ることを確かめる
- [ ] ファイルと関数の名前を変える。中身は変えない

`components/layout/suppressRepeatedOrImeActivationKey.ts`

```ts
import type { KeyboardEvent } from "react";
import { isImeKeyEvent } from "@/components/layout/imeKeyboard";

export function suppressRepeatedOrImeActivationKey(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (event.repeat || isImeKeyEvent(event)) {
    event.preventDefault();
  }
}
```

- [ ] 8 ファイルの `import` と、`onKeyDown` などで使う名前を、すべて新しい名前に変える

```ts
// 前
import { suppressBackupRestoreActionKey } from "@/components/layout/suppressBackupRestoreActionKey";
// 後
import { suppressRepeatedOrImeActivationKey } from "@/components/layout/suppressRepeatedOrImeActivationKey";
```

- [ ] `rg suppressBackupRestoreActionKey src` が 0 件であることを確かめる。差分が名前だけであることを確かめる
- [ ] 終わりの検証

## Task 12: マップ一覧のフォーカス先（項目 10）

**Files:**
- 新規 `components/layout/resolveMapLibraryFocusElement.ts`
- 改名 `components/layout/mapLibraryListButtons.ts` → `mapLibraryFocusTargets.ts`、`components/layout/__tests__/mapLibraryListButtons.test.ts` → `mapLibraryFocusTargets.test.ts`
- 変更 `components/layout/MapLibraryDialog.tsx`・`MapLibraryListScreen.tsx`・`MapLibraryListRow.tsx`・`MapLibraryTrashScreen.tsx`・`MapFolderManagerScreen.tsx`
- テスト `components/layout/__tests__/MapLibraryDialog.test.tsx`。変えずに通すもの: 同じ場所の `MapLibraryListScreen`・`MapLibraryTrashScreen`・`MapFolderManagerScreen`・`MapLibraryBackupRestoreDialog` の各テスト（属性の文字列での確認をそのまま残す）、`hooks/__tests__/useMapLibraryDialogState.test.tsx`、`app/__tests__/page*.test.tsx`

**Interfaces:** Produces

```ts
// mapLibraryFocusTargets.ts に足すもの
type MapLibraryActionId = "brokenLinks" | "trash" | "backup" | "restore" | "emptyTrash" | "backToList";
type MapLibraryTrashRowTarget = Extract<MapLibraryDialogFocusTarget, { kind: "trashRow" }>;
mapLibraryActionAttributes(action: MapLibraryActionId): { "data-map-library-action": MapLibraryActionId };
mapLibraryActionSelector(action: MapLibraryActionId): string;
mapLibraryTrashRowAttributes(
  target: MapLibraryTrashRowTarget,
): { "data-trash-id": string; "data-trash-action": MapLibraryTrashRowAction };
mapLibraryTrashRowSelector(target: MapLibraryTrashRowTarget): string;
ANY_MAP_OPEN_BUTTON_SELECTOR: string;
ANY_TRASH_RESTORE_BUTTON_SELECTOR: string;

// resolveMapLibraryFocusElement.ts
resolveMapLibraryFocusElement(
  dialog: HTMLElement,
  focusTarget: MapLibraryDialogFocusTarget,
  screenKind: OpenMapLibraryDialogScreen["kind"],
  currentMapId: string,
  refs: { cancelButton: HTMLButtonElement | null; nameInput: HTMLInputElement | null },
): HTMLElement | null;
```

- [ ] 固定のテストを足し、変更前のコードで通す。2 件とも設計の表に無いが、これが無いと、代わりの先のセレクタと、フォルダー管理の画面の属性を壊しても見つけられない

`components/layout/__tests__/MapLibraryDialog.test.tsx`

```diff
@@ describe("MapLibraryDialog", () => {
 
+  it("開いているマップが一覧に無いときの既定のフォーカス先は、最初の行の「開く」ボタン", async () => {
+    render(
+      <MapLibraryDialog
+        {...createProps({ currentMapId: "missing", focusTarget: { kind: "screenDefault" } })}
+      />,
+    );
+
+    await waitFor(() => expect(screen.getByRole("button", { name: /^A/ })).toHaveFocus());
+  });
+
   it("listCreateButton のフォーカス先は、一覧の「新しいマップ」ボタン", async () => {
@@ describe("MapLibraryDialog", () => {
 
+    it("フォルダー管理の画面でも、backToListButton のフォーカス先を「マップ一覧に戻る」に適用する", async () => {
+      render(
+        <MapLibraryDialog
+          {...createProps({ screen: { kind: "folders" }, focusTarget: { kind: "backToListButton" } })}
+        />,
+      );
+
+      await waitFor(() =>
+        expect(screen.getByRole("button", { name: "マップ一覧に戻る" })).toHaveFocus(),
+      );
+    });
+
     it("一覧画面の「リンク切れを確認」ボタンで onOpenBrokenLinks を呼ぶ", async () => {
```

- [ ] 属性とセレクタのファイルとテストを改名する。足す 2 つの題名のテストを先に書き、RED を確かめてから、関数を足す

`components/layout/__tests__/mapLibraryFocusTargets.test.ts`

```diff
@@
+import {
+  mapLibraryActionAttributes,
+  mapLibraryActionSelector,
+  mapLibraryFolderTargetAttributes,
+  mapLibraryFolderTargetSelector,
+  mapLibraryListButtonAttributes,
+  mapLibraryListButtonSelector,
+  mapLibraryTrashRowAttributes,
+  mapLibraryTrashRowSelector,
+  type MapLibraryActionId,
+  type MapLibraryFolderTarget,
+  type MapLibraryListButton,
+  type MapLibraryTrashRowTarget,
+} from "@/components/layout/mapLibraryFocusTargets";
+
+function elementWith(attributes: Record<string, string>): HTMLElement {
+  const element = document.createElement("button");
+  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
+  return element;
+}
+
+describe("mapLibraryFocusTargets", () => {
+  it("行のボタンには data-map-id と data-map-action を付ける", () => {
+    expect(mapLibraryListButtonAttributes({ kind: "row", mapId: "a", action: "rename" })).toEqual({
+      "data-map-id": "a",
+      "data-map-action": "rename",
+    });
+  });
+
+  it("一覧の「新しいマップ」には data-map-action だけを付ける", () => {
+    expect(mapLibraryListButtonAttributes({ kind: "listCreateButton" })).toEqual({
+      "data-map-action": "create",
+    });
+  });
+
+  it.each<MapLibraryListButton>([
+    { kind: "row", mapId: "a", action: "open" },
+    { kind: "row", mapId: "a", action: "rename" },
+    { kind: "row", mapId: "a", action: "delete" },
+    { kind: "listCreateButton" },
+    { kind: "folderButton" },
+  ])("付けた属性の要素だけをセレクタで見つけられる（%o）", (button) => {
+    const selector = mapLibraryListButtonSelector(button);
+
+    expect(elementWith(mapLibraryListButtonAttributes(button)).matches(selector)).toBe(true);
+  });
+
+  it.each<MapLibraryFolderTarget>([
+    { kind: "folderCreateInput" },
+    { kind: "folderRow", folderId: "f1", action: "rename" },
+    { kind: "folderRow", folderId: "f1", action: "delete" },
+  ])("フォルダーターゲットの属性とセレクタが一致する（%o）", (target) => {
+    const selector = mapLibraryFolderTargetSelector(target);
+
+    expect(elementWith(mapLibraryFolderTargetAttributes(target)).matches(selector)).toBe(true);
+  });
+
+  it("フォルダー行のセレクタは別の id・別の操作の行に一致しない", () => {
+    const selector = mapLibraryFolderTargetSelector({
+      kind: "folderRow",
+      folderId: "f1",
+      action: "rename",
+    });
+
+    expect(
+      elementWith(
+        mapLibraryFolderTargetAttributes({ kind: "folderRow", folderId: "f2", action: "rename" }),
+      ).matches(selector),
+    ).toBe(false);
+    expect(
+      elementWith(
+        mapLibraryFolderTargetAttributes({ kind: "folderRow", folderId: "f1", action: "delete" }),
+      ).matches(selector),
+    ).toBe(false);
+  });
+
+  it("行のセレクタは別の id・別の操作の行に一致しない", () => {
+    const selector = mapLibraryListButtonSelector({ kind: "row", mapId: "a", action: "open" });
+
+    expect(
+      elementWith(mapLibraryListButtonAttributes({ kind: "row", mapId: "b", action: "open" }))
+        .matches(selector),
+    ).toBe(false);
+    expect(
+      elementWith(mapLibraryListButtonAttributes({ kind: "row", mapId: "a", action: "rename" }))
+        .matches(selector),
+    ).toBe(false);
+  });
+
+  it("ゴミ箱の行の属性に、同じ対象のセレクタだけが合う", () => {
+    const targets: MapLibraryTrashRowTarget[] = [
+      { kind: "trashRow", trashId: "t1", action: "restore" },
+      { kind: "trashRow", trashId: "t1", action: "permanentDelete" },
+      { kind: "trashRow", trashId: "t2", action: "restore" },
+    ];
+    const elements = targets.map((target) => elementWith(mapLibraryTrashRowAttributes(target)));
+
+    expect(
+      targets.map((target) => elements.map((element) => element.matches(mapLibraryTrashRowSelector(target)))),
+    ).toEqual([
+      [true, false, false],
+      [false, true, false],
+      [false, false, true],
+    ]);
+  });
+
+  const libraryActions: MapLibraryActionId[] = [
+    "brokenLinks", "trash", "backup", "restore", "emptyTrash", "backToList",
+  ];
+
+  it.each(libraryActions)("%s の操作の属性に、同じ操作のセレクタだけが合う", (action) => {
+    const element = elementWith(mapLibraryActionAttributes(action));
+
+    expect(libraryActions.filter((other) => element.matches(mapLibraryActionSelector(other)))).toEqual([action]);
+  });
+
+  it("特殊文字（\", \\, ], 改行）を含む ID でも querySelector が例外を投げず対象要素に一致する", () => {
+    const trickyId = 'a"b\\c]d\ne';
+    const container = document.createElement("div");
+
+    const mapBtn = elementWith(
+      mapLibraryListButtonAttributes({ kind: "row", mapId: trickyId, action: "open" }),
+    );
+    const folderBtn = elementWith(
+      mapLibraryFolderTargetAttributes({ kind: "folderRow", folderId: trickyId, action: "rename" }),
+    );
+    container.append(mapBtn, folderBtn);
+
+    const mapSelector = mapLibraryListButtonSelector({
+      kind: "row",
+      mapId: trickyId,
+      action: "open",
+    });
+    const folderSelector = mapLibraryFolderTargetSelector({
+      kind: "folderRow",
+      folderId: trickyId,
+      action: "rename",
+    });
+
+    expect(container.querySelector(mapSelector)).toBe(mapBtn);
+    expect(container.querySelector(folderSelector)).toBe(folderBtn);
+  });
+});
```

`components/layout/mapLibraryFocusTargets.ts`

```diff
@@
+import type {
+  MapLibraryDialogFocusTarget,
+  MapLibraryTrashRowAction,
+} from "@/types/mapLibraryDialog";
+
+// 一覧の画面で、フォーカスの戻し先にできる作成・フォルダー管理・行ボタン
+export type MapLibraryListButton = Extract<
+  MapLibraryDialogFocusTarget,
+  { kind: "listCreateButton" } | { kind: "folderButton" } | { kind: "row" }
+>;
+
+// フォルダー管理画面で、フォーカスの戻し先にできる入力欄・行ボタン
+export type MapLibraryFolderTarget = Extract<
+  MapLibraryDialogFocusTarget,
+  { kind: "folderCreateInput" } | { kind: "folderRow" }
+>;
+
+// 行ではない、画面に 1 つだけの操作のボタン
+export type MapLibraryActionId =
+  | "brokenLinks" | "trash" | "backup" | "restore" | "emptyTrash" | "backToList";
+
+export type MapLibraryTrashRowTarget = Extract<MapLibraryDialogFocusTarget, { kind: "trashRow" }>;
+
+type MapLibraryListButtonAttributes = {
+  "data-map-id"?: string;
+  "data-map-action": string;
+};
+
+type MapLibraryFolderTargetAttributes = {
+  "data-folder-id"?: string;
+  "data-folder-action": string;
+};
+
+// 各画面が付ける属性と、ダイアログがフォーカス先を探すセレクタの対応をここだけで定める。
+// 要素の参照ではなく属性で探すので、再描画や行の削除で要素が差し替わっても見失わない
+export function mapLibraryListButtonAttributes(
+  button: MapLibraryListButton,
+): MapLibraryListButtonAttributes {
+  switch (button.kind) {
+    case "row":
+      return { "data-map-id": button.mapId, "data-map-action": button.action };
+    case "listCreateButton":
+      return { "data-map-action": "create" };
+    case "folderButton":
+      return { "data-map-action": "folders" };
+  }
+}
+
+// CSS 文字列リテラル（"..." 内）向けにバックスラッシュ・引用符・制御文字をエスケープする
+function escapeCssStringValue(value: string): string {
+  return value.replace(/[\\"\u0000-\u001f\u007f]/g, (char) => {
+    if (char === "\\" || char === '"') return `\\${char}`;
+    return `\\${(char.codePointAt(0) ?? 0).toString(16)} `;
+  });
+}
+
+function buildAttributeSelector(attributes: Record<string, string | undefined>): string {
+  return Object.entries(attributes)
+    .filter((entry): entry is [string, string] => entry[1] !== undefined)
+    .map(([name, value]) => `[${name}="${escapeCssStringValue(value)}"]`)
+    .join("");
+}
+
+export function mapLibraryListButtonSelector(button: MapLibraryListButton): string {
+  return buildAttributeSelector(mapLibraryListButtonAttributes(button));
+}
+
+export function mapLibraryFolderTargetAttributes(
+  target: MapLibraryFolderTarget,
+): MapLibraryFolderTargetAttributes {
+  return target.kind === "folderRow"
+    ? { "data-folder-id": target.folderId, "data-folder-action": target.action }
+    : { "data-folder-action": "create" };
+}
+
+export function mapLibraryFolderTargetSelector(target: MapLibraryFolderTarget): string {
+  return buildAttributeSelector(mapLibraryFolderTargetAttributes(target));
+}
+
+export function mapLibraryActionAttributes(
+  action: MapLibraryActionId,
+): { "data-map-library-action": MapLibraryActionId } {
+  return { "data-map-library-action": action };
+}
+
+export function mapLibraryActionSelector(action: MapLibraryActionId): string {
+  return buildAttributeSelector(mapLibraryActionAttributes(action));
+}
+
+export function mapLibraryTrashRowAttributes(
+  target: MapLibraryTrashRowTarget,
+): { "data-trash-id": string; "data-trash-action": MapLibraryTrashRowAction } {
+  return { "data-trash-id": target.trashId, "data-trash-action": target.action };
+}
+
+export function mapLibraryTrashRowSelector(target: MapLibraryTrashRowTarget): string {
+  return buildAttributeSelector(mapLibraryTrashRowAttributes(target));
+}
+
+// 行を決めずに、最初の行のボタンを探すとき
+export const ANY_MAP_OPEN_BUTTON_SELECTOR = buildAttributeSelector({ "data-map-action": "open" });
+export const ANY_TRASH_RESTORE_BUTTON_SELECTOR = buildAttributeSelector({ "data-trash-action": "restore" });
```

- [ ] フォーカス先を探す部分を `MapLibraryDialog.tsx` から移す。文字列のセレクタだけを、上の関数と定数に置き換える

`components/layout/resolveMapLibraryFocusElement.ts`

```ts
import {
  ANY_MAP_OPEN_BUTTON_SELECTOR,
  ANY_TRASH_RESTORE_BUTTON_SELECTOR,
  mapLibraryActionSelector,
  mapLibraryFolderTargetSelector,
  mapLibraryListButtonSelector,
  mapLibraryTrashRowSelector,
  type MapLibraryActionId,
} from "@/components/layout/mapLibraryFocusTargets";
import type {
  MapLibraryDialogFocusTarget,
  OpenMapLibraryDialogScreen,
} from "@/types/mapLibraryDialog";

const LIBRARY_ACTION_BY_TARGET = {
  backupButton: "backup",
  restoreButton: "restore",
  trashButton: "trash",
  emptyTrashButton: "emptyTrash",
  backToListButton: "backToList",
} as const satisfies Partial<Record<MapLibraryDialogFocusTarget["kind"], MapLibraryActionId>>;

function queryLibraryAction(dialog: HTMLElement, action: MapLibraryActionId): HTMLElement | null {
  return dialog.querySelector<HTMLElement>(mapLibraryActionSelector(action));
}

function isEnabledFocusTarget(element: HTMLElement | null): element is HTMLElement {
  if (element === null) return false;
  if ("disabled" in element && Boolean((element as HTMLButtonElement).disabled)) {
    return false;
  }
  return true;
}

function queryEnabled(dialog: HTMLElement, selector: string): HTMLElement | null {
  const found = dialog.querySelector<HTMLElement>(selector);
  return isEnabledFocusTarget(found) ? found : null;
}

export function resolveMapLibraryFocusElement(
  dialog: HTMLElement,
  focusTarget: MapLibraryDialogFocusTarget,
  screenKind: OpenMapLibraryDialogScreen["kind"],
  currentMapId: string,
  refs: { cancelButton: HTMLButtonElement | null; nameInput: HTMLInputElement | null },
): HTMLElement | null {
  if (focusTarget.kind === "screenDefault") {
    switch (screenKind) {
      case "list":
        return (
          queryEnabled(
            dialog,
            mapLibraryListButtonSelector({ kind: "row", mapId: currentMapId, action: "open" }),
          )
          ?? queryEnabled(dialog, ANY_MAP_OPEN_BUTTON_SELECTOR)
          ?? queryEnabled(dialog, mapLibraryListButtonSelector({ kind: "listCreateButton" }))
        );
      case "trash":
        return (
          dialog.querySelector<HTMLElement>(ANY_TRASH_RESTORE_BUTTON_SELECTOR)
          ?? queryLibraryAction(dialog, "backToList")
        );
      case "folders":
        return (
          queryEnabled(
            dialog,
            mapLibraryFolderTargetSelector({ kind: "folderCreateInput" }),
          )
          ?? queryLibraryAction(dialog, "backToList")
        );
      case "delete":
      case "backupConfirm":
      case "restoreConfirm":
      case "restoreReading":
      case "trashPermanentDelete":
      case "trashEmptyConfirm":
      case "folderDeleteConfirm":
        // 取り消せない操作または中断操作なので、既定を安全側にする
        return refs.cancelButton;
      case "create":
      case "rename":
      case "folderRename":
        return refs.nameInput;
    }
  }
  if (focusTarget.kind === "trashRow") {
    return (
      dialog.querySelector<HTMLElement>(mapLibraryTrashRowSelector(focusTarget)) ?? queryLibraryAction(dialog, "backToList")
    );
  }
  if (focusTarget.kind === "folderCreateInput" || focusTarget.kind === "folderRow") {
    return (
      queryEnabled(dialog, mapLibraryFolderTargetSelector(focusTarget))
      ?? queryEnabled(dialog, mapLibraryFolderTargetSelector({ kind: "folderCreateInput" }))
      ?? queryLibraryAction(dialog, "backToList")
    );
  }
  if (
    focusTarget.kind === "listCreateButton"
    || focusTarget.kind === "folderButton"
    || focusTarget.kind === "row"
  ) {
    return queryEnabled(dialog, mapLibraryListButtonSelector(focusTarget));
  }
  const action = LIBRARY_ACTION_BY_TARGET[focusTarget.kind];
  return queryLibraryAction(dialog, action) ?? queryLibraryAction(dialog, "backToList");
}
```

`components/layout/MapLibraryDialog.tsx`

```diff
@@ import { MapLibraryTrashPermanentDeleteConfirm } from "@/components/layout/MapLi
 import { MapLibraryTrashScreen } from "@/components/layout/MapLibraryTrashScreen";
-import {
-  mapLibraryFolderTargetSelector,
-  mapLibraryListButtonSelector,
-} from "@/components/layout/mapLibraryListButtons";
+import { resolveMapLibraryFocusElement } from "@/components/layout/resolveMapLibraryFocusElement";
 import { suppressRepeatedOrImeActivationKey } from "@/components/layout/suppressRepeatedOrImeActivationKey";
@@ type MapLibraryDialogProps = {
 
-const LIBRARY_ACTION_BY_TARGET = {
-  backupButton: "backup",
-  restoreButton: "restore",
-  trashButton: "trash",
…（この間も消す。最後の 2 行は次のとおり）
-}
-
 function getScreenKey(screen: OpenMapLibraryDialogScreen): string {
@@ export function MapLibraryDialog({
 
-    const element = resolveFocusElement(
+    const element = resolveMapLibraryFocusElement(
       dialog,
```

- [ ] 属性を付ける画面を置き換える

`components/layout/MapLibraryListScreen.tsx`

```diff
@@ import { preloadBrokenMapLinks } from "@/components/layout/preloadDialogs";
 import { useRef, useState } from "react";
-import { mapLibraryListButtonAttributes } from "@/components/layout/mapLibraryListButtons";
+import {
+  mapLibraryActionAttributes,
+  mapLibraryListButtonAttributes,
+} from "@/components/layout/mapLibraryFocusTargets";
 import { MapLibraryListFilters } from "@/components/layout/MapLibraryListFilters";
@@ export function MapLibraryListScreen({
           onFocus={preloadBrokenMapLinks}
-          data-map-library-action="brokenLinks"
+          {...mapLibraryActionAttributes("brokenLinks")}
           onKeyDown={suppressRepeatedOrImeActivationKey}
@@ export function MapLibraryListScreen({
           className={buttonClassName}
-          data-map-library-action="trash"
+          {...mapLibraryActionAttributes("trash")}
           onKeyDown={suppressRepeatedOrImeActivationKey}
@@ export function MapLibraryListScreen({
           className={buttonClassName}
-          data-map-library-action="backup"
+          {...mapLibraryActionAttributes("backup")}
           onKeyDown={suppressRepeatedOrImeActivationKey}
@@ export function MapLibraryListScreen({
           className={buttonClassName}
-          data-map-library-action="restore"
+          {...mapLibraryActionAttributes("restore")}
           onKeyDown={suppressRepeatedOrImeActivationKey}
```

`components/layout/MapLibraryListRow.tsx`

```diff
@@
 
-import { mapLibraryListButtonAttributes } from "@/components/layout/mapLibraryListButtons";
+import { mapLibraryListButtonAttributes } from "@/components/layout/mapLibraryFocusTargets";
 import type { MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
```

`components/layout/MapLibraryTrashScreen.tsx`

```diff
@@
 import { guardSingleClick } from "@/components/layout/guardSingleClick";
+import {
+  mapLibraryActionAttributes,
+  mapLibraryTrashRowAttributes,
+} from "@/components/layout/mapLibraryFocusTargets";
 import { suppressRepeatedOrImeActivationKey } from "@/components/layout/suppressRepeatedOrImeActivationKey";
@@ export function MapLibraryTrashScreen({
                   aria-label={`復元: ${entry.name}`}
-                  data-trash-id={entry.id}
-                  data-trash-action="restore"
+                  {...mapLibraryTrashRowAttributes({ kind: "trashRow", trashId: entry.id, action: "restore" })}
                   onKeyDown={suppressRepeatedOrImeActivationKey}
@@ export function MapLibraryTrashScreen({
                   aria-label={`完全に削除: ${entry.name}`}
-                  data-trash-id={entry.id}
-                  data-trash-action="permanentDelete"
+                  {...mapLibraryTrashRowAttributes({ kind: "trashRow", trashId: entry.id, action: "permanentDelete" })}
                   onKeyDown={suppressRepeatedOrImeActivationKey}
@@ export function MapLibraryTrashScreen({
             className={buttonClassName}
-            data-map-library-action="emptyTrash"
+            {...mapLibraryActionAttributes("emptyTrash")}
             onKeyDown={suppressRepeatedOrImeActivationKey}
@@ export function MapLibraryTrashScreen({
           className={buttonClassName}
-          data-map-library-action="backToList"
+          {...mapLibraryActionAttributes("backToList")}
           onKeyDown={suppressRepeatedOrImeActivationKey}
```

`components/layout/MapFolderManagerScreen.tsx`

```diff
@@ import {
 } from "@/components/layout/mapFolderScreenControls";
-import { mapLibraryFolderTargetAttributes } from "@/components/layout/mapLibraryListButtons";
+import {
+  mapLibraryActionAttributes,
+  mapLibraryFolderTargetAttributes,
+} from "@/components/layout/mapLibraryFocusTargets";
 import { suppressRepeatedOrImeActivationKey } from "@/components/layout/suppressRepeatedOrImeActivationKey";
@@ export function MapFolderManagerScreen({
           className={folderScreenButtonClassName}
-          data-map-library-action="backToList"
+          {...mapLibraryActionAttributes("backToList")}
           onKeyDown={suppressRepeatedOrImeActivationKey}
```

- [ ] 壊す確認
  - `mapLibraryActionSelector` の属性の名前だけを変える → 「%s の操作の属性に、同じ操作のセレクタだけが合う」
  - `mapLibraryTrashRowSelector` から、ID の条件と操作の条件を 1 つずつ外す → 「ゴミ箱の行の属性に、同じ対象のセレクタだけが合う」
  - 一覧の 4 つの操作（リンク切れ・ゴミ箱・バックアップ・復元）に、1 つずつ `"emptyTrash"` を渡す → `MapLibraryListScreen.test.tsx` のリンク切れとゴミ箱、`MapLibraryBackupRestoreDialog.test.tsx` のバックアップと復元の、起点に戻るテスト
  - ゴミ箱の画面の「空にする」「一覧に戻る」、行の 2 つの操作を、別の操作にする → `MapLibraryTrashScreen.test.tsx` と `MapLibraryDialog.test.tsx` の「trashRow・emptyTrashButton・backToListButton の各フォーカス先を適用し、…」
  - フォルダー管理の「一覧に戻る」を別の操作にする → 「フォルダー管理の画面でも、backToListButton のフォーカス先を「マップ一覧に戻る」に適用する」
  - `ANY_MAP_OPEN_BUTTON_SELECTOR` の値を変える → 「開いているマップが一覧に無いときの既定のフォーカス先は、最初の行の「開く」ボタン」
  - `ANY_TRASH_RESTORE_BUTTON_SELECTOR` の値を変える → 「ゴミ箱画面の既定フォーカス先は項目があれば先頭行の「復元」、…」
- [ ] レビューで確かめる: 探す順と代わりの先が前と同じこと。無効のボタンを飛ばす（`queryEnabled`）のは、一覧とフォルダーの対象だけであること。見つからないときの処理、`getScreenKey`、layout effect が `MapLibraryDialog` に残っていること
- [ ] 終わりの検証

## Task 13: 共有ビューの折りたたみ（項目 11）

**Files:**
- 新規 `components/share/useShareNodeCollapse.ts`・`components/share/__tests__/useShareNodeCollapse.test.tsx`
- 変更 `components/share/ShareMapView.tsx`・`ShareOutlineView.tsx`
- テスト `components/share/__tests__/ShareViewer.test.tsx`。変えずに通すもの: `components/share/__tests__/ShareViewerPage.test.tsx`

**Interfaces:** Produces

```ts
export function useShareNodeCollapse(nodes: readonly Node[]): {
  index: ReturnType<typeof createNodeCollapseIndex>; // 壊れた親子のときは null
  derived: {
    collapsedNodeIds: ReadonlySet<number>;
    visibleNodeIds: ReadonlySet<number>;
    hiddenCountById: ReadonlyMap<number, number>;
  };
  toggle: (nodeId: number) => void;
};
```

- [ ] 固定のテストを足し、変更前のコードで通す

`components/share/__tests__/ShareViewer.test.tsx`

```diff
@@ describe("ShareViewer", () => {
 
+  it("マップの折りたたみのボタンで、`aria-expanded` と名前が変わる", async () => {
+    const user = userEvent.setup();
+    render(<ShareViewer {...createProps()} />);
+
+    await user.click(screen.getByRole("button", { name: "根ノードを折りたたむ", expanded: true }));
+    await user.click(screen.getByRole("button", { name: "根ノードを展開する", expanded: false }));
+
+    expect(screen.getByRole("button", { name: "根ノードを折りたたむ", expanded: true })).toBeInTheDocument();
+  });
+
+  it("ラベルが空で子を持つノードは、マップとアウトラインで（無題）と表示する", () => {
+    const props = createProps({
+      document: createMapDocument(
+        [
+          createTestNode({ id: 1, parentId: null, label: "" }),
+          createTestNode({ id: 2, parentId: 1, label: "子ノード" }),
+        ],
+        "manual",
+      ),
+      commentTarget: { counts: new Map(), selectedNodeId: null, onSelectNode: jest.fn() },
+    });
+    const { rerender } = render(<ShareViewer {...props} />);
+    expect(screen.getByRole("button", { name: "（無題）を折りたたむ" })).toHaveTextContent("▾ （無題）");
+
+    rerender(<ShareViewer {...props} viewMode="outline" />);
+
+    expect(screen.getByRole("button", { name: "（無題）を折りたたむ" })).toBeInTheDocument();
+    expect(screen.getByText("（無題）")).toBeInTheDocument();
+    expect(screen.getByRole("button", { name: "コメント（（無題））" })).toBeInTheDocument();
+  });
+
   it("編集・書き出し・共有のボタンが 0 件", () => {
```

- [ ] 直接のテストを書き、RED を確かめる

`components/share/__tests__/useShareNodeCollapse.test.tsx`

```tsx
import { act, renderHook } from "@testing-library/react";
import { useShareNodeCollapse } from "@/components/share/useShareNodeCollapse";
import { createTestNode } from "@/testing/createTestNode";

const root = createTestNode({ id: 1, parentId: null, label: "根" });
const child = createTestNode({ id: 2, parentId: 1, label: "子" });
const grandchild = createTestNode({ id: 3, parentId: 2, label: "孫" });

describe("useShareNodeCollapse", () => {
  it("切り替えると子孫が隠れ、もう一度で戻る", () => {
    const nodes = [root, child, grandchild];
    const { result } = renderHook(() => useShareNodeCollapse(nodes));
    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2, 3]);

    act(() => result.current.toggle(1));
    expect([...result.current.derived.visibleNodeIds]).toEqual([1]);
    expect([...result.current.derived.collapsedNodeIds]).toEqual([1]);
    expect(result.current.derived.hiddenCountById.get(1)).toBe(2);

    act(() => result.current.toggle(1));
    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2, 3]);
    expect([...result.current.derived.collapsedNodeIds]).toEqual([]);
  });

  it("親子が壊れた文書では全部を表示し、切り替えても変わらない", () => {
    const nodes = [root, child, createTestNode({ id: 2, parentId: 1, label: "同じ ID" })];
    const { result } = renderHook(() => useShareNodeCollapse(nodes));
    expect(result.current.index).toBeNull();
    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2]);

    act(() => result.current.toggle(1));

    expect([...result.current.derived.visibleNodeIds]).toEqual([1, 2]);
    expect([...result.current.derived.collapsedNodeIds]).toEqual([]);
    expect(result.current.derived.hiddenCountById.size).toBe(0);
  });
});
```

- [ ] フックを作る

`components/share/useShareNodeCollapse.ts`

```ts
"use client";

import { useCallback, useMemo, useState } from "react";
import {
  createNodeCollapseIndex,
  deriveNodeCollapse,
  toggleCollapsedNode,
} from "@/domain/nodes/nodeCollapse";
import type { Node } from "@/types/node";

type UseShareNodeCollapseResult = {
  index: ReturnType<typeof createNodeCollapseIndex>;
  derived: {
    collapsedNodeIds: ReadonlySet<number>;
    visibleNodeIds: ReadonlySet<number>;
    hiddenCountById: ReadonlyMap<number, number>;
  };
  toggle: (nodeId: number) => void;
};

// 共有ビューの折りたたみ。親子の関係が壊れた文書（index が null）では、全部を表示し、切り替えない
export function useShareNodeCollapse(nodes: readonly Node[]): UseShareNodeCollapseResult {
  const index = useMemo(() => createNodeCollapseIndex(nodes), [nodes]);
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<number>>(() => new Set());

  const derived = useMemo(() => {
    if (!index) {
      return {
        collapsedNodeIds: collapsedIds,
        visibleNodeIds: new Set(nodes.map((n) => n.id)),
        hiddenCountById: new Map<number, number>(),
      };
    }
    return deriveNodeCollapse(index, collapsedIds);
  }, [index, collapsedIds, nodes]);

  const toggle = useCallback((nodeId: number) => {
    if (!index) return;
    setCollapsedIds((current) => toggleCollapsedNode(index, current, nodeId));
  }, [index]);

  return { index, derived, toggle };
}
```

- [ ] 2 つのビューを置き換える。`"（無題）"` は `SHARE_COMMENT_NODE_LABEL_FALLBACK` にする

`components/share/ShareMapView.tsx`

```diff
@@ import { useRenderedMapScene } from "@/components/map/useRenderedMapScene";
 import type { ShareCommentTarget } from "@/components/share/shareCommentTarget";
-import {
-  canCollapse,
-  createNodeCollapseIndex,
-  deriveNodeCollapse,
-  toggleCollapsedNode,
-} from "@/domain/nodes/nodeCollapse";
+import { useShareNodeCollapse } from "@/components/share/useShareNodeCollapse";
+import { canCollapse } from "@/domain/nodes/nodeCollapse";
+import { SHARE_COMMENT_NODE_LABEL_FALLBACK } from "@/domain/share/normalizeShareCommentNodeLabel";
 import { SHARE_MESSAGES } from "@/domain/share/shareMessages";
@@ const EMPTY_TASK_PROGRESS: ReadonlyMap<number, { percent: number; remaining: num
 export function ShareMapView({ nodes, relations, groups, commentTarget }: ShareMapViewProps) {
-  const index = useMemo(() => createNodeCollapseIndex(nodes), [nodes]);
-  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<number>>(() => new Set());
+  const { index, derived, toggle } = useShareNodeCollapse(nodes);
   const containerRef = useRef<HTMLDivElement>(null);
@@ export function ShareMapView({ nodes, relations, groups, commentTarget }: ShareM
 
-  const derived = useMemo(() => {
-    if (!index) {
-      return {
-        collapsedNodeIds: collapsedIds,
-        visibleNodeIds: new Set(nodes.map((n) => n.id)),
-        hiddenCountById: new Map<number, number>(),
-      };
-    }
-    return deriveNodeCollapse(index, collapsedIds);
-  }, [index, collapsedIds, nodes]);
-
   const visibleNodes = useMemo(
@@ export function ShareMapView({ nodes, relations, groups, commentTarget }: ShareM
             const isCollapsed = derived.collapsedNodeIds.has(node.id);
-            const label = node.label || "（無題）";
+            const label = node.label || SHARE_COMMENT_NODE_LABEL_FALLBACK;
             return (
@@ export function ShareMapView({ nodes, relations, groups, commentTarget }: ShareM
                 aria-label={`${label}を${isCollapsed ? SHARE_MESSAGES.viewExpand : SHARE_MESSAGES.viewCollapse}`}
-                onClick={() => {
-                  if (!index) return;
-                  setCollapsedIds((current) => toggleCollapsedNode(index, current, node.id));
-                }}
+                onClick={() => toggle(node.id)}
               >
```

`components/share/ShareOutlineView.tsx`

```diff
@@
 
-import { useMemo, useState } from "react";
+import { useMemo } from "react";
 import { buildOutlineRows } from "@/domain/outline/outlineRows";
-import {
-  canCollapse,
-  createNodeCollapseIndex,
-  deriveNodeCollapse,
-  toggleCollapsedNode,
-} from "@/domain/nodes/nodeCollapse";
+import { canCollapse } from "@/domain/nodes/nodeCollapse";
 import type { ShareCommentTarget } from "@/components/share/shareCommentTarget";
+import { useShareNodeCollapse } from "@/components/share/useShareNodeCollapse";
+import { SHARE_COMMENT_NODE_LABEL_FALLBACK } from "@/domain/share/normalizeShareCommentNodeLabel";
 import { SHARE_COMMENT_MESSAGES } from "@/domain/share/shareCommentMessages";
@@ export function ShareOutlineView({ nodes, commentTarget }: ShareOutlineViewProps
   const model = useMemo(() => buildOutlineRows(nodes), [nodes]);
-  const index = useMemo(() => createNodeCollapseIndex(nodes), [nodes]);
-  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<number>>(() => new Set());
-
-  const derived = useMemo(() => {
-    if (!index) {
-      return {
-        collapsedNodeIds: collapsedIds,
-        visibleNodeIds: new Set(nodes.map((n) => n.id)),
-        hiddenCountById: new Map<number, number>(),
-      };
-    }
-    return deriveNodeCollapse(index, collapsedIds);
-  }, [index, collapsedIds, nodes]);
+  const { index, derived, toggle } = useShareNodeCollapse(nodes);
 
@@ export function ShareOutlineView({ nodes, commentTarget }: ShareOutlineViewProps
           if (!node) return null;
+          const label = node.label || SHARE_COMMENT_NODE_LABEL_FALLBACK;
           const collapsible = index ? canCollapse(index, row.nodeId) : false;
@@ export function ShareOutlineView({ nodes, commentTarget }: ShareOutlineViewProps
                   aria-expanded={!isCollapsed}
-                  aria-label={`${node.label || "（無題）"}を${isCollapsed ? SHARE_MESSAGES.viewExpand : SHARE_MESSAGES.viewCollapse}`}
-                  onClick={() => {
-                    if (!index) return;
-                    setCollapsedIds((current) => toggleCollapsedNode(index, current, row.nodeId));
-                  }}
+                  aria-label={`${label}を${isCollapsed ? SHARE_MESSAGES.viewExpand : SHARE_MESSAGES.viewCollapse}`}
+                  onClick={() => toggle(row.nodeId)}
                 >
@@ export function ShareOutlineView({ nodes, commentTarget }: ShareOutlineViewProps
               )}
-              <span>{node.label || "（無題）"}</span>
-              {commentTarget !== null && renderCommentControls(commentTarget, row.nodeId, node.label || "（無題）")}
+              <span>{label}</span>
+              {commentTarget !== null && renderCommentControls(commentTarget, row.nodeId, label)}
             </li>
```

- [ ] 壊す確認
  - 親子が壊れたときに空の集合を返す → 「親子が壊れた文書では全部を表示し、切り替えても変わらない」
  - マップで `toggle` を呼ばない → 「マップの折りたたみのボタンで、`aria-expanded` と名前が変わる」。アウトラインで呼ばない → 「折りたたみで隠れたノードが選ばれても展開しない」
  - 2 つのビューの `|| SHARE_COMMENT_NODE_LABEL_FALLBACK` を 1 つずつ消す → 「ラベルが空で子を持つノードは、マップとアウトラインで（無題）と表示する」
- [ ] レビューで確かめる: フックが effect を持たないこと。`ShareMapView` の合わせ込みと描画の effect の順、`stopPropagation` の有無、`canCollapse` の判定が各ビューで前と同じこと。`normalizeShareCommentNodeLabel` を使っていないこと。`rg "（無題）" src/components/share --glob "!**/__tests__/**"` が 0 件であること
- [ ] 終わりの検証

## Task 14: 型の再 export を消す（項目 12 の表）

**Files:**
- 変更（消す側） `components/map/MapStage.tsx`・`components/map/useMapStageInteractions.ts`・`components/map/pixi/usePixiApplication.ts`・`components/layout/MapCommentsDialog.tsx`・`EditorViewModeControl.tsx`・`layoutSpacingClamp.ts`・`MapLibraryNoticeRegion.tsx`
- 変更（使う側） `components/map/MapEditor.tsx`・`MapEditorDockSlots.tsx`・`MapStage.tsx`、`components/layout/NodeDetailPanel.tsx`・`LayoutSpacingControl.tsx`
- テスト `components/map/__tests__/MapStage.test.tsx`・`MapEditor.dialogs.test.tsx`、`components/layout/__tests__/layoutSpacingClamp.test.ts`・`MapLibraryNoticeRegion.test.tsx`、`domain/persistence/__tests__/mapDocumentLayoutSpacing.test.ts`。変えずに通すもの: `components/layout/__tests__/LayoutSpacingControl.test.tsx`・`NodeDetailPanel.test.tsx`・`MapCommentsDialog*.test.tsx`、`components/map/__tests__/MapStage*.test.tsx`、画面全体のテスト

**Interfaces:** なし（`import` 元だけが変わる）

- [ ] テストは足さない。型検査と lint で確かめる（設計のテストの表の 12）
- [ ] 7 つの再 export を消し、使う側を正本からの `import` に直す。消した跡に空行が 2 つ続くときは 1 つにする

| 消す再 export | 使う側の新しい `import` | 使う側 |
|---|---|---|
| `MapStage.tsx` の `MapStageViewportHandle` | `import type { MapStageViewportHandle } from "@/types/viewport";` | `MapEditor.tsx`・`MapEditorDockSlots.tsx`・`MapStage.test.tsx` |
| `MapCommentsDialog.tsx` の `MapCommentsDialogFilter` | `import type { MapCommentsDialogFilter } from "@/types/mapCommentsDialog";` | `MapEditor.tsx`・`MapEditorDockSlots.tsx`・`MapEditor.dialogs.test.tsx`（検査する文字列） |
| `EditorViewModeControl.tsx` の `EditorViewMode` | `import type { EditorViewMode } from "@/domain/view/editorViewMode";` | `MapEditor.tsx`・`NodeDetailPanel.tsx` |
| `useMapStageInteractions.ts` の `TouchLongPressContextRequest` | `import type { TouchLongPressContextRequest } from "@/services/pixi/touchLongPressGesture";` | `MapStage.tsx` |
| `layoutSpacingClamp.ts` の `clampLayoutSpacing` | `import { clampLayoutSpacing } from "@/domain/persistence/mapDocumentLayoutSpacing";` | `LayoutSpacingControl.tsx`・`layoutSpacingClamp.test.ts`（下のとおり、テストごと移す） |
| `MapLibraryNoticeRegion.tsx` の `ShellNotice` | `import type { ShellNotice } from "@/types/operationNotice";` | `MapLibraryNoticeRegion.test.tsx` |
| `usePixiApplication.ts` の `PixiRuntime` | なし | 使う側は無い |

`components/map/MapEditor.tsx`

```diff
@@ import { resolvePinnedNodeDragCallbacks } from "@/domain/map/resolvePinnedNodeDr
 import { resolveRelationMeaningEditAvailability } from "@/domain/map/mapRelationAvailability";
-import { EditorViewModeControl, type EditorViewMode } from "@/components/layout/EditorViewModeControl";
+import { EditorViewModeControl } from "@/components/layout/EditorViewModeControl";
 import type { OutlineEditorProps } from "@/components/outline/OutlineEditor";
@@ import { MapConflictConfirmDialog } from "@/components/layout/MapConflictConfirm
 import { CollabPublishConfirmDialog } from "@/components/layout/CollabPublishConfirmDialog";
-import type { MapCommentsDialogFilter } from "@/components/layout/MapCommentsDialog";
+import type { MapCommentsDialogFilter } from "@/types/mapCommentsDialog";
 import { PresentationPlaybackBar } from "@/components/layout/PresentationPlaybackBar";
@@ import { MapEditorNodeDialogs } from "@/components/map/MapEditorNodeDialogs";
 import { MapEditorTourDialog } from "@/components/map/MapEditorTourDialog";
-import { MapStage, type MapStageViewportHandle } from "@/components/map/MapStage";
+import { MapStage } from "@/components/map/MapStage";
+import type { EditorViewMode } from "@/domain/view/editorViewMode";
+import type { MapStageViewportHandle } from "@/types/viewport";
 import { PresenceLayer } from "@/components/map/PresenceLayer";
```

`components/map/MapEditorDockSlots.tsx`

```diff
@@ import type { Node } from "@/types/node";
 import type { NodeImportance } from "@/types/nodeImportance";
-import type { MapStageViewportHandle } from "@/components/map/MapStage";
+import type { MapStageViewportHandle } from "@/types/viewport";
 import type { SelectionImportanceSummary } from "@/domain/nodes/selectionImportanceSummary";
@@ import type { ExportFormatControls } from "@/domain/exportScope/exportFormatAvai
 import type { ShareSession } from "@/domain/share/shareSession";
-import type { MapCommentsDialogFilter } from "@/components/layout/MapCommentsDialog";
+import type { MapCommentsDialogFilter } from "@/types/mapCommentsDialog";
 
```

`components/map/MapStage.tsx`

```diff
@@ import { useDocumentRestoreInteractionReset } from "@/components/map/useDocument
 import { useMapClipboardEvents } from "@/components/map/useMapClipboardEvents";
-import {
-  useMapStageInteractions,
-  type TouchLongPressContextRequest,
-} from "@/components/map/useMapStageInteractions";
+import { useMapStageInteractions } from "@/components/map/useMapStageInteractions";
+import type { TouchLongPressContextRequest } from "@/services/pixi/touchLongPressGesture";
 import { useMapVisibilityTransition } from "@/components/map/useMapVisibilityTransition";
@@ const EMPTY_SELECTED_NODE_IDS: readonly number[] = [];
 
-export type { MapStageViewportHandle };
-
 type MapStageProps = {
```

`components/map/useMapStageInteractions.ts`

```diff
@@ type UseMapStageInteractionsOptions = {
 
-export type { TouchLongPressContextRequest };
-
 function bindPixiStage(
```

`components/map/pixi/usePixiApplication.ts`

```diff
@@ import type { PixiRuntime } from "@/services/pixi/pixiTypes";
 
-export type { PixiRuntime } from "@/services/pixi/pixiTypes";
-
 export function usePixiApplication(
```

`components/layout/MapCommentsDialog.tsx`

```diff
@@ import { useShareMentionCandidates } from "@/hooks/useShareMentionCandidates";
 
-export type { MapCommentsDialogFilter };
-
 export type MapCommentsDialogProps = {
```

`components/layout/EditorViewModeControl.tsx`

```diff
@@ import type { EditorViewMode } from "@/domain/view/editorViewMode";
 
-export type { EditorViewMode };
-
 type Props = { mode: EditorViewMode; onChange: (mode: EditorViewMode) => void; disabled?: boolean };
```

`components/layout/NodeDetailPanel.tsx`

```diff
@@ import { GroupDetailSection } from "@/components/layout/GroupDetailSection";
 import { RelationDetailSection } from "@/components/layout/RelationDetailSection";
-import type { EditorViewMode } from "@/components/layout/EditorViewModeControl";
+import type { EditorViewMode } from "@/domain/view/editorViewMode";
 import type { MapHistoryGroupLease } from "@/domain/history/mapHistory";
```

`components/layout/layoutSpacingClamp.ts`

```diff
@@ import {
   LAYOUT_SPACING_MIN,
-  clampLayoutSpacing,
 } from "@/domain/persistence/mapDocumentLayoutSpacing";
 
-export { clampLayoutSpacing };
-
 export function clampLayoutSpacingValue(value: number): number {
```

`components/layout/LayoutSpacingControl.tsx`

```diff
@@
 
-import {
-  clampLayoutSpacing,
-  clampLayoutSpacingValue,
-} from "@/components/layout/layoutSpacingClamp";
+import { clampLayoutSpacingValue } from "@/components/layout/layoutSpacingClamp";
 import { useDisclosurePanel } from "@/components/layout/useDisclosurePanel";
 import { resolveLayoutSpacing } from "@/domain/nodes/nodeMapLayoutContext";
+import { clampLayoutSpacing } from "@/domain/persistence/mapDocumentLayoutSpacing";
 import type { LayoutSpacing } from "@/types/layoutSpacing";
```

`components/layout/MapLibraryNoticeRegion.tsx`

```diff
@@ import type { OperationNotice, ShellNotice } from "@/types/operationNotice";
 
-export type { ShellNotice };
-
 type MapLibraryNoticeRegionProps = {
```

- [ ] テストの `import` を直す。`clampLayoutSpacing` の `describe` は、期待値を変えずに domain のテストへ移す。`clampLayoutSpacingValue` の側は残す

`components/map/__tests__/MapStage.test.tsx`

```diff
@@ import {
 import { Application, Graphics } from "pixi.js";
-import { MapStage, type MapStageViewportHandle } from "@/components/map/MapStage";
+import { MapStage } from "@/components/map/MapStage";
+import type { MapStageViewportHandle } from "@/types/viewport";
 import {
```

`components/map/__tests__/MapEditor.dialogs.test.tsx`

```diff
@@ describe("必須 Dialog の dynamic", () => {
     expect(editorSource).toContain(
-      'import type { MapCommentsDialogFilter } from "@/components/layout/MapCommentsDialog"',
+      'import type { MapCommentsDialogFilter } from "@/types/mapCommentsDialog"',
     );
```

`components/layout/__tests__/MapLibraryNoticeRegion.test.tsx`

```diff
@@
 import { act, render, screen } from "@testing-library/react";
-import {
-  MapLibraryNoticeRegion,
-  type ShellNotice,
-} from "@/components/layout/MapLibraryNoticeRegion";
+import { MapLibraryNoticeRegion } from "@/components/layout/MapLibraryNoticeRegion";
+import type { ShellNotice } from "@/types/operationNotice";
 
```

`components/layout/__tests__/layoutSpacingClamp.test.ts`

```diff
@@
-import {
-  clampLayoutSpacing,
-  clampLayoutSpacingValue,
-} from "@/components/layout/layoutSpacingClamp";
+import { clampLayoutSpacingValue } from "@/components/layout/layoutSpacingClamp";
 
@@ describe("clampLayoutSpacingValue", () => {
   });
-});
-
-describe("clampLayoutSpacing", () => {
-  it("各フィールドをクリップする", () => {
-    expect(clampLayoutSpacing({ childGap: 3, siblingGap: 500 })).toEqual({
-      childGap: 8,
-      siblingGap: 400,
-    });
-  });
 });
```

`domain/persistence/__tests__/mapDocumentLayoutSpacing.test.ts`

```diff
@@ import {
   areLayoutSpacingEqual,
+  clampLayoutSpacing,
   DEFAULT_LAYOUT_SPACING,
@@ describe("areLayoutSpacingEqual", () => {
   });
-});
+});
+
+describe("clampLayoutSpacing", () => {
+  it("各フィールドをクリップする", () => {
+    expect(clampLayoutSpacing({ childGap: 3, siblingGap: 500 })).toEqual({
+      childGap: 8,
+      siblingGap: 400,
+    });
+  });
+});
```

- [ ] レビューで確かめる: `MapCommentsDialog` を静的に読み込んでいないこと（型だけの `import`）。表に無い再 export（`hooks/` のものなど）に触っていないこと
- [ ] 終わりの検証

## Task 15: 使われていない props・状態・条件を消す（項目 12 の後半）

**Files:**
- 変更 `components/outline/OutlineEditor.tsx`・`components/map/MapEditor.tsx`・`components/collab/CollabJoinShell.tsx`・`CollabEditorPage.tsx`・`createCollabJoinStorageSession.ts`・`components/layout/ShareDialog.tsx`・`NodeCustomAttributesSection.tsx`
- テスト `components/outline/__tests__/OutlineEditor.test.tsx`・`components/collab/CollabJoinShell.test.tsx`・`components/collab/__tests__/CollabEditorPage.test.tsx`。変えずに通すもの: `components/collab/createCollabJoinStorageSession.test.ts`（flush の登録と解除、バックアップの切り替え）・`components/layout/__tests__/ShareDialog.test.tsx`・`NodeCustomAttributesSection.test.tsx`・`NodeDetailPanel.test.tsx`、画面全体のテスト

**Interfaces:** 消えるもの: `OutlineEditorProps` の `nodes`、`CollabJoinShellProps` の `shareSessionStatus`

- [ ] テストは足さない。型検査と lint で確かめる。`ShareDialog.test.tsx` の「読み取れないときは作成の導線を出さない」ことのテストが、変更の前後で通ることを確かめる
- [ ] `OutlineEditor` の `nodes` を消す。`MapEditor` の渡す側と、同じ場所にあるミニマップの `viewMode === "map" &&` も消す

`components/outline/OutlineEditor.tsx`

```diff
@@ export type OutlineEditorProps = {
   taskProgress: ReadonlyMap<number, TaskProgress>;
-  nodes: readonly Node[];
   model: OutlineRows;
```

`components/map/MapEditor.tsx`

```diff
@@ export function MapEditor({
           canvas={viewMode === "outline" ? (
-            <OutlineEditor learnDisplay={learnDisplay} nodes={nodes} taskProgress={taskProgress} model={outlineModel} selectedNodeId={selectedNodeId}
+            <OutlineEditor learnDisplay={learnDisplay} taskProgress={taskProgress} model={outlineModel} selectedNodeId={selectedNodeId}
               documentRevision={documentRevision} enabled={editorShortcutsEnabled || learningActive} actions={outlineActions}
@@ export function MapEditor({
               />
-              {viewMode === "map" && uiPrefs.showMinimap && (
+              {uiPrefs.showMinimap && (
                 <ViewportFrameMinimap
```

- [ ] `OutlineEditor.test.tsx` から、渡している `nodes` をすべて外す（`props` の既定値、`props({ nodes, … })` の各所、`Harness` の中の `<OutlineEditor>`、`view.rerender` の `<OutlineEditor>`、`props({ nodes: [], … })`）。`buildOutlineRows` に渡すノードと期待値は変えない

```tsx
// 前
render(<OutlineEditor {...props({ nodes, model: buildOutlineRows(nodes), selectedNodeId: 1 })} />);
// 後
render(<OutlineEditor {...props({ model: buildOutlineRows(nodes), selectedNodeId: 1 })} />);
```

- [ ] `shareSessionStatus` を消す。`MapEditor` へ `"ready"` を直接渡す所と、`CollabEditorPage` の `"ready"` のときだけ描画する条件は残す。`CollabEditorPage.test.tsx` の、ほかの props とシェルを描画することの確認も残す

`components/collab/CollabJoinShell.tsx`

```diff
@@ export type CollabJoinShellProps = {
   shareSession: NonNullable<ShareSession>;
-  shareSessionStatus: "ready";
   dialogMouseClickedAtRef: RefObject<number | null>;
```

`components/collab/CollabEditorPage.tsx`

```diff
@@ function CollabEditorPageInner({ token }: CollabEditorPageProps) {
       shareSession={session}
-      shareSessionStatus="ready"
       dialogMouseClickedAtRef={dialogMouseClickedAtRef}
```

`components/collab/CollabJoinShell.test.tsx`

```diff
@@ describe("CollabJoinShell", () => {
         shareSession={{ userId: "guest", email: "guest@example.com", displayName: null }}
-        shareSessionStatus="ready"
         dialogMouseClickedAtRef={{ current: null }}
```

`components/collab/__tests__/CollabEditorPage.test.tsx`

```diff
@@ describe("CollabEditorPage", () => {
       shareSession: { userId: "u1", email: "a@example.com", displayName: null },
-      shareSessionStatus: "ready",
       dialogMouseClickedAtRef: ref,
@@ describe("CollabEditorPage", () => {
       shareSession: { userId: "u1", email: "a@example.com", displayName: null },
-      shareSessionStatus: "ready",
     };
```

- [ ] `flushes` を消す。`snapshots` は残す

`components/collab/createCollabJoinStorageSession.ts`

```diff
@@
 import type { MapLibraryStorage } from "@/services/persistence/mapLibraryStorage";
-import type {
-  MapBackupSnapshot,
-  MapFlushResult,
-  MapStorageSession,
-} from "@/types/mapStorageSession";
+import type { MapBackupSnapshot, MapStorageSession } from "@/types/mapStorageSession";
 
@@ export function createCollabJoinStorageSession(token: string): MapStorageSession
   let body: string | null = EMPTY_DOCUMENT_JSON;
-  const flushes = new Set<() => MapFlushResult>();
   const snapshots = new Set<() => MapBackupSnapshot>();
@@ export function createCollabJoinStorageSession(token: string): MapStorageSession
     },
-    registerFlush: (flush) => {
-      flushes.add(flush);
-      return () => {
-        flushes.delete(flush);
-      };
-    },
+    registerFlush: () => () => {},
     registerBackupSnapshot: (snapshot) => {
```

- [ ] `ShareDialog` の `mutationsBlocked` を消す。上のコメントは `metaReadError` の宣言へ移し、使っている 8 か所の `disabled` から `|| mutationsBlocked` を外す。`metaReadError` の分岐は残す

`components/layout/ShareDialog.tsx`

```diff
@@ export function ShareDialog({
   const loggedIn = !sessionPending && shareSession !== null;
+  /** 読取失敗時は共有開始・更新・リンク操作・解除を止める（未共有導線に倒さない） */
   const metaReadError = localMeta.status === "read-error";
   const isShared = localMeta.status === "present";
-  /** 読取失敗時は共有開始・更新・リンク操作・解除を止める（未共有導線に倒さない） */
-  const mutationsBlocked = metaReadError;
   const links = listState === "ready"
@@ export function ShareDialog({
                 // list 未取得（loading/error）では既存共有の有無が分からず二重作成を誘発するため ready のみ可
-                disabled={busy || listState !== "ready" || mutationsBlocked}
+                disabled={busy || listState !== "ready"}
                 onClick={() => {
@@ export function ShareDialog({
                   className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-100"
-                  disabled={busy || mutationsBlocked}
+                  disabled={busy}
                   onClick={() => {
@@ export function ShareDialog({
                   className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-100"
-                  disabled={busy || mutationsBlocked}
+                  disabled={busy}
                   onClick={() => {
@@ export function ShareDialog({
                   className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-100"
-                  disabled={busy || mutationsBlocked}
+                  disabled={busy}
                   onClick={() => {
@@ export function ShareDialog({
                   className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-100"
-                  disabled={busy || mutationsBlocked}
+                  disabled={busy}
                   onClick={() => {
@@ export function ShareDialog({
                         className="rounded bg-zinc-100 px-2 py-1 text-xs disabled:opacity-60 dark:bg-zinc-700"
-                        disabled={busy || mutationsBlocked}
+                        disabled={busy}
                         aria-label={`${link.revoked ? SHARE_MESSAGES.retryDisconnect : SHARE_MESSAGES.revokeLink}（${formatShareLinkPermissionLabel(link.permission)} / ${link.createdAt} / ${link.id}）`}
@@ export function ShareDialog({
                           // 権限を解釈できないリンクは再発行させない（失効だけ押せる）
-                          disabled={busy || mutationsBlocked || link.permission === null}
+                          disabled={busy || link.permission === null}
                           aria-label={`${SHARE_MESSAGES.reissueLink}（${formatShareLinkPermissionLabel(link.permission)} / ${link.createdAt} / ${link.id}）`}
@@ export function ShareDialog({
                   className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 disabled:opacity-60 dark:bg-red-950 dark:text-red-200"
-                  disabled={busy || mutationsBlocked}
+                  disabled={busy}
                   onClick={() => {
```

- [ ] 要約の、同じ文字列を返す分岐をまとめる

`components/layout/NodeCustomAttributesSection.tsx`

```diff
@@ export function NodeCustomAttributesSection({
               ? `${attribute.name}（選択: ${attribute.value}）`
-              : attribute.type === "date"
-                ? `${attribute.name}（${attribute.value}）`
-                : `${attribute.name}（${attribute.value}）`;
+              : `${attribute.name}（${attribute.value}）`;
             const generation = getAttributeGeneration(nameComparisonKey(attribute.name));
```

- [ ] レビューで確かめる: `mutationsBlocked` を使っていた 8 か所が、すべて `metaReadError` が偽のときだけ描画される側にあること。ミニマップが、マップ表示の分岐の中にあること
- [ ] 終わりの検証

## Task 16: 文書と検証

**Files:** 変更 `docs/architecture/components.md`・`state.md`・`sharing.md`・`rendering.md`・`hooks.md`・`exchange.md`・`outline.md`・`domain.md`、`docs/specifications/features.md`・`api.md`、`docs/testing/browser-test-cases.md`、`ROADMAP.md`、`docs/roadmap-history.md`、古い名前が残る `client/src` のコメントとテストの題名

件数は書かない。`docs/superpowers/` は当時の記録なので変えない。

- [ ] `docs/architecture/components.md`「UI Layer」
  - `MapLibraryDialog.tsx` の項: 「属性とセレクタの対応は `mapLibraryListButtons.ts`」を `mapLibraryFocusTargets.ts` に直し、フォーカス先を探すのは `resolveMapLibraryFocusElement.ts`、当てるのと見つからないときの代わりはダイアログ、と足す
  - `MapLibraryListScreen.tsx` などの画面の項: 3 画面で共有するボタンと入力欄の見た目は `mapFolderScreenControls.ts`、ダブルクリックの抑止（`guardSingleClick`。ほかの画面のボタンでも使う）は `guardSingleClick.ts`、に直す
  - `suppressBackupRestoreActionKey.ts` の項: 名前を `suppressRepeatedOrImeActivationKey.ts` にし、「マップ一覧の各画面のボタンで、押し続けと変換中の Enter・Space を止める」に直す
  - `mapLibraryListButtons.ts` の項: 名前を `mapLibraryFocusTargets.ts` にし、ゴミ箱の行の操作と、一覧の操作のボタン（リンク切れ・ゴミ箱・バックアップ・復元・空にする・一覧に戻る）の属性とセレクタも扱うことを書く
  - `NodeDetailPanel.tsx` の項（右パネルの節の説明）: `NodeDetailTarget.tsx`（対象ノードの表示。タグ・リンク・出典・メモ・イラスト）、`NodeItemLimitStatus.tsx`（件数と上限の案内。タグ・リンク・出典・マップ間リンク）、`useSingleInputAttributeForm.ts`（タグとリンクの追加フォームの下書き・エラー・フォーカス）を足す
  - `LabelTextStyleControl.tsx` の項の次に、`useDisclosurePanel.ts`（ドックの開閉パネルの状態。選択が消えるか無効になったら閉じる〔L-214〕。文字・配置間隔・編集ロック・整列・グリッドが使う）を足す
  - `NodeContextMenu.tsx` などの項: `nodeContextMenuItems.ts`（項目の並びと数の正本）を足す。「176×44px クランプ配置」を、「幅は固定、高さは項目の最大の数から求めた寸法でのクランプ配置」に直す
  - `MapImageExportControls.tsx` の項の次に、`labelWithDisabledReason.ts`（無効のボタンの名前を「名前（理由）」にする。書き出しの各ボタン・書き出しの対象・共有・コメント・共同編集の開始が使う）を足す
- [ ] `docs/architecture/state.md` のタグとリンクの「責務の分担」: 「表示とフォームの状態は `NodeLinksSection`」を「フォームの状態は `useSingleInputAttributeForm`、表示は `NodeLinksSection`」に直す。タグも同じ形に直す。出典の節は変えない
- [ ] `docs/architecture/sharing.md` の UI の項: マップとアウトラインの折りたたみは `useShareNodeCollapse` が持ち（状態はビューごと）、親子の関係が壊れた文書では全部を表示する、と足す
- [ ] `docs/architecture/rendering.md` のコンテキストメニューの説明: 「固定サイズ `176×44px`」を、幅は `NODE_CONTEXT_MENU_WIDTH` で固定、高さは項目の最大の数から求める（`NODE_CONTEXT_MENU_SIZE`）、に直し、範囲の式も `container.width - NODE_CONTEXT_MENU_SIZE.width`・`container.height - NODE_CONTEXT_MENU_SIZE.height` にする
- [ ] `docs/architecture/hooks.md` の `useMapImageExport.ts` などの項の次に、`useMapEditorExport.ts`（書き出しの対象〔全件・表示中・選択〕の状態と、対象のノードの計算、各形式のフックの配線。選んだ範囲の JSON は押すまで作らない。交換形式には祖先を足したノード、箇条書きには対象だけを渡す）を足す
- [ ] `docs/architecture/exchange.md`: `useExchangeExport`（祖先を足したノードとマップ名）を配線するのは `useMapEditorExport`、`useExchangeImport` を配線するのは今と同じ `MapEditor`、に直す
- [ ] `docs/architecture/outline.md` の「アウトライン書き出し」の節: `useOutlineExport` を呼ぶのは `useMapEditorExport`、渡すのは、書き出しの対象で絞り、対象に無い親を外したノード（`exportDocumentNodes`）と現在のマップ名、に直す。行のモデルを渡す、`displayNodes`・`visibleNodeIds` は渡さず正本の全件を扱う、という前から実際と違う説明を消す。保存失敗・保護モードでも書き出せることは残す
- [ ] `docs/architecture/domain.md` の `mapDocumentEditGuards.ts` の項: `resolveDocumentProtection`（`storageMode` と `conflictState` から、編集を止める 3 つの理由を求める）を足す
- [ ] `docs/specifications/features.md`
  - ノードコンテキストメニューの詳細仕様: 寸法を、幅は `220px` で固定、高さは項目の最大の数から求める（`nodeContextMenuItems.ts` の並びが正本）に直す。位置の式の `176`・`44` を `NODE_CONTEXT_MENU_SIZE.width`・`NODE_CONTEXT_MENU_SIZE.height` に直す
  - 28.7 節の検証範囲: `mapLibraryListButtons.test.ts` を `mapLibraryFocusTargets.test.ts` に直す
- [ ] `docs/specifications/api.md`
  - 14.4 節: `suppressBackupRestoreActionKey` を `suppressRepeatedOrImeActivationKey` に直す
  - 11 節: `MapEditor` が `outlineModel` を渡すという説明を、`useMapEditorExport` が、書き出しの対象で絞り、対象に無い親を外したノード（`exportDocumentNodes`）を `mapName` とともに `useOutlineExport` へ渡す、に直す。「表示用 `displayNodes` と `visibleNodeIds` は入力に使いません」を消す。`useOutlineExport({ model, mapName, downloadText? })` を `useOutlineExport({ nodes, mapName, downloadText? })` に直す
  - 10.2 節: `OutlineEditor` の必須 props の一覧から `nodes` を外し、前から抜けている `learnDisplay` と `taskProgress` を足す。同じ節の `useOutlineLabelDraft`・`useOutlineEditorActions` の `nodes` は残す
  - 18.2 節: `resolveExchangeExportNodes` の結果を `useExchangeExport` に渡すのは `useMapEditorExport`、に直す
- [ ] `docs/testing/browser-test-cases.md`: H-38 の「メニュー（176 × 44px）」を「メニュー（幅は 220px。高さは項目の最大の数から求める）」に、イラストの項目の確認の「幅 176px」を「幅 220px」に直す（`NODE_CONTEXT_MENU_WIDTH` は 220）
- [ ] 「書き出しは常に全件」という、前から実際と違う説明を、形式ごとに使える書き出しの対象（全件・表示中・選択）に合わせて直す: `features.md` の画面の操作の一覧・6.3 節の冒頭・10.3 節、`README.md`、`client/README.md`、`docs/README.md`、`docs/specifications/data-model.md`、`docs/architecture/state.md` の折りたたみの節、`docs/architecture/outline.md` の冒頭。`browser-test-cases.md` の F-10・N-04・W-01 には、対象を「全件」にする条件を足す
- [ ] 変えないと決めたものに触っていないことを確かめる: `overview.md` の依存表と `share/` の行、`state.md` の出典・関連線とグループ・「文書の入れ替え」、`hooks.md` のコンテキストメニューの開閉とキーの登録、`features.md` の 1.2 節・書き出しの対象・38.2 節（長押し）、`api.md` の関連線とグループ・配置の様式の `NodeContextMenu.tsx` の説明と 18.3 節、`data-model.md` のエクスポートの形式とフックの型、`docs/development/`
- [ ] 消した・改名した名前を、`docs/architecture/`・`docs/specifications/`・`docs/development/`・`docs/testing/`・`client/README.md`・`client/src`（コメントとテストの題名も）で検索する（`docs/superpowers/` と `docs/roadmap-history.md` の過去の記録は変えない）
  - 単語の全体が一致する検索で 0 件になるもの: `itemClassName`・`autoFocusTarget`・`illustrationVisible`・`branchLayoutItemCount`（Task 1）、`exportLabel`（Task 8）、`AppSettingsDialogModal`・`DockCustomizeDialogModal`・`skipRestoreFocusRef`（Task 9）、`handleSubmitClick`（Task 10）、`suppressBackupRestoreActionKey`（Task 11）、`mapLibraryListButtons`・`resolveFocusElement`（Task 12）、`mutationsBlocked`（Task 15）
  - 場所を限れば 0 件になるもの: `guardInput` は `components/map/`（Task 2）、`flushes` は `components/collab/`（Task 15。`testing/createTestStorageSession.ts` のものは別）、`wasOpenRef` は `AppSettingsDialog.tsx` と `DockCustomizeDialog.tsx`（Task 9。ほかの部品のものは別）、`isAtLimit` は `NodeTagsSection.tsx`・`NodeLinksSection.tsx`・`NodeSourcesSection.tsx`・`NodeMapLinksSection.tsx`（Task 5）、「`LockControls` と同型」「Phase 24 オーバーレイ同期と同型」は `components/layout/`（Task 7）、`176×44` と `outlineModel` は `docs/architecture/` と `docs/specifications/`（Task 16）
  - 名前は残るので、説明している処理が移っていないかを 1 件ずつ見るもの: `mapFolderScreenControls`・`guardSingleClick`（Task 10）、`BRANCH_DIRECTION_ITEMS`・`BRANCH_LAYOUT_MENU_ITEM_COUNT`（Task 1）、`LIBRARY_ACTION_BY_TARGET`・`queryLibraryAction`（Task 12）、`exchangeClosedNodes`・`exportDocumentNodes`・`useExchangeExport`・`useOutlineExport`（Task 4）、`initialFocusRef`（Task 9）、`shareSessionStatus` と `OutlineEditor` の props の `nodes`（Task 15）、`clampLayoutSpacing`・`MapStageViewportHandle`・`MapCommentsDialogFilter`・`EditorViewMode`・`TouchLongPressContextRequest`・`ShellNotice`・`PixiRuntime`（Task 14）
- [ ] `ROADMAP.md`
  - 「最終更新」を 2026-12-28 にする
  - 「現在地」の最初の項目を、この変更の内容に替える: 「`client/src/components` の規則の写し（右クリックメニューの項目、書き出しの対象、ドックの開閉、フォーカス先など）を 1 か所にまとめ、使われていない props と型の再 export を消した。画面の見た目、文言、操作の結果、保存する内容は変えていない（#229）。」
  - リファクタリングの項目を、「リファクタリングの続きとして、全体の再調査が残っている。」に直す。ほかの項目は変えない
- [ ] `docs/roadmap-history.md` の「改善と検証の記録」の先頭へ、今の現在地の #228 の内容を移す: 「#228 で、`client/src/hooks` の処理の重複（枝を写す手順、保護モードへの移行、ダイアログの画面の遷移など）を 1 か所にまとめ、変わる理由の違う処理をファイルごとに分けた。画面の動作、保存する値、通信の内容、Undo の単位は変えていない。」。履歴に「PR #228」「PR #229」があるので、かんばんの番号には「PR」を付けない
- [ ] `client` で `node ../.claude/dev-flow/unused.cjs` を実行し、始める前と比べて、循環が 0 件のままで、使われない export が増えていないことを確かめる
- [ ] この変更で足した固定のテストの準備をまとめて見直し、同じ準備の写しがあれば、そのファイルの補助にまとめる。`NodeLinksSection.test.tsx`（Task 5・6）は、2 つのタスクが続けて足すので必ず見る。期待値と件数は変えない。準備を変えたら、そのタスクの「壊す確認」をやり直す
- [ ] `client` で `npm run verify` を実行し、始める前との件数の違いを、足したテスト・移したテスト・消したテストで説明できることを確かめる
