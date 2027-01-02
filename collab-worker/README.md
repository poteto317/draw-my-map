# collab-worker

Phase 39 共同編集用 Cloudflare Worker + Durable Object。

## 役割

- `GET/WS /collab/:sessionId` — ticket 検証後に Yjs sync / awareness
- `POST /rooms/:sessionId/seed` — 管理 API（`Authorization: Bearer <SERVICE_SECRET>`）
- `GET /rooms/:sessionId/export` — 従来の本文なし終了向けに文書を書き出す
- `POST /rooms/:sessionId/export` — 終了時のバイナリ Yjs update を検証・適用してから文書を書き出す
- `GET /rooms/:sessionId/connections` — 利用者数（再接続の猶予中を含み、同じ利用者の複数タブは 1 人と数える）
- `POST /rooms/:sessionId/revoke-link` — リンクを失効させ、そのリンクで参加した接続を切る
- `POST /rooms/:sessionId/destroy-if-unchanged` — 文書が、送られた保存済みの文書と同じときだけ、全員を切断してルームを破棄する
- `POST /rooms/:sessionId/destroy` — 文書を比べずに破棄する。今の Next は呼ばず、版の違う Next のために残している
- `POST /rooms/:sessionId/purge` — R2 への保存と一致を確かめて終えたルームの文書を消す。応答は 204（削除済みでも同じ）、409（対象外。何も消さない）、503（失敗。再実行できる）

## 秘密（リポジトリに書かない）

| 名前 | 用途 |
|------|------|
| `TICKET_SECRET` | Next の `CF_COLLAB_TICKET_SECRET` と同一の専用の秘密（`AUTH_SECRET` と同じ値にしない）。**32 文字以上** |
| `SERVICE_SECRET` | Next の `CF_COLLAB_SERVICE_SECRET` と同一。**32 文字以上** |
| `ARTIFACT_EVACUATE_URL` | 任意。全員切断 TTL（5 分）後の成果物 POST 先 |
| `PARTICIPANT_DROP_URL` | 任意。grace 脱落時の参加者削除 POST 先（`/api/collab/drop-participant`） |

両 POST 先は全環境でユーザー名・パスワードを含まない HTTPS URL にする。localhost も例外なく HTTPS が必要。リダイレクトには追従しないため、最終 URL を指定する。未設定または不正な宛先には送信しない。退避先が無効なら成果物は Durable Object の storage に残り、取り出す API はない。参加者削除先が無効なら D1 への削除通知を省略し、ルームの参加枠は解放する。

秘密は 32 文字以上（前後の空白を除いた長さ）にし、`openssl rand -base64 32`（44 文字）で作ることを推奨する。2 つの秘密は別の値にする。`TICKET_SECRET` または `SERVICE_SECRET` が未設定・空・空白だけ、または 32 文字未満のとき、Worker は fail-closed で動く（短い場合の応答は未設定と同じ。値と長さはログに出さない）。本番の秘密の確認・更新の手順は `docs/setup/share-setup.md` の 4.4 節「共同編集の秘密の最小長と更新手順」を見る。

- 管理 API（`/rooms/...`）は 401 を返し、ログに `service-secret-missing`（未設定・空）または `service-secret-too-short`（32 文字未満）を出す。
- `TICKET_SECRET` が使えない場合、Worker 入口で WebSocket Upgrade を HTTP 403 で拒否する。ルームには転送せず、拒否理由のログも出さない。
- TTL 退避と参加者削除は、送信先（`ARTIFACT_EVACUATE_URL`・`PARTICIPANT_DROP_URL`）を設定しているとき、Next へ送らず、ログに `service-secret-missing`（短いときは `service-secret-too-short`）を出す（退避は DO の storage に残すが、取り出す API は無い）。

```bash
npx wrangler secret put TICKET_SECRET
npx wrangler secret put SERVICE_SECRET
```

ローカルの `wrangler dev` で使う秘密は `collab-worker/.dev.vars`（環境別なら `collab-worker/.dev.vars.<環境名>`）に置く。ルートの `.gitignore` で除外しているが、本番とは必ず別の値を使う（除外範囲や見本ファイルの扱いは [手順書の 4.4 節](../docs/setup/share-setup.md#44-phase-39-durable-objectcollab-workerと鍵の共有)）。

## 脱落通知と成果物の退避

`wrangler.toml` の互換日 `2025-11-01` では、次の 2 つの互換フラグを有効にして配備する。

- [`fetch_redirect_error`](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch) を使い、両 POST を指定先に送り、リダイレクトを拒否する。無効だと `redirect: "error"` を指定した時点で送信前に失敗する。
- [`web_socket_auto_reply_to_close`](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#websocket-auto-reply-to-close) でクライアントからの終了要求に自動応答する。通知の完了を待たずに WebSocket を閉じ、`CLOSING` のまま残るのを防ぐ。

応答は本文を読まず、2xx のみを成功とする。通信エラー、時間切れ、2xx 以外の応答は失敗として扱う。期限は Worker が応答を待つ上限で、時間切れでも Next 側の処理が済んでいる場合がある。

- **脱落通知（1 人につき 20 秒）**　再接続の猶予が切れた人の枠を解放し、送信前に再参加して接続中の人を除いて並行して通知する。初回同期と人数照会は通知の完了を待たない。alarm は自分が開始した全件の完了を待ってから空室かどうかを判定する。通知に失敗しても枠は戻さず、再送しない。D1 の参加者行が残る場合がある。通知の送信開始後に再参加すると、新しい参加者行が削除される場合がある。
- **成果物の退避（1 回につき 45 秒）**　空室が 5 分続くと退避を試み、成功を確認してからルームを終了する。送信後に成功を確認できず、ルームがまだ終了していないときは、Yjs 文書を保持して 60 秒後に再試行する。文書の比較で既に終了していれば再送しない。

## 制約

- 認証待ちはルームごとに8接続まで（超過は HTTP 429、5秒でタイムアウト）
- ルームごとに最大 8 人。各利用者の最後の接続が切れてから 2 分間は再接続用にその人の枠を確保する
- 認証済み WebSocket は 1 ルームで 1 人につき同時に 4 本まで（ルーム全体で最大 32 本）。リンクやチケットが異なっても同じ `userId` の接続を合算する
- 人数または 1 人あたりの本数を超えると、新しい接続だけを `4429`（`too-many-connections`）で閉じる。既存の接続は維持し、本人が 1 本閉じれば新たに 1 本開ける
- 所有者不在でも他参加者は継続
- 文書の update と awareness は送信元を除く全員に送る。依存待ち（pending）の update がある間だけ、文書の update を送信元にも送る
- ticket 平文はログに出さない
- 文書の上限: struct の数 100,000（`COLLAB_MAX_DOC_STRUCTS`）、`encodeStateAsUpdate` の byte 数 2 MiB（`COLLAB_MAX_DOC_BYTES`）、入れ子の値（`ContentAny` の中の object・array と object のキー）の数 250,000（`COLLAB_MAX_DOC_NESTED_VALUES`）。sync の step2・update は適用の前に、Worker がすでに持っている部分を除いた残りで適用後の大きさを見積もり、超えるなら適用・配信せずにその接続だけを `4413`（理由 `document-too-large`）で閉じる。ログは `ws-message-rejected reason=document-too-large`。client は `4413` で再接続しない
  - `Y.diffUpdate` と decode の前に、新しい部分を実体化せずに数えた struct の数・byte 数・入れ子の値の数（下限）で判定し、超えるなら decode しない
  - 見積もりの struct の数は、新しい struct の数に分割数を足す。分割は、新しい item の origin・rightOrigin、または削除範囲の端が Worker の文書の長さ 2 以上の `Y.Item` の内側を指すときだけ数える（削除範囲の端は Worker で削除済みでない struct のときだけ）。update の中どうしの分割は、update の中の長さ 2 以上の `Y.Item` の（長さ − 1）の合計で上を抑える
  - 現在の struct の数には、依存の欠けた update（pending）の struct を予約として足す（`Y.Item` は「長さ + 2」、`GC` は 1）
  - 新しい struct が 0 の update（参加者の step2 など）は struct の数を判定せず、byte 数だけで判定する。pending の予約で上限を超えた後もルームへの参加は妨げない
- 1 通の上限: 認証後は 2.5 MiB（`COLLAB_MAX_MESSAGE_BYTES`）で、超えると `4413`（理由 `message-too-large`）で閉じる。sync の step1 は 64 KiB（`COLLAB_MAX_SYNC_STEP1_BYTES`）で、超えると同じく `4413`（`message-too-large`）。ログは `ws-message-rejected reason=message-too-large`。Upgrade 後の先頭フレーム（チケット）は 4 KiB（`COLLAB_MAX_TICKET_MESSAGE_BYTES`）で、超えると `4401`（`unauthorized`）で閉じ、ログは `ws-auth-failed reason=message-too-large`。文字列のメッセージは `length` で先に判定し、UTF-8 の byte 数でもう一度判定する
  - client は接続と再接続のたびに自分の step1 を送る。state vector は clientID ごとに最大 10 byte 程度で、64 KiB は書き込んだ clientID が数千個まで収まる。超える文書では接続が `message-too-large` で閉じる。step1 もユーザー単位の更新制限（`COLLAB_DOC_UPDATE_LIMIT`）に数える
- 認証前に閉じた接続（`4401`・`4429`・`4410`）は登録しない。チケットの検証を待つ間に、拒否・切断・認証の期限切れ・同じ接続の 2 通目のチケットでの認証があったときも登録しない。閉じた接続に後から届いたメッセージは捨て、close と error の両方が届いても切断の処理は 1 回だけ行う
- sync の step2・update と seed は、`Y.diffUpdate` の前に値を実体化せずに読み通す（`src/yjsUpdateScan.ts`）。使う内容の種類は `GC`・`Skip`・`Item`（`ContentDeleted`・`ContentAny`・Y.Map の `ContentType`）だけ。ほかの種類と途中で切れた update は適用せずに捨てる（`invalid-message`。接続は閉じない。seed は捨てずに例外を投げ、管理 API はエラーになる。Next は `seed-failed` になる）。1 通の中の入れ子の値 250,000（`COLLAB_MAX_DOC_NESTED_VALUES`）・1 struct の値 450,000（`COLLAB_MAX_STRUCT_VALUES`）・削除範囲 100,000（`COLLAB_MAX_DOC_STRUCTS`）を超えると `4413`（`message-too-large`）で閉じる（seed は 413・`seed-too-large`）。yjs と lib0 の版を上げるときは `tests/yjsUpdateScan.test.ts` で確かめる。許す内容の種類を変えるときは `client/src/domain/collab/__tests__/mapDocumentYjsContentKinds.test.ts` の一覧も合わせる
- 読めない sync メッセージは適用せずに捨てる（ログ `ws-message-rejected reason=invalid-message`。接続は閉じない。使わない内容の種類は上の箇条のとおり）
- awareness: 1 通 256 KiB（`COLLAB_MAX_AWARENESS_MESSAGE_BYTES`）、状態の入れ子 64（`COLLAB_MAX_AWARENESS_STATE_NESTED`）を超えるものは捨てる（ログ `ws-message-rejected reason=awareness-too-large`）。読めない awareness も捨てる（`invalid-message`）。どれも接続は閉じない
  - 状態付きで名乗れる clientID は接続ごとに 1 個。Worker 自身の clientID と、別の userId が最後に名乗った clientID は名乗れず、その項目を落とす（`awareness-client-limit`）。同じ userId の別の接続の名乗りは持ち主を移す（再接続）。clientID と最後に名乗った userId の対応は持ち主の切断の後も覚えるが、Worker が作り直されると消える
  - `null`（状態の削除）は、この接続が持ち主の clientID のものだけを通し、ほかの clientID（別の接続が持ち主、持ち主がいない、Worker 自身、見ていない）のものはログを出さずに捨てる（同じ clock の `null` の繰り返しや大きな clock で、他人の presence を消せないように）
  - 接続が閉じたら、その接続が持ち主の clientID の状態を消して全員へ配信する
- ログは理由だけを出し、userId・clientID・byte 数・数えた値・メッセージの中身は出さない
- 管理 API の `seed` も同じ上限で判定し、超えるなら 413（ログ `seed-too-large`）。Next は `seed-failed` になる
- 文書・メッセージの上限の値は `src/constants.ts` の 1 か所で変える。close コードと理由を変えるときは client の `client/src/domain/collab/collabRoomPolicy.ts` も合わせ、`collabRoomPolicy.sync.test.ts` を通す

## 保存方式

`CollabRoom` は SQLite 方式の Durable Object として作る（`wrangler.toml` の `new_sqlite_classes`）。key-value 方式は Free プランと、その namespace をまだ持たないアカウントでは作れない。

- 保存方式は配備の後に変えられない。`new_classes` で既に配備した環境は、この設定にしても SQLite 方式にならない。保存処理は両方式に共通の API だけを使うので、そのまま使い続けられる。
- `state.storage.sql` は、key-value 方式の環境では例外になるため使わない。
- `purge` は、未完了の書き込みを待ってから、終了の記録 `ended` 以外のキーを 128 件ずつ消す。`ended` を残すので、途中で止まっても同じ要求で続きを消せ、古いチケットで空のルームに入ることもない。
- `deleteAll()` は使わない。key-value 方式では途中までの削除があり得て、`ended` を失ったまま文書が残る恐れがある。
- Free プランの上限は[手順書](../docs/setup/share-setup.md)の 4.4 節を見る。

## 配備の順序

#130 では `COLLAB_ALLOWED_ORIGINS` が必須。画面の Origin をカンマ区切りで指定する（`wrangler.toml` の例を参照）。`wrangler.toml` では `workers_dev = false`・`preview_urls = false` を明示し、ゾーン外の `workers.dev` やプレビュー URL が迂回路にならないようにしている。[接続前認証の切替手順](../docs/setup/share-setup.md#接続前認証の切替130)に従い、メンテナンス中に許可リスト、Worker、Next.js をまとめて切り替える。旧画面は再読み込みが必要。初回・再接続とも `Sec-WebSocket-Protocol` に `dmm-v1` と `ticket.<短命チケット>` を提示するため、ヘッダーをログに残さない。

終了したルームの文書と古い成果物の削除（かんばん #230）を入れるときは、[D1 の列の追加](../docs/setup/share-setup.md#既存の共同編集環境への-room_purged-列の追加かんばん-230) → Worker → Next.js の順で配備する。Next.js を先に配備しても共同編集の終了はでき、文書の削除は後で再試行される。削除の条件と手動での削除は[手順書](../docs/setup/share-setup.md#終了したルームの文書と古い成果物の削除)を見る。

### 旧版の配備順序

#123（終了時の編集を保存する版）へ更新する場合は、配備済みの Next.js に合わせて次の順で配備する。

- #120 対応の Next.js が配備済みなら、新しい Worker → #123 対応の Next.js。
- #120 対応の Next.js が未配備なら、#120 対応の Next.js → 新しい Worker → #123 対応の Next.js。

#120 未対応のクライアントは close コードを見ないため、先に Worker を更新すると、膨らんだ Y.Doc を持つ古いタブが `4413` の後に再接続を繰り返す。古いタブはページを再読み込みすると止まる。

#123 対応の Next.js は、終了時に Worker の管理 API `POST /rooms/:sessionId/export` を呼ぶ。旧 Worker ではこの POST を処理できず、セッションの終了に失敗する。更新済みのブラウザが旧版 Next.js に接続した場合も、終了リクエストが失敗する。本文なしの旧終了ルートには再送しない。

## 依存の更新

- Dependabot が週次で PR を作る。dev 依存のマイナー・パッチは 1 つのグループ PR、本番の依存（yjs・lib0・y-protocols）とメジャー更新は個別の PR になる
- peer で結ばれた依存（wrangler と `@cloudflare/workers-types`、jest と ts-jest・`@types/jest`）のメジャーの断片 PR は個別にマージせず、一括の PR で揃えてから閉じる
- `typescript` の 7 以降は、`ts-jest` の peer（`typescript <7`）を満たせないため `.github/dependabot.yml` の `ignore` で止めている。`ts-jest` が TypeScript 7 に対応したら（`npm view ts-jest peerDependencies.typescript` で確かめる）、`ignore` を外して `ts-jest` と一緒に上げる
- Dependabot の PR は、マージの前に、PR のブランチで [developer-guide.md の 1.4](../docs/development/developer-guide.md#14-github-actions-とローカル検証) のローカル検証（`collab-worker/` の行）を実行する。peer の断片 PR は `npm ci` が ERESOLVE で失敗するので分かる
- 脆弱性の修正は `npm audit fix` を使わず、対象のパッケージだけを上げる。lockfile の差分が対象とその依存だけかを確かめる
- `@cloudflare/workers-types` は wrangler の peer に合わせる（`overrides` で抑えない）
- `@cloudflare/workers-types` 5 のルートの型は最新の Workers ランタイムのもので、`wrangler.toml` の `compatibility_date` とは一致しない（v5 には日付別のエントリが無い）。新しい Workers API を使うときは、その API が `compatibility_date` で使えるかを確かめる

## テスト

Node.js 24 を使う（リポジトリのルートの `.nvmrc`。CI と同じ。wrangler 4 の要件は 22.12 以上）。

```bash
npm ci
npm test
```
