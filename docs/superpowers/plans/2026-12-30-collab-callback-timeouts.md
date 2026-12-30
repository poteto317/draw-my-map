# 共同編集の POST に期限を設け、初回同期を待たせない実装計画

**目的**　[かんばん #219](https://scrum-board-ajs5phscdq-an.a.run.app/items/219?project=5) と[設計](../specs/2026-12-30-collab-callback-timeouts-design.md) に従い、脱落通知と成果物退避が応答待ちで停滞するのを防ぐ。初回同期にかかる時間から他の参加者の通知待ちを取り除く。

**構成**　各 POST 関数で応答の期限を設定し、`CollabRoom` で通知を開始する。一度取り出した通知を並列で処理する。パスはリポジトリ直下を基準にし、Task 1 の npm コマンドは `collab-worker` で実行する。

## Global Constraints

- Node.js 24 と既存の TypeScript、Jest、Workers API を使う。新規依存は不要。現行の互換日を維持し、`redirect: "error"` に必要な `fetch_redirect_error` と、通知中に受けた終了要求への応答に必要な `web_socket_auto_reply_to_close` を有効にする（L-1800、L-1826）。実装前にテストで失敗を確認する。実時間や実サービスに依存するテストは追加しない。
- 期限は脱落通知 20 秒、成果物退避 45 秒。応答本文は使用しない（L-054）。HTTPS・秘密・リダイレクト拒否・HTTP ヘッダー・更新データ・固定のログ理由を保つ。通常の通信失敗、非 2xx、時間切れはすべて失敗にする（L-582）。秘密、URL、利用者の情報や例外の中身はログに出さない。
- 認証期限・失効確認・接続制限・猶予・空室 TTL を維持する（L-1308）。通知を送る時点で再び接続中の利用者は除外する。脱落通知は失敗しても枠を戻さず再送しない。通知ごとに失敗を分離し、遅れて届いた結果で閉じた接続に送信したり Worker 内の接続状態を変更したりしない（L-106、L-037）。退避の時間切れは結果不明として既存の破棄済み判定、保存確認、文書の保持と再試行を守る（L-1344）。Next 側の契約や D1・R2、公開先や秘密の設定は変更しない。
- タスクごとに別の担当者が作業し、仕様と品質のレビューが完了してから次へ進む。コミットは親が設計・実装とテスト・利用者向けの仕様と履歴に分けて行う。

## Review Focus

1. 先頭の通知が応答しない場合にも残りの通知と初回同期を開始できるか。通知を待つ経路と待たない経路のどちらでも取りこぼしや重複がないか。
2. 通信の時間切れが実際に fetch へ伝わり、結果が分からない段階で文書を失わないか。既存の認証・拒否や保存に関するテストの意味を保ったか。

### Task 1: 送信ごとのタイムアウトと認証時の通知を実装する

**Files**　`collab-worker/src/participantDrop.ts`、`collab-worker/src/artifactEvacuation.ts`、`collab-worker/src/CollabRoom.ts`、同名の `collab-worker/tests/*.test.ts`、両 POST の同じ契約を調べる `collab-worker/tests/expectCallbackTimeout.ts`、`collab-worker/wrangler.toml`、`collab-worker/tests/wranglerConfig.test.ts`。期限は各送信関数の近くの定数とする。

**Interfaces**　`postParticipantDrop` と `postArtifactEvacuation` は既存の引数と `Promise<boolean>` を保つ。通知は同じ取り出し処理を共有し、空ならバックグラウンドの仕事を登録しない。認証と人数照会は `DurableObjectState.waitUntil` に渡し、alarm は全件の終了を待つ。

- [x] 先に Wrangler が読み取った設定で `fetch_redirect_error` と `web_socket_auto_reply_to_close` が有効になることを検査する。両 POST のテストで `AbortSignal.timeout` の引数、毎回別のシグナルを fetch へ渡すこと、中止まで保留して拒否されると失敗になることを調べる。既存の 2xx、非 2xx、例外とリクエスト内容も検証する。
- [x] ルームのテストで waitUntil を記録する。複数人の猶予が切れ、通知が保留されたままでも全員分の POST、新規接続の初回同期と次回 alarm の再設定または解除を観測する。猶予切れを検出した時点で本人が再参加した場合は、ほかの人だけに通知する。全員が除外されれば何も登録せず、その人が再度切断して猶予が切れれば次回分は通知する。旧仕様で通知を待っていたテストを更新する。切断、逆順での成功と失敗、認証前の切断、同期送信の例外、照会と alarm の待機と取り出し回数を検証する。alarm が自ら 2 件を取り出した場合は 1 件目が失敗しても 2 件目が終わるまで退避と再予約に進まないことを確かめる。
- [x] 退避の中止で文書を保持して 60 秒後を予約し、次の成功時に終了することを確かめる。比較付きの終了後に応答だけ中止された場合は終了記録を維持して再予約しない。テストの保留は確実に解除する。
- [x] `npm test -- participantDrop artifactEvacuation CollabRoom wranglerConfig` で変更前の失敗を確認する。`wrangler.toml` で互換フラグを指定し、個々の POST の try 内で新しいシグナルを渡す。通知先ごとに独立して実行し、全件の終了を追跡する。認証後の初回同期と次の alarm の予約から通知待ちを外す。
- [x] `npm run typecheck` と `npm test` を実行する。親が workerd と端末内の模擬サーバーで両 POST の到達と 2xx、転送先への通信 0 件、要求全体を読み取った後に応答を保留した際のシグナルによる中止を確認する（L-1345）。猶予切れ 8 人の状態から初回同期までの順番も同一の互換設定で比較する。さらに、通知を保留して初回同期直後に切断し、終了応答 1000 と接続の解放を確認する。サーバーが閉じる認証拒否 4401 と接続上限 4429 も維持する。結果を Task 2 へ渡す。

### Task 2: 共同編集の仕様、運用手順と ROADMAP.md を更新する

**Files**　`collab-worker/README.md`、`docs/architecture/collaboration.md`、`docs/specifications/features.md`、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 の期限、通知を待つ経路と待たない経路、未確認の退避の扱い、端末内での検証結果を使う。

- [x] Worker の README と共同編集の設計に、必要な互換フラグ、送信側の期限と通知の並行処理、失敗・結果不明の場合の扱いを反映する。利用者向けには初回同期の挙動と空室時の退避を整理する。未設定時の既存動作や送達保証の有無を誤記しない。
- [x] 履歴に検証条件と観測結果を記す。ロードマップの最終更新・現在地・完了欄を更新し、進行中の Phase、未完了の #205、次の未完了項目、履歴へのリンクを保つ。リンクと `git diff --check` を確認する。

全タスクのレビュー後とマージ前に親が `client` で `npm ci` と `npm run verify` を、`collab-worker` で `npm ci`、`npm run typecheck` と `npm test` を実行する。
