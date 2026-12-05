# 共同編集 Worker の秘密未設定時に認証を閉じる（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/98?project=5
- 種別: セキュリティ修正（重要度 中）
- 参照知見: L-462（外部認証の未設定時のフォールバックが、本番の設定漏れで認証バイパスになる）

## 背景

`collab-worker/src/CollabRoom.ts` の `requireServiceAuth` は、`Authorization` ヘッダーが `` `Bearer ${secret}` `` と一致するかだけを見ている。`SERVICE_SECRET` が未設定（`undefined`）だと、期待値は文字列 `"Bearer undefined"` になる。そのため `Authorization: Bearer undefined` を付けるだけで、管理 API（`/rooms/:id/{seed,export,connections,destroy}`）を通れる。

Next 側の `client/src/app/api/collab/evacuate/route.ts` と `drop-participant/route.ts` は、秘密が未設定なら 503 を返して閉じる。Worker 側には同じ確認が無い。

`TICKET_SECRET` が未設定・空のときは、`verifyCollabTicket` が `importKey` の例外に頼っている。空白だけの文字列は長さ 0 の鍵ではないため、`importKey` が通り、空白だけの秘密で署名したチケットを受け付けてしまう。

Worker から Next への送信（TTL 退避の `ARTIFACT_EVACUATE_URL`、参加者削除の `PARTICIPANT_DROP_URL`）も、秘密が未設定だと `Authorization: Bearer undefined` を送る。Next 側は拒否するため認証は開かないが、送っても必ず失敗する。

## 要件

1. `SERVICE_SECRET` が未設定・空文字・空白だけのとき、管理 API（`seed`・`export`・`connections`・`destroy`）は、ヘッダーの値にかかわらず 401 を返す。拒否を確かめるヘッダーは `Bearer undefined`・`Bearer `・`Bearer` の 3 つとする。
2. `TICKET_SECRET` が未設定・空文字・空白だけのとき、`verifyCollabTicket` は署名を計算せずに `null` を返す。WebSocket の認証は失敗し、`4401` で閉じる（既存の不正チケットと同じ扱い）。
3. `SERVICE_SECRET` が使えないとき、Worker は Next への送信をしない。
   - TTL 退避: `ARTIFACT_EVACUATE_URL` が無いときと同じく、Durable Object の storage（`evacuatedUpdate`）へ残す。ログには固定文言 `service-secret-missing` と、既存の `evacuate-stored`（保存に失敗したら `evacuate-store-failed`）の両方を出す。
   - 参加者削除: 送らずに、固定文言 `service-secret-missing` をログに出して戻る。
4. 秘密が設定されているときの挙動（正しいヘッダーで通る、誤ったヘッダーで 401、退避・参加者削除の送信）は変えない。
5. 秘密が無いことで拒否したときは、設定漏れを運用側が見分けられるように固定文言のログを出す。
   - 管理 API: `service-secret-missing` を出し、応答は 401 のまま。
   - WebSocket 認証: 既存の `ws-auth-failed reason=invalid-ticket` と分けて、`ws-auth-failed reason=ticket-secret-missing` を出し、`4401` で閉じる。
   - ログと応答に秘密の値を出さない。
6. `collab-worker/README.md` の「秘密」の節に、秘密の作り方（例: `openssl rand -base64 32`）と、未設定のときは管理 API と WebSocket 認証が拒否されることを書き足す。

## 方針

- 秘密が使えるかを判定する関数 `isUsableSecret(secret: unknown): secret is string` を `collab-worker/src/secret.ts` に作る。文字列で、`trim()` した結果が空でないときだけ true を返す。
- `CollabEnv` の `TICKET_SECRET` と `SERVICE_SECRET` は、省略可能なプロパティ（`TICKET_SECRET?: string`、`SERVICE_SECRET?: string`）にする。wrangler の secret は未設定なら `undefined` になるため、型を実態に合わせる。
- `requireServiceAuth(request: Request, secret: string | undefined): boolean` は、冒頭で `isUsableSecret(secret)` が false なら false を返す（fail-closed）。
- `verifyCollabTicket(ticket: string, secret: string | undefined, nowMs?)` は、冒頭で `isUsableSecret(secret)` が false なら `null` を返す。`issueCollabTicket` は変更しない。
- `notifyParticipantDrop` と `evacuateAndDestroy` は、送信の前に `isUsableSecret(this.env.SERVICE_SECRET)` を確かめ、要件 3 のとおりに分岐する。`postParticipantDrop` の引数の型（`serviceSecret: string`）は変えない（呼び出し側で絞り込んでから渡す）。
- 退避先の決定は private メソッド `resolveEvacuateTarget(): { url: string; serviceSecret: string } | null` に分ける。URL が無ければ `null`、秘密が使えなければ `service-secret-missing` をログに出して `null` を返す。`evacuateAndDestroy` は、update が空でなければこの結果で「送信」か「storage への保存」かを選ぶ（実装時の SRP リファクタリングで、条件の二重評価をなくすために切り出した）。

## 決めたこと

- **最小長は課さない。** カードの改善案には「32 文字未満なら拒否」とあるが、既存の本番の秘密の長さは確認できない。長さで拒否すると、設定済みの環境の共同編集が止まるおそれがある。今回は「未設定・空・空白だけ」を閉じることに絞り、推奨の作り方は README に書く。
- **送信の挙動は、秘密が使えないときだけ変える。** 秘密が設定されているときの退避・参加者削除は、今までどおり送る。
- 退避の送信を止めたときは、`ARTIFACT_EVACUATE_URL` が無いときの既存の経路で DO の storage に残す。ただし `evacuatedUpdate` を取り出す API は今は無い（既知の制約）。復旧できることを保証するものではなく、今の挙動（`Bearer undefined` で送って失敗し、文書を破棄する）より悪くしないための扱いである。取り出し経路は対象外とする。

## テスト

TDD の RED を確かめる対象は、今のコードで通ってしまう組み合わせ（`SERVICE_SECRET` が `undefined` で `Bearer undefined`、`TICKET_SECRET` が空白だけ、退避・参加者削除で `Bearer undefined` を送る）である。空文字・空白だけの `SERVICE_SECRET` は、Fetch の `Headers` が値の前後の空白を削るため今も 401 になる。これらは回帰を防ぐためのテストとして加える。

- `secret`: `isUsableSecret` の真偽表（`undefined`・`null`・数値・`""`・`"   "`・通常の文字列）。
- `CollabRoom`: もう片方の秘密（`TICKET_SECRET`）は設定したまま、`SERVICE_SECRET` が `undefined`・`""`・`"   "` のそれぞれで、`Bearer undefined`・`Bearer `・`Bearer` のどれを付けても、`seed`・`export`・`connections`・`destroy` が 401 になり、`service-secret-missing` をログに出す。
- `CollabRoom`: `SERVICE_SECRET` は設定したまま、`TICKET_SECRET` が `undefined`・`""`・`"   "` のとき、チケット（`"   "` では同じ空白だけの秘密で署名したもの、それ以外は別の秘密で発行したもの）で認証すると `4401` で閉じ、`invalid-ticket` ではなく `ws-auth-failed reason=ticket-secret-missing` をログに出す。
- `ticket`: `verifyCollabTicket` が `undefined`・`""`・`"   "` の秘密で `null` を返す。`"   "` では、空白だけの秘密で発行したチケット（Node でも発行できる）を渡しても `null` になる。
- `CollabRoom`: `SERVICE_SECRET` が `undefined`・`""`・`"   "` のとき、TTL 退避は `fetch` を呼ばずに storage へ保存し、`service-secret-missing` と、保存の成否に応じて `evacuate-stored` または `evacuate-store-failed` をログに出す（秘密 3 通り × 保存の成否）。`ARTIFACT_EVACUATE_URL` が無いときは `service-secret-missing` を出さずに保存する。参加者削除は 3 通りとも `fetch` を呼ばず、`service-secret-missing` をログに出す。
- 既存のテストがすべて通る（`npm test` と `npm run typecheck`）。

## 変更するファイル

- `collab-worker/src/secret.ts`（新規）
- `collab-worker/src/CollabRoom.ts`
- `collab-worker/src/ticket.ts`
- `collab-worker/README.md`
- `collab-worker/tests/secret.test.ts`（新規）、`collab-worker/tests/CollabRoom.test.ts`、`collab-worker/tests/ticket.test.ts`
- `ROADMAP.md`（該当項目があれば更新）

## 対象外

- 秘密の最小長の強制（本番の秘密の長さを確かめたうえで課す。カード #118 で起票済み。PR 本文にもカードの改善案から外した点として残す）
- 退避で storage に残した `evacuatedUpdate` を取り出す経路
- Next 側の秘密の扱い（別カード #105 で扱う）
