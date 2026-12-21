# #169 共同編集の拒否分岐
## Global Constraints
同名設計書全件。テスト追加のみ。本物の外部サービスを呼ばない。親が client で npm run verify を実行。
## Task 1 拒否テスト
client/src/server/collab/__tests__/ に既存 fixture を活用し設計書の全ケースを追加。実装前の RED は対象ガードの一時変異で新テストの失敗を確認し、本体を元に戻す。既存参加者・成果物を用意し呼出前後を値で比較。競合は completeSession 時に状態を変え、再取得と一時キーの削除を確認。Jest --runInBand --coverage で対象分岐の通過を確認。
Interfaces: 新テストの対象と検証結果。公開 API 変更なし。
## Task 2 ROADMAP
Task 1 で確認した範囲のみ ROADMAP.md の現在地と日付に反映し、#166 を docs/roadmap-history.md に移す。Phase と次項目は維持。git diff --check。
