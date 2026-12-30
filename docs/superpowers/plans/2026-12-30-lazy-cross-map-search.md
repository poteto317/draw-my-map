# 全マップ検索本体の遅延読み込み実装計画

**目的**　[かんばん #218](https://scrum-board-ajs5phscdq-an.a.run.app/items/218?project=5) と[設計](../specs/2026-12-30-lazy-cross-map-search-design.md) に沿って、検索の入口を維持しながら初期 JS から本体を外す。

**構成**　`client/src/components` 配下を中心に、共通の動的読み込みと失敗時の表示を使う。ボタンからの先読みは軽量なモジュールにまとめる。npm のコマンドは `client` で実行する。

## Global Constraints

- Node.js 24、Next.js App Router、既存の Jest と Testing Library を使う。新しい依存は追加しない。テストを先に追加し、変更前の失敗を確認する。
- 常設のボタン、Ctrl/Cmd+Shift+F とパレット、検索対象の更新、保護モード、検索規則、結果リストの分割は維持する。ボタンにフォーカスを戻す判断は既存の `useCrossMapDialogs` に任せる（L-827）。検索中と待機中に背面の編集を動かさない（L-1211）。マウスの連続操作とキーの長押しに注意する（L-408）。
- 本体と結果を値として静的に読み込まず、閉じている間は描画しない（L-7522、L-7523）。先読みの失敗は捕捉し、本体実行時の失敗は利用者へ伝え、閉じてから再マウントで読み直せるようにする（L-7520、L-7840、L-8264）。実際に開いた後の固有要素とフォーカスを検証する（L-716）。
- 1タスクごとに別の担当者が実装し、仕様・品質のレビューを通してから次へ進む。親が設計と計画、実装とテスト、文書の順に分けてコミットする。

## Review Focus

1. 初期 JS に本体を残す値の依存がないか。結果だけを先に分けた #149 の読み込み境界を維持できているか。初期表示と利用意図に応じた先読みを区別できているか。
2. 遅い回線、失敗、再度の起動で操作を失わず、通常の閉鎖と結果選択とでフォーカスの行き先が異なるか。

### Task 1: 本体の読み込みを分け、開閉と復帰を保つ

**Files**　`client/src/components/layout/` の `CrossMapSearchDialog.tsx`、`preloadDialogs.ts` と必要なら `DynamicFailedDialog.tsx` および対応テスト、`client/src/components/map/` の `MapEditor.tsx`、`MapEditorCrossMapDialogs.tsx`、`LazyEditorDialogs.tsx` と必要な待機表示、同階層の `__tests__/`、`client/src/testing/mockNextDynamicSync.ts`。

**Interfaces**　`CrossMapSearchDialogProps` と既存の開閉フックを維持する。本体は `LazyEditorDialogs` 経由、先読みは `preloadDialogs` 経由とする。待機表示はこの検索だけに適用し、既存の `onClose` を呼ぶ。

- [x] `hasRuntimeImport`、同期モックのローダー呼び出し、App Router の動的読み込みを使い分けて回帰テストを書く。既存の静的依存と、閉じたとき・開いたときの読み込みの違いを検出して RED を確認する。入力にフォーカスする成功例、待機中の中止と遅着、先読み失敗、本体の読み込みエラーから閉じて再マウントする経路も検査する。待機・失敗の両方でマウスの記録、ダブルクリックの続き、長押しを検査する。待機中の初期フォーカス・背面遮断と復帰したボタンでの長押しも確認する。
- [x] 静的な参照を除去し、ボタンの pointerenter と focus で本体と結果を先読みする。本体用と結果用に動的 import を行う関数を各 1 つ用意し、先読みと実表示で共有する。失敗を吸収するのは先読み側だけにする。`retryableDynamic` と `next/dynamic` で本体を解決し、読み込み失敗を `DynamicFailedDialog` に渡す。検索専用の Context を通して待機時の表示に `onClose` と `onMouseClick` を渡す。フォーカストラップを使い、閉じるボタンに初期フォーカスを移す。閉じるボタンと Escape で中止できるようにする。本体と同じ `handleDialogClickCapture` と `preventRepeatedActivationClick` を利用し、フォーカスが戻った起動ボタンでも長押しで再度開かないようにする。ほかのダイアログへの影響は避ける。同期テスト用の対応表に実際の名前を登録する。
- [x] `npm test -- --runInBand CrossMapSearch LazyEditorDialogs MapEditor.dialogs DialogResultsFailure MapEditorCommandPalette MapEditorDialogMouseClick MapEditorPresentation DynamicFailedDialog` と追加分を実行し、GREEN とフォーカスの確認結果を報告する。親が本番ビルドと Chrome の動作を変更前後で照合し、先読み後の再取得の有無を含む結果を Task 2 に渡す。

### Task 2: 読み込みの境界と実測を記録し ROADMAP.md を更新する

**Files**　`docs/architecture/components.md`、`docs/specifications/features.md`、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 の開閉・先読み・失敗時の動作と親による計測結果を使う。

- [x] コンポーネント設計と仕様に本体・結果の読み分けと待機・失敗時の操作を反映する。履歴には測定条件、初期 JS の生バイト数とファイル別 gzip 合計、読み込みの分離、Chrome の操作で確認した範囲を残す。
- [x] ロードマップの最終更新日、完了項目、現在地を更新する。進行中の Phase、次の未完了項目、履歴へのリンクを保持する。#205 の未実施項目を完了にしない。参照と `git diff --check` を確認する。

全タスクのレビュー後、親が `npm ci` と `npm run verify` を実行し、マージ前にも同じ検証と初期 JS の計測を繰り返す。
