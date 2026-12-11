# エディター初期 JS の分割と遅延読み込み（設計）

- かんばん: #113「パフォーマンス[中] エディターの初期 JS を分割し、共同編集・Markdown・取り込み・ダイアログを遅延読み込みする」
- 作成日: 2026-12-11

## 背景と現状

カード #113 の現状認識を、コードで確かめた。

- `client` に `next/dynamic` は無い。本番の `await import()` は `usePixiApplication.ts:39` の `pixi.js` だけ（マウント後の effect。modulepreload / 先行読み込みは無い）。
- 共同編集は `MapEditor` → `useMapEditorCollab` → `collabDocumentSession` → `mapDocumentYjs` / `collabYjsProtocol` 経由で `yjs`・`y-protocols`・`lib0` が静的に初期グラフへ入る（共同編集を開かなくても）。`CollabControl` と各種ガードは初回描画から `useMapEditorCollab` の戻り値を使うため、**hook モジュール全体の遅延は入口を壊す**。`yjs` を外せるのは `attachWs` 内の `createCollabDocumentSession` 呼び出し境界。
- Markdown プレビューは `NodeNoteMarkdown.tsx` が `react-markdown` / `remark-gfm` を静的 import。`NodeDetailPanel` は常時マウントされる。
- XMind 取り込みは `xmindCodec.ts` の `fflate`。実経路は `MapEditor` → `useExchangeImport` → `parseExchangeContent` → `xmindCodec`。ドックの取り込みボタンは初回から `useExchangeImport().open` を呼ぶため、**hook モジュール自体は初期グラフに残す**。`fflate` を外せるのは hook 内の `parseExchangeContent` / `xmindCodec` の動的 import。`ExchangeImportDialog` は型 import のみ。
- 交換形式の書き出しは `opml` / `csv` / `tsv` のみで `fflate` は無い。
- `MapEditor.tsx` は多数の Dialog を静的 import する。親が常に要素を描くのは `AppSettingsDialog`、`DockCustomizeDialog`、`LearnResetProgressDialog`、`LearnReviewCardsPanel`、`CollabPublishConfirmDialog`（閉じているときは各コンポーネントが `null`）。`MapConflictConfirmDialog` は `{persistence.isConfirmOpen && …}` の内側。
- 印刷: `MapPrintControls` はドックの「PDF・印刷設定」ボタンとダイアログが同一コンポーネントで、`MapEditor` はドック用に毎回要素を作る。ノード 0 件のときはダイアログを開かず `print.start` する。コンポーネント全体を `{open && next/dynamic}` にすると入口ボタンが消える。重い依存は `useMapPrintExport` → `printMapSvg`。
- Next.js 16.4.6 の `npm run build` は Route / First Load JS 表をターミナルに出さない。正本は `client/.next/diagnostics/route-bundle-stats.json` の各 route の `firstLoadUncompressedJsBytes`（非圧縮）。`firstLoadChunkPaths` はハッシュ名のためパッケージ名では検索できない。

## 決めたこと（ユーザー確認・推奨採用）

1. **分割範囲（A）:** 共同編集ランタイム（`createCollabDocumentSession` 境界）、Markdown プレビュー、交換形式の取り込み（パーサ境界）、AI・共有・コメント・印刷などの**開閉 Dialog UI**、および印刷の重いロジックを `next/dynamic` または `import()` で分ける。**交換形式の書き出し（opml/csv/tsv）は今回の分割対象外**。常時出る入口（Collab / 取り込みボタン / 印刷ボタン）を持つ hook・コントロール本体は初期に残し、重い依存だけを遅延する。pixi は modulepreload またはハイドレーション直後の先行読み込み。
2. **遅延 UI（A）:** 既存の Dialog を開く操作で初回だけ短いフォールバック（既存ローディングパターンに合わせる）。機能の見た目は変えない。
3. **完了の測り方（A）:** 分割前後で `cd client && npm run build` 後の `client/.next/diagnostics/route-bundle-stats.json` における route `"/"` の `firstLoadUncompressedJsBytes` を比較し、減少を PR／ROADMAP に記録。加えて必須境界ごとの未使用時非ロードをテストで固定する。

## 要件

1. **共同編集ランタイムを初期チャンクから外す**
   - `yjs` / `y-protocols` / `lib0` およびそれらを直接 import するモジュール（`mapDocumentYjs`、`collabYjsProtocol`、`collabDocumentSession`）が、共同編集を開始するまで（または `/collab/[token]` の入口で必要になるまで）メインのエディター初期グラフに静的に載らないようにする。
   - **境界:** `useMapEditorCollab` の `attachWs`（および同等の開始経路）内で `createCollabDocumentSession` を `import()` する。**`useMapEditorCollab` モジュール自体は静的のまま**（CollabControl・ガードが初回から戻り値を使うため）。
   - **未接続セッションの契約**（値と後始末の正本。leave する条件はここにある）:
     - join の成功値は `participantAdded` を持つ。この join が参加者行を挿入したときだけ true。
     - 未接続の後始末は、所有者はこの開始で作ったセッションを `endSession` する。参加者は `participantAdded === true` のときだけ `leaveSession` する。既参加（別タブ）は leave しない。
     - end/leave が失敗した行は覚え、同じマップの次の開始・再試行では閉じるまで `startSession` / `joinSession` をしない。通知文言は `session-left-open`。
     - 開始・再試行・招待の自動 join は、orphan の await より前に同期の in-flight ロックを取る。
   - 検証: 共同編集未開始の初期表示では `collabDocumentSession` / `yjs` 向けの `import()` が走らないことをテストで固定する（モックした dynamic import の呼び出し回数、または同等）。
   - `/collab/[token]` では必要なら入口で先行読み込みしてよい（初期 `/` を増やすな）。

2. **Markdown プレビューを遅延する**
   - `NodeNoteMarkdown`（`react-markdown` / `remark-gfm`）を `next/dynamic` または同等の動的 import にする。プレビュー表示を開いたとき（`NodeNoteSection` の `activeMode === "preview"`）だけ読む。
   - アウトライン Markdown **書き出し**（自前実装・`react-markdown` 不使用）は対象外でもよい。誤って同じチャンクに載せない。
   - 検証: プレビュー未表示では `react-markdown` チャンクを要求しないことをテストまたは dynamic の未マウントで固定する。

3. **交換形式の取り込み（XMind / fflate 等）を遅延する**
   - `fflate` および XMind デコードが、**取り込み Dialog を開いたとき／ファイル解析が走るとき**まで初期チャンクに入らない。
   - **必須の境界:** `useExchangeImport` 内で `parseExchangeContent` / `xmindCodec` を `import()` する（hook モジュールとドックの入口ボタンは静的のまま）。
   - **書き出し（opml/csv/tsv）は今回対象外。**
   - 検証: 取り込み未開始では `fflate` / `xmindCodec` 向けの `import()` が走らないことをテストで固定する。

4. **ダイアログ群を遅延する**
   - **必須で `next/dynamic` 化する Dialog（開いているときだけ描画できるもの）:**
     - `AiAssistDialog`
     - `ShareDialog`
     - `MapCommentsDialog`
     - `ExchangeImportDialog`（UI チャンクの遅延は必須。`fflate` 除去は要件3のパーサ境界が担う）
   - **印刷:**
     - `MapPrintControls` はドック入口とダイアログが同一コンポーネントのため、**コンポーネント全体の `{open && next/dynamic}` は禁止**（入口ボタンが消える／常時描画だと開く前にチャンクを取る）。
     - 必須の遅延境界は `printMapSvg`（および同等の重い印刷ロジック）を、印刷実行（または設定ダイアログ内で初めて必要になる時点）まで `import()` すること。入口コントロールと `useMapPrintExport` の薄いシェルは静的でよい。
     - 印刷設定ダイアログ部分だけを子コンポーネントに切り出して `next/dynamic` にするのは任意（入口ボタンは静的に残す）。
   - **任意（大きい／初期に不要なら同様に遅延してよい）:** `AppSettingsDialog`、`DockCustomizeDialog`、`LearnResetProgressDialog`、`LearnReviewCardsPanel`、その他 MapEditor 直下の同様の Dialog。遅延するときは `{open && <Dynamic…>}` に寄せる（親が常時描画のまま dynamic にすると閉じてもチャンクを取りうる）。
   - **静的のまま残す例外:**
     - `MapConflictConfirmDialog` — 競合確認の応答遅延を避けるため静的。
     - `CollabPublishConfirmDialog` — 軽い確認 UI。親が常時描画。静的。
     - `MapConflictNotice` — 通知帯。静的。
   - 「常時マウント」の契約定義: **親が閉じている間も React 要素として描くこと**（コンポーネント内部で `null` を返してよい）。
   - 初回オープン時のフォールバックは短く、既存のローディング表示に合わせる（新規の派手なスケルトンは作らない）。

5. **pixi の先行読み込み**
   - 現状のマウント後 `await import("pixi.js")` は維持しつつ、**キャンバス `init` より前に** modulepreload またはハイドレーション直後の `import("pixi.js")` が始まるようにする（手順: ハイドレーション完了を検知する effect または `<link rel="modulepreload">` 相当で、`usePixiApplication` の init より先に読み込み Promise を共有する）。
   - SSR で `window` に触らない制約は守る（overview 記載どおり）。
   - 検証: 先行読み込み用の入口（preload ヘルパまたは effect）が `usePixiApplication` の init 経路より前に `import("pixi.js")` を開始することを、テストまたはコード上の呼び出し順で確認する。現状のマウント後 import だけのままは不合格。

6. **完了条件・計測**
   - **ベースライン:** この変更を含まない同一 lockfile の `main`（または分岐直前）で `cd client && npm run build` を実行し、`client/.next/diagnostics/route-bundle-stats.json` の route `"/"` の `firstLoadUncompressedJsBytes` を記録する。
   - **分割後:** 同じ手順で再計測し、同じキーの値が**減少**していることを PR 本文と ROADMAP に書く（バイト数は実測値。推測禁止）。正本はこの1指標（gzip 合計やターミナル表は使わない）。
   - **境界ごとの合格条件（必須。バイト減少だけでは不足）:**
     - 共同編集未開始: `createCollabDocumentSession` / `yjs` の動的 import が走らない（要件1のテスト）。
     - Markdown プレビュー未表示: `NodeNoteMarkdown` / `react-markdown` を読まない（要件2）。
     - 取り込み未開始: `fflate` / `xmindCodec` の動的 import が走らない（要件3）。
     - 印刷未実行: `printMapSvg` の動的 import が走らない（要件4）。
     - 必須 Dialog（AI・共有・コメント・取り込み）: 閉じているあいだは当該 Dialog チャンクを要求しない（`{open && dynamic}`）。
     - pixi: 要件5の先行読み込み手順が実装されている。
   - 遅延した機能が動くことを手動または既存結合テストで確認する。動的 import 後も既存の MapEditor* テストが通るよう、テストでは必要なら実際のモジュールを読ませる／モック境界を揃える。

7. **文書**
   - `docs/architecture/overview.md` に、初期チャンクから外した境界と pixi 先行読み込みを 1〜2 文で追記（L-203）。
   - ROADMAP「現在地」に #113 完了を記録。削減量は build 実測。実機のモバイル回線計測は未実施でよい。

## 対象外

- Bundle analyzer の常設導入（任意。今回必須にしない）。
- サーバー側・Worker・共有閲覧ページ全体の再設計（共有閲覧の pixi は既存経路を壊さない範囲で同じ先行読み込みを共有してよい）。
- CSS / 画像の最適化、React Compiler の設定変更。
- 機能の見た目・操作手順の変更（遅延の待ち以外）。
- 交換形式の書き出し（opml/csv/tsv）の動的分割。
- `MapPrintControls` / `useMapEditorCollab` / `useExchangeImport` モジュール全体の遅延（常時出る入口を壊すため）。

## 適用する知見

- L-060（省略可能 props で配線漏れを隠さない。dynamic の props 型を落とさない）
- L-203 / L-355（overview・ROADMAP・仕様の追随）
- L-521（レンダー中に不正な副作用を足さない。preload は effect）

## リスクと緩和

- **テストが動的 import で壊れる:** Jest は async 境界を待つ／`next/dynamic` をテストで実体化する既存パターンに合わせる。
- **常時描画 Dialog を遅延してフォーカスや競合 UI が壊れる:** 例外は上記のとおり静的残留。それ以外は `{open && …}` に寄せる。
- **入口付きコントロールを丸ごと dynamic にする:** 印刷・共同編集・取り込みは禁止。重い依存だけを切る。
- **分割しても First Load が減らない:** 静的に再 export している経路が残っていないか確認する。取り込みは Dialog ではなくパーサ境界を必ず切る。
