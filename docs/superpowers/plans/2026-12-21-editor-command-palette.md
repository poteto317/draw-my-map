# #151 コマンドパレットの配線
## Global Constraints
同名設計書に従う。既存テスト変更禁止。clientでテスト先行しREDを確認後に実装。型安全な入力と明示的な依存を維持し、無関係な整形を避ける。
## Task 1 フック抽出
- src/hooks/__tests__/useMapEditorCommandPalette.test.tsx に renderHook で可否・絞り込み、即時実行、表示変更、ダイアログ起動、拒否、再描画後の状態と操作更新を検証するテストを書く。
- src/components/map/MapEditor.tsx から設計対象を src/hooks/useMapEditorCommandPalette.ts に切り出す。状態・操作をグループ化し、既存の純関数や実行処理を利用。パレット外との状態共有とフォーカス復帰、#149の即時入力・遅延表示を維持する。
- wc -l で3,003行以下を確認。関連Jest（MapEditorとパレット）、型検査、対象lintを通す。
- Interfaces: MapEditorの公開APIは不変。新しいhookと単体テスト、呼び出し元は一緒にコミット。変更後の行数を引き継ぐ。
## Task 2 記録
ROADMAP.md の現在地・該当項目に抽出結果と行数を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
