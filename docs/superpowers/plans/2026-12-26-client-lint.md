# client の lint 警告解消計画

**目的** 全40件を解消し、既存の動作を維持する。設計は同名の specs 文書を参照。
**環境** TypeScript、React、ESLint、Jest。各タスクを別の実装者が順に担当し、仕様と品質を個別にレビューする。

## Global Constraints
- client で作業する。実測した警告のあるファイルと関連するテストに絞る。設定変更、除外、抑制の追加、テストの弱体化は禁止。
- 最初に実行した `npm run lint -- --max-warnings 0` が静的検査の RED。各タスクで対象ファイルを絞った ESLint を再実行する。振る舞いを修正する場合は先に Jest で失敗を確認し、修正後に関連スイートを実行する。
- 公開インターフェース、永続化形式、書き込みやキャッシュのタイミングを維持する。描画中に ref を変更しない。

### 1. 未使用の宣言と抑制の整理
- [ ] 既存警告のうち no-unused-vars 23件と不要な eslint-disable 5件が対象。src 下の app、components/map、domain、hooks、services/pixi で未使用の宣言と無効な指示だけを削除する。モックは引数の型を保持する。
- [ ] nodeLayoutPinned と shareLocalMeta は元の値に触れず指定のキーのみ省略する。該当テストと型チェック、対象の lint を実行する。
- Interfaces は変更なし。テスト補助、ドメイン、フックの整理を分けてコミットする。

### 2. Hooks の依存関係を修正
- [ ] components/map の MapEditor と MapStage、hooks の useMapPersistence とそのテスト、useAiAssistFocusReturn、useCrossMapCorpus の exhaustive-deps 11件を解消する。
- [ ] 関数や ref を個別に取り出す。検索はアーカイブ状態が変われば反映し、無関係な更新で他マップを読み直さない。関連テストで再描画時の挙動を確認し、不足時は回帰テストを先に追加する。
- Interfaces は変更なし。マップ操作、保存、フォーカス、検索でコミットを分ける。

### 3. 共有コメント欄の候補表示
- [ ] components/share/__tests__/ShareCommentComposer.mention.test.tsx で textbox に aria-expanded がなく、候補表示中の aria-controls が listbox を参照し、閉じると解除されることを検証する。修正前の失敗を確認する。
- [ ] ShareCommentComposer.tsx の非対応属性を外し、関連テストと lint を実行する。実装とテストは同一コミット。
- Interfaces は複数行 textbox と既存の候補操作を維持する。

### 4. ロードマップを同期
- [ ] ROADMAP.md の直近の完了を更新し、前回の記録は docs/roadmap-history.md に重複なく移す。最終更新日、進行中の Phase と次の未完了項目を照合する。文書は独立コミット。

全タスク後に client で `npm run lint -- --max-warnings 0` と `npm run verify`、ルートで `git diff --check` を実行する。
