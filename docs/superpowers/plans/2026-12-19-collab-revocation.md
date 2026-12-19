# #127 共同編集の失効

**Goal** 編集リンク別の即時切断と、保存成功を前提とした共有解除。
**Architecture** Next が参加元を保証し、Durable Object が接続を制御する。D1 に進捗を残し R2 に成果物を保管する。
**Tech Stack** TypeScript, Jest, Yjs, D1, R2
**Spec** ../specs/2026-12-19-collab-revocation.md

## Global Constraints
設計全文に従う。先に失敗テストを実行し、実装後は client で npm test -- --runInBand --testPathPatterns=対象 または collab-worker で npm test と npm run typecheck。秘密・トークンをログに出さず本番変更なし。既存の上限と認証を維持する。各タスクで変更と検証結果を報告する。コミットは親が責務別に行う。
## Review Focus
同一人物の複数タブ、認証中の失効、保存中の変更、通信失敗と再開、実際の API 配線。

### Task 1 チケットと再接続
- [ ] client/src/server/collab のサービス・API、チケット相互運用、フックと Worker ticket のテストで無効・別地図・旧券・所有者を検証。
- [ ] 署名対象と DTO に linkId を必須化。join で参加元を解決、再接続は useMapEditorCollab から当該接続の token を POST 本文で送り、参加者と edit 権限を再検査。既存 fixture も更新。
Interfaces: linkId: string | null、再発行本文 token?: string。

### Task 2 ルーム操作
- [ ] collab-worker/src/CollabRoom と Next の httpCollabRoomClient のテストに対象限定・旧券・再生成・競合・再試行・不正な管理要求を追加。
- [ ] 接続別 linkId と永続失効記録で送受信を停止し終端コードで閉じる。認証付き管理 API と client/src/server/collab の全アダプターに選択切断と保存済み状態との比較付き全切断を実装。変更時は切断せず、確認済み終了への再依頼も成功させる。
Interfaces: CollabRoomClient.revokeLink と destroyIfUnchanged（同一なら終了、差異と通信失敗を区別）。

### Task 3 共有サービスと永続化
- [ ] shareService、collabService、D1 と API のテストで他人・別リンク・再発行補償・全ルーム・作成競合・保存失敗・応答消失後再試行を検証。
- [ ] edit 失効・再発行に Task 2 を配線。共有解除中は D1 の条件付き更新で新規開始を排除。全対象の検証済み成果物を R2 に保存し D1 で切断未確認を記録。条件付き全切断の確認後のみ共有削除。差異なら再保存可能に戻す。通常終了との競合、期限切れ、失敗後再入も扱う。切断未確認の ended は TTL 退避の成功扱いから除外し、保存後・確認前の TTL 発火をテストする。必要なスキーマと移行手順、createShareApiDeps も更新。
Interfaces: 既存の失効・再発行・共有解除 API、未確認は失敗応答。

### Task 4 画面と仕様
- [ ] ShareDialog と接続フックのテストで失効済み edit の再試行、保留、終端切断を検証。
- [ ] 操作の影響・失敗時の案内と再試行を実装。docs/architecture/overview.md と docs/specifications/features.md に保証範囲、適用順、保存先と復旧方法を記載。
Interfaces: Task 2 の終端コードと Task 3 の各 API を使用。

### Task 5 ROADMAP
- [ ] ROADMAP.md の現在地・該当項目・次の未完了・最終更新を実装差分と照合して更新。git diff --check。
- [ ] 親が client で npm run verify、collab-worker で npm run typecheck と npm test。
