# #147 再接続の待ち時間
## Global Constraints
同名の設計書を満たす。client でテスト先行、失敗を確認後に実装し、関連 Jest と npm run typecheck を通す。既存の通信仕様・猶予・終端処理を維持する。
## Task 1 待ち時間と再試行
- domain/collab/collabRoomPolicy.ts に定数と純粋関数を追加。単体テストで乱数の上下限、増加、飽和を検証。
- hooks/useMapEditorCollab.ts の再接続処理を変更。セッション内で再発行・WSの失敗を通算し、同期完了でリセットする。タイマーを片付け、再発行の前後で期限と接続の有効性を確認する。
- useMapEditorCollab の既存テストの固定2秒を更新。偽タイマーと制御した乱数で即時・連続失敗・混在・同一接続の error と close の重複を1回と数えること・分散・復帰後リセット・期限を検証する。
- Interfaces: 待ち時間関数は失敗回数と乱数からミリ秒を返す。フック公開APIは変更しない。計算とフックを各テストとともに別コミットにする。
## Task 2 記録
Task 1 の挙動を ROADMAP.md の現在地・該当項目・最終更新に反映し、進行中のPhaseと次の未完了項目を照合。最後に親が client で npm run verify を実行する。
