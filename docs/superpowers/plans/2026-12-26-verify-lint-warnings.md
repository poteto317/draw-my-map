# verify の警告許容数をゼロにする計画

**目的** client の一括検証を ESLint の警告1件で止める。設計は同名の specs 文書を参照。
**環境** Node.js 24、npm、リポジトリの ESLint 設定。

## Global Constraints
- 単独の lint、ESLint 設定、CI、依存関係、既存の工程順を維持する。
- 確認用ファイルは未使用変数の警告のみを出す一時ファイルとし、既存ファイルを上書きせず検証後に片付ける。終了コードとログの両方を確認する（L-042）。

### 1. 一括検証の失敗条件と説明を更新
- [ ] client/src に一時的な TypeScript ファイルを作る。変更前の verify 内の lint コマンドをこのファイルに対して実行する。エラー0件、警告1件で終了コード0になるため、非ゼロを期待する検査が失敗することを確認する。
- [ ] client/package.json の verify 内だけを `npm run lint -- --max-warnings 0` にする。client/README.md の一覧と手順に警告時の停止と既存のレイヤー検査を明記する。
- [ ] 一時ファイルがある状態で client から `npm run verify` を実行し、警告1件のみで終了コード1になり、後続工程が始まらないことを確認する。確認用ファイルを削除する。
- Interfaces は verify の終了条件のみ変更。設定と説明を同じコミットにする。

### 2. ロードマップを同期
- [ ] ROADMAP.md の直近の完了に検証条件を反映し、前回分を docs/roadmap-history.md に移す。日付・進行中の Phase・次の未完了項目を照合し、独立したコミットとする。

全タスク後、警告0件で client の `npm run verify` がビルドまで成功することと、`git diff --check` を確認する。
