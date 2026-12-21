# #166 共有API
## Global Constraints
同名設計書に従い client/src 内で作業。既存 app/api テスト不変。公開URL、名前付きメソッド、dynamic、検査・依存・params・ハンドラの順、引数・応答を保持。先にテストを追加しREDを確認。関連Jest・型・対象lintで検証。親が全体verify、状態管理と責務別コミット。
## Task 1 高階関数
server/share に読み取り・変更の高階関数を追加。ルートで変更検査を省きにくくし、paramsなしとありの両方を型安全に扱う。server/share/__tests__ に先にテストを追加し送信元・形式エラー時の早期終了、未設定、paramsの解決順、検査済みリクエストの伝達と成功応答を確認。
Interfaces: 利用方法を報告。
## Task 2 ルート
app/api/share 配下の全 route.ts を高階関数に移行。先に現状で20行上限の失敗を確認し、変更後にファイルごとの上限とパス・メソッド・引数を比較。app/api 全テストを無変更で実行。
Interfaces: 対象範囲と検証結果。
## Task 3 記録
必要な現行文書を更新し、AGENTS.md に従い ROADMAP.md の現在地・履歴・日付・チェック・進行中Phase・次項目を確認し記録。
