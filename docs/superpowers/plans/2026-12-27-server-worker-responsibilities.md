# server と collab-worker の規則の重複をまとめ、責務ごとに分ける 実装プラン（#227）

> **For agentic workers:** `AGENTS.md` のとおり、タスクごとに新しいサブエージェントを 1 つずつ起動して進める。各タスクの後に、実装者とは別のサブエージェントがレビューする。

**Goal:** `client/src/server` と `collab-worker` の処理の重複をまとめ、変わる理由の違う処理を分ける。動作は変えない。

**設計:** `docs/superpowers/specs/2026-12-27-server-worker-responsibilities.md`（以下「設計」。項目の番号は設計の「決めたこと」の番号）

パスは、Task 1・2 は `collab-worker/`、Task 3〜6 は、特記が無ければ `client/src/server/` からの相対。テストは、特記が無ければ対象と同じディレクトリの `__tests__/`（worker は `tests/`）にある。

## Global Constraints

- 始める前に、設計の該当する項目と「テスト」の節を読む。設計とプランが食い違うときは、止めて報告する。
- 最初に、`unused.cjs` の出力と、触るテストファイルの件数を記録する。終わりに同じものを取り、前後を報告に書く。
- HTTP の応答（状態・本文・ヘッダー）、認証と権限の判定の順、回数制限の順、`await` の後の再確認、ID・トークン・時刻を作る順、D1・R2・Worker との通信の内容と回数、ログの種類と順を変えない。許す差は、設計の項目 3 と 6 に書いた 2 つだけ。
- 設計の「対象外」に触らない。設計に無い整理は足さず、気づいたことは報告に書く。
- 各タスクで、まず「固定のテスト」を足し、変更前のコードで通ることを確かめる。変更前のコードで通らなければ、期待値を合わせず、止めて報告する。その後、新しい関数の直接のテストを書いて失敗（RED）を確かめてから実装する。
- 置き換えたら、使う側ごとに 1 か所ずつ壊してテストが失敗することを確かめ、必ず元に戻す。戻すのは編集で行い、`git checkout`・`git restore`・`git stash` は使わない（前のタスクの未コミットの変更まで消えるため）。戻した後に対象のテストを通す。壊しても失敗しないときは、固定のテストの見本が足りない。変更前の書き方でも通る見本を足してから、もう一度壊す。
- 既存のテストの期待値を変えない。変えてよいのは import 先と、プランに書いた削除・置き換えだけ。移すだけのテストは件数と名前を保つ。
- 新しいファイルから export するのは、ほかの本番のファイルかテストが名前で使うものだけ。移した関数や型を、元の場所から再 export しない。
- 循環 import を作らない。`unused.cjs` は型だけの循環を数えず、`collab-worker` も見ないので、各タスクに書いた検索で確かめる。
- コメントは日本語で、理由だけを書く。規則の理由を書いた既存のコメントは、規則と一緒に移す。認証情報や秘密の値をコード・ログ・報告に書かない（テストの見本は、今ある架空の値を使う）。
- 各タスクの終わりの検証
  - `client`: `npx tsc --noEmit`、触ったファイルの `npx eslint --max-warnings 0`、触ったディレクトリの `npx jest <パス>`、`node ../.claude/dev-flow/unused.cjs`（git 管理外の調査用）。循環が 0 件のままで、使われない export が増えていないこと。
  - `collab-worker`: `npm run typecheck` と `npm test`。lint と未使用の import の検査は無いので、触ったファイルの import を 1 つずつ検索し、使われていないものを消す。
- コミットはしない。前のタスクの変更は未コミットのまま積む。文書は Task 7 で直す。

## Task 1: Worker の秘密・判定・比較（項目 1・2・3）

**Files:** 新規 `src/serviceAuth.ts`・`src/messageAdmission.ts`、`tests/serviceAuth.test.ts`・`tests/messageAdmission.test.ts`。変更 `src/secret.ts`・`src/ticket.ts`・`src/handshake.ts`・`src/index.ts`・`src/CollabRoom.ts`、`tests/secret.test.ts`・`tests/CollabRoom.test.ts`

**Interfaces:** Produces

```ts
// src/secret.ts に足す
timingSafeEqualStr(a: string, b: string): boolean
secretFailureKey(name: "service" | "ticket", secret: unknown): string
// src/serviceAuth.ts
requireServiceAuth(request: Request, secret: string | undefined): boolean
// src/messageAdmission.ts
judgeAwarenessMessage<S extends { userId: string }>(options: {
  data: Uint8Array;
  session: S;
  ownership: Pick<AwarenessOwnership<S>, "judge">;
  roomClientId: number;
}):
  | { kind: "apply"; message: Uint8Array; claim: number | null; rejectedState: boolean }
  | { kind: "drop"; logReason: "awareness-too-large" | "invalid-message" | "awareness-client-limit" | null }
judgeSyncMessage(options: { doc: Y.Doc; documentBudget: DocumentBudget; data: Uint8Array }):
  UpdateAdmissionVerdict | "invalid-message"
// src/CollabRoom.ts の中だけ（export しない）
equalBytes(a: Uint8Array, b: Uint8Array): boolean
```

- [ ] 固定のテストを `tests/CollabRoom.test.ts` に足す。`createRoom(options, data)`・`exportBytes`・`makeUpdate` で書ける。digest はテストの中で `crypto.subtle.digest("SHA-256", …)` で作り、「1 byte 違い」は写しの最後の byte を反転して作る
  - `destroy` で終わらせた部屋（`ended` が空の配列）への `destroy-if-unchanged` は 412
  - `data` に `ended` として digest を入れた部屋は、同じ本文なら 204、1 byte 違いの digest なら 412
  - `data` に旧形式の `snapshot` として digest を入れた部屋も、同じく 204 と 412。`snapshot` が空の配列なら 412
  - `seed` した部屋に、書き出した内容の 1 byte 違いを送ると 409 で、その後に同じ内容を送ると 204
- [ ] `timingSafeEqualStr`・`secretFailureKey` を `secret.test.ts` の直接のテストから作り、`ticket.ts` と `CollabRoom.ts` の写しを消す。長さの違い、最後の 1 文字だけの違い、`missing` と `too-short` を確かめる
- [ ] `requireServiceAuth` を直接のテストから `serviceAuth.ts` へ移す。未設定と短い秘密はログ 1 回と `false`、Bearer の不一致とヘッダー無しはログ無しの `false`、一致は `true`。ログは `serviceAuth.ts` で `console.log` を直接呼び、`CollabRoom.ts` の `logSafe` は export しない。`index.ts` は `requireServiceAuth` を `serviceAuth.ts` から、`UUID_V4` を `ticket.ts` から import し、`handshake.ts` の再 export を消す
- [ ] 2 つの判定を直接のテストから `messageAdmission.ts` へ移す
  - awareness: 大きさの超過、読めない本文、入れ子の超過、全部を落とす（状態付きと、`null` だけ）、一部を落として作り直す、そのまま通す（受け取った配列と同じ参照を返す）。大きさと読めない本文が重なれば `awareness-too-large`
  - sync: step1 のちょうど上限と 1 byte 超過、`message-too-large`、`document-too-large`、読めない本文、`admit`
- [ ] `equalBytes` を作り、3 か所を置き換える
- [ ] `CollabRoom.ts` で使わなくなった import を消す: `COLLAB_MAX_AWARENESS_MESSAGE_BYTES`・`COLLAB_MAX_AWARENESS_STATE_NESTED`・`COLLAB_MAX_SYNC_STEP1_BYTES`・`secretUnusableReason`・`UpdateAdmissionVerdict`・`AwarenessEntry`・`encodeAwarenessEntries`・`readAwarenessEntries`・`readSyncUpdatePayload`。`judgeUpdateAdmission` は `seed` と `export` が使うので残す
- [ ] 1 か所ずつ壊して確かめる: 3 つの比較のそれぞれ（長さだけの比較にする、`ended` は長さの確認を外して `ended.every` にする）、`index.ts` と `CollabRoom.fetch` の認証、`CollabRoom.ts` から 2 つの判定に渡す引数（`roomClientId` を別の値にする、`documentBudget` の判定を外す）
- [ ] `src/` で `CollabRoom.js` を import するのが `index.ts` だけであることを検索で確かめる

## Task 2: Worker の退避と受信の流れ（項目 4）

**Files:** 新規 `src/artifactEvacuation.ts`、`tests/artifactEvacuation.test.ts`。変更 `src/CollabRoom.ts`・`src/yjsProtocol.ts`、`tests/CollabRoom.test.ts`・`tests/CollabRoomEmptyUpdate.test.ts`

**Interfaces:** Consumes `secretFailureKey`（Task 1）。Produces

```ts
// src/artifactEvacuation.ts
resolveEvacuateTarget(options: { url: string | undefined; serviceSecret: string | undefined }):
  | { ok: true; url: string; serviceSecret: string }
  | { ok: false; logReason: string | null } // null は URL が無い・使えないとき（ログを出さない）
postArtifactEvacuation(options: {
  url: string;
  serviceSecret: string;
  sessionId: string;
  update: Uint8Array;
  fetchImpl?: typeof fetch;
}): Promise<boolean>
// src/CollabRoom.ts の private メソッド
authenticateSocket(sessionId: string, session: SessionSocket, data: Uint8Array): Promise<void>
receiveSync(session: SessionSocket, data: Uint8Array, now: number): void
receiveAwareness(session: SessionSocket, data: Uint8Array, now: number): void
```

- [ ] 固定のテストを足す
  - describe「CollabRoom の 1 通の上限」（`flushMicrotasks` がある）: 失効の確認の間の切断。`linkId` 付きで `open` し、`createRoom` が返す `storage` の `get` を、`revoked:<linkId>` のときだけ止まるものに差し替える。`socket.credential` のチケットを `message` で送り、読み取りが始まってから `close` を届け、再開させる。`send` が呼ばれず、接続数が 0 のまま
  - describe「文書の差分保存」（`controlDocumentWrites`・`hold`・`settle`・`edit` がある）: 退避の保存を待つ間に内容が変わったとき。退避先の URL を設定し、書き込みを止めたまま編集して切断し、TTL の alarm を始める。`settle` の後に別の利用者が接続して編集し、書き込みを再開させる。送信 0 回、`evacuate-` で始まるログ 0 回、60 秒後の alarm を張らない、後から来た接続を閉じない
  - 検証が失敗し、その間に閉じたとき（今ある、検証の間に閉じる 4 件は検証が成功するので、拒否の位置を守れない）。有効なチケットで `open` した後、`jest.setSystemTime` で期限を過ぎさせ、`pauseNextTicketVerification` で止めて `message` を送り、`close` を届けてから再開する。`ws-auth-failed` のログも `socket.close` も 0 回
  - 猶予切れの通知を待つ間の切断。`PARTICIPANT_DROP_URL` を設定し、1 人目を切断して猶予を過ぎさせる（alarm は動かさない）。2 人目の認証で `fetch` を止め、その間に 2 人目の `close` を届けて再開する。2 人目の `send` が呼ばれない
  - awareness の回数の枠を使い切った後に、読めない awareness を送っても、`ws-message-rejected reason=invalid-message` のログが出ない
  - 退避の送信を待つ間の終了。退避先の URL を設定し、`fetch` を止めて TTL の alarm を始める。送信が始まってから `destroy-if-unchanged` を 204 で終わらせ、`fetch` を再開して alarm の完了を待つ。同じ内容の `destroy-if-unchanged` が、もう一度 204 になる（保存した digest が空の配列で上書きされない）
  - 既存の「URL への退避は保存が失敗し続ける間は送らず、60 秒後の alarm を張る」に、1 回目の alarm の後の `evacuate-failed` のログがちょうど 1 回であることを足す
  - `CollabRoomEmptyUpdate.test.ts`: `createRoom` に `overrides: Partial<CollabEnv> = {}` を足し、`SERVICE_SECRET` が未設定・文書が 0 byte・URL ありで TTL になっても、`service-secret-missing` のログが出ないこと
- [ ] `artifactEvacuation.ts` を直接のテストから作る。送信先: URL 無し・使えない URL は `logReason: null`、秘密の未設定と短い値はそれぞれのログの文字列、URL と秘密の両方が使えなければ `null`。送信: `init` 全体（`redirect`・`method`・3 つのヘッダー・本文）、2xx・非 2xx・例外、`sessionId` が空の文字列のとき
- [ ] `evacuateAndDestroy` を置き換える。`postArtifactEvacuation` には `sessionId: this.sessionId ?? ""` を渡し、`fetchImpl` は渡さない（既定の `fetch` は、`participantDrop.ts` と同じく呼び出しのときに読む）。`sessionId` が無いことを、送信を見送る理由にしない。storage への保存は今の処理とログのままで、`isPersisted()` を呼ばない。最後の判定は「未退避で、文書が空でなければ alarm」のままにする。`isPersisted` を囲む `try` は残す。使わなくなった `resolveCallbackUrl` の import を消す
- [ ] `onSocketMessage` を 3 つに分ける。検証の結果による拒否（`invalid-ticket`）は、検証の後の再確認より後に置く。`now` は今と同じく種類の判定の後に 1 回だけ取る。`receiveSync` と `receiveAwareness` に `await` を入れない
- [ ] `handleSyncMessage` の `messageType` と `void` を消す
- [ ] 1 か所ずつ壊して確かめる: 失効の確認の後の再確認、検証の後の再確認、`invalid-ticket` の拒否を再確認の前へ移す、猶予切れの通知の後の再確認、退避の後の破棄済みの確認、回数の制限を判定の後にする（文書・awareness）、`isPersisted` が `false` のときの終了、空の文書の確認、保存の例外を `try` の外へ出す
- [ ] `artifactEvacuation.ts` と `messageAdmission.ts` が `CollabRoom.js` を import していないことを検索で確かめる

## Task 3: 共有の権限と依存（項目 5・6・7・8・11 の移動）

量が多いので、2 人の実装者が順に進める。それぞれの終わりに検証とレビューをする。下の Files・手順・壊す確認・検索は、触るファイルで振り分ける。

- **Task 3a**: 項目 5・11 の移動と `share/` の `catch` 4 か所・項目 6 の切り出し。`common/guardStorage`・`shareOwnership`・`shareCommentAccess`・`shareCommentViews` と、`ShareListItem` の再 export の削除。`CommentAccess` の import 先（`handleShareCommentsApi.ts`・`shareScopeHttp.ts`・`shareCommentService.test.ts`）もここで直す。
- **Task 3b**: 項目 7・8 と、項目 6 の通知の経路。`shareApiDeps`・`takeShareViewRateLimit`・`handleNotificationScopeRequest` と、`handleShareNotificationsApi.ts` の再 export の削除。固定のテストのうち、IP の枠と通知の一覧の 3 つはこちらに置く。3a の `resolveCommentAccess` を使う。

**Files:**
- 新規 `common/guardStorage.ts`（`share/guardStorage.ts` から移して元を消す。`guardStorage.test.ts` も `common/__tests__/` へ）・`share/shareOwnership.ts`・`share/shareCommentAccess.ts`・`share/shareCommentViews.ts`・`share/shareApiDeps.ts`
- 変更 `share/shareService.ts`・`shareCommentService.ts`・`shareNotificationService.ts`・`shareScopeHttp.ts`・`shareRatePolicy.ts`・`handleShareApi.ts`・`createShareApiDeps.ts`・`handleShareCommentsApi.ts`・`handleShareNotificationsApi.ts`・`handleShareNotificationPrefsApi.ts`・`shareRoutes.ts`・`resolveShareLinkByToken.ts`・`resolveShareViewByToken.ts`・`loadCurrentShareDocument.ts`・`loadShareDocumentFromRevision.ts`
- 型の import だけを直すテスト（`share/__tests__/`）: `ShareApiDeps` は `createShareApiDeps`・`handleShareApi`・`handleShareCommentsApi`・`handleShareNotificationPrefsApi`・`handleShareNotificationsApi`・`shareRoutes`・`shareService.ownerCheck`、`CommentAccess` は `shareCommentService`
- 新しいテスト `share/__tests__/shareOwnership.test.ts`・`shareCommentAccess.test.ts`・`shareCommentViews.test.ts`・`shareApiDeps.test.ts`。足すテスト `shareRatePolicy.test.ts`・`handleShareApi.test.ts`・`handleShareCommentsApi.test.ts`・`handleShareNotificationsApi.test.ts`

**Interfaces:** Produces

```ts
// share/shareOwnership.ts
requireOwnedMap(store: ShareStore, session: ShareSession, mapId: string): Promise<ShareResult<SharedMapRecord>>
requireOwnedLink(store: ShareStore, session: ShareSession, linkId: string):
  Promise<ShareResult<{ link: ShareLinkRecord; map: SharedMapRecord }>>
// share/shareCommentAccess.ts
type CommentAccess // 今の shareCommentService.ts の定義のまま
resolveCommentAccess(
  deps: {
    store: ShareStore;
    tokenSecret: string;
    getSession: () => Promise<ShareSession>;
    getCommenter: () => Promise<ShareCommenter | null>;
  },
  scope: ShareCommentsScope,
  options: { requireActor: boolean },
): Promise<ShareResult<CommentAccess>>
canResolveThread(access: CommentAccess, thread: ShareCommentThreadRecord): boolean
canDeleteComment(access: CommentAccess, thread: ShareCommentThreadRecord, comment: ShareCommentRecord): boolean
// share/shareCommentViews.ts（1 件の変換 toCommentView は export しない）
toThreadView(access: CommentAccess, thread: ShareCommentThreadRecord, comments: readonly ShareCommentRecord[]): ShareCommentThreadView
// share/shareApiDeps.ts
type ShareApiDeps // 今の handleShareApi.ts の定義のまま
resolveShareStore(deps: Pick<ShareApiDeps, "store" | "d1" | "r2">): ShareStore
resolveCommentStore(deps: Pick<ShareApiDeps, "commentStore" | "d1">): ShareCommentStore
resolveNotificationStore(deps: Pick<ShareApiDeps, "notificationStore" | "d1">): ShareNotificationStore
// share/shareRatePolicy.ts に足す
takeShareViewRateLimit(
  request: Request,
  token: string,
  deps: { viewRateLimiter?: FixedWindowRateLimiter; trustedClientIp: TrustedClientIpConfig; tokenSecret: string },
): boolean
```

- [ ] 固定のテストを足す
  - 閲覧の API とコメントの一覧（トークン）のそれぞれで、IP のキーだけを拒む制限器を渡すと 429 で、記録されたキーが IP の 1 つだけであること。閲覧は `recordingViewLimiter` と同じ形で、IP のキーだけを拒むものを作る。コメントは `recordingLimiter((key) => key.startsWith("view:ip:"))`
  - 通知の一覧（`handleShareNotificationsApi.test.ts` の `setup`・`tokenScope`・`ownerScope`）で、`getSession`・`getCommenter` を数える関数に差し替え、ストアを監視する。トークンは `findLinkAndMapByTokenHash` 1 回・`getMap` 0 回・`getSession` 0 回・`getCommenter` 1 回。所有者は `getMap` 1 回・`getSession` 2 回（枠と権限）・`getCommenter` 1 回
  - 同じ API で、閲覧用のリンクと未ログインが重なれば 404 で `getCommenter` 0 回。所有者の経路で、他人のマップと `getCommenter` の `null` が重なれば 404 で `getCommenter` 0 回。所有者のセッションと `userId` の違う投稿者なら 401。`getCommenter` の例外は、トークンの経路で 502 の `storage-error`
- [ ] `guardStorage` を移し、使う側 3 つ（`shareService.ts`・`shareCommentService.ts`・`shareNotificationService.ts`）の import を直す。`resolveShareLinkByToken.ts`・`resolveShareViewByToken.ts`・`loadCurrentShareDocument.ts`・`loadShareDocumentFromRevision.ts` の `try`/`catch` も `guardStorage` に置き換える。空のトークンと未公開の確認は外に、`tokenHash` の計算は中に残す。4 つとも、ストアの例外が `storage-error` になるテストが無ければ、先に足す
- [ ] 所有者の確認を直接のテストから `shareOwnership.ts` へ移す。未ログイン（ストアを読まない）、無い、他人のもの、ストアの例外、リンクはあるがマップが無い
- [ ] 権限の解決と能力の判定を直接のテストから `shareCommentAccess.ts` へ、表示の変換を `shareCommentViews.ts` へ移す。`ShareCommentService.resolveAccess` は `resolveCommentAccess` を呼ぶだけにする。`transitionThread` は `canResolveThread`、`deleteComment` は `canDeleteComment` を使う。能力の見本は、所有者・スレッドの作成者・コメントの投稿者・どれでもない人・未ログイン。スレッドの作成者は、他人のコメントを消せない
- [ ] `ShareApiDeps` と既定のストアの選択を `shareApiDeps.ts` へ移す。差し込んだ実体をそのまま返すことと、無ければ渡した `d1` で読むストアになることを直接のテストで確かめる。`createShareApiDeps.ts` の 2 つの関数と `handleShareApi.ts` の `resolveService` を置き換える
- [ ] `takeShareViewRateLimit` を直接のテストから作り、`handleViewShare` と `takeScopeRateLimit` を置き換える。429 の応答は呼び出し側に残す
- [ ] `handleNotificationScopeRequest` を、`resolveCommentAccess` に `resolveShareStore(deps)`・`tokenSecret`・`getSession`・`getCommenter` を渡す形にする。枠の後に、通知のサービスの用意 → 権限の解決 → `run` の順を変えない。同じ関数の、コメントの側へ同じ通知のサービスを渡すというコメントを消し、「ストアはサービス経由」のコメントを今の形に直す
- [ ] 要らない再 export を消す: `shareService.ts` の `ShareListItem`、`handleShareNotificationsApi.ts` の `ShareNotificationsListValue`・`ShareNotificationsReadValue`。どちらも、使う側は `domain/share` から import している
- [ ] 1 か所ずつ壊して確かめる: 所有者の確認の使う側（公開・リンクの作成・失効・再発行・共有解除・コメントの所有者の経路）、能力の判定の使う側（表示の 2 つ・解決と再開・削除）、枠の使う側 2 つ、既定のストアの使う側、通知の経路の `requireActor`（常に `true` にする。`false` では、後の処理が同じ 401 を返すので落ちない）、`guardStorage` に置き換えた 4 つ
- [ ] 次の import が、型も含めて無いことを検索で確かめる: `shareOwnership.ts` → `shareService`、`shareCommentAccess.ts` → `shareCommentViews`・`shareCommentService`、`shareCommentViews.ts` → `shareCommentService`、`shareRatePolicy.ts` → `shareApiDeps`、`shareService.ts`・`shareCommentService.ts`・`shareNotificationService.ts` → `shareApiDeps`。`handleShareApi` から `ShareApiDeps` を import する所と、`share/guardStorage` の import が残っていないこと

## Task 4: 共有のストアと組み立て（項目 9・10・16 の一部）

**Files:**
- 新規 `share/shareRecords.ts`・`share/activeLinkPermission.ts`、`share/__tests__/activeLinkPermission.test.ts`
- 変更 `share/shareService.ts`・`shareStore.ts`・`shareWrite.ts`・`shareNotificationStore.ts`・`resolveShareLinkByToken.ts`・`resolveShareViewByToken.ts`・`testing/memoryShareStore.ts`
- 記録の型の import だけを直すファイル: `share/loadCurrentShareDocument.ts`・`shareOwnership.ts`・`shareCommentAccess.ts`、テスト `resolveShareLinkByToken`・`resolveShareViewByToken`・`shareCommentService.listD1`・`shareService.listMaps`・`shareStore` と、Task 3 で足したテストのうち記録の型を import しているもの
- テストの変更 `share/__tests__/shareStore.test.ts`・`shareQuota.test.ts`・`shareNotificationStore.test.ts`・`handleShareApi.test.ts`・`resolveShareLinkByToken.test.ts`・`resolveShareViewByToken.test.ts`

**Interfaces:** Consumes Task 3 の `shareOwnership.ts`。Produces

```ts
// share/shareRecords.ts（今の shareStore.ts の定義のまま）
type SharedMapRecord; type ShareRevisionRecord; type ShareLinkRecord; type ShareViewRecord
// share/activeLinkPermission.ts
activeLinkPermission(found: { link: ShareLinkRecord; map: SharedMapRecord }): ShareLinkPermission | null
// share/shareService.ts の中だけ
buildRevision(input: { id: string; sharedMapId: string; documentJson: string; publishedAt: string }):
  { revision: ShareRevisionRecord; body: Uint8Array }
issueLink(sharedMapId: string, permission: ShareLinkPermission): { link: ShareLinkRecord; token: string }
```

- [ ] 固定のテストを足す
  - `shareStore.test.ts`: `listMapsByOwner`・`getMap`・`listRevisionsByMap`・`getRevision`・`getLink`・`listLinksByOwner`・`findLinkByTokenHash`・`findLinkAndMapByTokenHash`・`findShareViewByTokenHash` が `exec` に渡す SQL を、文字列全体で比べる（空白と改行も）。期待値は変更前の SQL の写しをテストに直接書き、定数を import しない
  - `shareNotificationStore.test.ts`: `markRead` の 2 回目の SQL（未読数）の全文と引数
  - `handleShareApi.test.ts`: `createId`・`createToken`・`nowIso` を、呼ばれた順を 1 つの配列に記録するものにする。共有の作成は ID・ID・ID・トークン・時刻、リンクの作成と再発行は ID・トークン・時刻、公開は ID・時刻。作成では `commitShare` に渡した内容の、マップ → リビジョン → リンクの ID と、日時が 1 つの値にそろうこと、`expiresAt` が `null` であることも比べる
  - 同じテストで、未知の権限のリンクの作成、失効したリンクの再発行、壊れた文書の公開は、`createId`・`createToken` を 1 度も呼ばないこと
  - `createId` か `createToken` が例外を投げると、作成・公開・リンクの作成・再発行のどれも、`storage-error` にせず、例外がそのまま外へ出ること
  - `resolveShareLinkByToken`・`resolveShareViewByToken`: メモリのストアの検索（`findLinkAndMapByTokenHash`・`findShareViewByTokenHash`）を `jest.spyOn` で差し替え、失効だけ・未公開だけ・未知の権限だけの行を返すと、どれも `not-found` になること。ほかの項目は有効な値にする
- [ ] 記録の型を `shareRecords.ts` へ移し、使う側の import を直す。`shareStore.ts` からの再 export は残さない
- [ ] 列の並びを `shareStore.ts` の中の定数にする（マップ・リビジョン・リンク・JOIN の共通の列）。未読数の SQL も `shareNotificationStore.ts` の中の定数にする
- [ ] `activeLinkPermission` を直接のテストから作り、2 か所を置き換える
- [ ] `buildRevision` と `issueLink` にまとめ、`createShare`・`publish`・`createLink`・`reissueLink` を置き換える。どちらも `guardStorage` の外で呼ぶ。`toIssued` には、`issueLink` に渡した権限を渡す（`link.permission` は `string` なので型が合わない。`as` は書かない）。`createShare` は、マップとリビジョンの ID を作ってから `issueLink` を呼び、リビジョンとマップの日時に `link.createdAt` を使う。`publish` は、ID を作ってから時刻を取り、`buildRevision` に渡す
- [ ] `findMapByOwnerAndLocalMapId` を、型・D1 の実装・メモリの実装から消す。`shareStore.test.ts` はその 2 つの確認と 3 回目の SQL の確認、使わなくなる `reply(row)` を消し、テストの名前から組での検索を外す。`shareQuota.test.ts` の「重複共有は個別照会をせず R2 保存前に拒否する」は、監視を外して名前を「重複共有は R2 保存前に拒否する」にする。もう 1 か所（`"50"` のマップを探す所）は、`listMapsByOwner` の結果から `localMapId` で探す
- [ ] 1 か所ずつ壊して確かめる: 列の定数の使う側、有効なリンクの判定の使う側 2 つ（どちらも判定の結果を捨てて、行の権限をそのまま返す形）、`issueLink` の使う側 3 つ（権限を `comment` に固定する。`view` では共有の作成が落ちない）、`buildRevision` の使う側 2 つ
- [ ] `shareWrite.ts` と `shareRecords.ts` が `shareStore` を import していないことを検索で確かめる

## Task 5: 共同編集のサーバー（項目 11 の置き換え・12・13・14・15・16 の一部）

触るファイルが重ならない 2 つの作業なので、2 人の実装者が順に進める。それぞれの終わりに検証とレビューをする。

- **Task 5a**: 項目 11 の置き換え・12・15・16 のストア。`collabSeed.ts`・`collabService.ts`・`collabStore.ts`・`testing/memoryCollabStore.ts` と、そのテスト。
- **Task 5b**: 項目 13・14・16 の `destroy`。`httpCollabRoomClient.ts`・`collabRoomClient.ts`・`testing/memoryCollabRoomClient.ts`・`handleCollabApi.ts`・`createCollabApiDeps.ts` と、そのテスト。

**Files:**
- 新規 `collab/collabSeed.ts`、`collab/__tests__/collabSeed.test.ts`
- 変更 `collab/collabService.ts`・`httpCollabRoomClient.ts`・`collabRoomClient.ts`・`handleCollabApi.ts`・`createCollabApiDeps.ts`・`collabStore.ts`・`testing/memoryCollabStore.ts`・`testing/memoryCollabRoomClient.ts`
- テストの変更 `collab/__tests__/collabService.test.ts`・`httpCollabRoomClient.test.ts`・`handleCollabApi.test.ts`・`createCollabApiDeps.test.ts`・`collabStore.test.ts`・`memoryCollabRoomClient.test.ts`

**Interfaces:** Consumes `guardStorage`（Task 3 の `@/server/common/guardStorage`）。Produces

```ts
// collab/collabSeed.ts
resolveSeedUpdate(
  store: Pick<CollabStore, "findLatestEndedWithArtifact" | "getArtifact">,
  input: { ownerUserId: string; localMapId: string; documentJson?: string; seedFromArtifact?: boolean },
): Promise<ShareResult<{ update: Uint8Array; omittedNodeCount: number }>>
// collab/httpCollabRoomClient.ts の中だけ（async にせず、fetch の Promise をそのまま返す）
requestRoom(sessionId: string, action: string, init: {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: BodyInit;
}): Promise<Response>
// collab/handleCollabApi.ts の中だけ
readCollabJson(request: Request, deps: Pick<CollabApiDeps, "maxBodyBytes">): ReturnType<typeof readJsonBody>
// collab/testing/memoryCollabStore.ts
type MemoryCollabStore // CollabStore に、findActiveBySharedMapId・listParticipants と、3 つ目の引数（今の patch）を省略できる updateStatus を足したもの
createMemoryCollabStore(): MemoryCollabStore
```

- [ ] 固定のテストを足す
  - `collabService.test.ts` の「%s のストレージ例外を storage-error に変換する」にならい、開始は `findOpenByOwnerAndLocalMapId` の例外、参加は `findLinkByTokenHash` の例外で `storage-error`。`setup` は共有のストアの関数を作成時に渡すので、参加は、例外を投げる関数を渡した `createCollabService` をテストの中で作る
  - 開始の理由の優先。どれも `insertSession` と `createId` を呼ばないこと（`createId` を数える関数にするため、`createCollabService` をテストの中で作る）
    - 既存のセッションと壊れた `documentJson` が重なれば `already-exists`
    - 既存のセッションと無い共有マップが重なれば `already-exists`
    - 他人の共有マップと壊れた `documentJson` が重なれば `not-found`、自分の共有マップで `localMapId` が違うときは `invalid-request`
    - `seedFromArtifact` で前回の成果物が無ければ、`documentJson` が壊れていても `export-empty`
    - 成果物の行はあるが R2 に無い、または 0 byte なら `export-empty`
    - `seedFromArtifact` でなく `documentJson` も無ければ `invalid-request`
  - `httpCollabRoomClient.test.ts`: 6 つの呼び出し（`seed`・`export` の GET と POST・接続数・`revokeLink`・`destroyIfUnchanged`）の URL と `init` 全体を比べる。`headers` は素のオブジェクトのまま比べ、`content-type` の有無を確かめる。`signal` は `expect.any(AbortSignal)`。部屋の ID は `a/b` にして、`a%2Fb` に変換されることを確かめる。`operations` の表に `revokeLink`（`revoke-failed`）と `destroyIfUnchanged`（`destroy-failed`）を足す。`revokeLink` の 500 は `revoke-failed`。`revokeLink` と `destroyIfUnchanged` は、200 でも `revoke-failed` と `destroy-failed`（成功は 204 だけ）
  - `handleCollabApi.test.ts`: チケットの再発行の本文が、壊れた JSON なら 400、上限超過なら 413 で、本文の理由と `no-store` を確かめる。`reissueTicket` は呼ばれない
  - `createCollabApiDeps.test.ts`: `notConfiguredResponse` の 503・本文・`no-store`
  - `collabStore.test.ts`: `getSession`・`findOpenByOwnerAndLocalMapId`・`findLatestEndedWithArtifact` の SQL を文字列全体で比べる。期待値はテストに直接書く
- [ ] `resolveSeedUpdate` を直接のテストから作り、`startSession` を置き換える。壊れた成果物の `omittedNodeCount` つきの失敗をそのまま返すことを含める
- [ ] `collabService.ts` の 8 か所を `guardStorage` に置き換える。`endSession` の `return await closeSession(...)` は、`guardStorage` に渡す関数の中で返せば例外も変換される。`try` の外にある入力の確認は外に残す
- [ ] `requestRoom` を作り、すべての呼び出しを置き換える。`Buffer.from`・`requestRoom` の呼び出し・本文の読み取りは、各メソッドの `try` の中に置く
- [ ] `CollabRoomClient` の `destroy` を消す: 型と `CollabRoomDestroyResult`、未設定のときの実装、HTTP の実装、メモリの実装
  - `httpCollabRoomClient.test.ts`: `destroy` の 2 件と `operations` の行を消し、最後の「本番で直接生成しても %s へ送らない」は `room.getConnectionCount("s")` で確かめる
  - `memoryCollabRoomClient.test.ts` の「destroy 後は接続拒否…」: `exportYjsUpdate` で読んだ内容を `destroyIfUnchanged` に渡す形にする
  - `handleCollabApi.test.ts` の `createMemoryRoom`: `destroy` の本体を `destroyIfUnchanged` に移す
- [ ] `readCollabJson` を作って 3 か所を置き換え、`createCollabApiDeps.ts` の直書きを `COLLAB_PRIVATE_NO_STORE` にする
- [ ] `collabStore.ts` の列の並びを定数にし、使われていない `findActiveBySharedMapId`・`listParticipants`・`updateStatus` の 3 つ目の引数・`ParticipantRow`・`participantFromRow` を消す。先にメモリの実装へ `MemoryCollabStore` を付ける。`collabStore.test.ts` は、検索の表の「共有マップ」の行、`updateStatus` の表の「パッチ省略」以外の 3 行、参加順で読む確認を消し、残る 1 件を `it` にする
- [ ] 1 か所ずつ壊して確かめる: 8 つのメソッドの `guardStorage`、開始の確認の順（文書の用意を共有マップの確認の前に移す、ID の作成を文書の前に移す）、`requestRoom` の `redirect` と `signal`、204 だけを成功とする 2 か所（`response.ok` にする）、`content-type` の有無、`readCollabJson` の使う側 3 つ
- [ ] `collabSeed.ts` が `collabService` を import していないことと、`common/guardStorage.ts` が `@/server/` を import していないことを検索で確かめる

## Task 6: 小さな重複と使われていないもの（項目 16 の残り・17）

**Files:** 変更 `stt/sttConfig.ts`・`stt/sttErrors.ts`・`stt/openaiWhisperTranscriber.ts`・`share/emailSender.ts`・`share/resendEmailSender.ts`・`share/handleShareCommentsApi.ts`・`illustration/cloudflareImageGenerator.ts`・`illustration/handleIllustrationRequest.ts`・`aiAssist/aiAssistTasks.ts`、`client/src/domain/pins/pinsCodec.ts`。テスト `stt/__tests__/sttConfig.test.ts`・`openaiWhisperTranscriber.test.ts`、`illustration/__tests__/cloudflareImageGenerator.test.ts`・`handleIllustrationRequest.test.ts`、`aiAssist/__tests__/aiAssistTasks.test.ts`、`share/__tests__/handleShareCommentsApi.test.ts`、`client/src/domain/pins/__tests__/pinsCodec.test.ts`

**Interfaces:** Consumes `isSafeInteger`・`isPositiveSafeInteger`（`@/domain/shared/safeInteger`）。`readSttConfig(env)` の結果は `{ apiKey: string; model: string } | null` になる

- [ ] 固定のテストを足す
  - 文字起こし: `OpenAI.APIError` の 500 は `[stt] kind=upstream status=500`、`APIUserAbortError`・`APIConnectionTimeoutError`・`APIConnectionError`・普通の `Error` は `[stt] kind=upstream status=-` のログが 1 回で、どれも `SttError` の `upstream`
  - コメントの作成の `nodeId` は、既存の「nodeId が %s なら 400」が `0`・負数・小数・文字列・安全な整数を超える値を固定しているので、足さない
  - AI の 2 つの課題（重要度の `targetIds` と、重複の `visibleNodeIds`）: 枝の中の ID を `0` と `-1` にして通ること、`1.5` と文字列は拒むこと
  - ピン: `nodeId` の `0` と `-1` が修復なしで読めること、`1.5` と文字列のピンは、今と同じ結果になること
- [ ] `classifyError` を消し、`sttFailure("upstream", statusOf(error) ?? undefined)` にする。`SttErrorKind` は `sttErrors.ts` の中だけの型にする
- [ ] `SttConfig` の `allowedHosts` を消す。`sttConfig.test.ts` は、表の期待値から `allowedHosts` と `if` を外し、結果全体を `toEqual` で比べる。`readSttAllowedHosts` のテストは変えない
- [ ] `resendEmailSender.ts` の再 export を消し、`EmailSendResult` を `emailSender.ts` の中だけの型にする
- [ ] `cloudflareImageGenerator.ts` の再 export と、その理由のコメントを消す。`handleIllustrationRequest.ts` と 2 つのテストは、`ImageGenerationError`・`CloudflareConfig`・`ImageGenerationErrorKind` を `cloudflareErrors.ts` から import する
- [ ] 整数の判定 4 か所を置き換える。`handleShareCommentsApi.ts` だけが `isPositiveSafeInteger`、ほかの 3 か所は `isSafeInteger`
- [ ] 1 か所ずつ壊して確かめる: 整数の判定の 4 か所（もう一方の関数に取り替える）

## Task 7: 文書と検証

**Files:** 変更 `docs/architecture/server.md`・`sharing.md`・`comments.md`・`collaboration.md`、`docs/specifications/api.md`、`docs/setup/share-setup.md`、`ROADMAP.md`、`docs/roadmap-history.md`

- [ ] 文書を直す
  - `docs/architecture/server.md` の共通処理: 共有と共同編集が使う、ストアの例外の扱い（`guardStorage`）を足す
  - `docs/architecture/sharing.md`: 外向きの通信の、共同編集の失敗の理由に `revoke-failed` を足す。共有 API の `guardStorage` は、置き場所を `server/common/` にし、使う所は、ファイル名の列挙をやめて「共有のサービス・所有者の確認・権限の解決・リンクと文書の読み込みと、共同編集の `collabService`」と役割で書く。所有者の確認の置き場所を `shareOwnership` にする
  - `docs/architecture/comments.md` のサーバーの構成: アクセスの解決は `shareCommentAccess`、表示への変換は `shareCommentViews`、操作は `shareCommentService`。通知系の前段は、コメントのサービスを通さずに権限を解決する。閲覧の枠は `takeShareViewRateLimit` を共用する。`ShareApiDeps` は `shareApiDeps` から受け取る
  - `docs/architecture/collaboration.md`: サーバーに、開始に使う文書を選ぶ `collabSeed` を足す。Worker の管理 API への通信の列挙を、`seed`・`export`・`connections`・`revoke-link`・`destroy-if-unchanged` にする。受信の判定は `messageAdmission.ts`、退避の送信は `artifactEvacuation.ts`、順序と状態は `CollabRoom.ts` が持つことを書く
  - `docs/specifications/api.md` の 22.8 節: ファイルの列挙に `shareCommentAccess.ts`・`shareCommentViews.ts`・`shareApiDeps.ts`・`shareOwnership.ts` を足す
  - `docs/setup/share-setup.md` の、管理 API が 401 で失敗するという記述の列挙も、同じ 5 つにする
  - 設計の「文書」に挙げた残り（`overview.md`、サービス秘密の説明、`collab-worker/README.md`、古いコメント）を直す
- [ ] 旧い名前と場所を `docs/architecture/`・`docs/specifications/`・`docs/setup/`・`docs/development/`・`client/README.md`・`collab-worker/README.md`・コードのコメントで検索する（`docs/superpowers/` と `docs/roadmap-history.md` の過去の記録は変えない）
  - 0 件になるもの: `share/guardStorage`・`findMapByOwnerAndLocalMapId`・`CollabRoomDestroyResult`、`stt/` の `classifyError`、`SttConfig` の `allowedHosts`。`findActiveBySharedMapId` は、`testing/` とテストを除いて 0 件
  - 名前は残るので、説明している処理が移っていないかを 1 件ずつ見るもの: `handleShareApi`・`shareCommentService`・`shareService`・`shareScopeHttp`・`shareRatePolicy`・`shareStore`・`requireOwned`・`requireServiceAuth`・`CollabRoom`・`onSocketMessage`
- [ ] `ROADMAP.md` の「現在地」と「最終更新」を更新する。完了した内容はこの変更（#227）にし、リファクタリングの残りは hooks と components にする。今の #226 の内容は `docs/roadmap-history.md` の「改善と検証の記録」の先頭へ移す。履歴に同じ番号の「PR #227」があるので、かんばんの番号には「PR」を付けない
- [ ] `client` で `node ../.claude/dev-flow/unused.cjs` を実行し、循環が 0 件で、使われない export が増えていないことを確かめる
- [ ] `client` で `npm run verify`、`collab-worker` で `npm run typecheck` と `npm test` を実行し、始める前との件数の違いを、消したテストと足したテストで説明できることを確かめる
