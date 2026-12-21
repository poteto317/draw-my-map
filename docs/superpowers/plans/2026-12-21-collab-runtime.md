# #156 共同編集ランタイム
## Global Constraints
同名設計書に従う。既存テスト変更禁止。clientでRED確認後に実装。関連Jest・型検査・対象lintを実行。既存イベント順序、依存注入、最新のコールバック、接続の世代管理、公開型とYjs遅延読込を維持。行数稼ぎの圧縮は禁止。
## Task 1 ランタイムとフック
- src/services/collab/__tests__/collabSessionRuntime.test.ts にReactなしで二重開始・遅い接続・参加者と所有者の後始末・再試行などを検証するテストを書く。
- src/services/collab/collabSessionRuntime.ts と必要な責務別の補助モジュールに接続・世代・進行中件数・後始末・操作の共通処理を分離する。開始系の排他を共通化し、退出・終了では共通の処理をまとめつつ flushPendingUpdates と encodeEndUpdate の違いを保つ。
- src/hooks/useMapEditorCollab.ts は500行以下の接続役にし、WS生成関数と遅延importerは既存の静的検査どおりフック側から注入し、公開API、StrictModeでの解放と再開、#147の挙動を既存テストで検証。
- Interfaces: 外部APIは維持し、ランタイムとテスト、フックを整合した単位でコミット。実測行数を引き継ぐ。
## Task 2 記録
ROADMAP.md の現在地・該当項目に分離結果と行数を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
