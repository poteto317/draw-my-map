# 書き出し処理の読み込みを分ける実装計画

**目的**　[かんばん #216](https://scrum-board-ajs5phscdq-an.a.run.app/items/216?project=5) と[設計](../specs/2026-12-29-lazy-export-codecs-design.md) に沿い、書き出しの実体を `/` の初期 JS から外し、削減量を測る。

**構成**　Next.js のクライアントフックから、操作を受けたときに `import()` する。既存の印刷用の読み込みとテストを参考にする。パスの起点はリポジトリ直下、npm のコマンドは `client` で実行する。

## Global Constraints

- Node.js 24、既存の React、TypeScript、Jest と配布設定を使う。テストを先に書いて失敗を確認し、最小限の変更で通す。テストの除外、待ち時間の引き延ばし、新たな依存は使わない。コミットは親が行う。
- `useMapEditorExport` の公開操作、対象範囲、注入できる関数、既存の通知、保存形式と安全対策を維持する。処理が必要になる前の取得や、他形式の一律の無効化をしない。取り込み側の区切り文字の推定を移す作業は #221 に残す。
- マップ名と対象は操作時の値を使う。後から別マップへ移ったときは、遅れて完了・失敗した処理から保存も通知もしない（L-1594）。StrictMode での再セットアップ後にも動くようにする（L-469）。失敗を捕捉し、次の操作を可能にする。

## Review Focus

1. 実行時の静的 import や再エクスポートで初期 JS に実体が残っていないか、ソースとビルド成果物の両方で調べる。型の参照と実行時の参照を区別する。
2. 非同期化で PNG の同時実行防止、書き出し内容、ダウンロードと通知の順序、空・上限超過時の扱いが崩れないか確認する（L-653、L-931）。

### Task 1: 画像を操作時に生成する

**Files**　`client/src/hooks/` の `useMapSvgExport.ts`、`useMapHtmlExport.ts`、`useMapPngExport.ts` と共通の書き出し用補助処理、`client/src/services/imageExport/` の PNG 上限エラーと寸法計算、対応するテスト。同期の完了を前提にした `client/src/app/__tests__/pageCollapse.test.tsx` などの結合テストを含む。

**Interfaces**　SVG・HTML は `() => void`、PNG は `() => Promise<void>`。注入した生成関数はこれまでどおり同期で呼ぶ。マップ破棄の判定が共通なら書き出し用フックにまとめ、Task 2 からも使えるようにする。

- [x] フックのテストに、静的な読み込みの検出、初回操作までの未取得、操作時の値、読み込み中の破棄、失敗からの復帰、PNG の連打を追加する。変更前に失敗を確認する。
- [x] SVG 生成、単体 HTML 生成、PNG 変換をそれぞれ必要時に取得する。上限エラー型を軽いモジュールに分け、PNG 用 SVG の計算前の上限判定と既存のエラー識別を保つ。PNG の実行中フラグを最初の待機前に確保し、成功・失敗とも解除する。
- [x] `npm test -- --runInBand useMapSvgExport useMapHtmlExport useMapPngExport useMapImageExport mapCanvasPngEncoder mapPngRasterizer createMapSvgExport createStandaloneHtmlExport MapEditor.export pageCollapse` と変更した結合テストで、操作の結果まで確認する。

### Task 2: 交換形式とアウトラインを操作時に整形する

**Files**　`client/src/hooks/useExchangeExport.ts`、`client/src/hooks/useOutlineExport.ts`、`client/src/domain/exchange/` の `encodeExchangeExport.ts`、`csvTsvCodec.ts`、書き出しと共有列定義のモジュール。対応するテストと `client/src/` 配下で旧エンコーダーの参照や同期完了を前提にするテスト。

**Interfaces**　Task 1 の破棄判定を必要に応じて使う。OPML・CSV・TSV と Markdown・箇条書きはそれぞれ `() => void`。交換形式には祖先を含め、アウトラインでは範囲外の親を外した既存のノード集合を渡す。

- [x] 初期読み込みを防ぐ検査に加え、操作時の対象と名前、失敗・再試行・破棄、各書式の内容を検証する。変更前に遅延読み込みのテストで失敗を確認する。
- [x] CSV・TSV の書き出し専用処理を取り込み側のモジュールから分け、列定義は共用する。古い実行時参照は残さず、タグのエスケープ、式の無害化、復元方法を保つ。
- [x] 交換形式のエンコードとアウトラインの整形を操作時に読み込む。表示用の行構築は共有する。読み込みからダウンロードまで失敗を捕捉して既存の通知を使い、上限と構造の検査を保つ。
- [x] `npm test -- --runInBand useExchangeExport useOutlineExport useMapEditorExport csvTsvCodec encodeExchangeExport outlineExport useExchangeImport MapEditorExchange MapEditorOutline pageOutlineEditor` と変更したテストを実行する。親が `npm run build` 後の初期 JS と各形式の出力を照合し、測定値を Task 3 に渡す。

### Task 3: 仕様と測定結果を記録してロードマップを更新する

**Files**　`docs/architecture/` の描画・交換形式・フックなどの該当箇所、`docs/specifications/features.md`、`docs/specifications/api.md`、`docs/specifications/data-model.md` の PNG の関数型の説明、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 と Task 2 の実際の読み込み時点と操作の完了条件、親が検証した変更前後のチャンクとサイズを使用する。

- [x] 同期完了や古いモジュールを示す仕様と設計を実装に揃える。取り込み経路と書き出し経路を区別する。履歴には #216、設計、比較元、計測環境と方法、非圧縮と gzip のバイト数、初期チャンクから外れた処理を記録する。
- [x] ロードマップの最終更新・現在地・該当項目を合わせ、進行中の Phase、次の未完了項目、本番準備の保留を維持する。リンクと `git diff --check` を確認する。
- [x] 親が PR 作成前とマージ前に `npm ci` と `npm run verify` を実行する。両方の本番ビルドで `/` の実ファイル、初期チャンクと遅延チャンクの内容、計測値を照合する。
