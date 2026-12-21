# #163 文書構成
## Global Constraints
同名の設計書に従う。文書のみ、アプリの変更なし。変更前の不足を一時検査で確認後に作業。Markdown の表・コード・リンクを壊さず、設計の内容、仕様の数値、識別子、手順を保持する。移動前と本文照合、相対リンクと見出しリンクの実在、git diff --check を検証する。分割・履歴・規約を別コミットにする。親が全体 verify を実行する。
## Task 1 設計書
docs/architecture/overview.md の§2.2依存表・脚注と概要を残し、詳細を層・機能別に移す。変動する件数や単なるファイル名列挙はディレクトリ参照にする。400行上限を検証。docs/README.md と docs/development/developer-guide.md 等の既存リンクを追従。元の内容と比較し欠落を防ぐ。
Interfaces: 分割先と参照方針。
## Task 2 履歴
ROADMAP.md の旧現在地を docs/roadmap-history.md に移す。長文は段落分けし内容を照合。現在地には直近完了・進行中・次項目と履歴リンクを置く。まだ#163完了を記さない。
Interfaces: 現在地と履歴の形式。
## Task 3 更新規約
AGENTS.md と .github/copilot-instructions.md に新構成での設計・現在地・履歴の更新方針を揃えて記載。無関係の規約を変えない。
Interfaces: 新規約。
## Task 4 記録
新規約で ROADMAP.md に #163 の実績を反映し日付・チェック・現在地・進行中Phase・次項目を確認。履歴の二重記載を避ける。
