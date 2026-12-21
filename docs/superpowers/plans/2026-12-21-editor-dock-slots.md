# #152 Dockスロット
## Global Constraints
同名設計書に従う。既存テストは編集しない。clientでRED確認後に実装し、関連Jest・型検査・対象lintを実行。型安全な機能別入力を使い、コンポーネントの同一性とrefを保つ。
## Task 1 Dockの定義と利用側
- src/components/map/__tests__/MapEditorDockSlots.test.tsx に代表的なスロットの表示、操作、更新や非表示を検証するテストを追加。
- src/components/map/MapEditorDockSlots.tsx へ MapEditor.tsx の dockSlotNodes と専用の依存を移す。機能ごとに分け、既存コントロールと buildEditorDockSlots を再利用する。非表示時のnull判定を生成時に維持し、条件付きの操作やrefが変わらないようにする。
- 既存Dock・MapEditorテストを実行し、wc -lでMapEditor.tsx が2,636行以下か確認。
- Interfaces: MapEditorの公開APIは不変。抽出と呼び出し元、テストは同時にコミット。行数を次へ渡す。
## Task 2 記録
ROADMAP.md の現在地・該当項目に分離結果と行数を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
