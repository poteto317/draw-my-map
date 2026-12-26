# 詳細メモの Markdown プレビュー試験の安定化計画

**目的** プレビュー初回のモジュール読込時間と非同期描画の影響を切り分ける。設計は同名の specs 文書を参照。
**環境** client、Node.js 24、Jest、React Testing Library。

## Global Constraints
- 変更するテストは client/src/app/__tests__/pageNodeNote.test.tsx に限定する。製品コード・共通設定・依存関係は変えない。
- 制限時間の延長、固定時間の待機、再試行、ログの一括抑制は追加しない。実物の Markdown 変換とグローバルショートカットの検査を維持する（L-059、L-522）。
- 修正前の診断用コピーで react-markdown 初回評価の直前にだけ5.1秒の遅延を入れ、元の5秒制限で失敗することを確認済み。診断コードはコミットしない。

### 1. 初回読み込みの分離と非同期表示の確認
- [ ] テストのトップレベルで NodeNoteMarkdown の実物を読み込む意図を明記し、テスト時間から初回評価を分離する。製品の dynamic 経路を通す。
- [ ] プレビューのパネル内で見出しを findByRole で待ち、表示とリンク、キー操作、Undo の既存の期待値を保つ。キー入力の対象にフォーカスがあることも確認する。
- [ ] 直前のアウトライン切替で名前付き region の表示を待つ。このファイルの beforeEach で未実装の Canvas getContext に null を返し、既存の afterEach で復元する。
- [ ] 診断用コピーで修正前と同じ初回読み込み遅延を加えてもテストが成功することを確認し、コピーを片付ける。単独実行、キャッシュなしを含むファイル全9件の反復、React の act と Canvas のログを確認する。
- Interfaces の変更なし。テスト安定化を1コミットとする。

### 2. ロードマップの同期
- [ ] ROADMAP.md の直近の完了を更新し、前回分を docs/roadmap-history.md へ移動する。最終更新日、進行中の Phase、次の未完了項目を照合し独立コミットとする。

最後に client で npm run verify と、ルートで git diff --check を実行する。
