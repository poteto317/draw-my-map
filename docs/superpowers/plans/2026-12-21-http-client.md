# #161 API 通信
## Global Constraints
同名設計書に従い client/src で実施。各タスク実装前に対応Jest追加・RED確認。関連Jest・型検査・対象lintを実行する。公開関数の互換性と既存のリクエスト内容を維持。責務単位にテスト込みでコミット。親が最後に client で npm run verify。
## Task 1 通信と共有系
services/http に共通処理を実装し services/share の共有・コメント・通知の3クライアントに適用。shareApiClient の公開関数を再エクスポート。共有全操作の通信例外を検証。同期throw・非同期拒否・不正応答・除外数・reason非文字列時のunknownを区別。JSONなしの処理や注入fetchも維持。
Interfaces: 共通リクエストとJSON用ヘルパーの使い方を引き継ぐ。
## Task 2 共同編集API
services/collab/collabApiClient.ts の全操作でTask1共通処理を使い、fetch例外をnetwork-errorにする。全操作の失敗をテスト。本文なし・token付き・バイナリ付きの両分岐と正常系も確認。
Interfaces: CollabApiClient の型は同じ。通信例外は失敗結果で返す。
## Task 3 共同編集の終了と退出
services/collab/collabSessionRuntime.ts の明示的な終了・退出で network-error に対してのみ操作別の結果不明通知を出す。必要に応じて domain/collab のメッセージに追加。既存の世代判定、通常の失敗と再接続を維持。hooks/__tests__ の関連テストで両操作の文言、編集状態維持、成功処理なし、自動再送なし、手動再試行を確認。チケット再発行は network-error で再試行し not-found と区別するテストも確認・補完する。旧セッションの遅延応答が新しい通知を上書きしない回帰テストも確認・補完する。実際の画面の通知経路も確認する。
Interfaces: ユーザー向け挙動と検証結果。
## Task 4 記録
ROADMAP.md の現在地・完了項目・最終更新日・進行中Phase・次項目を確認し更新。
