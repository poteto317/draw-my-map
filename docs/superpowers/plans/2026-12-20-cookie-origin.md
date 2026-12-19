# #133 変更系 API の共通検査
**Goal** 共有・共同編集への許可外の変更要求を本文処理前に拒否する。
**Architecture** Next の各ルート入口で共通判定し、既存ハンドラーの認証・本文検証を維持する。
**Tech Stack** TypeScript、Next.js、Jest
**Spec** ../specs/2026-12-20-cookie-origin.md
## Global Constraints
設計全文に従う。外部送信なし。実装前に RED を確認。対象テスト・型検査・差分確認。親が責務別にコミット。
## Review Focus
26経路の配線、ヘッダー欠落時の優先順、本文なしとバイナリの互換性。

### Task 1 ルート検査
- [ ] client/src/app/api/share と collab の変更系ルート全件を網羅する実配線テストと、判定の単体テストを追加。別 Origin・ポート・スキーム・不正値・両欠落403、same-origin へのフォールバック、JSON 以外と形式未指定の本文415、空本文・charset・バイナリ、内部 API 除外と GET 維持を検証する。
- [ ] client/src/server に共通検査を追加し対象ルートの先頭に適用。設定優先順位、エラー形式と非キャッシュ、送信元拒否時の未読維持（Content-Type 省略時は body=null と実長0のストリームの両方を許可しテストする。後者を判別するためだけに最初の非空チャンクまたは EOF まで確認し、非空なら415。既存の後続処理には空本文を渡す）、既存ハンドラーとの整合を確認。既存テストのリクエストも更新し client で npm test -- --runInBand --testPathPatterns='share|collab' と型検査。
Interfaces: 403と415、設計どおりのヘッダー条件。既存の内部 API と GET は維持。

### Task 2 仕様と ROADMAP
- [ ] docs/specifications/api.md、docs/setup/share-setup.md と関連資料に Task1 の条件、プロキシ・手動実行時の注意を記載。ROADMAP.md の現在地・該当項目・次の未完了・最終更新を更新。git diff --check。親が client で npm run verify。
