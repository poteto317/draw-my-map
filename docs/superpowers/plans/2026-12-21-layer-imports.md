# #162 依存方向
## Global Constraints
同名設計書と docs/architecture/overview.md §2.2 の表・脚注に従う。client 内で挙動・公開画面・外部API不変。既存テストとモック、パスを読む検査も追従し弱めない。各タスク TDD で新しい参照先に先にテストを接続してREDを確認するか、Task1の実規則で対応する違反のREDを確認してから修正。対象の規則・関連Jest・型検査を確認。移動と利用側・テストを同一コミットに含める。テスト専用コードを本体から参照しない。親が状態管理・コミット・最終 client npm run verify を実行する。
## Task 1 ESLint
実際の ESLint 設定に対する自動テストを先に用意しRED確認。8層・例外と禁止、別名/相対、再エクスポート、動的参照、実ファイル適用を検証。client/eslint.config.mjs からローカル規則を有効にする。既存違反は隠さず一覧を /tmp/dmm162-red.txt に記録。既存違反解消後にコミットし、検査を通常の検証経路に組み込む。L-623 参照。
Interfaces: テスト・検査コマンドと違反一覧。
## Task 2 Server
services/share の d1Client、r2Client、externalFetchTimeouts を server/share に移す。利用側と関連テストを更新。
## Task 3 TypesとDomain
mapLearn・mapTourの処理を Domain へ、型は Types に。types/mapStorageSession・mapLibraryDialog が依存する型（MapRestoreOrigin含む）を Types に集約。domain/voice/serverSttSession は STT 実装を注入し hooks 側で既定を提供。
## Task 4 Hooks とUI
src/hooks から UI への例外外の依存を解消。UI型は共用型へ、表示範囲・幾何など純粋な処理は Domain、DOM 操作やコマンド等はHooksなど適切な層へ。components/map/use*.ts が依存する非Pixiヘルパーも対応。Pixi本体とその参照の移動は次タスク。型例外を増やさない。
## Task 5 Pixi
components/map/use*.ts と pixi/usePixiApplication.ts から UI への残る依存を解消。必要な描画・操作実装を services 等へ移す。フック自体は Hooks として維持。Pixiの遅延読み込み・テスト・モックを維持。
## Task 6 App
app/share と app/collab の画面実装を UI 等へ、ルートは維持。脚注の例外を守る。全体lintと実際の違反例での失敗を確認。
## Task 7 記録
実際の移動先・検証に合わせて docs/architecture/overview.md の関連記述と ROADMAP.md の現在地・チェック・日付・進行中Phase・次項目を更新。
## Interfaces
Task 2〜6 は移動先とテスト結果・残違反を引き継ぐ。
