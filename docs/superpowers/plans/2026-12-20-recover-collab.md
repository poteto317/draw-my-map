# #134 不正なノードを含む成果物の復旧
**Goal** 原本を残し、正常なノードを所有者に返す。
**Architecture** 読み取り専用の復旧変換を用意し、保存と切断は原本を、表示と再開は復旧結果を使う。
**Tech Stack** Yjs、TypeScript、React、Jest、R2
**Spec** ../specs/2026-12-20-recover-collab.md
## Global Constraints
設計全文を守り実装前に RED 確認。client で対象 Jest と型検査。既存の厳格な読み書き、サイズ制限と認可を維持。本番操作なし。親が責務別にコミット。
## Review Focus
正常な子孫と参照、原本のバイト一致、全件不正時の保護、実際の画面までの件数伝達。

### Task 1 変換
- [ ] client/src/domain/collab/mapDocumentYjs.ts と server/collab/collabDocumentCodec.ts に成果物専用の変換を追加。既存関数との重複を避ける。実際の Yjs update で不正な値・ID・型、正常な子、参照、全件不正、空、メタ破損、通常同期の厳格性をテスト。
Interfaces: 復旧結果は正常な documentJson と omittedNodeCount を含み、全件除外は件数付きで他のエラーと区別する。

### Task 2 終了・退避・再開
- [ ] server/collab の collabClosure、collabService と関連する共有解除、API・DTOへ Task1 を配線。元のバイト列で保存と切断確認、再開は復旧後に再圧縮。正常0件では空の成功を返さず、全件不正なら通常成果物と別の固定キーで退避。保存失敗時は終了しない。
- [ ] 通常終了・更新付き・再試行・TTL・共有解除・再開のテスト。原本一致と既存成果物保護、失敗の区別、件数の伝達を検証。
Interfaces: 除外時のみ所有者向け終了・再開・共有解除の応答に omittedNodeCount を追加。通常応答は互換。全件不正も所有者への通知に使える件数を返す。

### Task 3 画面
- [ ] client/src/services と hooks の共同編集と共有解除に Task2 の件数を配線し、除外時の案内を追加。通常表示、実際の終了・再開・解除での件数、全件不正時の非適用をテスト。所有者が明示的に成果物から再開する導線を設け、現在の文書が置き換わることを事前に説明し確認を取る。通常開始と seedFromArtifact の送信内容を区別するテストを追加。既存の保存や公開確認を壊さない。
Interfaces: 件数が正のときだけ所有者に除外を表示する。

### Task 4 仕様と ROADMAP
- [ ] docs/specifications と docs/setup/share-setup.md に復旧条件、退避先と復旧手順、エラー・件数を記載。ROADMAP.md の該当項目・現在地・次の未完了・最終更新を反映。git diff --check。親が client で npm run verify。
