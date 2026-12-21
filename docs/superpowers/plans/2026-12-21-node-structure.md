# #155 部分木と構造操作
## Global Constraints
同名設計書と #154 の入力方式に従う。既存テスト変更禁止。client の src/hooks で各実装前に専用の __tests__ を追加してRED確認後に抽出。関連Jest、型検査、対象lintを実行。型安全性・公開API・参照安定性を維持する。
## Task 1 部分木
- useNodeSubtreeActions.test.ts でコピー・複製・貼り付け・挿入と失敗時の更新抑止、連続操作を検証。
- useNodeSubtreeActions.ts に部分木の操作と専用型を分離。useNodes.ts で状態取得・適用・採番を渡して戻り値を合成し、既存の型の公開経路を維持する。選択復元は残す。
- Interfaces: useNodes の部分木APIと挿入結果型を維持し、構造操作は未変更。実装とテストを同じコミットにする。
## Task 2 構造
- useNodeStructureActions.test.ts で代表的な構造操作、選択・拒否・履歴への適用を検証。
- useNodeStructureActions.ts に設計書の構造操作と関連型を移し、useNodes.ts でTask 1と同様に合成。既存useNodes.test.tsも実行し wc -l で800行以下を確認。
- Interfaces: 公開API不変。実装とテストを同じコミットにし、行数を引き継ぐ。
## Task 3 記録
ROADMAP.md の現在地・該当項目に分離結果と行数を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
