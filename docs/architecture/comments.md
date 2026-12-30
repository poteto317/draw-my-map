# ノードコメント・解決管理・変更通知（Phase 38・候補096・097・098）

[設計概要と依存関係に戻る](overview.md)

コメントの正本は Cloudflare D1 です（公開スナップショットの R2 とローカルの MapDocument には載せません）。閲覧側は `comment` 権限のリンク（`/share/[token]`）からだけ書け、所有者は編集画面から同じスレッドを読み書き・解決します。投稿者は Auth.js Google で識別し、表示名は Google アカウントの名前をサーバーで確定します（リクエストの表示名は受け取りません）。

変更通知・メンション（098）の未読インボックスも D1 の `share_notifications` に置きます。**操作の成否**（一覧取得・既読・投稿・配信設定の保存）は `ShareNoticeState` に出し、**永続インボックス**（未読行・要約・既読状態）は `ShareNotificationsPanel` 等の一覧 UI だけに載せます。両者は相互にクリアしません。

## 返信とメンションの通知（#179・#220）

返信の件数上限とスレッドの状態を確認する INSERT が成功したら、同じリクエスト内で `notifyForReply` が両種類の通知を処理します。

1. **対象者を読む**　本文に半角の `@` がなければ、対象スレッドに残るコメントだけを読みます。あれば `listReplyParticipants` が、マップ全体での各参加者の最新表示名と、対象スレッドでの初回発言順を 1 文で取得します。コメント本文はこの集計に含めません。作成時刻が同じなら、最新の表示名にはコメント ID が最大の行を、初回発言には最小の行を使います。メンションは投稿者を含めて最長一致と同名の判定をしてから、通知先から投稿者を除きます。返信も投稿者を除き、初回発言順に 1 人 1 回だけ通知します。
2. **配信設定を読む**　候補者の ID を重複なく集め、ユーザー単位の `share_notification_prefs`（#90）を 1 文で取得します。候補者がいなければ取得しません。全体のミュートと種類別の設定でアプリ内通知の可否を判定します。設定がない場合や取得に失敗した場合は、すべて配信可とする既定値を使います。
3. **保存して件数を整理する**　配信対象がなければ保存・整理・メールを省きます。対象があれば通知をまとめて 1 文で INSERT し、保存対象の受信者 ID の重複を除いて、マップ別・受信者別に最新 500 件を残す処理を 1 文で行います。同じ人が両種類を受け取る場合は、作成時刻が同じで ID と要約が異なる 2 行を作ります。一覧と上限の整理は作成時刻の降順、同時刻なら通知 ID の降順です。D1 のバインド変数の上限（1 文 100 個）に収めるため、可変長の配列は JSON 文字列 1 個で渡して `json_each` で展開します。

対象者の取得、通知の INSERT、件数の整理のいずれかが失敗したら、メールを送らず `storage-error` を返します。INSERT や整理では応答を失っても D1 側で確定している場合があるため、両種類の通知に割り当てた ID をすべて指定して削除を試みます。通知を削除できなかった場合も、コメント側は今回の返信の削除を試みます。この補償は最善努力で、削除に失敗すると行が残り得ます。整理で削除済みの過去の通知は復元しません。

## メール配信と応答用の読み直し

通知の保存と件数の整理が両方成功してから、返信、メンションの順で Resend によるメール配信（#89）を試みます。保存対象の受信者を種類別に最大 10 人ずつに分け、組ごとに配信設定と宛先（`share_user_emails`）を並列に取り直します。全体のミュート、種類別の設定、メールの有効・無効を再判定します。返信メールの後に配信を停止し、メンションの組で変更後の設定を取得できれば、メンションのメールは送りません。取得済みの組には変更が反映されず、設定の取得失敗時は配信可の既定値を使います。

宛先を取得できた人について、1 通ごとの送信枠の確保と送信を同時に最大 2 件まで行います。メールの未設定や失敗はコメントとアプリ内通知の成否に影響しません。Resend の上限（既定は毎秒 10 件）を超えたメールは再送しません。応答後の処理はホスティング先で打ち切られる可能性があるため、配信処理を終えてから応答を作ります。

`reloadThreadView` は通知中の変更も反映できるように、スレッドとコメントを並列に読み直し、`Promise.allSettled` で両方の完了を待ちます。スレッドが消えていればコメントの取得結果にかかわらず `not-found` を返します。スレッドの取得失敗、またはスレッドが存在してコメントの取得に失敗した場合は `storage-error` を返します。読み直しに失敗しても確定済みの投稿は取り消しません。両方の読み取りが同一時点の結果になる保証はありません。

## 通知先の保存

通知先の保存（#214）は認証から分離しています。`getSession` と `getCommenter` は取得したセッションをリクエスト内で共有し、通知先を書き込みません。`saveSessionEmail` は再認証せず、取得済みのセッションにあるメールアドレスだけを使います。本文から宛先を受け取らず、投稿者の型や API 応答にもアドレスを含めません。

マップやリンクの操作では所有者のレート制限を通過してから保存します。コメント・通知・通知設定では、必要なレート制限とアクセス確認をすべて通過してから保存します。いずれも本文の検証や操作を始める前に保存を待ちます。HTTP 429 を返す場合、コメント・通知・通知設定のアクセス確認に失敗した場合、セッションがない場合は、通知先を保存する SQL を発行しません。保存は 1 リクエストにつき 1 回までです。失敗しても操作を続け、次に条件を満たすリクエストで再試行します。

D1 では `share_user_emails` に対して UPSERT を 1 文実行します。初回とアドレス変更時に `email` と `updated_at` を保存します。既存の宛先と完全に一致する場合も SQL は実行しますが、行を更新せず、日時も維持します。

## 各層の責務と対象範囲

- **ドメイン**（`domain/share/`）: リンク権限 `shareLinkPermission`、コメントの型 `shareComment`・上限 `shareCommentLimits`・本文／表示名の正規化、可否 `shareCommentCapabilities`、公開スナップショットのノードでの振り分け `classifyShareCommentThreads`（未解決／解決済み／削除されたノード）、一覧の差し替え `shareCommentListMutations`、固定文言 `shareCommentMessages`（`SHARE_COMMENT_MESSAGES` が文言の正本）と reason → 文言キーの対応 `shareCommentOperationMessages`、開く可否 `shareCommentsOpenGuards`、書き込みが成功したときだけ後の処理を動かす `wrapShareWriteOnSuccess`。通知は `shareNotification`・`parseShareMentions`・`shareNotificationSummary`・`shareNotificationMessages`・`shareNotificationPrefs`。
- **サーバー**（`server/share/`）: D1 のスレッド・コメント `shareCommentStore`、通知 `shareNotificationStore`、宛先メール `shareUserEmailStore`、配信 prefs `shareNotificationPrefsStore`、通知メールの配信（組分け・並列・失敗の扱い）`shareNotificationEmailDelivery`、Resend 送信 `resendEmailSender`、アクセス解決と能力の判定 `shareCommentAccess`、応答に載せる形への変換 `shareCommentViews`（`userId` は写さない）、操作 `shareCommentService`／`shareNotificationService`、HTTP 層 `handleShareCommentsApi`／`handleShareNotificationsApi`／`handleShareNotificationPrefsApi`。3 つの HTTP 層に共通の手順（経路の読み取り枠・応答ヘッダー・本文の読み取り）と、通知系の 2 つの前段（読み取り枠 → アクセス解決 → 通知先の保存）は `shareScopeHttp` に置く。通知系の前段は、コメントのサービスを組み立てずに `resolveCommentAccess` を直接呼ぶ。コメントの書き込みは、読み取り枠 → アクセス解決（404／401）→ 書き込み枠（利用者 → IP）→ 通知先の保存 → 本文の検証 → 操作の順に進みます。コメントの一覧、通知、通知設定では書き込み枠を使いません。レート制限は `shareRatePolicy` に置き、トークン経路の枠は `takeShareViewRateLimit`（IP → トークンの順に取り、IP の枠で拒んだらトークンの枠は取らない。トークンのキーは keyed hash）を閲覧 API と、所有者経路のキーは `shareOwnerRateKey` を所有者 API と共用します。トークン経路の応答ヘッダーは `shareResponses` の `withViewResponseHeaders`、JSON 本文の読取は `shareScopeHttp` の `readScopeJson`／`readScopeJsonRecord`（Content-Type → 大きさ → JSON → 許すキー。中で `server/common/jsonBody` の `readJsonBody` を使う）です。依存の型 `ShareApiDeps`（`trustedClientIp` を含む）と、差し込みが無いときの既定のストアの選択は `shareApiDeps` に置き、共有の HTTP 層と依存の組み立てが使います（IP の取り出しは `server/clientIp/trustedClientIp` の `clientIpFromRequest` を使います）。
- **クライアント IP**（`server/clientIp/`）: `trustedClientIp` の `readTrustedClientIpConfig`（env の `TRUSTED_IP_HEADER`・`TRUSTED_PROXY_HOPS` を読む。未設定・不正な値は、どのヘッダーも信頼しない `{ kind: "none" }`）と `clientIpFromRequest`（設定で許したヘッダーだけを読み、取れなければ `unknown`）。共有（閲覧 API・コメント）・STT・CSP 違反の受信のレート制限のキーに使い、共有は `ShareApiDeps.trustedClientIp`、STT と CSP 違反の受信は `deps.env` から設定を受け取ります（#104。経路ごとの設定は api.md の 7.3 節）。
- **専用の秘密**（`server/secrets/`）: `dedicatedSecret` の `readDedicatedSecret`（共有の `CF_SHARE_TOKEN_SECRET` と共同編集の `CF_COLLAB_TICKET_SECRET` を読む。未設定・空・空白だけのとき `AUTH_SECRET` を使うのは `NODE_ENV` が `development`・`test` のときだけで、それ以外は未設定として扱い、共有 API・共同編集 API は 503）。値は trim せず、この関数自体はログを出さない（#105。共同編集の秘密の最小長の検査とログは `server/collab/collabSecret.ts`）。
- **API**: トークン経路 `GET/POST /api/share/view/:token/comment-threads`、`POST .../comment-threads/:threadId/replies|resolve|reopen`、`DELETE /api/share/view/:token/comments/:commentId`、`GET .../comment-participants`、`GET .../notifications`、`POST .../notifications/read`、`GET/PATCH .../notification-prefs`。所有者経路は同じ形で `/api/share/maps/:id/...`。成否とも `private, no-store`、トークン経路は `Referrer-Policy: no-referrer` も付けます。
- **クライアント**: API クライアント `services/share/shareCommentsApiClient`・`shareNotificationsApiClient`。一覧の世代・要求番号と通知・prefs は `hooks/useShareCommentsController`／`useShareNotifications` が持ち、閲覧ページの `useShareViewerComments` と編集画面の `useMapEditorComments`（ダイアログの開閉は `useMapEditorCommentsDialog`）がそれを使います。作成・返信・解決・再開・削除に成功した後の更新（通知の一覧とメンション候補の取り直し）と、新規スレッドの下書きの消去は `hooks/useShareCommentWrites` が 5 つの操作にまとめて付け、閲覧ページのパネルと編集画面のダイアログが共用します。`useShareNotifications` は `ShareResult.ok` のときだけインボックス一覧・未読を差し替え、操作成否は `ShareNoticeState`（インボックス行は載せない）。
- **UI**: 共用部品は `components/share/`（`ShareCommentThreadList`・`ShareCommentComposer`・`shareCommentThreadSections`・`ShareNotificationsPanel` など）。閲覧ページは `ShareCommentsPanel`（ログイン導線は `onLogin` prop で受け取り、`ShareViewerPage` が `signIn` を渡す）とアウトラインの件数バッジ、編集画面はヘッダー／右パネルの入口から `components/layout/MapCommentsDialog` を開きます。学習・プレゼン再生中は開けません。通知入口は所有者ヘッダーと comment リンクのパネル見出し横（view リンクには載せない）。インボックス一覧と操作 notice（`ShareNoticeState`）は別チャネル。通知パネルに配信設定節（#90）。
- **非目標**: コメントのローカル保存・JSON・OPML・画像への書き出し（#71 非採用クローズ。正本は D1・共有マップ限定。書き出しは MapDocument のみ）、コメントの編集・入れ子返信・リアクション・添付・Markdown 描画（#72 非採用クローズ。1 段返信・プレーンテキストのみ）、view リンクでのコメント閲覧・投稿・通知 UI（#73 非採用クローズ。UI 未マウント・API 404）、未ログイン（匿名）投稿・通知受信（#74 非採用クローズ。投稿・返信・解決・削除と通知受信は Google ログイン必須）、コメントからノードへの移動（#75 非採用クローズ。選択・中央表示・パン・折りたたみの自動展開はせず選択強調のみ）、ノード ID の再利用の検出（#76 非採用クローズ。検出・自動切り離しはせず `node_label_snapshot` 併記のみ）、コメントの監査ログ・削除の取り消し（#77 非採用クローズ。物理削除のみ。共同編集の監査 #81 とは別）、コメントのリアルタイム同期・ポーリング（#83 非採用クローズ。手動再読込・開いたとき・自分の書込み直後のみ）、ダイジェスト・配信頻度（ミュート・種類別／メール off は #90 実装済み。メール配信 #89 も実装済み）。文書の同時編集は Phase 39。
