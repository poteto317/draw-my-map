# #130 Worker 入口での接続制御
**Goal** 未認証でルームを取得させない。
**Architecture** Worker で経路、資格を検証し、DO で同じチケットを再確認する。
**Spec** ../specs/2026-12-20-worker-entry.md
**Tech Stack** TypeScript、Jest、WebSocket、Durable Objects

## Global Constraints
設計全文を適用。先に失敗テストを確認。秘密を応答、URL、ログに含めない。外部設定・本番変更なし。各担当は対象テストと型検査を実施。親が責務別にコミット。
## Review Focus
拒否時の DO 操作ゼロ、資格のすり替え防止、再接続、タイムアウトと枠の解放。

### Task 1 Worker
- [ ] collab-worker/tests で Origin、UUID、経路、メソッド、チケット不正・期限切れ・別室・欠落、管理認証失敗時の idFromName/get/fetch 未呼び出しと正常転送を検証。入口で linkId は null または小文字 UUID v4 に限定し署名済み不正値も拒否。認証成功・切断・close と error の重複時の待ち枠を検証。
- [ ] src/index.ts と関連モジュールで入口検証。CollabRoom.ts で固定プロトコルのみ応答、先頭フレーム照合、待ち枠制限。入替拒否、9本目拒否、タイムアウトと再利用、既存失効判定をテスト。npm test と npm run typecheck。
Interfaces: COLLAB_ALLOWED_ORIGINS、候補 dmm-v1 と ticket.<ticket>、応答 dmm-v1、既存先頭フレーム維持。

### Task 2 ブラウザ
- [ ] client/src/services/collab の collabWsSession と browserCollabWsTransport およびテストを変更。初回と再接続で Task 1 の候補を指定し、接続ごとに先頭フレームと同じ券を送る。旧接続の遅延イベントに注意。URL に秘密を混ぜない。
- [ ] client で npm test -- --runInBand --testPathPatterns=collab と型検査。
Interfaces: 初回・再接続でサブプロトコルを提示する。外部のセッション API は維持。

### Task 3 運用と ROADMAP
- [ ] docs/setup/share-setup.md、docs/specifications/features.md、collab-worker/wrangler.toml の設定例・手順を更新。切替、旧画面、ヘッダーを記録しない設定、Cloudflareレート制限の設定と検証を含める。ROADMAP.md の現在地・項目・次の未完了・最終更新を更新。git diff --check。親が client で npm run verify。
