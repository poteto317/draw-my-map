# 5. テスト設計と品質保証

[設計概要と依存関係に戻る](overview.md)

Draw My Map では、レイヤードアーキテクチャの利点を最大限に活かした**多層的な自動テスト戦略**を採用しています。

## 5.1 レイヤー別テスト方針と Jest 設定

- **Jest テスト環境設定**:
  - `client/jest.config.ts`: `next/jest.js` の `createJestConfig` が返す設定をラップし、`testEnvironment: "jest-environment-jsdom"`、`globalSetup: "<rootDir>/jest.globalSetup.ts"`、`setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"]`、パスエイリアス解決 `moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" }` に加え、`transformIgnorePatterns` を `["^.+\\.module\\.(css|sass|scss)$"]` に設定して `react-markdown` / `remark-gfm` 等の ESM パッケージを SWC 変換に通しています。
  - `client/jest.globalSetup.ts`: Jest の親プロセスでテストの環境を作る前に 1 回だけ走り、`process.env.TZ = "Asia/Tokyo"` を設定します。親の環境変数を引き継ぐ並列のワーカーと `--runInBand` の両方で、ホストの時間帯によらず Asia/Tokyo で動きます。テストファイルで `process.env.TZ` を書いても、Jest はファイルごとに `process.env` の写しを渡すので効きません。時間帯に依存してはいけない処理のテストは、ローカルの getter を spy で差し替えて個別に固定します。
  - `client/jest.setup.ts`: `import "@testing-library/jest-dom";` を読み込み、DOM マッチャーを全テストで利用可能にしています。

| レイヤー | テスト種別 | 主なツール | 検証内容・目標 |
| :--- | :--- | :--- | :--- |
| **Domain** | 単体テスト (Unit) | Jest | - 外部依存ゼロの純粋関数テスト。<br/>- ツリー探索、幾何計算、ベジェ曲線、境界矩形、JSON Codec、SVG 生成等を網羅的に検証（未到達になりやすい箇所は、`switch` の網羅性を型で保証する `never` の分岐や、数値のオーバーフローに備えた防御的な分岐）。 |
| **Services** | 単体・モックテスト | Jest | - `localStorage` の書き込み失敗（容量超過）ハンドリング。<br/>- `File.text()`（`Blob.prototype.text()`）、Fetch API、オフスクリーン Canvas、`HTMLImageElement`、`URL.createObjectURL` / `revokeObjectURL` のモックを用いた境界値検証。 |
| **Server** | 統合テスト (Integration) | Jest | - `handleIllustrationRequest` の入力検証、正常系、Cloudflare エラー（400, 422, 429, 502, 503）および NSFW 誤判定リトライ動作の検証。<br/>- Route Handler（`route.ts`）は、グローバルの `fetch` を `jest.spyOn` で差し替え、環境変数から本物の Cloudflare の実装までの配線（URL・認証ヘッダー・翻訳の有無）を外部通信なしで検証。 |
| **Hooks** | フック単体・結合テスト | `@testing-library/react` | - `renderHook` を用いた状態遷移、デバウンス、自動レイアウト連動、リセット動作の検証。 |
| **Components** | 統合テスト (Integration) | React Testing Library + Pixi / MapStage Test Harnesses | - ユーザー操作（クリック、ドラッグ、ショートカット、IME 入力）に対するイベント発火と状態更新の結合検証。 |
| **App（ページ）** | 結合テスト (Integration) | React Testing Library + `src/app/testing/` | - `src/app/__tests__/page*.test.tsx`。`Home` から `useMapLibrary`・`MapEditor`・`MapStage`・`localStorage` までを本物で通し、Pixi・ダウンロード・画像化だけを差し替えて、機能ごとの操作 → 状態 → 表示・保存の流れを検証。<br/>- `pageSaveReload.test.tsx` は、編集 → 自動保存 → 再読み込み（アンマウントして同じ `localStorage` で描画し直す）の往復を検証する。追加したノード・重要度・配置モードと JSON の読み込みの内容が戻り、履歴は引き継がないこと、折りたたみと表示の絞り込みは保存しないこと、開いているマップの削除と、保存待ちの間の切り替え（flush）が再読み込み後も保たれること。 |

---

## 5.2 テストハーネスと共通フィクスチャの階層設計

Pixi.js は WebGL / Canvas コンテキストを必要とするため、通常の Node.js / jsdom 環境ではそのまま初期化できません。Draw My Map ではテストの粒度に応じて **専用テストハーネス**、**ツリー編集ショートカットの target の補助**と **共通テストヘルパー**を明確に使い分けています。

### 1. Pixi シーン描画単体テスト用ハーネス (`src/services/pixi/testing/pixiTestHarness.ts`)
- **役割**: `createMapSceneRenderer`（保持レンダラーを作る入口）、`renderMapNodes`、`renderMapEdges`（いずれも保持レイヤーを 1 回だけ更新する一括描画のラッパー）など、`src/services/pixi/` 内の描画関数を React コンポーネントから切り離して単体検証するための軽量スタブハーネス（`createPixiTestHarness`）です。
- **提供するモック**: `stage`（`removeChildren`, `addChild`）および Pixi コンストラクタ群（`Graphics`, `Text`, `Container`, `Sprite`, `Texture`）の Jest モックを提供し、`containers` や `containerHandlers` 配列を通じて矩形・ベジェ曲線描画、テキスト・スプライト配置、ノード別ポインタハンドラ登録（`on("pointerdown", ...)`）を直接検証します。

### 2. `MapStage` 統合テスト用ランタイム (`src/components/map/testing/mapStageTestRuntime.tsx`)
- **役割**: `<MapStage />` コンポーネントと React フック群・DOM オーバーレイの統合動作をヘッドレスに検証するための共有ランタイムです。
- **提供するユーティリティ**:
  - `createMockPixiModule()`: `pixi.js` モジュールの `Application`（非同期 `init` / `destroy` / `canvas` / `screen: 800×600`）、`Graphics`、`Text`、`Container`、および `mockStage` を一括生成。
  - `pointer(globalX, globalY, options)`: `composedPath`・`shiftKey`・`button` 等を備えたステージポインタイベント（`MockPointerEvent`）を生成し、`mockStageHandlers` や `mockNodePointerHandlers` を介してドラッグパン・ノード移動・Shift+ドラッグ接続をシミュレート。
  - `renderReady(ui)`: `MapStage` をレンダーし、`usePixiApplication` の非同期 `Application.init()` マイクロタスク完了まで `act` 内で待機。
  - `mockStageBounds(container, left, top)`: ステージ DOM 要素の `getBoundingClientRect`（800×600）をモック。
  - `lastWorldContainer()` / `resetMapStageTestRuntime()`: 最新の `worldContainer` の取得、および各テストケース間のモック状態・ハンドラのリセット。

### 3. 自動整列統合テスト用ハーネス (`src/components/map/testing/AutoLayoutMapStageHarness.tsx`)
- **役割**: `useNodes` フック（`layoutMode: "auto"`）と `<MapStage />` を実際に結合し、初期ルートノード生成・選択・自動整列モード移行後のキーボード操作やステージ操作による状態変化を `<output data-testid="node-state">` / `<output data-testid="selected-node-id">` 経由で統合検証するハーネスコンポーネントです。

### 4. ツリー編集ショートカットの target の補助 (`src/components/map/testing/treeEditShortcutTargets.ts`)
- **役割**: 兄弟の順序変更・階層の上げ下げ・親の挿入のショートカットの共通ガード（`passesTreeEditShortcutGuard`）の target の条件を確かめる4つのテスト（`treeEditShortcutGuard.test.ts`・`siblingReorderShortcut.test.ts`・`nodeIndentShortcut.test.ts`・`nodeParentInsertionShortcut.test.ts`）で共有する、キー入力の送り先の要素の補助です。
- **提供するユーティリティ**: `insideOf(tag, attributes)`（指定した要素の内側の span）、`buttonInsideMarkedElement()`（目印 `TREE_EDIT_SHORTCUT_BUTTON_ATTRIBUTE` 付きの div の中の、目印の無い button）。

### 5. アプリケーション共通テストヘルパー (`src/testing/`)
- `src/testing/createTestNode.ts` (`createTestNode`): デフォルト値（`id: 1, parentId: null, x: 0, y: 0, width: 100, height: 60, label: "", importance: "medium"`）を持ち、任意のフィールドを `Partial<Node>` でオーバーライドできるテスト用ノード生成ファクトリ。
- `src/testing/createTestMapHistoryLease.ts` (`createTestMapHistoryLease`, `createMapHistoryLeaseSpy`): 常に有効な `MapHistoryGroupLease` と、開始・終了・失効を記録する spy を生成する。`onBeginNodeMove` 用の lease が必要なテストで共通に使う。
- `src/testing/createTestStorageSession.ts` (`createTestStorageSession`): フックのテスト用の偽の `MapStorageSession`。書き込みの結果を `saved`・`failed`・`inactive` に切り替えられ（`failed`・`inactive` では本物と同じく書かない）、書けた内容の履歴と flush の登録を記録する。
- `src/testing/mapLibraryTestStorage.ts` (`seedMapLibrary`, `readMapIndex`, `readActiveMapJson`, `activeMapBodyKey`, `createRecordingStorage`): ページのテスト用に、インデックスと本体を書き込む補助、現在のマップの本体を読む補助、書き込み・削除の順序を記録する偽の `Storage`。本体のコードからは使わない。
- `src/testing/jpegFixture.ts` (`createJpegBytes`, `bytesToJpegDataUrl`, `createJpegDataUrl`): 指定した幅・高さと SOF マーカー（デフォルト `0xc0`）を持つ最小構成の JPEG バイナリ配列（SOI + APP0 + SOF + EOI）および `data:image/jpeg;base64,...` Data URL を生成するフィクスチャ。JPEG 寸法解析や Data URL バリデーションの境界値テストで使用されます。
- `src/testing/readBlobText.ts` (`readBlobText`): `Blob` の中身を文字列で読む。jsdom に `Blob.prototype.text` が無いので `FileReader` を使う。
- `src/testing/observePropertyReads.ts` (`observePropertyReads`, `readGrowthOnDoubling`): 配列の要素を包み、項目を読んだ回数を数える。件数を 2 倍にしたときの回数の比も求める。計算量の退行を、時間ではなく操作の回数で確かめるテストで使う。
- `src/testing/shareCommentFixtures.ts` (`createTestShareComment`, `createTestShareCommentThread`, `createTestShareNotification`): 画面とフックのテストで使う、共有のコメント・スレッド・通知の見本。違う項目だけを引数で渡す。サーバーの記録（D1 の行）の見本には使わない。
- `src/testing/mapViewSnapshotCases.ts`: 表示の状態（`MapViewSnapshot`）の項目ごとの不正な値の表。検証の関数と、それを使うツアー・ブックマークのテストで共用する。

---

## 5.3 一括検証パイプライン (`npm run verify`)

コードベースの品質を担保するため、`client/package.json` に統合検証スクリプトが定義されています：

```bash
cd client && npm run verify
```

このコマンドは以下の 6 つのステップを直列実行し、すべてがエラーなく成功することを確認します：
1. `npm run tailwind:scan`: Tailwind CSS v4 のクラススキャン検証。
2. `npm run lint`: ESLint による静的構文解析とルールチェック。
3. `npm run test:layers`: 実際の ESLint 設定で依存方向の許可・禁止と例外を検証。
4. `npm run typecheck`: TypeScript コンパイラ（`tsc --noEmit`）による厳格な型整合性チェック。
5. `npm test -- --runInBand`: Jest による全ユニット・統合テストの実行。
6. `npm run build`: Next.js 本番ビルドの成否確認（SSR・バンドル最適化エラーの早期検出）。
