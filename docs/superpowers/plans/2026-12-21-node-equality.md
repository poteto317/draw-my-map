# #158 ノード比較
## Global Constraints
同名設計書に従う。client/src でテスト先行、RED後に実装。既存テスト維持、関連Jest・型検査・対象lint。型逃れや通常保存での無条件解析を避ける。
## Task 1 比較表と利用側
- domain/nodes に全属性の変更見本と空値・欠落・実値・順序差を使ったテストを追加。履歴の変更番号と積み上げ、競合文書比較も検証。
- 全 keyof Node を型で必須にする表と共通関数を作り、domain/history/mapHistory.ts と domain/mapLibrary/mapConflict.ts の個別実装を置換。types/node.ts の手順も更新。
- Interfaces: 共通比較と、空値を許すキーと種類をTask 2から再利用できるようにする。ドメインとテストは同時にコミット。
## Task 2 別タブでの競合検知
- hooks/mapLibrarySession.ts と useStorageConflictMonitor.ts のテストを追加。空値だけの差は両方向で無視し、実変更・削除・不正・未知属性の変更・並べ替えは従来の検知を維持する。
- domain/mapLibrary に保存文書の空値差のみを認識する判定を追加し、保存前の基準値と現在値、イベントの oldValue と newValue で使用。Task 1 の空値定義を再利用し、正規化で他の値の違いを消さない。既存の一致時の高速経路は維持。
- Interfaces: 保存セッションと購読の公開APIは維持。挙動と検証結果を引き継ぐ。
## Task 3 記録
ROADMAP.md の現在地・該当項目に適用範囲を記録。最終更新日・進行中Phase・次項目を確認。親がclientで npm run verify を実行する。
