# collab-worker

Phase 39 共同編集用 Cloudflare Worker + Durable Object。

## 役割

- `GET/WS /collab/:sessionId` — ticket 検証後に Yjs sync / awareness
- `POST /rooms/:sessionId/seed` — 管理 API（`Authorization: Bearer <SERVICE_SECRET>`）
- `GET /rooms/:sessionId/export`
- `GET /rooms/:sessionId/connections`

## 秘密（リポジトリに書かない）

| 名前 | 用途 |
|------|------|
| `TICKET_SECRET` | Next の `CF_COLLAB_TICKET_SECRET`（または `AUTH_SECRET`）と同一 |
| `SERVICE_SECRET` | Next の `CF_COLLAB_SERVICE_SECRET` と同一 |
| `ARTIFACT_EVACUATE_URL` | 任意。全員切断 TTL（5 分）後の成果物 POST 先 |
| `PARTICIPANT_DROP_URL` | 任意。grace 脱落時の参加者削除 POST 先（`/api/collab/drop-participant`） |

秘密は十分に長いランダムな値にする（例: `openssl rand -base64 32`）。`TICKET_SECRET` または `SERVICE_SECRET` が未設定・空・空白だけのとき、Worker は fail-closed で動く。

- 管理 API（`/rooms/...`）は 401 を返し、ログに `service-secret-missing` を出す。
- WebSocket 認証は `4401` で閉じ、ログに `ws-auth-failed reason=ticket-secret-missing` を出す。
- TTL 退避と参加者削除は、送信先（`ARTIFACT_EVACUATE_URL`・`PARTICIPANT_DROP_URL`）を設定しているとき、Next へ送らず、ログに `service-secret-missing` を出す（退避は DO の storage に残すが、取り出す API は無い）。

```bash
npx wrangler secret put TICKET_SECRET
npx wrangler secret put SERVICE_SECRET
```

## 制約

- 同時接続 8（超過は WS close 4429 / 管理側は接続数で判定）
- 切断後 2 分以内は再接続猶予、超過で脱落
- 全員切断後 5 分で成果物退避してルーム破棄
- 所有者不在でも他参加者は継続
- ticket 平文はログに出さない
- 文書の上限: struct の数 150,000（`COLLAB_MAX_DOC_STRUCTS`）、`encodeStateAsUpdate` の byte 数 2 MiB（`COLLAB_MAX_DOC_BYTES`）。sync の step2・update は適用の前に、Worker がすでに持っている部分を除いた残りで適用後の大きさを見積もり、超えるなら適用・配信せずにその接続だけを `4413`（理由 `document-too-large`）で閉じる。ログは `ws-message-rejected reason=document-too-large`。client は `4413` で再接続しない
  - 見積もりの struct の数は、新しい struct の数に分割数を足す。分割は、新しい item の origin・rightOrigin、または削除範囲の端が Worker の文書の長さ 2 以上の `Y.Item` の内側を指すときだけ数える（削除範囲の端は Worker で削除済みでない struct のときだけ）。update の中どうしの分割は、update の中の長さ 2 以上の `Y.Item` の（長さ − 1）の合計で上を抑える
  - 現在の struct の数には、依存の欠けた update（pending）の struct を予約として足す（`Y.Item` は「長さ + 2」、`GC` は 1）
  - 新しい struct が 0 の update（参加者の step2 など）は struct の数を判定せず、byte 数だけで判定する。pending の予約で上限を超えた後もルームへの参加は妨げない
- 読めない sync メッセージは適用せずに捨てる（ログ `ws-message-rejected reason=invalid-message`。接続は閉じない）
- 管理 API の `seed` も同じ上限で判定し、超えるなら 413（ログ `seed-too-large`）。Next は `seed-failed` になる
- 上限の値は `src/constants.ts` の 1 か所で変える。close コードと理由を変えるときは client の `client/src/domain/collab/collabRoomPolicy.ts` も合わせ、`collabRoomPolicy.sync.test.ts` を通す

## 配備の順序

#120（文書の上限）を含む版は、**Next（client）を先、Worker を後**に配備する。古い client は close コードを見ないため、Worker を先に更新すると、膨らんだ Y.Doc を持つ古いタブが `4413` の後に再接続を繰り返す（ページの再読み込みで止まる）。

## 依存の更新

- Dependabot が週次で PR を作る。dev 依存のマイナー・パッチは 1 つのグループ PR、本番の依存（yjs・lib0・y-protocols）とメジャー更新は個別の PR になる
- peer で結ばれた依存（wrangler と `@cloudflare/workers-types`、jest と ts-jest・`@types/jest`）のメジャーの断片 PR は個別にマージせず、一括の PR で揃えてから閉じる
- 脆弱性の修正は `npm audit fix` を使わず、対象のパッケージだけを上げる。lockfile の差分が対象とその依存だけかを確かめる
- `@cloudflare/workers-types` は wrangler の peer に合わせる（`overrides` で抑えない）
- `@cloudflare/workers-types` 5 のルートの型は最新の Workers ランタイムのもので、`wrangler.toml` の `compatibility_date` とは一致しない（v5 には日付別のエントリが無い）。新しい Workers API を使うときは、その API が `compatibility_date` で使えるかを確かめる

## テスト

Node.js 22.12 以上が必要（wrangler 4 の要件）。

```bash
npm ci
npm test
```
