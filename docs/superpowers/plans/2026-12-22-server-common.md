# #165 共通基盤の移動
## Global Constraints
同名設計に従う。client/src/server を中心に移動と名前変更に限定し、挙動と運用設定を維持する。各タスク既存テストの新パス参照や一時的な構造検査を先に作りREDを確認してから移動。旧パスを残さずテスト・モック・構造検査も更新し、関連Jest・型・対象lintを確認。責務ごとにテスト込みでコミット。親が server 全テスト、client で npm run verify、状態管理とコミットを担当。
## Task 1 設定
D1・R2・externalFetchTimeouts と共通設定の解決を server/common へ。shareConfig の旧パスは残さず、通知メールなど専用の設定は機能側へ分離。環境変数の優先順とクライアント生成を維持。
Interfaces: 新しい配置と参照方法。
## Task 2 レート制限と本文
shareRateLimit、shareBody の旧パス廃止。固定窓処理と上限付き本文読取を server/common に移し汎用名に変更。固有の制限・キーや応答の取り扱いを維持。CSP、STT、共同編集などの参照元も確認。common は機能モジュールに依存させない。
Interfaces: 共通処理と機能別の配置。
## Task 3 共同編集
共同編集が要求する共有ストアの型を利用する2メソッドに限定。実ストア生成は組み立て箇所に維持。テスト用実装も確認。
Interfaces: 最小の共有ストア型と利用箇所。
## Task 4 文書
現行の参照文書を移動に合わせて修正。新規約に従い ROADMAP.md 現在地・履歴・チェック・日付・進行中Phase・次項目を確認し更新する。
