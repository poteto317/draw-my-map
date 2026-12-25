# カード #199 実装プラン: ドラッグ中の描画回数・保存用 JSON の二重変換・初期 JS の量の見直し

- 設計書: `docs/superpowers/specs/2026-12-25-perf-drag-json-initial-js.md`
- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/199?project=draw-my-map
- 実行方式: サブエージェント駆動（`AGENTS.md` 準拠。1 タスクずつ新しい実装サブエージェントを起動し、完了ごとに別のサブエージェントで二段階レビューを行う）

## Global Constraints

- すべての返答・コメント・ドキュメント・テスト名は日本語で書く。
- 設計書 §2 の採用基準に従い、**3 項目は別々に計測・判断**し、基準を満たす項目だけを残す。基準未達の項目はコード変更を戻して見送る。
- 計測用の一時スクリプトは検証終了後に削除し、リポジトリに残さない。
- 画面の動作と保存する JSON 文字列は 1 バイトも変えない。
- コミットは行わない（後続の `commit-ja` で採用した項目ごとにコミットを分ける）。

---

## Task 1: 項目 1（ドラッグ中の `MapEditor` 描画回数）の計測・原因特定・改善判断

**手順**:
1. 3,000 ノードのマップを Jest + Testing Library（非 StrictMode）でマウントし、初回マウント後にカウンタをリセットしたうえで、1 コマごとに個別の `act` で `moveNode` 相当の座標更新を 10 コマ連続実行し、`MapEditor` 関数本体の呼び出し回数を計測する（一時テストまたはスクリプトを使用）。
2. 1 コマあたり複数回呼ばれている場合、原因となっている hook / `setState` / `useEffect`（例: `useNodeProjection`, `useHeldWhile` など）を特定する。
3. 不要なやり直しがあれば修正し、同一条件で再計測する。
   - **20% 以上削減**できれば変更を残し、回帰を防ぐテストを追加する。
   - **20% 未満**または既に 1 コマ 1 回であれば変更を戻し「見送り」とする。
4. 一時計測ファイルを削除し、変更を残した場合は対象テストの通過を確認する。

**報告すること**:
- 変更前後の呼び出し回数（10 コマ合計および 1 コマ平均）、削減率
- 複数回呼ばれていた原因（または 1 コマ 1 回だった事実）
- 採用／見送りの判定

---

## Task 2: 項目 2（保存用 JSON の二重変換）の計測・実装・検証

**手順**:
1. **TDD（RED）**: `client/src/domain/persistence/__tests__/mapDocumentEncoder.test.ts` に、`encodeMapDocumentJson(nodes, layoutMode, options)` の出力が `serializeMapDocument(createMapDocument(nodes, layoutMode, options))` と 1 バイト単位で完全一致するテストを追加し、失敗を確認する。あわせて `client/src/domain/persistence/__tests__/mapDocumentCodec.test.ts` に再公開の確認を追加する。
2. **GREEN**:
   - `client/src/domain/persistence/mapDocumentEncoder.ts`: `MapDocumentOptions` 型エイリアス（既存の `Pick<MapDocumentV3, ...>`）を切り出し、`encodeMapDocumentJson(nodes: readonly Node[], layoutMode: NodeLayoutMode, options?: MapDocumentOptions): string` を追加（`projectMapDocument` を 1 回だけ呼び、`${JSON.stringify(..., null, 2)}\n` を返す）。`serializeMapDocument` は変更しない。
   - `client/src/domain/persistence/mapDocumentCodec.ts`: `encodeMapDocumentJson` を再公開する。
   - 本番 4 ファイル・6 箇所（`useMapPersistence.ts`, `MapEditor.tsx`, `mapBranchExtract.ts` × 2, `mapBranchTransfer.ts` × 2）を `encodeMapDocumentJson` へ置換し、未使用になった import を削除する（`mapBranchTransfer.ts` の 42 行目では `createMapDocument([], "manual")` を残すため `serializeMapDocument` のみ削除）。
3. **同一プロセス計測**: 同一 Node プロセス・同一スクリプト内で、3,000 ノード・1,000 ノードのそれぞれについて、ウォームアップ後に変更前（`serializeMapDocument(createMapDocument(...))`）と変更後（`encodeMapDocumentJson(...)`）を 30 回ずつ実行し、中央値（ms）と短縮率を比較する。
   - 3,000 ノード中央値が **20% 以上短縮** されれば採用（変更を残す）。
   - 未達であれば変更を戻し「見送り」とする。
4. **検証**: 変更を残した場合は `cd client && npx jest src/domain/persistence/__tests__/mapDocumentEncoder.test.ts src/domain/persistence/__tests__/mapDocumentCodec.test.ts src/hooks/__tests__/useMapPersistence.test.tsx src/services/persistence/__tests__/mapBranchExtract.test.ts src/services/persistence/__tests__/mapBranchTransfer.test.ts` および `MapEditor` 関連の JSON 書き出しテスト（`src/components/map/__tests__/MapEditor.export.test.tsx` 等、`encodeMapDocumentJson` を使うテスト）を実行する。

**報告すること**:
- 3,000 件 / 1,000 件の変更前後の中央値（ms）と短縮率
- 1 バイト一致テストの結果
- 採用／見送りの判定

---

## Task 3: 項目 3（初期表示の JS の量）の計測・内訳調査・改善判断

**手順**:
1. **ベースライン計測**: `cd client && npm run build` 後の `client/.next/server/app/index.html` が参照する `<script src="/_next/static/chunks/...">` について、ユニークなチャンクの本数・生サイズ合計（KB, 1 KB = 1,024 bytes）・gzip サイズ合計（KB）・最大チャンクサイズ（KB）を計測する。
2. 最大チャンク（`0kenuvul8hred.js` 等）に含まれる、初期表示で開いていない**未遅延**のコンポーネント（`OutlineEditor`, `MapPrintDialog`, `MapLibraryDialog`, `MapEditorLearnDialogs` 内の `LearnResetProgressDialog`・`LearnReviewCardsPanel`, `CommandPaletteDialog` / `CrossMapSearchDialog` の枠本体等）の内訳を調査する（`MapEditorNodeDialogs`・`MapEditorTourDialog`・`BrokenMapLinksDialog` は既に遅延化済み）。
3. 開くまで不要なコンポーネントのうち効果が大きいものを、`LazyEditorDialogs.tsx` / `dynamicChunkLoading` と同じ方針で遅延読み込み化する（`MapPrintControls` 自体は静的依存に保つなど既存契約を壊さない）。
4. **事後計測**: `cd client && npm run build` を再実行し、同じスクリプトで生サイズ合計・gzip サイズ合計・最大チャンクサイズを比較する。
   - **生サイズで 50 KB 以上、または 5% 以上削減** できれば採用（変更を残す）。
   - 満たさない場合は変更を戻し「見送り」とする。
5. 変更を残した場合は、関連テスト（変更したダイアログ・コンポーネントのテスト、`mockNextDynamicSync` を使うテスト、およびダイアログ開閉・フォーカス戻しの退行がないことを確認するテスト）を実行して通過を確認する。

**報告すること**:
- 変更前後のチャンク本数・生合計（KB）・gzip 合計（KB）・最大チャンク（KB）・削減量と削減率
- 遅延読み込み化した対象（または見送り理由）
- 採用／見送りの判定

---

## Task 4: 設計書への計測結果記録と `ROADMAP.md` / `docs/roadmap-history.md` 更新

**対象ファイル**:
- `docs/superpowers/specs/2026-12-25-perf-drag-json-initial-js.md`: §3 の表に 3 項目すべての計測結果・採用／見送り判断を追記する。
- `ROADMAP.md`: 「現在地」の #198 の行を #199 の結果（採用した項目と見送った項目）に更新する。最終更新は `2026-12-25` のまま、チェックボックスは変えない。
- `docs/roadmap-history.md`: `## 改善と検証の記録` の先頭（#197 の前）に #198 の 1 行を移動する（重複なし）。

---

## 最終検証（全タスク完了後）

`cd client && npm run verify` を実行し、すべての項目が通過することを確認する（もし `npm test -- --runInBand` がこの環境で既知の exit 139 segfault になった場合のみ、`tailwind:scan && lint && test:layers && typecheck && npm test -- --maxWorkers=2 && npm run build` で全項目通過を確認し、PR 本文にその旨を明記する）。
PR 作成時には、設計書 §3 の計測結果表（3 項目すべての変更前後計測値と採用・見送りの判断）を PR 本文へそのまま転記する。
