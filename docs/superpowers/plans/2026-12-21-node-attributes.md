# #154 ノード属性操作
## Global Constraints
同名設計書に従う。既存テストは変更しない。clientでテスト先行、RED確認後に実装。関連Jest・型検査・対象lintを実行。既存の公開API・型のimport経路・参照の安定性を維持する。
## Task 1 属性フック抽出
- src/hooks/__tests__/useNodeAttributeActions.test.ts に専用hook単体のテストを追加。連続更新、拒否理由、一括更新、ラベル高さ変更時の自動配置と非構造変更を検証。
- src/hooks/useNodeAttributeActions.ts に設計対象の操作を分離し、現在の状態取得と変更の適用を受け取る。src/hooks/useNodes.ts は属性操作と戻り値型を合成。既存の useNodes.test.ts も実行。
- Interfaces: useNodes の戻り値は不変。新フック、利用側、単体テストをまとめてコミット。
## Task 2 記録
ROADMAP.md の現在地・該当項目に属性操作の分離を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
