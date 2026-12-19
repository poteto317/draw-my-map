# #128 通知メールの定型化

**Goal** 共有トークンを失効済み参加者のメールに載せない。
**Architecture** アプリ内の要約とメール生成を分離し、メール生成に渡す情報を通知種別に絞る。
**Spec** ../specs/2026-12-19-notification-email.md
**Tech Stack** TypeScript、Jest

## Global Constraints
設計全文を満たす。実送信・本番変更なし。実装前に回帰テストの RED を確認し、client で npm test -- --runInBand --testPathPatterns=share と型検査で確認する。親が責務別にコミットする。
## Review Focus
通知先が空でテストが偽陽性にならないこと。共有 URL 発行とアプリ内通知の互換性。

### Task 1 メール境界の変更
- [ ] client/src/server/share/__tests__ で旧リンクで投稿→失効→新リンクで別人が返信→旧参加者に届くメールを確認。全4種別、自由入力に含むトークン、固定件名・本文の完全一致とアプリ内要約をテスト。
- [ ] shareNotificationService の本文は種別の固定日本語ラベルと改行と「アプリで確認」。shareCommentService から URL 生成と受け渡しを削除。shareConfig、createShareApiDeps、handleShareApi などメール専用 origin と関連テストを整理。発行用設定・配信先・設定・障害時の扱いは維持。
- [ ] docs/setup/share-setup.md と docs/specifications/features.md の説明と確認手順を更新。
Interfaces: メール本文生成の入力は ShareNotificationKind のみ。共有リンク発行 API は維持。

### Task 2 ROADMAP
- [ ] ROADMAP.md の該当項目・現在地・次の未完了・最終更新を Task 1 の実装に合わせ、git diff --check。親が client で npm run verify。
