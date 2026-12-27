# server と collab-worker の規則の重複をまとめ、責務ごとに分ける（#227）

## 目的

`client/src/server` と `collab-worker` で、片方だけ直すと食い違う処理の重複をまとめ、変わる理由の違う処理を分ける。HTTP の応答、認証と権限の判定、保存する値、D1・R2・Worker との通信、WebSocket の動作、ログは変えない。例外は項目 3 と項目 6 に書いた 2 つだけ。

パスは、項目 1〜4 は `collab-worker/` から、項目 5〜17 は、特記が無ければ `client/src/server/` からの相対。

## 決めたこと

### collab-worker

#### 1. 秘密の照合とサービス認証

- 同じ内容の `timingSafeEqualStr` が `src/CollabRoom.ts` と `src/ticket.ts` にある。1 つにして `src/secret.ts` から export する。`secretFailureKey(name, secret)` も `CollabRoom.ts` から `src/secret.ts` へ移す。2 つのファイルはどちらも、すでに `secret.ts` を import している。
- `requireServiceAuth` は新しい `src/serviceAuth.ts` に置く。使う側は `src/index.ts` と `src/CollabRoom.ts`。`CollabRoom.ts` からの再 export は残さない。今と同じく、秘密が使えなければ理由をログに 1 回出して `false` を返し、Bearer の不一致ではログを出さない。
- ログは `serviceAuth.ts` で `console.log` を直接呼ぶ。`CollabRoom.ts` の `logSafe` は同じ働きだが、export すると循環になるので、クラスの側に残す。
- 依存の向き: `serviceAuth.ts` → `secret.ts`。`secret.ts` は何も import しない。
- `src/handshake.ts` の `UUID_V4` の再 export を消し、`src/index.ts` は `src/ticket.ts` から import する。

#### 2. 受信したメッセージの判定

`judgeAwarenessMessage`・`judgeSyncMessage` と判定の型を、`CollabRoom` の private メソッドから新しい `src/messageAdmission.ts` の関数へ移す。

- 分ける理由: 通してよい大きさ・数・clientID の規則は、上限とプロトコルの都合で変わる。クラスに残る適用・ログ・close は、接続の状態と順序の都合で変わる。
- 関数は `doc`・`documentBudget`・持ち主の判定・接続・ルームの clientID を引数で受け取り、結果だけを返す。ログ・適用・`awarenessOwnership.commit`・close は `CollabRoom` に残す。
- `messageAdmission.ts` が import するのは `awarenessOwnership.ts`・`documentBudget.ts`（どちらも型だけ）・`constants.ts`・`updateAdmission.ts`・`yjsProtocol.ts`。`CollabRoom.ts` は import しない。`SessionSocket` の型も渡さず、型引数 `S` で受ける。
- `seed` と `export` は、今と同じく `judgeUpdateAdmission` を直接使う。

#### 3. バイト列の比較

`destroyIfUnchanged` の 3 か所の比較を、`CollabRoom.ts` の中の `equalBytes(a, b)`（長さと全 byte を比べる）にする。

- `ended` と digest: 一致すれば 204、しなければ 412。`ended` が空の配列（`destroy` と TTL で終わったルーム）なら、必ず 412。
- 旧形式の `snapshot` と digest: 一致しなければ 412、一致すれば終了して 204。
- 今の文書と本文: 一致しなければ、破棄済みなら 412、そうでなければ 409。
- 許す差: 保存されている `ended`・`snapshot` が 32 byte より長く、先頭の 32 byte が digest と一致するときだけ、204 が 412 に変わる。今は長さを見ていない。`ended` に書くのは digest か空の配列だけで、`snapshot` も旧版が書いた digest か空の配列（空なら今と同じく必ず 412）なので、壊れた値でしか起きない。
- 同じ働きの関数は `client` の `server/collab/collabClosure.ts` に `sameSnapshot` があるが、別パッケージなので import できない。worker の中には無い。

#### 4. 退避と受信の流れ

- 新しい `src/artifactEvacuation.ts` に、送信先を決める `resolveEvacuateTarget` と、送る `postArtifactEvacuation` を置く。`src/participantDrop.ts` と同じ分け方にする。`callbackUrl.ts` と `secret.ts` だけを import し、ログは出さない。秘密の不備は、ログに出す文字列を結果で返す。
  - 送る関数は、応答が 2xx かどうかを返し、例外は `false` にする。URL は送信先を決めるときに検証済みなので、送るときに検証し直さない。`sessionId` が無いときは、`participantDrop.ts` と違って、今と同じく空文字の見出しで送る。送信先を決める条件には入れず、見送りの理由にもしない。
- `evacuateAndDestroy` には、状態の遷移・保存の確認・alarm・ログを残す。次の順を変えない。
  1. 文書を書き出す。空なら送信先を決めず、秘密の不備のログも出さない。
  2. 送信先を決める。URL が無い・使えないときはログを出さない。秘密の不備はログを 1 回出す。どちらも storage への保存へ進む。storage への保存は今の処理とログ（`evacuate-stored`・`evacuate-store-failed`）のままで、`isPersisted()` を呼ばず、5 へ進む。
  3. 送信先があるときだけ、`isPersisted()` を待つ。`false` なら alarm を張り直して終わり、送らず、退避のログも出さない。例外なら、今と同じく `evacuate-failed` を 1 回出して 5 へ進む。このため、クラス側の `try` は残す。
  4. 送る。成功なら `evacuate-ok`、失敗なら `evacuate-failed` を 1 回出す。
  5. 破棄済みなら終わる。文書が空でなく、未退避なら、60 秒後の alarm を張る。退避済みか、文書が空なら、`room-ttl` で終える。
- `onSocketMessage` を、`authenticateSocket`・`receiveSync`・`receiveAwareness` の 3 つの private メソッドに分ける。入口には、拒否・切断済みの確認、大きさの確認、認証の有無と種類の振り分けを残す。別ファイルにはしない（接続の状態を `await` の前後で読み直す順を、1 か所で追えるようにするため）。変えない順は次のとおり。
  - 認証: `ticket:` で始まるか → 秘密が使えるか → 接続のときのチケットと同じか → 検証 → `rejected`・`authed`・`closed` の再確認 → 無効・別のセッションの拒否（`invalid-ticket`。再確認より前に拒否すると、検証中に閉じた接続で余計なログと close が出る）→ `linkId` があるときだけ、失効の保存値の読み取り → 同じ再確認 → 保存値とメモリの失効 → 登録（上限は 4429 でログあり、破棄済みは 4410 でログなし）→ 認証済みにする → 猶予切れの処理 → `rejected`・`closed` の再確認 → alarm → step1 の送信。
  - 文書と awareness: 回数の制限 → 判定 → 適用。制限を超えたら、判定もログもしない。
  - `receiveSync` と `receiveAwareness` は同期のままにする。`await` を足すと、同じターンで適用・保存するという約束（`docs/architecture/collaboration.md` の「ルームの文書の保存」）が崩れる。
- `src/yjsProtocol.ts` の `handleSyncMessage` は、使わない `messageType` を受け取って `void` で捨てている。受け取らずに呼ぶだけにする。

### client/src/server/share

#### 5. 所有者の確認

`requireOwnedMap`・`requireOwnedLink` を `shareService.ts` から新しい `shareOwnership.ts` へ移す。引数と結果は変えない。使う側は `shareService.ts`（公開・リンクの作成・共有解除・リンクの失効・再発行）と `shareCommentAccess.ts`。未ログインは 401、見つからない・他人のものは 404、ストアの例外は 502 のままにする。

#### 6. コメントの権限と表示

- `shareCommentAccess.ts`（新規）: `CommentAccess` の型、`resolveCommentAccess`、能力の判定 `canResolveThread`・`canDeleteComment`。判定の中身は `domain/share/shareCommentCapabilities.ts` の `resolveShareCommentCapabilities` を使う。表示と `deleteComment` で同じ引数の組み立てが 2 回あるため、1 つにする。
- `shareCommentViews.ts`（新規）: スレッドの表示への変換 `toThreadView`。応答に `userId` を写さない規則とコメントを、一緒に移す。
- 依存の向き: `shareCommentService.ts` → `shareCommentViews.ts` → `shareCommentAccess.ts` → `shareOwnership.ts`・`resolveShareLinkByToken.ts`。逆向きの import は、型も含めて作らない。
- `ShareCommentService` の `resolveAccess` は残し、`resolveCommentAccess` に任せる。コメントの API が呼び、そのテストが契約に反したサービスを差し込むため。
- `shareScopeHttp.ts` の `handleNotificationScopeRequest` は、権限の解決のためだけにコメントのサービスを組み立てている。`resolveCommentAccess` を直接呼ぶ。`2026-12-24-share-scope-http-unification.md` の、この経路でコメントのサービスを組み立てる決定は、これで置き換える。コメントのサービスを作らないので、同じ通知のサービスを渡す条件も要らなくなる。理由を書いた 2 つのコメントも直す。ストアを選ぶだけで、HTTP 層から読み書きしないことは変えない。
- 許す差: `ShareApiDeps.commentService` を差し込んでも、通知と通知設定の経路では使われなくなる。本番の `createShareApiDepsFromEnv` は設定せず、変更前に差し込んでいたテストはコメントの API の 1 件だけなので、本番の動作は変わらない。使われないことは、通知の API のテストで固定する。
- 変えない順
  - トークン: リンクの解決（404・502）→ コメントできる権限か（404）→ 投稿者の取得 → 必要なら未ログイン（401）。閲覧用のリンクでは、投稿者を取得しない。
  - 所有者: セッションの取得 → 所有者の確認（401・404・502）→ 投稿者の取得 → セッションとの食い違い（401）。
  - 全体を `guardStorage` で包む。この中で投げた `getSession`・`getCommenter` の例外も、今と同じく 502 になる。
  - ストアを読む回数は、トークンが 1 回（`findLinkAndMapByTokenHash`）、所有者が 1 回（`getMap`）。

#### 7. API の依存の型と既定のストア

- `ShareApiDeps` を `handleShareApi.ts` から新しい `shareApiDeps.ts` へ移す。ほかの HTTP 層と依存の組み立てが、共有の API の実装ファイルから型だけを借りているため。
- 差し込みが無いときの既定のストアを選ぶ `resolveShareStore`・`resolveCommentStore`・`resolveNotificationStore` を、同じファイルに置く。コメントと通知は 3 か所、共有は 2 か所と、項目 6 で増える通知の経路が使う。
- `createShareCommentServiceFromApiDeps` が、選んだコメントと通知のストアの実体を通知のサービスにも渡すことは変えない。
- `shareApiDeps.ts` は、サービスと HTTP 層を実行時に import しない（型だけ）。サービスの側からも import されない。

#### 8. 閲覧の回数制限

「IP の枠 → トークンの枠」を取る処理が、`handleShareApi.ts` の `handleViewShare` と `shareScopeHttp.ts` の `takeScopeRateLimit` にある。`shareRatePolicy.ts` の `takeShareViewRateLimit(request, token, deps): boolean` にまとめる。

- IP の枠で拒んだら、トークンの枠は取らない。制限器が差し込まれていなければ、プロセスで共有するものを使う。
- 引数の型は、使う 3 項目（`viewRateLimiter`・`trustedClientIp`・`tokenSecret`）だけにし、`ShareApiDeps` を import しない。
- 429 の応答とヘッダーは、呼び出し側に残す。所有者の枠は変えない。

#### 9. リンクとリビジョンの組み立て（`shareService.ts`）

- `createShareService` の中の `issueLink(sharedMapId, permission)` に、リンクの行とトークンの作成をまとめる。使う側は `createShare`・`createLink`・`reissueLink`。
- 同じファイルの `buildRevision({ id, sharedMapId, documentJson, publishedAt })` に、R2 のキー・本文・大きさ・ハッシュの計算をまとめる。使う側は `createShare` と `publish`。
- 変えない順: `createShare` は ID を マップ → リビジョン → リンク の順に作り、続けてトークン、時刻を 1 回ずつ取る。マップ・リビジョン・リンクの日時は同じ値になる。`createLink` と `reissueLink` は ID → トークン → 時刻、`publish` は ID → 時刻。どれも、入力と権限の確認が済むまで呼ばない。
- `issueLink` と `buildRevision` は、今と同じく `guardStorage` の外で呼ぶ。中で呼ぶと、ID やトークンを作るときの例外が `storage-error` に変わる（`2026-12-24-share-guard-storage.md` の決めたこと 3）。
- 行は `shareWrite.ts` が JSON にして D1 へ渡すので、リンクとリビジョンの項目の並びも変えない。
- リンクの `expiresAt` は、`planShareLinkCreate` が常に `null` を返す。`createShare` が今直接書いている `null` と同じ値になる。
- 再発行の、切断に失敗したときの補償は変えない。

#### 10. 共有のストア

- 記録の型 `SharedMapRecord`・`ShareRevisionRecord`・`ShareLinkRecord`・`ShareViewRecord` を新しい `shareRecords.ts` へ移す。`shareStore.ts` と `shareWrite.ts` が、型だけで互いを import しているため。移した後は `shareStore.ts` → `shareWrite.ts`、両方 → `shareRecords.ts` の一方向になる。
- 同じ列の並びを、`shareStore.ts` の中の定数にする。マップの一覧と取得、リビジョンの一覧と取得、リンクの 3 つの検索、閲覧の 2 つの JOIN の共通の列。発行する SQL の文字列は 1 文字も変えない。JOIN の別名 `map_permission` も変えない。
- 「無い・失効・未公開・未知の権限なら見つからない」という判定が、`resolveShareLinkByToken.ts` と `resolveShareViewByToken.ts` にある。新しい `activeLinkPermission.ts` の `activeLinkPermission(found)` にまとめる。引数は見つかった行で、使えるリンクなら権限を、そうでなければ `null` を返す。行が無いときの確認、2 つのクエリ、空のトークンの確認は、それぞれの呼び出し側に残す。`domain/share/shareLinkPermission.ts` にあるのは文字列の解釈だけで、失効と公開は見ていない。
- `shareNotificationStore.ts` の、未読数を数える同じ SQL 2 つを定数にする。

### client/src/server/collab

#### 11. ストアの例外

`guardStorage` と `STORAGE_ERROR` を `share/guardStorage.ts` から `common/guardStorage.ts` へ移す。`collabService.ts` の、後始末をせず `storage-error` を返すだけの `catch` 8 か所を `guardStorage` に置き換える。

- `share/` に残る同じ形の `catch` も置き換える: `resolveShareLinkByToken.ts`・`resolveShareViewByToken.ts`・`loadCurrentShareDocument.ts`・`loadShareDocumentFromRevision.ts`。`2026-12-24-share-guard-storage.md` は不具合が無いので対象外にしていた。今回は、例外の扱いを 1 か所にするために含める。空のトークンと未公開の確認は外に、トークンのハッシュの計算は中に残す。
- 使う側は、上の 4 つと `share/shareService.ts`・`shareNotificationService.ts`・`shareCommentService.ts`・`shareCommentAccess.ts`・`shareOwnership.ts` と `collab/collabService.ts`。`common` から `domain/share/shareResult.ts` の型を使うのは、`common/sessionFromAuth.ts` が共有のセッションの型を使うのと同じ向き。
- ログインの確認と入力の検証のうち、今 `try` の外にあるものは外に、中にあるものは中に残す。
- `collabClosure.ts` の `storage-error` は、例外ではなく保存の状態から返しているので触らない。

#### 12. 開始に使う文書

`startSession` の「前回の成果物か、渡された JSON か」を選び、Yjs の update を作る処理を、新しい `collabSeed.ts` の `resolveSeedUpdate` へ移す。

- 分ける理由: 何から文書を作るかと、空や壊れた成果物をどう扱うかは、保存形式の都合で変わる。`startSession` に残る行の作成・Worker への送信・失敗の記録は、開始の手順の都合で変わる。
- 変えない順: ログイン → `localMapId` → 既存のセッション（`already-exists`）→ 共有マップ（`invalid-request`・`not-found`）→ 文書 → ID の作成 → 行の作成 → Worker への送信。文書で失敗したら ID を作らず、行も足さない。
- 成果物の行が無い、R2 に無い、0 byte のときは `export-empty`。成果物を復元できないときの結果は、`omittedNodeCount` を含めてそのまま返す。除いた件数は、0 なら応答に含めない。

#### 13. Worker への通信（`httpCollabRoomClient.ts`）

URL の組み立て・認証・`redirect: "error"`・呼び出しごとの時間切れを、`requestRoom(sessionId, action, init)` にまとめる。応答の解釈と失敗の理由は、各メソッドに残す。

- `fetch` の前に `await` しない。呼び出しと本文の変換・読み取りは、各メソッドの `try` の中で行う。
- `content-type: application/octet-stream` を付けるのは `seed` と `export` の POST だけ。`revoke-link` と `destroy-if-unchanged` には付けない。
- 成功とみなす状態コードは、`revoke-link` と `destroy-if-unchanged` が 204 だけ、ほかは 2xx。`response.ok` にそろえない。想定外の応答を「切断できた」とみなすと、文書とリンクを消す処理へ進むため。
- 失敗の理由: `export` の 404 は、GET なら `export-empty`、POST なら `export-failed`。`destroy-if-unchanged` の 409 は `room-changed`、ほかは `destroy-failed`。

#### 14. 本文の読み取りとヘッダー

`handleCollabApi.ts` の、本文を読んで失敗の応答に `no-store` を付ける 3 か所（開始・参加・チケットの再発行）を `readCollabJson` にまとめる。値の直書きは、`createCollabApiDeps.ts` の `notConfiguredResponse` も含めて、`collabResponses.ts` の `COLLAB_PRIVATE_NO_STORE` にする。

#### 15. 共同編集のストア

`collabStore.ts` の、セッションの列の並びを定数にする。使うのは `getSession`・`findOpenByOwnerAndLocalMapId`・`findLatestEndedWithArtifact`。SQL の文字列は変えない。`listUnclosed` の `SELECT *` もそのままにする。

### 使われていないものと小さな重複

#### 16. 本番で使われていないもの

`docs/superpowers/specs/2026-12-25-remove-unused-exports.md` と同じ方針で、対応するテストと一緒に消す。

- `CollabStore` の `findActiveBySharedMapId`・`listParticipants` と、`updateStatus` の 3 つ目の引数。テスト用の `testing/memoryCollabStore.ts` は、参加の判定の再現と多くのテストの確認に使うので、`CollabStore` を広げた `MemoryCollabStore` 型を付けて残す。
- `ShareStore` の `findMapByOwnerAndLocalMapId`（メモリの実装も消す）。`shareQuota.test.ts` の、これを調べる手段に使う 2 件は残す。二重の共有を拒む 1 件は、この関数の spy と、呼ばれないことの確認だけを外す。上限の 1 件は `listMapsByOwner` で引く。
- `CollabRoomClient` の `destroy` と `CollabRoomDestroyResult`。今の終了は `destroyIfUnchanged` を使う。`testing/memoryCollabRoomClient.ts` の `destroy` も消し、破棄の後に接続を拒む `room-gone` のテストは、`destroyIfUnchanged` を使う形に直して残す。`handleCollabApi.test.ts` の自作のルームは、`destroyIfUnchanged` に `destroy` の中身を直接書く。Worker の `destroy` の経路は残す（対象外）。
- `SttConfig` の `allowedHosts`。本番は `readSttAllowedHosts` を直接使う。
- `stt/openaiWhisperTranscriber.ts` の `classifyError`。4 つの分岐がすべて `upstream` を返すので、消して直接書く。
- 再 export: `shareService.ts` の `ShareListItem`、`handleShareNotificationsApi.ts` の 2 つの型、`resendEmailSender.ts` の 2 つの型、`illustration/cloudflareImageGenerator.ts` の `ImageGenerationError` と 2 つの型。最後のものだけ使う側があり（`handleIllustrationRequest.ts` とテスト 2 つ）、`illustration/cloudflareErrors.ts` から import するように直す。
- 再 export や使う側が無くなって、ファイルの中だけで使うようになる型（`EmailSendResult`・`SttErrorKind`）は、export を外す。

#### 17. 整数の判定

`client/src/domain/shared/safeInteger.ts` の関数と同じ判定の写しを置き換える。

- 1 以上（`isPositiveSafeInteger`）: `share/handleShareCommentsApi.ts` の `isNodeId`。
- 1 以上を求めない（`isSafeInteger`）: `aiAssist/aiAssistTasks.ts` の 2 か所と、`client/src/domain/pins/pinsCodec.ts` の 1 か所。0 と負の数も今と同じく通す。

## 対象外

- `shareStore.ts` の `insertMap`・`insertRevision`・`insertLink`。本番の書き込みは `shareWrite.ts` だが、多くのテストが準備に使う。移しても守る規則は増えない。
- Worker の `destroy` の経路。Worker と client は別々にデプロイするので、版の違う client のために残す。
- `createThread` の補償と `compensateCommentWrite` の統合。前者はスレッドのコメントをすべて消してから、後者は書いたコメントを先に消す。消す範囲と理由が違う。
- `shareNotificationService.ts` の、通知の追加の 3 つの `catch`。`insertForRecipients` の Promise を `await` せずに返しているので、`guardStorage` にすると捕まえる範囲が広がる。
- `recompactYjsUpdate`。前回の整理（`2026-12-25-remove-unused-exports.md`）で残すと決めた。
- worker と client の間の重複（秘密の最小長、UUID の形、バイト列の比較など）。別パッケージで import できず、値はテストで同期を確かめている。
- `CollabApiDeps` の移動。使う側が少なく、循環も無い。共有の側のように、別の HTTP 層が型だけを借りてもいない。
- 0 以上の整数の判定（`shareD1Meta.ts`・`shareNotificationStore.ts`・`redactCspReport.ts`・`domain/map/mapLearn.ts`）。条件が違う。`types/branchLayout.ts` は、`types` が `domain` を import しない決まりなので変えない。
- `collabTypes.ts` と `yjsProtocol.ts` の、ほかのファイルの型や Yjs を渡す export。多くの使う側があり、置き場所を 1 つにする役割を持っている。

## テスト

- 新しい関数には、直接のテストを先に足す。
- まとめる前に、使う側ごとに、拒否の結果、理由が重なるときの優先順、ログの種類と回数を固定する。足りないものは、変更前のコードで通ることを確かめてから足す。見本は、その判定だけで拒まれるものにする。
  - 保存値との比較: 長さが同じで最後の 1 byte だけ違う値。`makeUpdate` で別の文書を作ると長さも変わり、byte の比較を外しても落ちない。
  - 有効なリンクの判定: 2 つの JOIN が、失効した行をすでに除いている。ストアの検索を差し替えて、失効・未公開・未知の権限の行をそれぞれ 1 つの理由だけで返させる。
  - 失効の確認を待つ間の切断: `revoked:` の読み取りだけを止める。チケットの検証中の切断は、1 つ前の再確認で止まる。
  - Worker への通信: `revoke-link` と `destroy-if-unchanged` に 200 を返すと、`revoke-failed`・`destroy-failed` になる。
  - 旧形式の `snapshot` が空の配列なら 412。
- 列の定数にした SQL は、文字列全体を変更前の値と比べる。
- 使う側を 1 か所ずつ壊し、テストが失敗することを確かめる。

## 文書

直すのは、次の記述。`docs/superpowers/` は当時の記録なので変えない。

- `docs/architecture/server.md`: 共通処理の一覧に、ストアの例外の扱いを足す。`docs/architecture/overview.md` の構成図の `common/` の説明にも足す。
- `docs/architecture/sharing.md`: 共同編集の失敗の理由の列挙と、共有 API の `guardStorage`・所有者の確認の記述。
- `docs/architecture/comments.md`: サーバーの構成（アクセスの解決、`ShareApiDeps` を受け取る先、閲覧の枠の取り方）。
- `docs/architecture/collaboration.md`: サーバーの構成と、Worker の管理 API への通信の列挙。あわせて、前から実際と違っていた、サービス秘密が短いときの応答と、終了（`/end`）でルームを破棄する条件の説明を直す。
- `docs/specifications/api.md`: 22.8 節の `client/src/server/share/` のファイルの列挙。
- `docs/setup/share-setup.md`: 秘密が食い違う間に失敗する管理 API の列挙。あわせて、サービス秘密の用途と、短いときの応答・復旧の手がかりを、今の動作に合わせる。`client/.env.example` の `CF_COLLAB_SERVICE_SECRET` の説明も同じ内容にする。
- `collab-worker/README.md`: 役割の一覧に、足りない管理 API（`revoke-link`・`destroy-if-unchanged`・`destroy`）を足す。
- コードのコメント: 以前の計画のタスク番号や古い前提を書いたものを、今の役割の説明に直す（`server/collab/` の `collabConfig.ts`・`collabRoomClient.ts`・`collabStore.ts`・`httpCollabRoomClient.ts`、`domain/collab/` の `collabConnectionTypes.ts`・`collabSessionUi.ts`、`domain/parts/partsModel.ts`）。domain の 3 つは、同じ種類の古いコメントなので一緒に直す。コードは変えない。
- `ROADMAP.md`・`docs/roadmap-history.md`。
