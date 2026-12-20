# #149 ダイアログ分割
## Global Constraints
同名設計書を満たす。client でテストを先に追加してRED確認後に実装。関連Jest、型検査を実行する。既存テストの意図を保ち、非同期化による待ちだけ調整する。静的な値参照で分割を打ち消さない。
## Task 1 入力と候補の分離
- src/components/layout の CommandPaletteDialog と CrossMapSearchDialog の候補行を別モジュールにして動的に読み込む。入力とダイアログは即時。読み込み中の文字、フォーカス、Escape、候補確定の防止、読込後の操作をテストで固定。検索中の状態とARIA参照にも注意。
- Interfaces: 両ダイアログの既存propsは維持。各結果モジュールの先読み関数を公開し、失敗時の拒否を処理する。
## Task 2 その他のダイアログと先読み
- src/components/map/MapEditor.tsx と入口で設計書の対象を開く時だけ next/dynamic で読み込む。ロード失敗時の表示と閉じる操作を提供し、閉じた後のフォーカスを保つ。主要入口のポインター進入・フォーカスで先読みし、Task 1 の関数も利用。閉じている間の未読込、先読み、開閉や失敗を検証。npm run build の統計を測定する。
- Interfaces: エディター公開APIは不変。測定結果を次に渡す。
## Task 3 記録
- ROADMAP.md の現在地、該当項目、最終更新日を更新。進行中Phase・次の未完了項目を確認。変更前・#113・変更後の初期JS量、入力即時表示と分割範囲を記録。親が client で npm run verify と統計再確認を行う。
