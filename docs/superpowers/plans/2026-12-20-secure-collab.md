# #131 送信先の制限
**Goal** サービス秘密の平文送信を防ぐ。
**Architecture** Next と Worker はそれぞれ URL を解析・検証してから送信し、再転送しない。
**Tech Stack** TypeScript、Jest、fetch
**Spec** ../specs/2026-12-20-secure-collab.md
## Global Constraints
設計全文を適用。本番操作禁止。実装前にテスト失敗を確認し、実装後に対象テストと型検査。ログに秘密を出さない。親が責務別にコミット。
## Review Focus
URL 解析の一貫性、全経路のリダイレクト、実配線と異常系。

### Task 1 Next と Worker の送信制御
- [ ] client/src/server/collab の設定、API と httpCollabRoomClient、共有側の配線テストを追加。production の ws を503、localhost 例外、開発、正常系、不正値を検査。検証結果のみから送信先を組み立て、直接生成も保護する。
- [ ] collab-worker/src/participantDrop.ts と CollabRoom.ts の送信先検証とテスト。HTTP、資格情報、不正値は送らず、退避保存と枠解放を確認する。両環境とも全送信経路で redirect: "error" をテスト。client で npm test -- --runInBand --testPathPatterns='collab|server/share'、Worker で npm test と npm run typecheck。
Interfaces: 許可する送信先と不正時の挙動は設計どおり。既存の設定名を維持。

### Task 2 運用と ROADMAP
- [ ] docs/setup/share-setup.md と collab-worker/README.md、関連する設定例に Task1 の制約・代替動作を明記。ROADMAP.md の現在地・該当項目・次の未完了・最終更新を反映。git diff --check。親が client で npm run verify。
