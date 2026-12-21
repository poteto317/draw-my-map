# #157 マップ一覧操作
## Global Constraints
同名設計書に従う。既存テスト変更禁止。client の src/hooks でテスト先行、RED確認後に実装。関連Jest・型検査・対象lintを実行し、公開型、参照の安定性、保存の手順と失敗時の保護を維持。
## Task 1 共有コンテキストと3フック
- __tests__ に新規テストを追加し、各フックの操作、復元中の排他、セッション更新後の判定、再描画時の操作の安定性を確認する。
- useMapLibrary.ts の共有ref・操作の型を共通コンテキストにし、ゴミ箱と削除、バックアップと復元、枝移動と抽出をそれぞれ useMapLibraryTrashActions、useMapLibraryBackupActions、useMapLibraryBranchActions に分離。既存の一覧操作のテストを実行し、wc -l で700行以下を確認する。
- Interfaces: 公開API不変。各フックと共通型・テスト、呼び出し側を依存順にコミット。行数を次に渡す。
## Task 2 記録
ROADMAP.md の現在地・該当項目に分離結果と行数を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
