# #146 共同編集の D1 往復削減

## Global Constraints
同日の collab-roundtrips 設計を守る。Jest で先に RED を確認する。既存の参加資格・接続数と参加人数の上限・リンク失効時の拒否とエラー区分を維持する。実環境操作やスキーマ変更なし。

## Task 1 参加と再発行の問い合わせ統合
- client/src/server/collab の collabStore、collabService と関連ストアに必要な読み取りを統合する。JOIN 等で対象と権限を確認し、参加時にはリンク失効・セッション変更を考慮した登録を行う。所有者の再発行時は参加確認を省き、トークン指定時の検証は残す。
- 実際の Cloudflare ストアを通して D1 呼び出しを計測し、所有者再発行はトークンあり・なしとも1回、参加成功は新規・既存とも3回以内を確認する。SQL をローカル SQLite でも検証。失効競合、参加上限、非所有者、障害時のテストを維持して関連 Jest・型検査を実行する。
- Interfaces は既存の参加・再発行APIの結果と権限を維持する。テストと実装は責務別にまとめてコミットする。

## Task 2 ROADMAP.md
Task 1 の Interfaces に合わせ完了記録、現在地、進行中Phase、次の未完了項目、最終更新を確認・更新する。親が client で npm run verify を実行する。
