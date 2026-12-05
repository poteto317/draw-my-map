# 共同編集 Worker の秘密未設定時に認証を閉じる（#98）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `fix/collab-worker-secret-fail-closed`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `SERVICE_SECRET`・`TICKET_SECRET` が未設定・空・空白だけのとき、collab-worker の管理 API・WebSocket 認証・Next への送信を fail-closed にする（カード #98）。

**Architecture:** `collab-worker/src/secret.ts` に `isUsableSecret` を新設し、`requireServiceAuth`（CollabRoom.ts）・`verifyCollabTicket`（ticket.ts）・`notifyParticipantDrop`／`evacuateAndDestroy`（CollabRoom.ts）の入口で使う。`CollabEnv` の 2 つの秘密は省略可能プロパティにする。

**Tech Stack:** TypeScript、Cloudflare Workers（Durable Object）、Jest（`collab-worker` の `npm test`）

**設計:** `docs/superpowers/specs/2026-12-05-collab-worker-secret-fail-closed-design.md`

## Global Constraints

- 設計書が正本。食い違ったら設計書に従う。
- **TDD**: 各 Task でテストを先に書き、`collab-worker` で対象テストを実行して RED（失敗）を確かめてから実装する。RED を確かめられない回帰テスト（設計書「テスト」節で回帰用と明記したもの）は、その旨を報告に書く。
- 各 Task の終わりに `collab-worker` で `npm test` と `npm run typecheck` が通ること。
- 対象テストの実行は全 Task で `npm test -- tests/<file>.test.ts` を使う（`npm test` は `--experimental-vm-modules` の ESM で動く。`npx jest` は ESM の挙動と一致しないので使わない）。
- ESM ではグローバルの `jest` が無い。`jest.fn`・`jest.spyOn` を使うテストファイルは `import { jest } from "@jest/globals";` を先頭に置く（`CollabRoom.test.ts`・`index.test.ts` と同じ）。
- ログは固定文言だけ。秘密の値・チケット平文をログと応答に出さない。
- 秘密の最小長は課さない（対象外。カード #118）。
- `issueCollabTicket` と `postParticipantDrop` のシグネチャは変えない。
- 既存テストの `SERVICE_SECRET = "service"` などの短い秘密は、そのまま通ること。
- **コミットしない。**

## 気をつける知見 ID

- L-462: 外部認証の未設定時のフォールバックが本番の設定漏れで認証バイパスになる → 未設定・空・空白を fail-closed。片方だけ空のケースも固定する。
- L-001: 失敗を成功扱いにしない → 退避を止めたときのログは `service-secret-missing` と `evacuate-stored`（失敗時 `evacuate-store-failed`）を両方出す。
- L-017／L-031: 秘密をログ・応答に出さない。

## ファイル構成

- 新規 `collab-worker/src/secret.ts` — `isUsableSecret(secret: unknown): secret is string`
- 新規 `collab-worker/tests/secret.test.ts`
- 変更 `collab-worker/src/ticket.ts` — `verifyCollabTicket` の入口で判定
- 変更 `collab-worker/tests/ticket.test.ts`
- 変更 `collab-worker/src/CollabRoom.ts` — `CollabEnv`、`requireServiceAuth`、WS 認証のログ、`notifyParticipantDrop`、`evacuateAndDestroy`
- 変更 `collab-worker/tests/CollabRoom.test.ts`
- 変更 `collab-worker/README.md`、`ROADMAP.md`

---

### Task 1: `isUsableSecret` を作る

**Files:** 新規 `collab-worker/src/secret.ts`、新規 `collab-worker/tests/secret.test.ts`

- [x] **Step 1: テストを書く**

```ts
import { isUsableSecret } from "../src/secret";

describe("isUsableSecret", () => {
  it.each([
    [undefined, false],
    [null, false],
    [123, false],
    ["", false],
    ["   ", false],
    ["\t\n", false],
    ["service", true],
    [" padded ", true],
  ])("%p は %p", (value, expected) => {
    expect(isUsableSecret(value)).toBe(expected);
  });
});
```

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/secret.test.ts`。モジュールが無いため失敗する。

- [x] **Step 3: 実装する**

```ts
/** 秘密として使える値か（未設定・空・空白だけは使えない。fail-closed 判定用） */
export function isUsableSecret(secret: unknown): secret is string {
  return typeof secret === "string" && secret.trim().length > 0;
}
```

- [x] **Step 4: GREEN と全体を確かめる** — `npm test` と `npm run typecheck`。

**Interfaces（後続 Task が使う）:** `import { isUsableSecret } from "./secret.js";`（src 内は既存どおり `.js` 拡張子付きで import する。既存の `CollabRoom.ts` の import 形式に合わせる）

---

### Task 2: `verifyCollabTicket` を fail-closed にする

**Files:** 変更 `collab-worker/src/ticket.ts`、`collab-worker/tests/ticket.test.ts`

- [x] **Step 1: テストを追加する**（`ticket.test.ts` の末尾に新しい `describe`）

```ts
describe("秘密が使えないときのチケット検証", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");

  it.each([undefined, "", "   "])("秘密 %p では null を返す", async (secret) => {
    const ticket = await issueCollabTicket({ sessionId: "s1", userId: "u1" }, "real-secret", now);
    expect(await verifyCollabTicket(ticket, secret, now)).toBeNull();
  });

  it("空白だけの秘密で署名したチケットも受け付けない", async () => {
    const ticket = await issueCollabTicket({ sessionId: "s1", userId: "u1" }, "   ", now);
    expect(await verifyCollabTicket(ticket, "   ", now)).toBeNull();
  });

  it("秘密が使えないときは署名を計算しない", async () => {
    const importKey = jest.spyOn(crypto.subtle, "importKey");
    try {
      expect(await verifyCollabTicket("a.b", undefined, now)).toBeNull();
      expect(importKey).not.toHaveBeenCalled();
    } finally {
      importKey.mockRestore();
    }
  });
});
```

`ticket.test.ts` の先頭に `import { jest } from "@jest/globals";` を追加する（既存のファイルは import していないため、追加しないと `npm test` で `jest is not defined` になる）。

- [x] **Step 2: RED を確かめる** — 2 段で確かめる（`collab-worker/tsconfig.json` は `isolatedModules: true` のため、ts-jest は型を検査せず、`npm test` は型エラーで落ちない）。
  1. `npm run typecheck` で、`undefined` を渡す箇所が型エラーになることを確かめる。
  2. `npm test -- tests/ticket.test.ts` で実行時の失敗を確かめる（`undefined`・`""` は `importKey` の reject、空白どうしのケースは非 null、`importKey` が呼ばれる）。なお 1 つ目の `it.each` の `"   "`（`real-secret` で発行したチケット）は署名の不一致で修正前から `null` になり、RED にならない回帰テストである。

- [x] **Step 3: 実装する** — `verifyCollabTicket` の引数を `secret: string | undefined` にし、関数の先頭（`ticket` の検査の前）に次を入れる。

```ts
if (!isUsableSecret(secret)) return null;
```

- [x] **Step 4: GREEN と全体を確かめる** — `npm test` と `npm run typecheck`。

**Interfaces:** `verifyCollabTicket(ticket: string, secret: string | undefined, nowMs?: number): Promise<CollabTicketClaims | null>`

---

### Task 3: `CollabRoom` の管理 API・WS 認証・送信を fail-closed にする

**Files:** 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 1 の `isUsableSecret`、Task 2 の `verifyCollabTicket(ticket, secret: string | undefined)`。

- [x] **Step 1: テストを追加する**（既存の `createRoom(options)` を使う。`createRoom` は `options` で秘密を上書きでき、もう片方は既定値のまま残る。`{ SERVICE_SECRET: undefined }` のように明示的に `undefined` を渡すと既定値が消えることを確かめてから使う）

**注意: `SERVICE_SECRET` を未設定にするケースでは `admin()` ヘルパーを使わない。** `admin()` はヘッダーを定数の `Bearer service` に固定しており、未設定のルームでは 401 になって手順が崩れる。さらに修正後は `admin()` の呼び出しでも `service-secret-missing` が出るため、退避・参加者削除のログの確認が偽陽性になる。

1. 管理 API（`TICKET_SECRET` は既定値のまま）: `createRoom` が返す `request(path, { method, headers: { Authorization: ... } })` で送る。組み合わせごとに `createRoom` を作り直す（修正前に `destroy` が通ると同じルームの以降のケースが 404・410 になり、RED の出方を読み違えるため）。
   - `SERVICE_SECRET` が `undefined`・`""`・`"   "` の 3 通り × ヘッダー `Bearer undefined`・`Bearer `・`Bearer` の 3 通り × `seed`(POST)・`export`(GET)・`connections`(GET)・`destroy`(POST) の 4 通りで、すべて 401。
   - 各ケースで `console.log` が `"service-secret-missing"` で呼ばれる。
2. WS 認証（`SERVICE_SECRET` は既定値のまま）:
   - `TICKET_SECRET` が `undefined`・`""`・`"   "` のとき、`issueCollabTicket(..., "other-secret")` で発行したチケットを最初のメッセージで送ると、ソケットが `4401` で閉じる。
   - `console.log` が `"ws-auth-failed reason=ticket-secret-missing"` で呼ばれ、`"ws-auth-failed reason=invalid-ticket"` では呼ばれない。
   - `TestSocket.authenticate()` は定数の `TICKET_SECRET` で署名するため使わない。既存テストの `rejectedTickets` のループ（`socket.close.mockImplementationOnce(() => resolve())` で close を待ち、`socket.message(`ticket:${ticket}`)` を送る）に倣う。
3. 参加者削除（`PARTICIPANT_DROP_URL` 設定・`SERVICE_SECRET: undefined`）: 既存の participant-drop のテスト（398〜419 行付近）の手順を写した**新しいテスト**を追加する（既存テストは編集しない）。新しいテストでは `admin("connections")` の件数確認を使わず、`open`・`authenticate`・`close` と `room.alarm()` だけで脱落させる。`room.alarm()` の直前に `console.log` の記録を `mockClear()` で消す。脱落させたとき、`fetch` が呼ばれず、`console.log` が `"service-secret-missing"` で呼ばれる。
4. TTL 退避（`ARTIFACT_EVACUATE_URL` 設定・`SERVICE_SECRET: undefined`）: `admin("seed")` を使わず、既存の「接続履歴のないルームは最初の alarm から TTL を計り…」テスト（480 行付近）の手順に倣う（`room.alarm()` を `jest.setSystemTime` で TTL を進める前後に 1 回ずつ呼ぶ。空の Y 文書でも update は 0 バイトより大きい）。最後の `room.alarm()` の直前に `console.log` の記録を `mockClear()` で消す。そのとき、`fetch` が呼ばれず、`storage.put` が `"evacuatedUpdate"` で呼ばれ、`console.log` が `"service-secret-missing"` と `"evacuate-stored"` で呼ばれる。`storage.put` が reject するときは `"evacuate-store-failed"`。
5. 秘密が設定されているときの既存テストはそのまま通る（変更しない）。

- [x] **Step 2: RED を確かめる** — `npm test -- tests/CollabRoom.test.ts`。少なくとも「`SERVICE_SECRET: undefined` + `Bearer undefined` が 401 にならない」「`TICKET_SECRET: "   "` で `ticket-secret-missing` が出ない」「退避・参加者削除で `fetch` が呼ばれる」が失敗することを確かめる。空文字・空白の `SERVICE_SECRET` のケースは Headers の正規化により現状でも 401 になる回帰テストである（設計書のとおり）。WS 認証のケースは、Task 2 の適用後なので `TICKET_SECRET` が `undefined`・`""`・`"   "` のいずれでも `invalid-ticket` のログを出して 4401 で閉じる。`ticket-secret-missing` の確認と、`invalid-ticket` が呼ばれないことの確認で失敗する。

- [x] **Step 3: 実装する**

1. `CollabEnv` を `TICKET_SECRET?: string;`・`SERVICE_SECRET?: string;` にする。
2. `requireServiceAuth(request: Request, secret: string | undefined): boolean` の先頭に次を入れる。

```ts
if (!isUsableSecret(secret)) {
  logSafe("service-secret-missing");
  return false;
}
```

3. WS 認証（`verifyCollabTicket` を呼ぶ箇所）の直前に次を入れる。

```ts
if (!isUsableSecret(this.env.TICKET_SECRET)) {
  logSafe("ws-auth-failed reason=ticket-secret-missing");
  session.socket.close(4401, "unauthorized");
  return;
}
```

4. `notifyParticipantDrop`: `target.ok` の確認の後、`postParticipantDrop` の前に次を入れる。`serviceSecret` には絞り込んだ値を渡す。

```ts
const serviceSecret = this.env.SERVICE_SECRET;
if (!isUsableSecret(serviceSecret)) {
  logSafe("service-secret-missing");
  return;
}
```

5. `evacuateAndDestroy`: 送信の条件を `update.byteLength > 0 && this.env.ARTIFACT_EVACUATE_URL && isUsableSecret(this.env.SERVICE_SECRET)` にする。URL があり秘密が使えないときは `logSafe("service-secret-missing")` を出してから、既存の storage 保存の分岐（`else if (update.byteLength > 0)`）へ進む。分岐の順序は、既存の「URL が無いとき」の挙動とログを変えないように組む。（注: 実装後の SRP リファクタリングで、この判定とログは private メソッド `resolveEvacuateTarget()` に切り出した。挙動は同じ）

- [x] **Step 4: GREEN と全体を確かめる** — `npm test` と `npm run typecheck`。

---

### Task 4: README と ROADMAP を更新する

**Files:** 変更 `collab-worker/README.md`、`ROADMAP.md`

- [x] **Step 1: README** — 「秘密」の節の表の下に次を追記する。

```markdown
秘密は十分に長いランダムな値にする（例: `openssl rand -base64 32`）。`TICKET_SECRET` または `SERVICE_SECRET` が未設定・空・空白だけのとき、Worker は fail-closed で動く。

- 管理 API（`/rooms/...`）は 401 を返し、ログに `service-secret-missing` を出す。
- WebSocket 認証は `4401` で閉じ、ログに `ws-auth-failed reason=ticket-secret-missing` を出す。
- TTL 退避と参加者削除は Next へ送らず、ログに `service-secret-missing` を出す（退避は DO の storage に残すが、取り出す API は無い）。
```

`TICKET_SECRET` の行の「（または `AUTH_SECRET`）」は今回は変えない（カード #105 の範囲）。

- [x] **Step 2: ROADMAP** — `ROADMAP.md` の「最終更新」を `2026-12-05` にし、「現在地」の末尾近く（#91 の行の後）に次の 1 行を足す。チェックボックスの項目は、該当する未完了項目が無ければ追加しない。

```markdown
- #98（共同編集 Worker の秘密未設定時の fail-closed）が完了（ロードマップ外・かんばん #98）。`SERVICE_SECRET`・`TICKET_SECRET` が未設定・空・空白だけのとき、管理 API は 401、WebSocket 認証は 4401、TTL 退避と参加者削除は送信しない（固定文言のログで設定漏れを検知）。秘密の最小長はカード #118。collab-worker の Jest で確認済み。
```

- [x] **Step 3: 検証** — `collab-worker` で `npm test` と `npm run typecheck`、`client` で `npm run verify`（client は変更しないが、AGENTS.md の完了条件として実行する）。
