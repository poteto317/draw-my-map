# 共同編集の共有秘密の最小長 実装プラン

> **For agentic workers:** AGENTS.md に従い `superpowers:subagent-driven-development` でタスクごとに進める。タスクは順番に 1 つずつ、前タスクのレビュー完了後に次へ進む。

**Goal:** 共同編集の共有秘密 2 組（Worker の `TICKET_SECRET`／Next の `CF_COLLAB_TICKET_SECRET`、Worker の `SERVICE_SECRET`／Next の `CF_COLLAB_SERVICE_SECRET`）に最小長 32 文字（`trim()` 後の UTF-16 コード単位）を課す。短い秘密は、未設定・空と同じ fail-closed（Worker は 401・4401・送信しない、Next は 503 `not-configured`）に倒し、サーバー側のログだけで「短い」を区別する。**本番の秘密の長さは確認できていないので、このプランは Pull Request（下書き）のレビューループで終わり、マージはしない（要件 15）。**

**Architecture:** パッケージごとに 1 つの定数と関数を置く。Worker は `collab-worker/src/secret.ts` に `MIN_SECRET_LENGTH = 32` と `secretUnusableReason()` を足し、`isUsableSecret` をその結果が `null` かどうかで判定する。呼び出し元 4 か所（`requireServiceAuth`・WS チケット認証・参加者削除の送信・TTL 退避の送信。`verifyCollabTicket` は `isUsableSecret` のまま）は、応答を変えずにログの文字列だけ理由で分ける。Next は新規 `client/src/server/collab/collabSecret.ts` に `MIN_COLLAB_SECRET_LENGTH`・`CollabSecretName`・`readCollabSecret`・`resetCollabSecretWarnings` を置き、設定の境界 `collabConfig.ts` が `ticketSecret`・`serviceSecret` をこれに通す。低レベルの関数（`issueCollabTicket`・`authorizeCollabServiceSecret`・`createHttpCollabRoomClient`）、`readDedicatedSecret`、比較（`timingSafeEqualStr`・`timingSafeEqual`）は変えない。2 つの定数は別パッケージで import できないので、各テストで `toBe(32)` を固定し、コメントで相手を指す。

**設計書:** `docs/superpowers/specs/2026-12-12-collab-secret-min-length-design.md`

**Tech Stack:** TypeScript（strict）、Jest（Worker は ts-jest ESM、Next は jsdom／`@jest-environment node`）。

## Global Constraints

- **コミットはしない**（このリポジトリの開発フローが後でまとめてコミットする）。新依存禁止。一括フォーマット禁止。関係ないファイルには触れない。
- **秘密の値も、その長さも、ログ・テストの出力・報告・ドキュメントに書かない。** 実装のログは理由の文字列と環境変数の名前だけ。ログの引数に値・長さ（数値でも文字列でも）を入れない。
- **フィクスチャに本物の秘密を使わない。** 明らかに偽の値（`"a".repeat(32)`、`"s".repeat(32)`、`"t".repeat(40)` のような繰り返し）だけを使う。
- **Worker（`collab-worker/`）と Next（`client/`）は別パッケージで、互いに import できない。** 定数・関数はそれぞれに置く。
- **この Pull Request はマージしてはならない（要件 15）。** 本番の秘密が両側で 32 文字以上であると運用者が確認する（または再生成する）まで、マージ・デプロイしない。このプランの範囲は、下書き PR のレビューループまで。
- TDD。先にテストを書き、RED（各手順に書いた即時の失敗理由）を確認してから実装し、GREEN を確認する。
- 31 文字と 32 文字の境界のテストは、定数ではなくリテラル（`"a".repeat(31)` と `"a".repeat(32)`）で書く。対の 2 つは長さだけが違い、ほかは同じにする（同じ秘密から作った署名・Bearer、同じリクエスト）。`MIN_*_LENGTH` が 32 であることを確かめるテストだけでは境界の証拠にしない。
- 変更してよいファイル（これ以外は変更しない）:
  - Worker: `collab-worker/src/secret.ts`、`collab-worker/src/CollabRoom.ts`、`collab-worker/tests/` の `secret.test.ts`・`ticket.test.ts`・`ticketInterop.test.ts`・`CollabRoom.test.ts`・`CollabRoomEmptyUpdate.test.ts`・`index.test.ts`
  - Next: `client/src/server/collab/collabSecret.ts`（新規）、`client/src/server/collab/collabConfig.ts`、`client/src/server/collab/__tests__/collabSecret.test.ts`（新規）・`collabConfig.test.ts`・`collabTicket.test.ts`、`client/src/app/api/collab/__tests__/routes.test.ts`
  - ドキュメント: `collab-worker/README.md`、`docs/setup/share-setup.md`、`client/.env.example`、`docs/architecture/overview.md`、`docs/specifications/features.md`、`ROADMAP.md`
- `client/src/server/secrets/dedicatedSecret.ts` とそのテスト、低レベルの関数（`collabTicket.ts`・`collabServiceAuth.ts`・`httpCollabRoomClient.ts`）とそのテスト（`collabTicket.test.ts` の相互運用テスト 1 件を除く）は変更しない。
- TypeScript strict、既存の ESLint ルールに従う（未使用の import は消す。`any` と非 null アサーション `!` は新しいコードで増やさない。既存のテストが使っている `!` は残してよい）。
- 実行場所: Worker は `cd /Users/mash/Desktop/draw-my-map/collab-worker`、Next は `cd /Users/mash/Desktop/draw-my-map/client`。
- 守る知見（設計書より）: L-002・L-044（短い値の後に `AUTH_SECRET` へ倒さない・警告だけで受け入れない）、L-462（`NODE_ENV` で緩めない）、L-017・L-031・L-029・L-027（値と長さをログに出さない。すべての経路でテストする）、L-085（応答は未設定と同じ）、L-1004、L-7705（停止の分岐）。

---

### Task 1: Worker — 最小長の判定と全呼び出し元への適用

**Files**

- 変更: `collab-worker/src/secret.ts`、`collab-worker/src/CollabRoom.ts`
- 変更（テスト）: `collab-worker/tests/secret.test.ts`、`ticket.test.ts`、`ticketInterop.test.ts`、`CollabRoom.test.ts`、`CollabRoomEmptyUpdate.test.ts`、`index.test.ts`

**Interfaces（このタスクが作る。Task 2 は使わない。Task 3 のドキュメントがログ名を参照する）**

```ts
// collab-worker/src/secret.ts
export const MIN_SECRET_LENGTH = 32;
export type SecretUnusableReason = "missing" | "too-short";
export function secretUnusableReason(secret: unknown): SecretUnusableReason | null;
export function isUsableSecret(secret: unknown): secret is string;
```

ログのキー（応答は未設定と同じ）: `service-secret-missing` / `service-secret-too-short`、`ws-auth-failed reason=ticket-secret-missing` / `ws-auth-failed reason=ticket-secret-too-short`。

**フィクスチャの更新（Worker は秘密のリテラル 10 個 + 比較用 1 個 + 表 2 行 + 固定ベクタ 1）**

| # | ファイル:行 | 今の値 | 新しい値 |
|---|------------|--------|----------|
| 1 | `CollabRoom.test.ts:41` | `const SERVICE_SECRET = "service";` | `"s".repeat(32)` |
| 2 | `CollabRoom.test.ts:42` | `const TICKET_SECRET = "ticket";` | `"t".repeat(32)` |
| 3 | `CollabRoomEmptyUpdate.test.ts:33` | `TICKET_SECRET: "ticket",` | 定数 `TICKET_SECRET`（`"t".repeat(32)`） |
| 4 | `CollabRoomEmptyUpdate.test.ts:34` | `SERVICE_SECRET: "service",` | 定数 `SERVICE_SECRET`（`"s".repeat(32)`） |
| 5 | `CollabRoomEmptyUpdate.test.ts:44` | `Authorization: "Bearer service"` | `` `Bearer ${SERVICE_SECRET}` ``（設計書の数え漏れ。env の 2 個に合わせて直さないと 401 になる） |
| 6 | `index.test.ts:13` | `SERVICE_SECRET: "service",` | 定数 |
| 7 | `index.test.ts:14` | `TICKET_SECRET: "ticket",` | 定数 |
| 8 | `ticket.test.ts:5` | `const secret = "shared-ticket-secret";` | `"k".repeat(32)` |
| 9 | `ticket.test.ts:38` | `const secret = "shared-ticket-secret";` | `"k".repeat(32)` |
| 10 | `ticketInterop.test.ts:10` | `"interop-secret"` | `"i".repeat(32)`（固定ベクタ（チケット文字列）も作り直す。Task 2 で Next 側の `collabTicket.test.ts` も同じ値に揃える） |
| 11 | `ticket.test.ts:20` | `verifyCollabTicket(ticket, "other", nowMs)`（「別の秘密では null」の確認） | `"o".repeat(32)`（5 文字のままだと、不一致ではなく短さで null になり、確認が空振りになる） |
| 12 | `secret.test.ts` の表 | `["service", true]` | `["s".repeat(32), true]` |
| 13 | `secret.test.ts` の表 | `[" padded ", true]` | `[" padded ", false]` |

変更しない: `ticket.test.ts` の `"real-secret"`（`issueCollabTicket` の署名用だけ）、`CollabRoom.test.ts` の `"other-secret"`（拒否される側の署名用。`issueCollabTicket` にしか渡らない）、`participantDrop.test.ts` の `"svc"`。

**手順**

- [ ] 1. 現状が緑であることを確認する: `cd /Users/mash/Desktop/draw-my-map/collab-worker && npm test`（全件 PASS）。
- [ ] 2. **フィクスチャを先に 32 文字以上へ更新する**（まだ実装は変えない。上の表の #1〜#11。#12・#13 は手順 4 で行う）。この段階は、今の実装でも通るので GREEN になる。次のとおりに編集する。
  - `collab-worker/tests/CollabRoom.test.ts`: `const SERVICE_SECRET = "service";` を `const SERVICE_SECRET = "s".repeat(32);` に、`const TICKET_SECRET = "ticket";` を `const TICKET_SECRET = "t".repeat(32);` に置き換える。
  - `collab-worker/tests/CollabRoomEmptyUpdate.test.ts`: `import * as protocol from "../src/yjsProtocol";` の次の行に次の 2 行を足す。
    ```ts

    const TICKET_SECRET = "t".repeat(32);
    const SERVICE_SECRET = "s".repeat(32);
    ```
    `TICKET_SECRET: "ticket",` を `TICKET_SECRET,` に、`SERVICE_SECRET: "service",` を `SERVICE_SECRET,` に、`headers: { Authorization: "Bearer service" },` を `` headers: { Authorization: `Bearer ${SERVICE_SECRET}` }, `` に置き換える。
  - `collab-worker/tests/index.test.ts`: `import type { CollabEnv } from "../src/CollabRoom";` の次の行に次の 2 行を足す。
    ```ts

    const TICKET_SECRET = "t".repeat(32);
    const SERVICE_SECRET = "s".repeat(32);
    ```
    `SERVICE_SECRET: "service",` を `SERVICE_SECRET,` に、`TICKET_SECRET: "ticket",` を `TICKET_SECRET,` に置き換える。
  - `collab-worker/tests/ticket.test.ts`: 2 つの `const secret = "shared-ticket-secret";`（5 行目と 38 行目）を、どちらも `const secret = "k".repeat(32);` に置き換える（同じ文字列が 2 回あるので、前後の `describe(` 行を含めて 1 つずつ置き換える）。`expect(await verifyCollabTicket(ticket, "other", nowMs)).toBeNull();` を `expect(await verifyCollabTicket(ticket, "o".repeat(32), nowMs)).toBeNull();` に置き換える。
  - `collab-worker/tests/ticketInterop.test.ts`: `const secret = "interop-secret";` を `const secret = "i".repeat(32);` に置き換え、固定ベクタの `"eyJ...NhB"` ではなく、末尾の署名部分だけを次のとおり置き換える（ペイロード部分は同じ）。
    - 旧: `"eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.nKDYwGB4LokQKOwZkq7ZiXiKtHqj--KL_ZAZztUs_1U";`
    - 新: `"eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.b8xVTwCpqUAWJ6_mW8B_1ZjKlP3UaDp9nsx5s-i2KFQ";`
    - コメント `// client の collabTicket.test.ts で ...` の行は変えない。新しい署名は、`HMAC-SHA256(key = "i" を 32 回, message = ペイロード部分)` の base64url（`=` 無し）。
- [ ] 3. `cd /Users/mash/Desktop/draw-my-map/collab-worker && npm test && npm run typecheck` を実行し、**GREEN**（全件 PASS）を確認する。`ticketInterop.test.ts` が通れば、固定ベクタの作り直しが合っている。
- [ ] 4. **新しいテストを書く（RED になるはず）。**
  - (a) `collab-worker/tests/secret.test.ts` を次の内容に置き換える（ファイル全体）。

    ```ts
    import { isUsableSecret, MIN_SECRET_LENGTH, secretUnusableReason } from "../src/secret";

    describe("MIN_SECRET_LENGTH", () => {
      // client/src/server/collab/collabSecret.ts の MIN_COLLAB_SECRET_LENGTH と同じ値にする（別パッケージで import できないため、両方のテストで固定する）
      it("32 文字", () => {
        expect(MIN_SECRET_LENGTH).toBe(32);
      });
    });

    describe("isUsableSecret", () => {
      // 境界はリテラルで書く（定数から作らない）
      it.each([
        [undefined, false],
        [null, false],
        [123, false],
        ["", false],
        ["   ", false],
        ["\t\n", false],
        ["a".repeat(31), false],
        ["a".repeat(32), true],
        [`${"a".repeat(31)} `, false],
        [` ${"a".repeat(31)} `, false],
        [` ${"a".repeat(32)} `, true],
        ["s".repeat(32), true],
        [" padded ", false],
      ])("%p は %p", (value, expected) => {
        expect(isUsableSecret(value)).toBe(expected);
      });
    });

    describe("secretUnusableReason", () => {
      it.each([
        [undefined, "missing"],
        [null, "missing"],
        [123, "missing"],
        ["", "missing"],
        ["   ", "missing"],
        ["\t\n", "missing"],
        ["a".repeat(31), "too-short"],
        [`${"a".repeat(31)} `, "too-short"],
        [" padded ", "too-short"],
        ["a".repeat(32), null],
        [` ${"a".repeat(32)} `, null],
      ])("%p は %p", (value, expected) => {
        expect(secretUnusableReason(value)).toBe(expected);
      });
    });
    ```

  - (b) `collab-worker/tests/ticket.test.ts` の末尾（`describe("秘密が使えないときのチケット検証", ...)` の閉じ括弧の後）に次を足す。

    ```ts

    describe("秘密の最小長（チケット検証）", () => {
      const now = Date.parse("2026-12-05T12:00:00.000Z");
      const claims = { sessionId: "s1", userId: "u1" };

      // 境界はリテラル。対の 2 つは、同じ秘密で署名・検証し、長さだけが違う
      it("31 文字の秘密は同じ値で署名したチケットでも null、32 文字なら通る", async () => {
        const short = "a".repeat(31);
        const enough = "a".repeat(32);
        const shortTicket = await issueCollabTicket(claims, short, now);
        const enoughTicket = await issueCollabTicket(claims, enough, now);
        expect(await verifyCollabTicket(shortTicket, short, now)).toBeNull();
        expect(await verifyCollabTicket(enoughTicket, enough, now)).toEqual({
          ...claims,
          exp: Math.floor(now / 1000) + 60,
        });
      });

      it("前後の空白で水増しした 31 文字の秘密は null", async () => {
        const padded = `${"a".repeat(31)} `;
        const ticket = await issueCollabTicket(claims, padded, now);
        expect(await verifyCollabTicket(ticket, padded, now)).toBeNull();
      });
    });
    ```

  - (c) `collab-worker/tests/CollabRoom.test.ts` を 3 か所編集する。
    1. `TestSocket.authenticate` の `options` に `secret` を足す。`options: { sessionId?: string; binary?: boolean; failSend?: boolean } = {},` を `options: { sessionId?: string; binary?: boolean; failSend?: boolean; secret?: string } = {},` に置き換え、次の 3 行（`authenticate` 内の `issueCollabTicket` 呼び出し）
       ```ts
             { sessionId: options.sessionId ?? "map", userId },
             TICKET_SECRET,
           );
       ```
       を次に置き換える。
       ```ts
             { sessionId: options.sessionId ?? "map", userId },
             options.secret ?? TICKET_SECRET,
           );
       ```
    2. `function encodeSyncStep2(update: Uint8Array): Uint8Array {` の直前（`describe("CollabRoom の秘密が使えないとき", ...)` の閉じ括弧の後）に、次の `describe` を丸ごと挿入する。

       ```ts
       describe("CollabRoom の秘密が短いとき（最小長 32 文字）", () => {
         // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
         const SHORT = "a".repeat(31);
         const ENOUGH = "a".repeat(32);
         const adminActions = [
           ["seed", "POST"],
           ["export", "GET"],
           ["connections", "GET"],
           ["destroy", "POST"],
         ] as const;

         /** ログに渡された引数のすべてを JSON にした文字列 */
         function loggedText(): string {
           return JSON.stringify(jest.mocked(console.log).mock.calls);
         }

         /** 秘密の値も実際の長さ（31）も、ログに出ていない（定数 32 は出てよい） */
         function expectNoSecretInLogs(secret: string): void {
           const text = loggedText();
           expect(text).not.toContain(secret);
           expect(text).not.toContain("31");
         }

         it.each(adminActions)(
           "SERVICE_SECRET が 31 文字なら %s は正しい Bearer でも 401（32 文字なら通る）",
           async (action, method) => {
             const short = createRoom({ SERVICE_SECRET: SHORT });
             jest.mocked(console.log).mockClear();
             const rejected = await short.request(`/rooms/map/${action}`, {
               method,
               headers: { Authorization: `Bearer ${SHORT}` },
             });
             expect(rejected.status).toBe(401);
             expect(console.log).toHaveBeenCalledWith("service-secret-too-short");
             expect(console.log).not.toHaveBeenCalledWith("service-secret-missing");
             expectNoSecretInLogs(SHORT);

             const enough = createRoom({ SERVICE_SECRET: ENOUGH });
             const accepted = await enough.request(`/rooms/map/${action}`, {
               method,
               headers: { Authorization: `Bearer ${ENOUGH}` },
             });
             expect(accepted.status).not.toBe(401);
             const wrong = await enough.request(`/rooms/map/${action}`, {
               method,
               headers: { Authorization: `Bearer ${"b".repeat(32)}` },
             });
             expect(wrong.status).toBe(401);
           },
         );

         it("前後の空白で水増しした 31 文字の SERVICE_SECRET は、同じ Bearer でも 401", async () => {
           const padded = `${SHORT} `;
           const { request } = createRoom({ SERVICE_SECRET: padded });
           jest.mocked(console.log).mockClear();
           const response = await request("/rooms/map/connections", {
             headers: { Authorization: `Bearer ${padded}` },
           });
           // ステータスは Headers の trim により実装前から 401。このテストの証拠はログの理由だけ。
           expect(response.status).toBe(401);
           expect(console.log).toHaveBeenCalledWith("service-secret-too-short");
           expectNoSecretInLogs(SHORT);
         });

         it("TICKET_SECRET が 31 文字なら同じ値で署名したチケットでも 4401（32 文字なら認証できる）", async () => {
           const short = createRoom({ TICKET_SECRET: SHORT });
           const shortSocket = await short.open();
           jest.mocked(console.log).mockClear();
           await shortSocket.authenticate("editor", { secret: SHORT });
           expect(shortSocket.close).toHaveBeenCalledWith(4401, "unauthorized");
           expect(shortSocket.send).not.toHaveBeenCalled();
           expect(console.log).toHaveBeenCalledWith("ws-auth-failed reason=ticket-secret-too-short");
           expect(console.log).not.toHaveBeenCalledWith("ws-auth-failed reason=ticket-secret-missing");
           expect(console.log).not.toHaveBeenCalledWith("ws-auth-failed reason=invalid-ticket");
           expectNoSecretInLogs(SHORT);

           const enough = createRoom({ TICKET_SECRET: ENOUGH });
           const enoughSocket = await enough.open();
           await enoughSocket.authenticate("editor", { secret: ENOUGH });
           expect(enoughSocket.close).not.toHaveBeenCalled();
           expect(enoughSocket.send).toHaveBeenCalled();
         });

         it.each([
           [SHORT, false],
           [ENOUGH, true],
         ])("SERVICE_SECRET=%p のとき参加者削除の送信は行われる=%s", async (secret, sent) => {
           const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
           const { room, open } = createRoom({ PARTICIPANT_DROP_URL: DROP_URL, SERVICE_SECRET: secret });
           const owner = await open();
           await owner.authenticate("owner");
           const editor = await open();
           await editor.authenticate("editor");
           owner.dispatchEvent(new Event("close"));

           jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
           jest.mocked(console.log).mockClear();
           await room.alarm();
           if (sent) {
             expect(fetchMock).toHaveBeenCalledTimes(1);
             expect(fetchMock).toHaveBeenCalledWith(DROP_URL, {
               method: "POST",
               headers: {
                 Authorization: `Bearer ${secret}`,
                 "x-collab-session-id": "map",
                 "x-collab-user-id": "owner",
               },
             });
             expect(console.log).not.toHaveBeenCalledWith("service-secret-too-short");
           } else {
             expect(fetchMock).not.toHaveBeenCalled();
             expect(console.log).toHaveBeenCalledWith("service-secret-too-short");
             expect(console.log).not.toHaveBeenCalledWith("service-secret-missing");
             expectNoSecretInLogs(secret);
           }
         });

         it.each([
           [SHORT, false],
           [ENOUGH, true],
         ])("SERVICE_SECRET=%p のとき TTL 退避の送信は行われる=%s", async (secret, sent) => {
           const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
           const { room, storage } = createRoom({
             ARTIFACT_EVACUATE_URL: EVACUATE_URL,
             SERVICE_SECRET: secret,
           });
           await room.alarm();

           jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
           jest.mocked(console.log).mockClear();
           await room.alarm();
           if (sent) {
             expect(fetchMock).toHaveBeenCalledTimes(1);
             expect(fetchMock.mock.calls[0][1]).toMatchObject({
               headers: expect.objectContaining({ Authorization: `Bearer ${secret}` }),
             });
             expect(storage.put).not.toHaveBeenCalled();
             expect(console.log).toHaveBeenCalledWith("evacuate-ok");
             expect(console.log).not.toHaveBeenCalledWith("service-secret-too-short");
           } else {
             expect(fetchMock).not.toHaveBeenCalled();
             expect(storage.put.mock.calls[0][0]).toBe("evacuatedUpdate");
             expect(console.log).toHaveBeenCalledWith("service-secret-too-short");
             expect(console.log).toHaveBeenCalledWith("evacuate-stored");
             expect(console.log).not.toHaveBeenCalledWith("service-secret-missing");
             expectNoSecretInLogs(secret);
           }
         });

         it("退避先 URL が無ければ、短い SERVICE_SECRET でも秘密の欠落を記録せずに保存する", async () => {
           const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
           const { room, storage } = createRoom({ ARTIFACT_EVACUATE_URL: undefined, SERVICE_SECRET: SHORT });
           await room.alarm();

           jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
           jest.mocked(console.log).mockClear();
           await room.alarm();
           expect(fetchMock).not.toHaveBeenCalled();
           expect(storage.put.mock.calls[0][0]).toBe("evacuatedUpdate");
           expect(console.log).toHaveBeenCalledWith("evacuate-stored");
           expect(console.log).not.toHaveBeenCalledWith("service-secret-too-short");
         });
       });
       ```

- [ ] 5. **RED を確認する**: `cd /Users/mash/Desktop/draw-my-map/collab-worker && npm test -- tests/secret.test.ts tests/ticket.test.ts tests/CollabRoom.test.ts`。次の失敗理由であること。
  - `secret.test.ts`: ts-jest の型エラー（`MIN_SECRET_LENGTH`・`secretUnusableReason` が `../src/secret` に export されていない）でスイートが落ちる。
  - `ticket.test.ts` の新しい 2 件: `expect(...).toBeNull()` が、31 文字の秘密でチケットの claims を受け取って失敗する（まだ最小長が無いため）。
  - `CollabRoom.test.ts` の新しい `describe`: 管理 API は `expect(rejected.status).toBe(401)` が 401 以外で失敗、WS は `4401` の確認が失敗（認証が通ってしまう）、参加者削除・TTL 退避は `fetchMock` が呼ばれて `not.toHaveBeenCalled()` が失敗。
  - 空白で水増しした 31 文字の `SERVICE_SECRET` のテスト: `Headers` が前後の空白を trim するため、ステータスは実装前から 401 で通る。落ちるのは `expect(console.log).toHaveBeenCalledWith("service-secret-too-short")` だけ。
  - 既存のテストと、32 文字側の期待だけが通っていること。別の理由（構文エラー・import の誤りなど）で落ちていたら、テストを直して RED の理由を揃えてから進む。
- [ ] 6. **実装する。**
  - (a) `collab-worker/src/secret.ts` を次の内容に置き換える（ファイル全体）。

    ```ts
    /**
     * 共有秘密の最小長（`trim()` 後の UTF-16 コード単位）。
     * client/src/server/collab/collabSecret.ts の MIN_COLLAB_SECRET_LENGTH と同じ値にする
     * （別パッケージで import できないため、両方のテストで 32 を固定している）。
     */
    export const MIN_SECRET_LENGTH = 32;

    export type SecretUnusableReason = "missing" | "too-short";

    /**
     * 秘密が使えない理由。使えるなら null。
     * 未設定・文字列でない・空・空白だけは "missing"、`trim()` 後が最小長に満たなければ "too-short"。
     * 呼び出し側は、応答では理由を区別せず、ログの文字列だけ分ける。値と長さはログに出さない。
     */
    export function secretUnusableReason(secret: unknown): SecretUnusableReason | null {
      if (typeof secret !== "string") return "missing";
      const length = secret.trim().length;
      if (length === 0) return "missing";
      if (length < MIN_SECRET_LENGTH) return "too-short";
      return null;
    }

    /** 秘密として使える値か（未設定・空・空白だけ・最小長未満は使えない。fail-closed 判定用） */
    export function isUsableSecret(secret: unknown): secret is string {
      return secretUnusableReason(secret) === null;
    }
    ```

  - (b) `collab-worker/src/CollabRoom.ts` を編集する。
    1. import を置き換える: `import { isUsableSecret } from "./secret.js";` を `import { isUsableSecret, secretUnusableReason } from "./secret.js";` に。
    2. `function logSafe(message: string): void {...}` の直後に次を足す。
       ```ts

       /** 使えない秘密の理由をログに出す（`service-secret-missing` / `service-secret-too-short` など）。値と長さは出さない */
       function secretFailureKey(name: "service" | "ticket", secret: unknown): string {
         return `${name}-secret-${secretUnusableReason(secret) ?? "missing"}`;
       }
       ```
    3. `requireServiceAuth` 内の `logSafe("service-secret-missing");` を `logSafe(secretFailureKey("service", secret));` に。
    4. WS のチケット認証の `this.rejectUnauthenticated(session, "ticket-secret-missing");` を `this.rejectUnauthenticated(session, secretFailureKey("ticket", this.env.TICKET_SECRET));` に。
    5. `notifyParticipantDrop` 内の `logSafe("service-secret-missing");`（`const serviceSecret = this.env.SERVICE_SECRET;` の次の `if` の中）を `logSafe(secretFailureKey("service", serviceSecret));` に。
    6. `resolveEvacuateTarget` 内の `logSafe("service-secret-missing");` を `logSafe(secretFailureKey("service", serviceSecret));` に。同じメソッドの上のコメント `秘密が使えないときは \`service-secret-missing\` をログに出す（URL が無いときは出さない）。` を `秘密が使えないときは \`service-secret-missing\`（未設定・空）または \`service-secret-too-short\`（最小長未満）をログに出す（URL が無いときは出さない）。` に。
    7. `collab-worker/src/ticket.ts` は変更しない（`verifyCollabTicket` は `isUsableSecret` のまま、最小長が効く）。コメントの「秘密が未設定・空・空白だけなら署名を計算せず」は、`未設定・空・空白だけ・最小長未満なら` に直す。
- [ ] 7. **GREEN を確認する**: `cd /Users/mash/Desktop/draw-my-map/collab-worker && npm test && npm run typecheck`。全件 PASS、型エラー 0。既存の `undefined`・`""`・`"   "` のテストが `service-secret-missing`・`ticket-secret-missing` のまま通ること（要件 5）。
- [ ] 8. ログに値・長さが出ていないことを、ソースで目視確認する: `grep -n "secretFailureKey\|logSafe(.*secret" collab-worker/src/CollabRoom.ts`。`secretFailureKey` 以外に、秘密を連結するログが無いこと。

---

### Task 2: Next — `readCollabSecret` と設定の境界での最小長

**前提（Task 1 の Interfaces）:** Worker の `MIN_SECRET_LENGTH = 32` と同じ値を Next の `MIN_COLLAB_SECRET_LENGTH` にする（コメントで相互に指す）。Next は Worker を import しない。

**Files**

- 新規: `client/src/server/collab/collabSecret.ts`、`client/src/server/collab/__tests__/collabSecret.test.ts`
- 変更: `client/src/server/collab/collabConfig.ts`、`client/src/server/collab/__tests__/collabConfig.test.ts`、`client/src/server/collab/__tests__/collabTicket.test.ts`（相互運用テスト 1 件の秘密と固定ベクタのみ）、`client/src/app/api/collab/__tests__/routes.test.ts`

**Interfaces（このタスクが作る）**

```ts
// client/src/server/collab/collabSecret.ts
export const MIN_COLLAB_SECRET_LENGTH = 32;
export type CollabSecretName = "CF_COLLAB_TICKET_SECRET" | "CF_COLLAB_SERVICE_SECRET" | "AUTH_SECRET";
export function readCollabSecret(value: string | undefined, name: CollabSecretName): string | null;
export function resetCollabSecretWarnings(): void;
// collabConfig.ts は readCollabEnvConfig のシグネチャを変えない（ticketSecret: string / serviceSecret: string | null）
```

警告のログ: `console.warn("collab-secret-too-short <NAME>")`（1 つの引数。名前は上の 3 つのどれか）。1 プロセスにつき名前ごとに 1 回。

**フィクスチャの更新（Next は 14 か所）**

| # | ファイル:行 | 今の値 | 新しい値 |
|---|------------|--------|----------|
| 1 | `collabConfig.test.ts:9` | `AUTH_SECRET: "auth-secret"` | `"u".repeat(32)`（定数 `AUTH_SECRET_VALUE`） |
| 2 | `:24` | `CF_COLLAB_TICKET_SECRET: "ticket"` | 定数 `TICKET_SECRET`（`"t".repeat(32)`） |
| 3 | `:32` | 同上 | 同上 |
| 4 | `:41` | 同上 | 同上 |
| 5 | `:43` | `CF_COLLAB_SERVICE_SECRET: "svc"` | 定数 `SERVICE_SECRET`（`"s".repeat(32)`） |
| 6 | `:45` | 期待値 `"svc"` | `SERVICE_SECRET` |
| 7 | `:52` | `CF_COLLAB_TICKET_SECRET: "ticket"` | `TICKET_SECRET` |
| 8 | `:71` | 同上 | 同上 |
| 9 | `:73` | 期待値 `"ticket"` | `TICKET_SECRET` |
| 10 | `:81` | `CF_COLLAB_TICKET_SECRET: "ticket"` | `TICKET_SECRET` |
| 11 | `:93` | 期待値 `"auth-secret"` | `AUTH_SECRET_VALUE` |
| 12 | `routes.test.ts` の `configuredEnv.CF_COLLAB_TICKET_SECRET` | `"test-ticket-secret"`（18 文字） | `"t".repeat(32)` |
| 13 | `routes.test.ts` の `configuredEnv.CF_COLLAB_SERVICE_SECRET` | `"test-service-secret"`（19 文字） | `"s".repeat(32)` |
| 14 | `collabTicket.test.ts:14`（相互運用テスト） | `"interop-secret"` | `"i".repeat(32)`（固定ベクタも Worker の `ticketInterop.test.ts` と同じ値へ。設計書は低レベルのテストを変更しないとしたが、Worker の `verifyCollabTicket` が最小長を課すため、このベクタだけは揃える必要がある） |

変更しない: `dedicatedSecret.test.ts`（`readDedicatedSecret` は短い専用の秘密もそのまま返す。最小長を入れない根拠）、`collabTicket.test.ts` のその他（`"ticket-secret"` は低レベルの関数にしか渡らない）、`httpCollabRoomClient.test.ts` など低レベルのテスト。

**手順**

- [ ] 1. 現状が緑であることを確認する: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/collab src/app/api/collab src/server/secrets`。
- [ ] 2. **`collabSecret.test.ts` を書く**（新規ファイル `client/src/server/collab/__tests__/collabSecret.test.ts`）。

  ```ts
  /** @jest-environment node */

  import {
    MIN_COLLAB_SECRET_LENGTH,
    readCollabSecret,
    resetCollabSecretWarnings,
  } from "@/server/collab/collabSecret";

  describe("collabSecret", () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      resetCollabSecretWarnings();
      warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
    });

    // collab-worker/src/secret.ts の MIN_SECRET_LENGTH と同じ値にする（別パッケージで import できないため、両方のテストで固定する）
    it("最小長は 32 文字", () => {
      expect(MIN_COLLAB_SECRET_LENGTH).toBe(32);
    });

    // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
    it("31 文字は null、32 文字はそのまま返す", () => {
      expect(readCollabSecret("a".repeat(31), "CF_COLLAB_TICKET_SECRET")).toBeNull();
      expect(readCollabSecret("a".repeat(32), "CF_COLLAB_TICKET_SECRET")).toBe("a".repeat(32));
    });

    it("trim 後に 31 文字になる水増しは null、32 文字は trim しない値を返す", () => {
      expect(readCollabSecret(`${"a".repeat(31)} `, "CF_COLLAB_SERVICE_SECRET")).toBeNull();
      expect(readCollabSecret(` ${"a".repeat(31)}\n`, "CF_COLLAB_SERVICE_SECRET")).toBeNull();
      expect(readCollabSecret(`${"a".repeat(32)} `, "CF_COLLAB_SERVICE_SECRET")).toBe(`${"a".repeat(32)} `);
      expect(readCollabSecret(` ${"a".repeat(32)}\n`, "CF_COLLAB_SERVICE_SECRET")).toBe(` ${"a".repeat(32)}\n`);
    });

    it.each([undefined, "", "   ", "\t\n"])("%p は null で、警告を出さない（未設定扱い）", (value) => {
      expect(readCollabSecret(value, "CF_COLLAB_TICKET_SECRET")).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    });

    it("短いときは環境変数の名前だけの警告を 1 回出す", () => {
      expect(readCollabSecret("a".repeat(31), "CF_COLLAB_TICKET_SECRET")).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_TICKET_SECRET");
    });

    it("32 文字では警告を出さない", () => {
      readCollabSecret("a".repeat(32), "CF_COLLAB_TICKET_SECRET");
      expect(warn).not.toHaveBeenCalled();
    });

    it("同じ名前は 2 回呼んでも 1 回、別の名前は別に 1 回、reset で戻る", () => {
      readCollabSecret("a".repeat(31), "CF_COLLAB_SERVICE_SECRET");
      readCollabSecret("a".repeat(31), "CF_COLLAB_SERVICE_SECRET");
      expect(warn).toHaveBeenCalledTimes(1);
      readCollabSecret("a".repeat(31), "AUTH_SECRET");
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenLastCalledWith("collab-secret-too-short AUTH_SECRET");
      resetCollabSecretWarnings();
      readCollabSecret("a".repeat(31), "CF_COLLAB_SERVICE_SECRET");
      expect(warn).toHaveBeenCalledTimes(3);
    });

    it("警告に値も実際の長さも含めない", () => {
      const secret = "z".repeat(31);
      readCollabSecret(secret, "CF_COLLAB_TICKET_SECRET");
      readCollabSecret(`${secret} `, "CF_COLLAB_SERVICE_SECRET");
      readCollabSecret(secret, "AUTH_SECRET");
      expect(warn).toHaveBeenCalledTimes(3);
      const text = JSON.stringify(warn.mock.calls);
      expect(text).not.toContain(secret);
      expect(text).not.toContain("31");
      expect(text).not.toContain("32");
    });
  });
  ```

- [ ] 3. **RED を確認する**: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/collab/__tests__/collabSecret.test.ts`。失敗理由は `Cannot find module '@/server/collab/collabSecret'`（モジュールがまだ無い）であること。
- [ ] 4. **`collabSecret.ts` を実装する**（新規ファイル `client/src/server/collab/collabSecret.ts`）。

  ```ts
  /**
   * 共同編集の共有秘密の最小長（`trim()` 後の UTF-16 コード単位）。
   * collab-worker/src/secret.ts の MIN_SECRET_LENGTH と同じ値にする
   * （別パッケージで import できないため、両方のテストで 32 を固定している）。
   */
  export const MIN_COLLAB_SECRET_LENGTH = 32;

  /**
   * ログに出してよい環境変数の名前（許可リスト）。
   * 任意の文字列を渡せない形にして、名前の引数から秘密の値がログに漏れないようにする。
   */
  export type CollabSecretName = "CF_COLLAB_TICKET_SECRET" | "CF_COLLAB_SERVICE_SECRET" | "AUTH_SECRET";

  /** 警告済みの名前（1 プロセスにつき名前ごとに 1 回） */
  const warnedNames = new Set<CollabSecretName>();

  /** テスト用。警告済みの状態を戻す */
  export function resetCollabSecretWarnings(): void {
    warnedNames.clear();
  }

  /**
   * 共同編集の共有秘密を読む。
   * 未設定・空・空白だけは、警告を出さずに null（未設定扱い）。
   * `trim()` 後が最小長に満たなければ、名前だけの警告を名前ごとに 1 回出して null。
   * 使えるときは、値を trim せずそのまま返す（署名と Bearer にそのまま使う）。
   * 値も実際の長さも、ログに出さない。
   */
  export function readCollabSecret(value: string | undefined, name: CollabSecretName): string | null {
    if (typeof value !== "string") return null;
    const length = value.trim().length;
    if (length === 0) return null;
    if (length < MIN_COLLAB_SECRET_LENGTH) {
      if (!warnedNames.has(name)) {
        warnedNames.add(name);
        console.warn(`collab-secret-too-short ${name}`);
      }
      return null;
    }
    return value;
  }
  ```

- [ ] 5. **GREEN を確認する**: `npx jest src/server/collab/__tests__/collabSecret.test.ts`（全件 PASS）。
- [ ] 6. **`collabConfig.test.ts` を書き換える**（ファイル全体。フィクスチャ #1〜#11 を含み、新しいテストを足す）。

  ```ts
  /** @jest-environment node */

  import {
    readCollabEnvConfig,
    resolveCollabWsOrigin,
  } from "@/server/collab/collabConfig";
  import { resetCollabSecretWarnings } from "@/server/collab/collabSecret";

  // 偽の値（繰り返し）。本物の秘密は使わない
  const TICKET_SECRET = "t".repeat(32);
  const SERVICE_SECRET = "s".repeat(32);
  const AUTH_SECRET_VALUE = "u".repeat(32);

  const baseShareEnv = {
    AUTH_SECRET: AUTH_SECRET_VALUE,
    CF_SHARE_TOKEN_SECRET: "share-secret",
    CF_SHARE_ACCOUNT_ID: "acct",
    CF_SHARE_API_TOKEN: "token",
    CF_SHARE_D1_DATABASE_ID: "db",
    CF_SHARE_R2_ACCESS_KEY_ID: "ak",
    CF_SHARE_R2_SECRET_ACCESS_KEY: "sk",
    CF_SHARE_R2_BUCKET: "bucket",
    CF_SHARE_R2_ENDPOINT: "https://r2.example",
  };

  describe("collabConfig", () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      resetCollabSecretWarnings();
      warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it("CF_COLLAB_WS_ORIGIN を origin 正本にする", () => {
      const config = readCollabEnvConfig({
        ...baseShareEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_WS_ORIGIN: "wss://collab.example.test/path",
      });
      expect(config?.wsOrigin).toBe("wss://collab.example.test");
      expect(config?.serviceSecret).toBeNull();
      expect(
        resolveCollabWsOrigin({
          ...baseShareEnv,
          CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
          CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
        }),
      ).toBe("wss://collab.example.test");
    });

    it("CF_COLLAB_SERVICE_SECRET を読む", () => {
      const config = readCollabEnvConfig({
        ...baseShareEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
        CF_COLLAB_SERVICE_SECRET: SERVICE_SECRET,
      });
      expect(config?.serviceSecret).toBe(SERVICE_SECRET);
    });

    it("WS origin 欠落時は null（request host にフォールバックしない）", () => {
      expect(
        readCollabEnvConfig({
          ...baseShareEnv,
          CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        }),
      ).toBeNull();
    });

    const productionEnv = {
      ...baseShareEnv,
      NODE_ENV: "production",
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
    };

    it("本番で CF_COLLAB_TICKET_SECRET が無ければ AUTH_SECRET があっても null（共同編集は無効）", () => {
      expect(readCollabEnvConfig(productionEnv)).toBeNull();
    });

    it("本番で CF_COLLAB_TICKET_SECRET があればそれを ticketSecret にする", () => {
      expect(
        readCollabEnvConfig({
          ...productionEnv,
          CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        })?.ticketSecret,
      ).toBe(TICKET_SECRET);
    });

    it("本番で CF_COLLAB_TICKET_SECRET があっても CF_SHARE_TOKEN_SECRET が無ければ null（共有の設定に依存する）", () => {
      expect(
        readCollabEnvConfig({
          ...productionEnv,
          CF_SHARE_TOKEN_SECRET: undefined,
          CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        }),
      ).toBeNull();
    });

    it("NODE_ENV=test で CF_COLLAB_TICKET_SECRET が無ければ AUTH_SECRET を使う", () => {
      expect(
        readCollabEnvConfig({
          ...baseShareEnv,
          NODE_ENV: "test",
          CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
        })?.ticketSecret,
      ).toBe(AUTH_SECRET_VALUE);
    });
  });

  describe("collabConfig の最小長", () => {
    // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
    const SHORT = "a".repeat(31);
    const ENOUGH = "a".repeat(32);
    let warn: jest.SpyInstance;

    beforeEach(() => {
      resetCollabSecretWarnings();
      warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      warn.mockRestore();
    });

    const productionEnv = {
      ...baseShareEnv,
      NODE_ENV: "production",
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
    };

    /** 警告のすべての引数を JSON にした文字列 */
    function warnedText(): string {
      return JSON.stringify(warn.mock.calls);
    }

    it("CF_COLLAB_TICKET_SECRET が 31 文字なら null、32 文字なら使える（AUTH_SECRET が長くても短い値の後に倒れない）", () => {
      expect(
        readCollabEnvConfig({
          ...productionEnv,
          NODE_ENV: "test",
          CF_COLLAB_TICKET_SECRET: SHORT,
        }),
      ).toBeNull();
      expect(
        readCollabEnvConfig({
          ...productionEnv,
          NODE_ENV: "test",
          CF_COLLAB_TICKET_SECRET: ENOUGH,
        })?.ticketSecret,
      ).toBe(ENOUGH);
    });

    it("CF_COLLAB_TICKET_SECRET が 31 文字のとき、警告の名前は CF_COLLAB_TICKET_SECRET（AUTH_SECRET ではない）で、値も長さも出さない", () => {
      readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", CF_COLLAB_TICKET_SECRET: SHORT });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_TICKET_SECRET");
      expect(warnedText()).not.toContain(SHORT);
      expect(warnedText()).not.toContain("31");
    });

    it("NODE_ENV=test の AUTH_SECRET フォールバックが 31 文字なら null、32 文字なら使える", () => {
      expect(
        readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: SHORT }),
      ).toBeNull();
      expect(
        readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: ENOUGH })?.ticketSecret,
      ).toBe(ENOUGH);
    });

    it("NODE_ENV=development の AUTH_SECRET フォールバックにも同じ検査をする", () => {
      expect(
        readCollabEnvConfig({ ...productionEnv, NODE_ENV: "development", AUTH_SECRET: SHORT }),
      ).toBeNull();
      expect(
        readCollabEnvConfig({ ...productionEnv, NODE_ENV: "development", AUTH_SECRET: ENOUGH })?.ticketSecret,
      ).toBe(ENOUGH);
    });

    it("AUTH_SECRET フォールバックが 31 文字のとき、警告の名前は AUTH_SECRET で、値も長さも出さない", () => {
      readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: SHORT });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("collab-secret-too-short AUTH_SECRET");
      expect(warnedText()).not.toContain(SHORT);
      expect(warnedText()).not.toContain("31");
    });

    it("本番でも CF_COLLAB_TICKET_SECRET が 31 文字なら null", () => {
      expect(readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: SHORT })).toBeNull();
      expect(readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: ENOUGH })?.ticketSecret).toBe(ENOUGH);
    });

    it("trim 後に 31 文字になる CF_COLLAB_TICKET_SECRET は拒否し、32 文字に空白が付いた値は trim せずに返す", () => {
      expect(readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: `${SHORT} ` })).toBeNull();
      expect(
        readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: `${ENOUGH} ` })?.ticketSecret,
      ).toBe(`${ENOUGH} `);
    });

    it("CF_COLLAB_SERVICE_SECRET が 31 文字なら serviceSecret は null、32 文字なら使える", () => {
      const withService = (value: string) =>
        readCollabEnvConfig({
          ...productionEnv,
          CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
          CF_COLLAB_SERVICE_SECRET: value,
        });
      expect(withService(SHORT)?.serviceSecret).toBeNull();
      expect(withService(ENOUGH)?.serviceSecret).toBe(ENOUGH);
      expect(withService(`${SHORT} `)?.serviceSecret).toBeNull();
      expect(withService(`${ENOUGH} `)?.serviceSecret).toBe(`${ENOUGH} `);
    });

    it("CF_COLLAB_SERVICE_SECRET が 31 文字でも、設定全体は null にならない（ticketSecret は使える）", () => {
      const config = readCollabEnvConfig({
        ...productionEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_SERVICE_SECRET: SHORT,
      });
      expect(config).not.toBeNull();
      expect(config?.ticketSecret).toBe(TICKET_SECRET);
    });

    it("CF_COLLAB_SERVICE_SECRET が 31 文字のとき、警告の名前は CF_COLLAB_SERVICE_SECRET で、値も長さも出さない", () => {
      readCollabEnvConfig({
        ...productionEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_SERVICE_SECRET: SHORT,
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_SERVICE_SECRET");
      expect(warnedText()).not.toContain(SHORT);
      expect(warnedText()).not.toContain("31");
    });

    it("同じ設定を何度読んでも、警告は名前ごとに 1 回", () => {
      const env = { ...productionEnv, CF_COLLAB_TICKET_SECRET: SHORT, NODE_ENV: "test" };
      readCollabEnvConfig(env);
      readCollabEnvConfig(env);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("CF_COLLAB_SERVICE_SECRET が空白だけなら serviceSecret は null（挙動の変更。今までは受け入れていた）で、警告は出さない", () => {
      const config = readCollabEnvConfig({
        ...productionEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_SERVICE_SECRET: "   ",
      });
      expect(config).not.toBeNull();
      expect(config?.serviceSecret).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    });

    it("未設定・空の秘密では警告を出さない", () => {
      readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: "", CF_COLLAB_SERVICE_SECRET: "" });
      readCollabEnvConfig({ ...productionEnv });
      expect(warn).not.toHaveBeenCalled();
    });
  });
  ```

- [ ] 7. **`routes.test.ts` を編集する**（`client/src/app/api/collab/__tests__/routes.test.ts`）。
  1. import に `import { resetCollabSecretWarnings } from "@/server/collab/collabSecret";` を足す（`handleCollabApi` の import の後）。
  2. `configuredEnv` の `CF_COLLAB_TICKET_SECRET: "test-ticket-secret",` を `CF_COLLAB_TICKET_SECRET: "t".repeat(32),` に、`CF_COLLAB_SERVICE_SECRET: "test-service-secret",` を `CF_COLLAB_SERVICE_SECRET: "s".repeat(32),` に置き換える。
  3. 既存の `it.each([... "requires a service secret for Worker callbacks" ...])` の直後に、次を足す。

     ```ts

     describe("共同編集の秘密の最小長", () => {
       // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
       beforeEach(() => {
         resetCollabSecretWarnings();
         jest.spyOn(console, "warn").mockImplementation(() => {});
       });

       describe.each(routes)("%s %s", (method, path, route, handler, handlerParams) => {
         it("CF_COLLAB_TICKET_SECRET が 31 文字なら 503 で、ハンドラを呼ばない（32 文字なら呼ぶ）", async () => {
           jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_TICKET_SECRET: "a".repeat(31) });
           const shortResponse = await route(new Request(new URL(path, "https://maps.example.test"), { method }), context);
           expect(shortResponse.status).toBe(503);
           expect(shortResponse.headers.get("Cache-Control")).toBe("private, no-store");
           const shortBody = await shortResponse.text();
           expect(JSON.parse(shortBody)).toEqual({ ok: false, reason: "not-configured" });
           expect(shortBody.toLowerCase()).not.toContain("short");
           expect(handler).not.toHaveBeenCalled();

           jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_TICKET_SECRET: "a".repeat(32) });
           const request = new Request(new URL(path, "https://maps.example.test"), { method });
           const expectedResponse = new Response("handler result", { status: 202 });
           jest.mocked(handler).mockResolvedValue(expectedResponse);
           await expect(route(request, context)).resolves.toBe(expectedResponse);
           expect(handler).toHaveBeenCalledTimes(1);
           expect(handler).toHaveBeenCalledWith(request, ...handlerParams, expect.objectContaining({
             ticketSecret: "a".repeat(32),
           }));
         });
       });

       it.each([
         [postCollabEvacuate, handleCollabEvacuate],
         [postCollabDropParticipant, handleCollabDropParticipant],
       ])("CF_COLLAB_SERVICE_SECRET が 31 文字なら 503 でハンドラを呼ばない（32 文字なら呼ぶ）", async (route, handler) => {
         jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "a".repeat(31) });
         const shortResponse = await route(new Request("https://maps.example.test/api/collab/callback", { method: "POST" }));
         expect(shortResponse.status).toBe(503);
         const shortBody = await shortResponse.text();
         expect(JSON.parse(shortBody)).toEqual({ ok: false, reason: "not-configured" });
         expect(shortBody.toLowerCase()).not.toContain("short");
         expect(handler).not.toHaveBeenCalled();

         jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "a".repeat(32) });
         const request = new Request("https://maps.example.test/api/collab/callback", { method: "POST" });
         const expectedResponse = new Response(null, { status: 202 });
         jest.mocked(handler).mockResolvedValue(expectedResponse);
         await expect(route(request)).resolves.toBe(expectedResponse);
         expect(handler).toHaveBeenCalledTimes(1);
         expect(handler).toHaveBeenCalledWith(request, expect.objectContaining({
           serviceSecret: "a".repeat(32),
         }));
       });

       it("CF_COLLAB_SERVICE_SECRET が 31 文字でも、サービス秘密を使わないルートは動く", async () => {
         jest.replaceProperty(process, "env", { ...configuredEnv, CF_COLLAB_SERVICE_SECRET: "a".repeat(31) });
         const request = new Request(new URL("/api/collab/join", "https://maps.example.test"), { method: "POST" });
         const expectedResponse = new Response("handler result", { status: 202 });
         jest.mocked(handleCollabJoin).mockResolvedValue(expectedResponse);
         await expect(postCollabJoin(request, context)).resolves.toBe(expectedResponse);
       });
     });
     ```

     注: 既存の `afterEach` が `jest.restoreAllMocks()` と `jest.resetAllMocks()` を呼ぶので、`console.warn` のスパイは各テストの後で戻る。
- [ ] 8. **`collabTicket.test.ts` の相互運用テストを Worker と揃える**（`client/src/server/collab/__tests__/collabTicket.test.ts`）。`"interop-secret",`（14 行目）を `"i".repeat(32),` に、固定ベクタの文字列を次に置き換える。
  - 旧: `"eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.nKDYwGB4LokQKOwZkq7ZiXiKtHqj--KL_ZAZztUs_1U",`
  - 新: `"eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.b8xVTwCpqUAWJ6_mW8B_1ZjKlP3UaDp9nsx5s-i2KFQ",`
  - これは Worker の `ticketInterop.test.ts`（Task 1 で更新済み）と同じ秘密・同じベクタ。変更はこの 2 行だけ。
- [ ] 9. **RED を確認する**: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/collab/__tests__/collabConfig.test.ts src/app/api/collab/__tests__/routes.test.ts`。次の失敗であること（`collabSecret` は手順 4 で作成済みなので import は成功する）。
  - `collabConfig.test.ts`: `CF_COLLAB_TICKET_SECRET` 31 文字で `toBeNull()` が失敗（今は 31 文字の値が返る）、`CF_COLLAB_SERVICE_SECRET` 31 文字・空白だけで `toBeNull()` が失敗、警告の `toHaveBeenCalledTimes(1)` が失敗（0 回）。
  - `routes.test.ts`: 31 文字でハンドラが呼ばれてしまい、即座に失敗する。`afterEach` の `resetAllMocks` でハンドラのモックは `undefined` を返すため、失敗は `.status` を読む箇所の TypeError か `toBe(503)` の不一致のどちらかになる（どちらも実装前の即時の失敗として受け入れる）。
  - 既存のテスト（32 文字以上へ更新済み）は通っていること。`collabTicket.test.ts` も通る（`npx jest src/server/collab/__tests__/collabTicket.test.ts` で確認）。
- [ ] 10. **`collabConfig.ts` を実装する**（`client/src/server/collab/collabConfig.ts`）。
  1. import を足す: `import { readCollabSecret } from "@/server/collab/collabSecret";`（`readDedicatedSecret` の import の次の行）。
  2. `nonEmpty` の定義の次に、次の関数を足す。

     ```ts

     /**
      * チケット秘密を読む。`readDedicatedSecret` が返した値（CF_COLLAB_TICKET_SECRET、
      * または development・test の AUTH_SECRET フォールバック）に、最小長を課す。
      * 短い CF_COLLAB_TICKET_SECRET の後に AUTH_SECRET へは倒れない（readDedicatedSecret は設定済みの専用の値を先に返す）。
      * 警告の名前は、実際に読んだ変数（フォールバックなら AUTH_SECRET）。
      */
     function readTicketSecret(env: Record<string, string | undefined>): string | null {
       const resolved = readDedicatedSecret(env, "CF_COLLAB_TICKET_SECRET");
       if (resolved === null) return null;
       const name = resolved === env.CF_COLLAB_TICKET_SECRET ? "CF_COLLAB_TICKET_SECRET" : "AUTH_SECRET";
       return readCollabSecret(resolved, name);
     }
     ```

  3. `readCollabEnvConfig` 内の `const ticketSecret = readDedicatedSecret(env, "CF_COLLAB_TICKET_SECRET");` を `const ticketSecret = readTicketSecret(env);` に、`const serviceSecret = nonEmpty(env.CF_COLLAB_SERVICE_SECRET);` を `const serviceSecret = readCollabSecret(env.CF_COLLAB_SERVICE_SECRET, "CF_COLLAB_SERVICE_SECRET");` に置き換える。
  4. `nonEmpty` のコメント（`/** 空文字だけを未設定にする（...） */`）は、`CF_COLLAB_WS_ORIGIN` 専用になったので、`/** 空文字だけを未設定にする（CF_COLLAB_WS_ORIGIN 用。秘密は readCollabSecret で読む） */` に直す。
  5. `CollabEnvConfig.serviceSecret` と `ticketSecret` の型・`readCollabEnvConfig` のシグネチャは変えない。
- [ ] 11. **GREEN を確認する**: `npx jest src/server/collab src/app/api/collab src/server/secrets`（全件 PASS。`dedicatedSecret.test.ts` は無変更で通る）。続けて `npx tsc --noEmit` と `npx eslint src/server/collab src/app/api/collab/__tests__/routes.test.ts`（エラー 0）。
- [ ] 12. ログに値・長さが出ていないことを、ソースで確認する: `grep -n "console" client/src/server/collab/collabSecret.ts client/src/server/collab/collabConfig.ts`。`collabSecret.ts` の 1 か所（名前だけ）以外に出力が無いこと。

---

### Task 3: ドキュメント・ROADMAP・全体の検証

**前提:** Task 1・2 が完了していること。ドキュメントの一次情報は設計書 `docs/superpowers/specs/2026-12-12-collab-secret-min-length-design.md` の「運用者の手順」。**運用手順の正本は `docs/setup/share-setup.md` の新しい小節に置く**（README・overview・features・`.env.example` は要点と、その小節へのリンクだけ。手順を複数の場所に書かない）。秘密の値・長さの実測値はどのドキュメントにも書かない。

**Files**

- 変更: `collab-worker/README.md`、`docs/setup/share-setup.md`、`client/.env.example`、`docs/architecture/overview.md`、`docs/specifications/features.md`、`ROADMAP.md`

**手順**

- [ ] 1. `collab-worker/README.md`（`## 秘密（リポジトリに書かない）` の節）を編集する。
  - 表の `TICKET_SECRET` の行の用途の末尾に「。**32 文字以上**」、`SERVICE_SECRET` の行も同じく（`Next の \`CF_COLLAB_SERVICE_SECRET\` と同一。**32 文字以上**`）を足す。
  - 表の次の段落 `秘密は十分に長いランダムな値にする（例: \`openssl rand -base64 32\`）。\`TICKET_SECRET\` または \`SERVICE_SECRET\` が未設定・空・空白だけのとき、Worker は fail-closed で動く。` を次に置き換える。

    ```markdown
    秘密は 32 文字以上（前後の空白を除いた長さ）にし、`openssl rand -base64 32`（44 文字）で作ることを推奨する。2 つの秘密は別の値にする。`TICKET_SECRET` または `SERVICE_SECRET` が未設定・空・空白だけ、または 32 文字未満のとき、Worker は fail-closed で動く（短い場合も同じ。応答は未設定と同じで、ログだけ理由を分ける。値と長さはログに出さない）。本番の秘密の確認・更新の手順は `docs/setup/share-setup.md` の 4.4 節「共同編集の秘密の最小長と更新手順」を見る。
    ```

  - 3 つの箇条書きを次のとおり書き換える（ログ名を足す）。
    - `- 管理 API（\`/rooms/...\`）は 401 を返し、ログに \`service-secret-missing\`（未設定・空）または \`service-secret-too-short\`（32 文字未満）を出す。`
    - `- WebSocket 認証は \`4401\` で閉じ、ログに \`ws-auth-failed reason=ticket-secret-missing\` または \`ws-auth-failed reason=ticket-secret-too-short\` を出す。`
    - 3 つ目は `service-secret-missing` を `service-secret-missing`（短いときは `service-secret-too-short`）に直す。
- [ ] 2. `docs/setup/share-setup.md` を編集する。
  - (a) 4.4 節の秘密の表（`| \`TICKET_SECRET\` | \`CF_COLLAB_TICKET_SECRET\` | ...`・`| \`SERVICE_SECRET\` | ...` の 2 行）の意味の末尾に、どちらも「**32 文字以上**」を足す（例: `参加チケットの署名・検証。**両方で同じ値・32 文字以上**`）。
  - (b) その表の次の ```` ```bash ```` ブロック（`npx wrangler secret put ...` の 2 行）の前に、次の段落を足す。

    ```markdown
    秘密は `openssl rand -base64 32`（44 文字。`-hex 32` は 64 文字）で作る。前後の空白を除いた長さが 32 文字未満だと、Worker も Next も、その秘密を未設定と同じに扱って共同編集を止める（短い秘密を受け入れる経路は無い）。2 つの秘密は別の値にし、`AUTH_SECRET`・`CF_SHARE_TOKEN_SECRET` とも別にする。値の前後に改行や空白を入れない。文字種・エントロピーの検査はしないので、人が選んだ弱い 32 文字は防げない。
    ```

  - (c) `CF_COLLAB_TICKET_SECRET`・`CF_SHARE_TOKEN_SECRET` が空のときに `AUTH_SECRET` を使う段落の末尾に、次の文を足す。

    ```markdown
    `AUTH_SECRET` へフォールバックした値にも、共同編集では 32 文字以上の最小長を課す（`NODE_ENV` で緩めない）。開発で `AUTH_SECRET` が 32 文字未満だと共同編集 API は 503 になり、Next のログに `collab-secret-too-short AUTH_SECRET` が 1 回出る。`CF_COLLAB_TICKET_SECRET` が短いまま設定されているときは `AUTH_SECRET` へは倒れず、ログの名前は `CF_COLLAB_TICKET_SECRET`。
    ```

  - (d) 「**移行の注意**」の箇条書きの後、`### 4.5` の直前に、次の小節を足す（これが運用手順の正本。値は書かない）。

    ````markdown
    #### 共同編集の秘密の最小長と更新手順（#118）

    共同編集の共有秘密 2 組（`TICKET_SECRET`／`CF_COLLAB_TICKET_SECRET`、`SERVICE_SECRET`／`CF_COLLAB_SERVICE_SECRET`）は、前後の空白を除いて 32 文字以上でなければ使えない。短い秘密は未設定と同じに扱われ、共同編集が止まる（Worker は管理 API が 401・WebSocket が 4401、Next は共同編集 API が 503 `not-configured`）。**このルールを入れたコードは、運用者が本番の秘密を確認（または再生成）するまで、マージ・デプロイしない。**

    秘密の値は、リポジトリ・ログ・チャット・画面共有に出さない。長さの確認も、値を表示せず長さだけを表示する。

    1. **今の長さを確かめる（できる範囲で）**。Worker の秘密は読み出せない（`npx wrangler secret list` は名前だけ）。Next の env は、ホスティング先の画面か、実行環境のシェルで `printf %s "$CF_COLLAB_TICKET_SECRET" | wc -c`（長さだけ）で確かめる。ホスティング先と方法はリポジトリからは分からないので、運用者が決める。Worker 側の長さは確かめられないので、**確認できなければ再生成する**。
    2. **再生成する場合**。ペアごとに新しい値を 1 つ作り、**両側に同じ値**を入れる。チケット用と管理 API 用で別々に 1 回ずつ実行する。

       ```bash
       openssl rand -base64 32
       ```

       値の前後に改行や空白を入れない（貼り付けの末尾の改行に注意。Next と Worker で値が食い違う原因になる）。
    3. **更新の順序**。ペアごとに、先に Next 側の新しい値を準備し（ホスティング先に設定する。反映の仕方は運用者が確認する）、次に Worker の秘密を更新し、すぐに Next を反映する。先にチケット、次に管理 API の順にする。**管理 API の秘密は、共同編集の参加者がいない時間帯に更新する**（手順 4 の退避の損失を避けるため）。

       ```bash
       cd collab-worker
       npx wrangler secret put TICKET_SECRET     # プロンプトに新しい値を貼る
       npx wrangler secret put SERVICE_SECRET
       ```

    4. **食い違いの間に起きること**。
       - チケット: Next が発行した参加チケットを Worker が拒否し、新しい接続・再接続が 4401 で閉じる（チケットの有効期限は 60 秒）。すでに認証済みの接続には影響しない。両側が揃った後は、クライアントの再接続で回復する。
       - 管理 API: Next → Worker の seed・export・connections・destroy が 401 で失敗する（共同編集の開始・終了が失敗する）。Worker → Next の参加者削除も 401 で失敗する。
       - **TTL 退避は、食い違いの間は編集が失われる**。Worker の `SERVICE_SECRET` が使える（32 文字以上）ときは、Worker が Next へ送る。食い違った Bearer に Next は 401 を返し、Worker は `evacuate-failed` をログに出すだけで、何も保存せず、再試行もせずにルームを破棄する。退避は、最後の接続が閉じてから 5 分後に、操作と関係なく自動で動く。
       - 緩和: 管理 API の秘密は参加者がいない時間帯に更新し、食い違いの時間を最短にする。参加者がいないことを確実に保証する手段は無い（事前の周知、利用の少ない時間帯、`wrangler tail` での接続の確認）。
    5. **新しいコードのデプロイは、両側が 32 文字以上になってから**行う。(a) 両側の秘密を更新して反映、(b) 共同編集が動くことを確認（セッションの作成・参加・退避）、(c) Worker を `npm run deploy`、Next をホスティング先の手順でデプロイ、(d) もう一度確認。先に新しいコードを出すと、短い秘密のままの側で共同編集が止まる。Worker が短い `SERVICE_SECRET` のまま新しいコードになると、TTL 退避は Durable Object の storage にしか保存されず（取り出す API は無い）、編集が失われる。
    6. **確認**。Worker の WebSocket が 4401 になっていない、Next の `/api/collab/*` が 503 になっていない、Worker のログに `service-secret-too-short`・`ticket-secret-too-short` が出ていない。Next のログに `collab-secret-too-short <変数名>` が出ていない。これらが確認できたら、運用者が下書きの Pull Request を解除してマージし、かんばんのカードの完了を判断する。
    7. **本番が短い秘密のままデプロイされてしまった場合**。手がかりは、Worker のログの `service-secret-too-short`・`ticket-secret-too-short`、Next の `collab-secret-too-short <変数名>`、共同編集 API の 503、Worker の 401・4401。復旧は 2 つの経路がある。
       - 経路 A（秘密を直す）: 両側に 32 文字以上の新しい値を入れる（ペアごとに同じ値。手順 2・3）。
       - 経路 B（コードを戻す）: Worker は `cd collab-worker && npx wrangler rollback`。Next は前のビルドを再デプロイする（ホスティング先は運用者が確認する）。
       - 急ぐなら、先に Worker のコードを戻して止血してから、経路 A で秘密を直し、新しいコードを出し直す。急がないなら経路 A だけでよい。どちらも両側を同じ値にする。
    ````

  - (e) 5 節の env の表（`CF_COLLAB_TICKET_SECRET` と `CF_COLLAB_SERVICE_SECRET` の 2 行）の末尾に、どちらも「。**32 文字以上**（短いと未設定と同じ。詳細は 4.4 節）」を足す。
- [ ] 3. `client/.env.example`: `CF_COLLAB_TICKET_SECRET=` の上のコメント 2 行の後に `# 32 文字以上（前後の空白を除く）。openssl rand -base64 32 で作る。短いと未設定と同じ扱い（共同編集 API は 503）。` を足す。`CF_COLLAB_SERVICE_SECRET=` の上のコメントの後にも、同じ意味の 1 行（`# 32 文字以上。短いと未設定と同じ扱い。Worker の SERVICE_SECRET と同一。`）を足す。値は書かない。
- [ ] 4. `docs/architecture/overview.md`: 「**専用の秘密**（`server/secrets/`）」の行は変更しない（`readDedicatedSecret` は最小長を持たない）。「**サーバー**（`server/collab/`）」の行の、`readCollabEnvConfig`（...）の説明の直後に、`共有秘密 2 組（チケット秘密・サービス秘密）は \`collabSecret\` の \`readCollabSecret\` で最小長 32 文字（trim 後）を課し、短いときは未設定と同じ（共同編集 API は 503）で、環境変数の名前だけを 1 プロセスにつき 1 回ログに出す（Worker 側は \`collab-worker/src/secret.ts\` の \`isUsableSecret\` が同じ最小長で fail-closed）` の趣旨を足す。`grep -n "isUsableSecret\|SERVICE_SECRET" docs/architecture/overview.md` で、ほかに fail-closed を説明している箇所があれば同じ趣旨に揃える。
- [ ] 5. `docs/specifications/features.md`（3857 行付近）: 「チケット署名鍵・`SERVICE_SECRET` は Next と `collab-worker/` で共有する（...）。」の末尾に、`共有秘密は前後の空白を除いて 32 文字以上でなければ使えず、短いときは未設定と同じに扱って共同編集を止める（fail-closed。応答では区別しない）。` を足す。`grep -n "SERVICE_SECRET\|TICKET_SECRET\|fail-closed" docs/specifications/features.md` で、ほかに該当する記述があれば揃える。`README.md`（ルート）に共同編集の秘密の記述が無いことを `grep -n "SECRET" README.md` で確かめる（無ければ変更しない）。
- [ ] 6. **全体の検証を実行する**（ROADMAP の検証の記述は、これが通ってから確定する）。
  - `cd /Users/mash/Desktop/draw-my-map/client && npm run verify`（`tailwind:scan`・lint・typecheck・jest・build がすべて成功すること）。
  - `cd /Users/mash/Desktop/draw-my-map/collab-worker && npm test && npm run typecheck`（全件 PASS、型エラー 0）。
  - 失敗したら、原因を直してから再実行する。ROADMAP は書かない。直せないときは、失敗の内容（秘密の値を含めない）を報告して止まる。
- [ ] 7. **`ROADMAP.md` を更新する**（手順 6 の成功後。`最終更新: 2026-12-12` の日付はすでに同じなので、そのままにする）。「現在地」の、`#117` の行（`- #117（イラストのテクスチャ読み込み完了を束ねる）が完了...`）の直後に、次の 1 行を足す。**チェックボックスは付けない。「完了」と書かない。**

  ```markdown
  - #118（共同編集の共有秘密の最小長）は、実装を Pull Request（下書き）まで進めた。**本番の秘密の確認待ちで、完了にしていない（マージ禁止）**。Worker（`secret.ts` の `MIN_SECRET_LENGTH`）と Next（`collabSecret.ts` の `readCollabSecret`）の両方で、共有秘密（`TICKET_SECRET`／`CF_COLLAB_TICKET_SECRET`、`SERVICE_SECRET`／`CF_COLLAB_SERVICE_SECRET`）が前後の空白を除いて 32 文字未満なら、未設定と同じ fail-closed にする（開発・テストの `AUTH_SECRET` フォールバックにも同じ検査）。解除条件: 運用者が、Worker と Next の両側で 2 組の秘密がどちらも 32 文字以上であることを確認する、または `docs/setup/share-setup.md` 4.4 節の手順で再生成する。そのうえで、運用者が下書き PR を解除してマージし、カードの完了を判断する。このブランチでは、`client` の `npm run verify` と、`collab-worker` のテスト・型チェックが通過した。
  ```

  - 「現在地」の完了・進行中のPhase・次の未完了項目の行は変えない（#118 は完了ではない）。`## 現在地` 以外の節は変えない。
- [ ] 8. 最終確認: `git -C /Users/mash/Desktop/draw-my-map status --short` で、変更したファイルが「変更してよいファイル」の範囲だけであること（コミットはしない）。`git -C /Users/mash/Desktop/draw-my-map diff | grep -n "BEGIN\|password"` のような確認は不要だが、差分に本物の秘密に見える長い文字列が無いこと（フィクスチャは繰り返しの偽の値だけ）を目視する。

---

## このプランの後（タスクの外。実装サブエージェントはここへ進まない）

メインセッションが開発フローを次の順で続ける。**`pr-merge` の手前で必ず止まる。**

1. `refactor-srp`（別々の観点で 2 周）
2. ローカルレビュー（`review-loop`、別々の視点で 2 周）
3. `commit-ja`（責務ごとの日本語 Conventional Commits）
4. PR 作成は **`gh pr create --draft`**。本文の先頭に、目立つ注意として次を書く（要件 15）。
   > **本番の秘密の確認まで マージ禁止**（下書きのまま）。本番の共同編集の秘密（Worker の `TICKET_SECRET`・`SERVICE_SECRET`、Next の `CF_COLLAB_TICKET_SECRET`・`CF_COLLAB_SERVICE_SECRET`）が両側とも 32 文字以上であると運用者が確認する（または再生成する）まで、マージ・デプロイしない。解除の手順は `docs/setup/share-setup.md` 4.4 節の手順 6。
5. `pr-review-loop`（別々の視点で 2 周）を終えたところで **停止する**。`pr-merge`・`review-digest`・`lessons-push` へは進まない。
6. かんばんのカード #118 は **Review のまま**（`task-review` まで。`task-finish` は呼ばない）。
7. `.claude/dev-flow/state.json` に、停止した地点（`pr-merge` の手前、本番の秘密の確認待ち）を記録する。`completed` に `pr-merge` を入れない。`updatedAt` を更新する。
8. **停止条件（他の停止条件と同列）**: 本番の秘密を確認できない・到達できないときは、マージせず、未完了として報告する。運用者の確認の後に、下書きの解除・マージ・カードの完了・`ROADMAP.md` の完了の記録を、運用者の判断で行う。

---

## Spec coverage

| 要件・決めたこと | 対応するタスク | 確認する場所 |
|------------------|----------------|--------------|
| 要件 1（`isUsableSecret` の真偽表） | Task 1 | `secret.test.ts` の表（31/32 のリテラル、空白で水増し、`" padded "` は false） |
| 要件 2（管理 API 4 つが 31 文字で 401、32 文字で通る、ログ `service-secret-too-short`） | Task 1 | `CollabRoom.test.ts` の新しい `describe`（`it.each(adminActions)`、空白で水増し） |
| 要件 3（WS 4401・ticket の `*-too-short`、`verifyCollabTicket`） | Task 1 | `CollabRoom.test.ts`（WS）、`ticket.test.ts`（31 は null、32 は通る） |
| 要件 4（参加者削除・TTL 退避が送られず、退避は storage へ） | Task 1 | `CollabRoom.test.ts` の `it.each([[SHORT, false], [ENOUGH, true]])` 2 組 |
| 要件 5（未設定・空・空白だけの挙動とログは不変） | Task 1 | 既存の「秘密が使えないとき」の `describe` を変更せず通す（手順 7） |
| 要件 6（Next: ticket 31 文字で `null`、`AUTH_SECRET` へ倒れない） | Task 2 | `collabConfig.test.ts`、`routes.test.ts` |
| 要件 7（Next: service 31 文字で `serviceSecret` が `null`、evacuate・drop-participant が 503） | Task 2 | `collabConfig.test.ts`、`routes.test.ts` |
| 要件 8（開発・テストでも同じ検査、`AUTH_SECRET` の名前） | Task 2 | `collabConfig.test.ts`（`test`・`development`、警告の名前） |
| 要件 9（空白で水増しは拒否、32 文字 + 空白は trim しない値） | Task 2 | `collabSecret.test.ts`、`collabConfig.test.ts` |
| 要件 10（名前だけの警告・名前ごとに 1 回・値と長さを出さない・未設定では出さない・応答に「短い」を含まない） | Task 2 | `collabSecret.test.ts`、`collabConfig.test.ts`、`routes.test.ts`（本文に `short` が無い） |
| 要件 10-2（サービス秘密の空白だけを `null` にする挙動の変更） | Task 2 | `collabConfig.test.ts`（`"   "` で `serviceSecret: null`、警告なし） |
| 要件 11（定数 32 を両パッケージのテストで固定） | Task 1・2 | `secret.test.ts`・`collabSecret.test.ts` の `toBe(32)` |
| 要件 12（低レベルの関数・`CF_SHARE_TOKEN_SECRET` の挙動は不変） | Task 1・2 | `dedicatedSecret.test.ts` 等を変更しない（例外: 相互運用ベクタの 1 件） |
| 要件 13（ドキュメントを実装と同じ変更で更新） | Task 3 | README・share-setup・`.env.example`・overview・features |
| 要件 14（ROADMAP は完了でなく状態の行・解除条件つき） | Task 3 手順 7 | `ROADMAP.md` の #118 の行（チェックボックスなし） |
| 要件 15（マージ禁止の関門） | Global Constraints、「このプランの後」 | 下書き PR・本文先頭の警告・`pr-review-loop` で停止・`state.json` の記録・カードは Review |
| 要件 16（境界のテストはリテラル） | Task 1・2 | `"a".repeat(31)`／`"a".repeat(32)` の対。定数からは作らない |
| 決めたこと 5（ログで区別、応答は同じ） | Task 1・2 | `secretFailureKey`、`collab-secret-too-short <NAME>` |
| 決めたこと 6（比較は変えない） | Task 1・2 | `timingSafeEqualStr`・`timingSafeEqual` を変更しない |
| L-027（すべての経路でログに値・長さが出ない） | Task 1・2 | Worker: 管理 API 4・WS・参加者削除・TTL 退避。Next: ticket・service・`AUTH_SECRET` の 3 つの名前 |

**設計書との差（理由つき）**

1. `CollabRoomEmptyUpdate.test.ts:44` の `Authorization: "Bearer service"` も更新する（設計書の数え漏れ。env の 2 個を直すと 401 になるため）。Worker のリテラルは設計書の 9 個ではなく 10 個。
2. `ticketInterop.test.ts` の固定ベクタを、`"i".repeat(32)` で署名し直した値に差し替え、Next の `collabTicket.test.ts` の相互運用テスト 1 件（秘密とベクタの 2 行）も同じ値に揃える。Worker の `verifyCollabTicket` が最小長を課すので、`"interop-secret"` のままでは通らない。設計書は低レベルのテストを変更しないとしていたが、このベクタだけは両側を揃える必要がある。
3. `ticket.test.ts:20` の `"other"`（別の秘密で null になることの確認）も 32 文字へ直す。短いままだと、不一致ではなく短さで null になり、確認が空振りになるため。
4. 運用手順の正本は `docs/setup/share-setup.md` の新しい小節（4.4 節）に 1 つだけ置き、ほかのドキュメントは要点とリンクにする（設計書の「要約を足す」を、正本 1 つに整理した）。
