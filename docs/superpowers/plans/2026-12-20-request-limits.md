# #137 入力上限

## Global Constraints
同日の request-limits 設計を守る。処理ごとにテストを先に書き RED を確認する。認証順、既存の全既読、終了・再開上限、バイナリ形式を維持する。

## Task 1 入力上限の実装
- handleShareNotificationsApi で ids の50/51件を検証し、超過時には既読更新せず400にする。
- handleCollabApi の退避と CollabRoom の seed は既存の制限付きリーダーと文書上限を利用する。上限ちょうど、長さ申告超過、実測超過と保存・反映なしをテストする。
- 関連 Jest、Worker テスト・型検査を実行し docs/specifications/api.md に反映する。コミットは既読と共同編集をテスト込みで分ける。
- Interfaces は既読上限50件、退避とseedの上限2 MiB。超過時は順に400、413。

## Task 2 ROADMAP.md
Task 1 の Interfaces と一致する完了記録、現在地、進行中 Phase、次の未完了項目、最終更新を確認・更新する。親が client の npm run verify を行う。
