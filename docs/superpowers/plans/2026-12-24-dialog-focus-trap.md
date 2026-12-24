# #183 ダイアログのフォーカス制御 実装計画

設計: [2026-12-24-dialog-focus-trap.md](../specs/2026-12-24-dialog-focus-trap.md)

## Global Constraints

- 設計の R1〜R6 を満たす。`useDialogFocusTrap.ts` は変えない。共通のダイアログの枠は作らない。
- 文言・見た目・状態遷移は変えない。ただし、設計 R4 の復習カードのパネル内の通知の表示は除く。既存のダイアログのフォーカス復帰は変えない（#189）。
- テストを先に書いて RED を確認してから実装する。コミットはしない（後の手順で行う）。
- 層の規則: `components` から `hooks`・`domain` は参照してよい。逆向きの import を作らない。
- 知見: L-408（押し続け・ダブルクリックの続き）、L-1211（背後のショートカット）、L-951（`inert` 中の復帰）、L-397（フォーカス中の要素の取り外し）。

## Task 1: 復帰のフックと3つのダイアログ

対象: `client/src/components/layout/`

- [x] `__tests__/useDialogReturnFocus.test.tsx`、`__tests__/LearnResetProgressDialog.test.tsx`、`__tests__/CollabPublishConfirmDialog.test.tsx` を新設し、`__tests__/LearnReviewCardsPanel.test.tsx` に追加する。ケースは設計の「検証」の部品のテスト全件。どのダイアログも閉じた状態から `rerender` で開く。フックは、`skipReturnFocus` の後に閉じると戻さず、もう一度開いて閉じると戻ることも確かめる。
- [x] `client/src/components/map/__tests__/MapEditorLearn.test.tsx` に、学習の2つを閉じた後、開いたボタンへフォーカスが戻るテストを追加する。ここまでの RED を確認する。
- [x] `useDialogReturnFocus.ts` を作る。
- [x] 3つのダイアログを外側と内側（`…Modal`）に分け、R1・R2・R6 を実装する。

Interfaces:

```ts
// useDialogReturnFocus.ts
export function useDialogReturnFocus(options: {
  open: boolean;
  fallbackRef: RefObject<HTMLElement | null>;
}): {
  /** 内側の部品が、初期フォーカスを当てる直前に呼ぶ。開いてから2回目以降の呼び出しは無視する */
  captureReturnFocus: () => void;
  /** 続けて別のダイアログを開くときに呼ぶ。次に閉じたときの1回だけ戻さない */
  skipReturnFocus: () => void;
};
```

- 学習の2つの props に `onMouseClick: () => void`（必須）と `returnFocusFallbackRef: RefObject<HTMLElement | null>` を足す。
- 公開確認の props に `returnFocusFallbackRef: RefObject<HTMLElement | null>` を足す。`onConfirm` の前に `skipReturnFocus` を呼ぶ。

`MapEditor.tsx` の呼び出しには、型が通るように同じタスクで新しい props を渡す（学習: `learnModeButtonRef`、公開確認: `exportButtonRef`、`onMouseClick` は他のダイアログと同じ記録の関数）。

- [x] `client/src/components/map/MapEditorDockSlots.tsx` の「復習カード」「進捗をリセット」に `preventRepeatedActivationClick` を付け、`MapEditorLearn.test.tsx` で `repeat` の Enter が止まることを確かめる。

## Task 2: 復習カードのキー操作

対象: `client/src/hooks/useLearnReviewCardsKeyboard.ts` とテスト、`MapEditorLearn.test.tsx`

- [x] 既存の「ボタンフォーカス中はキーを奪わない」を、Space は奪わない・`←`/`→` は働く、の2件に改める。
- [x] `MapEditorLearn.test.tsx` に、復習カードを開いた直後の `→` で「1 / 2」から「2 / 2」に変わるテストを追加する。カードが2枚以上できるよう、子を2つ以上持つマップを使う。RED を確認する。
- [x] R3 を実装する。

Interfaces: フックの引数は変えない。

## Task 3: MapEditor の配線

対象: `client/src/components/map/MapEditor.tsx`、`client/src/components/layout/LearnReviewCardsPanel.tsx`、`client/src/hooks/useMapEditorLearn.ts` とテスト（`MapEditorLearn.test.tsx`、`LearnReviewCardsPanel.test.tsx`、`useMapEditorLearn.test.ts`、新設の `MapEditorCollabPublishConfirm.test.tsx`）

- [x] `MapEditorLearn.test.tsx` に、学習の2つを開いている間だけ根が `inert` になるテストを追加する。
- [x] `MapEditorCollabPublishConfirm.test.tsx` に、公開確認の表示中の `inert`、他のダイアログ（`shareDialogOpen`）・シェルのダイアログ（`shortcutsEnabled`）・学習中は出ず、終わると出ることのテストを書く。ここまでの RED を確認する。
  - `MapEditorCollabLock.test.tsx` と同じ形で `useMapEditorCollab` をモックし、`options.onAskPublishAfterEnd` を捕まえて `act` の中で呼ぶ。セッションは終了後と同じ `idle` にする（`active` だと学習を開始できない）。
  - Lock のテストの `renderEditor` は `active` 時の push を待つので流用しない。
- [x] R4: 根の `inert` の条件に、学習の2つの開閉を足す。
- [x] R5: 公開確認を表示するかを1つの値 `collabPublishConfirmVisible` に導出し、`open` と `editorShortcutsEnabled` の両方で使う。今の `editorShortcutsEnabled` の条件から `collabInputBlocked` を除いた部分を先に変数にし、`collabPublishConfirmVisible` はその変数と要求の積、`editorShortcutsEnabled` はその変数・`collabInputBlocked === null`・`!collabPublishConfirmVisible` の積にする（プレゼン中は `editorModalsBlockEditing` に含まれる）。
- [x] R4 の通知: 復習カードの生成の失敗を、パネル内に常設した `role="status"` に出す。テストを先に書いて RED を確認する。
  - `LearnReviewCardsPanel` に `notice` と `noticeSequence` を足し、`useReannouncedNotice` で、同じ文言が続いても一度空にして入れ直す。`notice` が null になったら文言を消す。
  - `useMapEditorLearn` は、通知を出すたびに増える `learnNoticeSequence` を返す。`handleOpenLearnReviewCards` は、開けたときに前の通知を消す。`useRevisionScopedNotice` は変えない。
  - テスト: 失敗の文言が `inert` の外のパネル内に出る、続けて失敗すると入れ直す、`notice` が null になると消える、開く前の通知はパネルに出ない。

Interfaces: Task 1 の props を使う。公開の型は変えない。

## Task 4: 検証と文書

- [x] `client` で `npm run verify`。
- [x] ブラウザで学習リセットと復習カードをキーボードだけで開閉し、Escape・Tab・Space・矢印・閉じた後のフォーカスを確かめる。
- [x] `docs/architecture/components.md` に3つのダイアログと `useDialogReturnFocus` を記し、`dialogClickCapture` の使用箇所を直す。`docs/architecture/learning.md` に、学習のダイアログを開いている間だけ根が `inert` になることを記す。
- [x] `ROADMAP.md` の「現在地」と「最終更新」を更新し、前回の完了項目（#176）を `docs/roadmap-history.md` の先頭へ移す。Phase と次の項目は変えない。
