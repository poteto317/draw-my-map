# #132 イラスト生成の送信元確認
**Goal** 不許可の POST を生成前に拒む。
**Architecture** サーバー共通の検査関数と API ごとのホスト設定。利用画面で拒否を区別。
**Tech Stack** TypeScript、Jest
**Spec** ../specs/2026-12-20-illustration-origin.md
## Global Constraints
設計全文に従う。外部送信禁止。実装前に失敗テストを確認し対象テストと型検査。親が責務別にコミット。
## Review Focus
既存2 API の互換性、拒否時は本文未読・外部呼出なし、設定分離。

### Task 1 共通検査と画面
- [ ] client/src/server/illustration と API のテストでOrigin のポート不一致、Origin と Sec-Fetch-Site の両省略、charset 付き JSON、別 Origin、text/plain、Host 欠落・許可外、Sec-Fetch-Site、許可先の追加、他 API の許可先を検証。拒否時403 forbidden と未読・未生成を確認。
- [ ] aiAssistRequestOrigin の検査を共通の場所・名前に移し AI 支援、STT、イラストに配線。既存2 API の挙動は維持。イラストの追加許可は ILLUSTRATION_ALLOWED_HOSTS。
- [ ] illustrationClient と表示の403専用案内をテスト・実装。client で npm test -- --runInBand --testPathPatterns='illustration|aiAssist|stt'。
Interfaces: 403 forbidden、専用ホスト設定、既存の成功形式。

### Task 2 資料と ROADMAP
- [ ] SECURITY.md、docs/specifications/api.md、client/README.md、client/.env.example と関連説明に Task1 の仕様・認証とレート制限の未対応を明記。ROADMAP.md に現在地・該当項目・次の未完了・最終更新を反映。git diff --check。親が client で npm run verify。
