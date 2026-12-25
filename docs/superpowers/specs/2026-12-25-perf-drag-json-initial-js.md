# カード #199 設計書: ドラッグ中の描画回数・保存用 JSON の二重変換・初期 JS の量の見直し

- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/199?project=draw-my-map
- タイトル: パフォーマンス[小] ドラッグ中の MapEditor の描画回数・保存用 JSON の二重変換・初期 JS の量を見直す
- 作成日: 2026-12-25

## 1. 原則（カードの必須要件）

1. **採用基準は計測する前に確定する**（本設計書 §2）。
2. **3 項目は別々に計測・判断し、採用基準を満たした項目だけをコミットする。** 基準を満たさない項目は変更を戻して見送る。
3. **画面の動作と保存する JSON 文字列は 1 バイトも変えない。**
4. **PR 本文に 3 項目すべての変更前後計測値と採用・見送りの判断を表で記載する。**

## 2. 計測方法・採用基準（計測前に確定）

### 項目 1: ドラッグ中の `MapEditor` 描画回数

- **現状（参考）**: 3,000 件のマップで、10 コマのドラッグの間に `MapEditor` 関数本体が 33 回（1 コマあたり約 3 回）呼ばれるとの調査結果がある。
- **計測方法**:
  - 3,000 ノードのマップを Jest + Testing Library（非 StrictMode）または等価のハーネスでマウントし、初回マウント完了後にカウンタをリセットしたうえで、1 コマごとに個別の `act`（フレーム境界相当）で `moveNode` 相当の座標更新を 10 コマ連続で実行する。
  - 変更前後で同一ハーネス・同一条件を用いて、10 コマの更新中に呼ばれた `MapEditor` 関数本体の呼び出し回数を計測する（初回マウント分は含めない）。
  - 1 コマあたり複数回呼ばれる場合は、どの `setState`・`useEffect`・hook（例: `useNodeProjection` や `useHeldWhile` のレンダー中 `setState`）が再レンダーを起こしているかを特定する。
- **採用基準**:
  - 10 コマ中の `MapEditor` 呼び出し回数が変更前から **20% 以上削減** されること。
  - 既存テスト・ドラッグ動作に退行がないこと。
  - 既に 1 コマ 1 回（削減余地なし）または削減率 20% 未満の場合は **見送り**（コード変更なし）。

### 項目 2: 保存用 JSON の二重変換

- **現状**: 本番コードの以下 4 ファイル・6 箇所で `serializeMapDocument(createMapDocument(...))` と呼び出しており、`projectMapDocument` が全ノードを 2 回変換している。
  - `client/src/hooks/useMapPersistence.ts`（1 箇所）
  - `client/src/components/map/MapEditor.tsx`（1 箇所）
  - `client/src/services/persistence/mapBranchExtract.ts`（2 箇所）
  - `client/src/services/persistence/mapBranchTransfer.ts`（2 箇所）
  （※`mapBranchTransfer.ts` の 42 行目は `createMapDocument` 単体のため対象外）
- **計測方法**:
  - 3,000 ノードと 1,000 ノードの配列を用意し、同一 Node プロセス内でウォームアップ後に複数回（例: 30 回）計測し、中央値（ms）を比較する。
  - 変更前: `serializeMapDocument(createMapDocument(nodes, layoutMode, options))`
  - 変更後: `encodeMapDocumentJson(nodes, layoutMode, options)`
- **採用基準**:
  - 3,000 ノードの中央値が **20% 以上短縮** されること。
  - 出力 JSON 文字列が変更前と **1 バイト単位で完全一致** すること。
  - 満たさない場合は **見送り**（変更を戻す）。
- **改善設計**:
  - `client/src/domain/persistence/mapDocumentEncoder.ts` に `MapDocumentOptions` 型エイリアス（既存の `Pick<MapDocumentV3, "treeDirection" | "layoutSpacing" | "layoutStyle" | "branchLayouts" | "relations" | "groups" | "tour" | "learn">`）を切り出し、`createMapDocument` と `encodeMapDocumentJson(nodes: readonly Node[], layoutMode: NodeLayoutMode, options?: MapDocumentOptions): string` で共有する。
  - `encodeMapDocumentJson` は `projectMapDocument` を 1 回だけ呼んで `${JSON.stringify(..., null, 2)}\n` を返す。
  - `serializeMapDocument` は変換前の文書も受け取るため、既存の変換処理は外さない。
  - `client/src/domain/persistence/mapDocumentCodec.ts` から `encodeMapDocumentJson` を再公開する。
  - 本番の上記 6 箇所のみ `encodeMapDocumentJson` へ置き換える。`mapBranchTransfer.ts` の 42 行目は `createMapDocument([], "manual")` のため残し、`serializeMapDocument` の import のみ削除する。
  - 出力完全一致をテストで固定する。

### 項目 3: 初期表示の JS の量

- **現状（事前調査）**: `client/.next/server/app/index.html` の初期ロード JS チャンクは 14 本・合計 1,605.8 KB（生サイズ）。最大チャンクは `666.8 KB`。
- **計測方法**:
  - 変更前後で `cd client && npm run build` を実行する。
  - `client/.next/server/app/index.html` が参照する `<script src="/_next/static/chunks/...">` のユニークなファイル一覧について、生サイズ合計（KB）・gzip サイズ合計（KB）・最大チャンクサイズ（KB）を同一 Node スクリプトで計測する。
- **採用基準**:
  - 初期ロード JS チャンク合計が **生サイズ（1 KB = 1,024 bytes）で 50 KB 以上、または 5% 以上削減** されること（gzip サイズも参考値として併記する）。
  - 全テスト・`npm run build`・ダイアログ開閉とフォーカス戻しに退行がないこと。
  - 満たさない場合は **見送り**（変更を戻す）。
- **改善候補（未遅延の本体）**:
  - `OutlineEditor`, `MapPrintDialog`, `MapLibraryDialog`, `MapEditorLearnDialogs` 内の `LearnResetProgressDialog`・`LearnReviewCardsPanel`, `CommandPaletteDialog` / `CrossMapSearchDialog` の枠本体など、初期表示では開かれていない未遅延部分の内訳を調べ、削減効果が大きいものだけを既存の `LazyEditorDialogs.tsx` / `dynamicChunkLoading` 方針で遅延読み込み化する。
  - （※`MapEditorNodeDialogs` 内の 5 ダイアログ、`MapEditorTourDialog`、`BrokenMapLinksDialog`、`CommandPaletteResults`、`CrossMapSearchDialog` 候補行は既に遅延読み込み済み）
  - `MapEditor.tsx` の既存契約（`MapPrintControls` 自体は静的依存に保つ等）は壊さない。

## 3. 計測結果と採否（各タスク実行後に追記）

| 項目 | 変更前 | 変更後 | 変化 | 判定 |
| --- | --- | --- | --- | --- |
| 1. ドラッグ中 `MapEditor` 描画回数 | 40 回 / 10 コマ（平均 4.0 回） | 10 回 / 10 コマ（平均 1.0 回） | -75.0%（commit も 20 → 10 回 / -50.0%） | 採用（20% 以上削減） |
| 2. 保存用 JSON 変換時間（3,000 / 1,000 件） | 3,000 件: 1.879 ms（再: 1.640 ms） / 1,000 件: 0.742 ms（再: 0.600 ms） | 3,000 件: 1.409 ms（再: 1.221 ms） / 1,000 件: 0.524 ms（再: 0.429 ms） | 3,000 件: -25.03%（再: -25.55%） / 1,000 件: -29.40%（再: -28.55%）、出力 1 バイト一致 | 採用（20% 以上短縮） |
| 3. 初期 JS チャンク（本数 / 生 / gzip / 最大） | 14 本 / 生 1,606.17 KB / gzip 501.00 KB / 最大 667.01 KB | 14 本 / 生 1,539.78 KB / gzip 480.25 KB / 最大 641.86 KB | 生 -66.39 KB（-4.13%） / gzip -20.75 KB（-4.14%） / 最大 -25.15 KB | 採用（生サイズ 50 KB 以上削減） |

## 4. コミット方針

- 採用した項目だけを項目ごとの `perf` コミットに分けてコミットする。
- 見送った項目のコード変更はコミットに含めない（計測結果・見送り理由のみ本設計書・PR・ロードマップへ記録する）。
