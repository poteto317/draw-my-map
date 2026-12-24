# 箇条書きとファイルの取り込みの、プレビュー画面と確定の処理を共通化する 実装計画

> サブエージェント駆動（`superpowers:subagent-driven-development`）で進める。

**Goal:** 2 つのプレビュー画面と確定の処理の写しを 1 つにまとめ、食い違い（親が見つからないときの選択と、長いラベルの折り返し）を無くす。

**設計:** `docs/superpowers/specs/2026-12-24-forest-import-preview-unification.md`

## Global Constraints

- ダイアログ（`OutlineImportDialog`・`ExchangeImportDialog`）から見た 2 つの画面の props と、2 つのフックの戻り値を変えない。
- 既存のテストの期待値は変えない。
- TDD。コメントは日本語で、理由が分かりにくい点だけ書く。今あるコメントは、処理と一緒に共通側へ移す。
- コミットはメインセッションが行う。

## Task 1: 共通のプレビュー画面

**Files:**

- Create: `client/src/components/layout/ForestImportPreviewScreen.tsx`、`client/src/components/layout/__tests__/importPreviewScreens.test.tsx`
- Modify: `client/src/components/layout/OutlineImportPreviewScreen.tsx`、`ExchangeImportPreviewScreen.tsx`、`OutlineImportDialog.tsx`、`ExchangeImportDialog.tsx`、`outlineParentCandidate.ts`（同じディレクトリ。ダイアログは型の import 元だけ）、`client/src/domain/exchange/exchangeMessages.ts`

**Interfaces:**

```ts
type ForestImportPreviewScreenProps = {
  headingId: string; summaryId: string; warningsId: string;
  summary: string;
  warnings: readonly string[]; // 「注意: 」は共通の画面が付ける
  preview: OutlinePreview;
  parentCandidate: OutlineParentCandidate; // outlineParentCandidate.ts から
  target: OutlineImportTarget;
  onTargetChange: (target: OutlineImportTarget) => void;
  onSubmit: () => void; onBack: () => void;
  regionRef: Ref<HTMLDivElement>;
};
```

- [x] 2 つの画面を同じ表から描画するテストを書き、ファイルの取り込みの「親が見つからない」と「長いラベルの折り返し」だけが失敗することを確かめる。
- [x] 共通の画面を作り、2 つの画面は要約と警告を組み立てて渡すだけにする。使われなくなる `EXCHANGE_ROOT_TARGET_LABEL` を `exchangeMessages.ts` から消す。
- [x] 押し続けの防止・ダブルクリックの防止・折り返しの指定・`disabled` の追加を 1 つずつ壊し、両方の画面のテストが失敗することを確かめて戻す。

## Task 2: 確定の共通部分

**Files:**

- Create: `client/src/hooks/submitForestImport.ts`、`client/src/hooks/__tests__/submitForestImport.test.ts`
- Modify: `client/src/hooks/useOutlineImport.ts`、`client/src/hooks/useExchangeImport.ts`

**Interfaces:**

```ts
submitForestImport(input: {
  items: readonly ForestItem[]; // insertForest の引数の型に合わせる
  placement: ForestImportPlacement;
  parentCandidateId: number | null;
  parentCandidateStale: boolean;
  insertForest: (items, target: ForestInsertionTarget) => …; // 2 つのフックの options と同じ型
  expandNodes: (ids: readonly number[]) => void; // 同上
}): { ok: true; count: number } | { ok: false; reason: ForestInsertionFailureReason }
```

- [x] `submitForestImport` のテストを書き、関数が無いことで失敗するのを確かめる。
- [x] 関数を作り、2 つの `submit` を「画面の確認 → `submitForestImport` → 通知と状態の更新」にする。
- [x] `submitForestImport.ts` を次のように 1 つずつ壊し、挙げたテストが失敗することを確かめて戻す。
  - 成功の判定を外して展開する: 「子・候補の ID あり・挿入が失敗」
  - `placement` を見ずに `parentCandidateId` を展開する: 「ルート・候補の ID あり・挿入が成功」
  - `parentCandidateStale` に常に `false` を渡す: 「子・候補の ID あり・マップの置き換わり・挿入の代役は成功を返す」（挿入を呼ばないことも確かめる）

## Task 3: 文書と全体の検証

- [x] 実ブラウザの幅 375px 程度で、空白もハイフンも無い半角の `W` 40 文字の親ラベルを使い、両方の画面でラベルの行の `scrollWidth <= clientWidth` になることを確かめる。折り返しの class を外すとはみ出すことも確かめる。
- [x] 設計書の「文書」のとおりに更新する。`ROADMAP.md` と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行する。
