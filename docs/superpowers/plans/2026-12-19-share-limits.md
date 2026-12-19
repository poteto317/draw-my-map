# #129 共有の利用上限
**Goal** 共有件数と入力長を制限し旧公開版を安全に整理する。
**Architecture** API と画面は共通の制限定義を利用し、ShareService と D1 / memory の両実装で所有者単位の整合性を保つ。
**Tech Stack** TypeScript、Jest、D1、R2
**Spec** ../specs/2026-12-19-share-limits.md

## Global Constraints
設計全文に従う。共同編集とログインは変更しない。本番操作禁止。失敗テストを先に実行してから実装。client で npm test -- --runInBand --testPathPatterns=share と型検査。親が責務別にコミットする。
## Review Focus
満枠の差し替え、所有者分離、並行書き込み、削除中断、現行保護、テストと実SQLの一致。

### Task 1 入力とエラー
- [ ] client/src/server/share の API とサービスで title 200 / localMapId 128 の境界、絵文字、超過400と書込みなしをテスト。共有作成の入力検証を実装。
- [ ] client/src/domain/share に件数定数と quota-exceeded を追加し409と画面案内を配線、テスト。既存409と区別。
Interfaces: 共有上限定数（100、500、500、10、200、128）と quota-exceeded。

### Task 2 件数制限と公開版管理
- [ ] shareService、shareStore、memory、API に全上限の境界と超過、初回、他所有者、失効・再発行、同時作成・公開、満枠での入替、同時刻11版、R2/D1削除失敗と再試行のテストを追加。実SQLも SQLite 等で検証する。
- [ ] Task 1 定数とエラーを用い全作成経路を制限。D1 で所有者単位の排他または同等の原子性を実現し、解除と再発行の競合も扱う。再発行は原子的に差し替え、失敗後にも有効リンク500本以内のテストを置く。排他なら異常時の解除・古い処理対策を含める。
- [ ] 新しい現行を確定後に古い版の R2 と D1 を整理。応答消失時の保護と再試行を実装。必要な DDL・既存環境の移行と復旧方法は docs/setup/share-setup.md に記載。
Interfaces: 共有 API で件数超過409、入力超過400。共有解除と失効の既存仕様維持。

### Task 3 仕様と ROADMAP
- [ ] docs/specifications/features.md と ROADMAP.md に実際の上限、公開・整理順、該当項目・現在地・次の未完了・最終更新を反映。git diff --check。親が client で npm run verify。
