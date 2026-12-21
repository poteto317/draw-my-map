# #173 回帰テスト追加
## Global Constraints
同名設計書全件。本体変更なし。実データ、外部サービスは使わない。親が client で npm run verify を実行。
## Task 1 テスト
client/src/server/collab/__tests__/handleCollabApi.test.ts で同名設計全ケースを実行。既存のメモリストア、実サービス、maxBodyBytes を使いテーブル駆動で応答と副作用を確認。
テスト先行。対象ガード等の一時変異で RED を確認し、変異のみ復元して関連 Jest --runInBand で成功を確認。
Interfaces: 追加ケースと結果。公開 API 変更なし。
## Task 2 ROADMAP
Task 1 で確認した範囲のみ ROADMAP.md の現在地と日付に反映し、前回の完了項目を docs/roadmap-history.md に移す。Phase と次項目は維持。git diff --check。
