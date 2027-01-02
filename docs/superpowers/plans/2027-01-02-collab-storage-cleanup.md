# 共同編集の古い成果物と終了済みルーム文書の削除 実装プラン

**Goal:** 終了確認済みのルーム文書（DO）と、新しい成果物に置き換えられて 7 日を過ぎた成果物（R2）を、保護すべきものを消さずに自動で削除する（かんばん #230）。

**設計書:** [2027-01-02-collab-storage-cleanup-design.md](../specs/2027-01-02-collab-storage-cleanup-design.md)

## Global Constraints

- 削除の条件・応答・順序は設計書に従う。
- Worker は両保存方式に共通の API だけを使う（`state.storage.sql`・`deleteAll()` は使わない）。
- 削除の失敗で、開始・終了・退避・共有解除の結果を変えない（L-575）。成否は必ず確かめ、失敗を削除済みとして記録しない（L-001、L-002）。
- 削除の順序は、DO の文書 → `room_purged = 1` → R2 → D1 の成果物の参照と観測時刻（L-003、L-956）。
- メモリ実装は本物の条件に合わせ、対象の選択は実 `node:sqlite` でも確かめる（L-171）。
- ログに ID・キー・秘密を出さない。
- TDD。タスクごとに実装とレビューを別のサブエージェントで行う。コミットはしない。

## Task 1: Worker の `purge`

**Files:** 変更 `collab-worker/src/index.ts`、`collab-worker/src/CollabRoom.ts`、`collab-worker/tests/collabRoomFixture.ts`、`collab-worker/tests/index.test.ts`。新規 `collab-worker/tests/CollabRoom.purge.test.ts`

**Interfaces（後続が使う）:** `POST /rooms/:sessionId/purge`（本文なし）→ 204 / 409 / 503

- [x] **RED**: fixture の storage に `delete(keys: string[])`（129 件以上は例外。本物の上限に合わせる）と、`prefix` を省ける `list` を足し、次を書く。
  - seed → `destroy-if-unchanged` → `purge` が 204。storage のキーは `ended` だけで、値は変わらない。
  - 129 件以上のキーがあっても全部消える。2 回目の `purge` も 204。
  - 未終了のルームと、`destroy` で終えたルーム（空の `ended`）は 409 で、storage は変わらない。
  - `ARTIFACT_EVACUATE_URL` なしで TTL 終了したルーム（`alarm` を実行）も 409 で、文書と `evacuatedUpdate` が残る。
  - `delete` が 1 回失敗すると 503 で `ended` が残り、`room-purge-failed` を出す。再実行で 204。
  - 文書の書き込みの完了を待ってから消す（遅れた `put` の後に文書のキーが残らない）。
  - 同じ storage で作り直したルームへの seed と接続は 410、保存済みと同じ本文の `destroy-if-unchanged` は 204。
  - `index.test.ts`: 認証なしは 401、`GET` は 404。
- [x] **GREEN**: `index.ts` の POST の管理操作に `purge` を足す。`CollabRoom.fetch` の `destroy-if-unchanged` の隣で処理する。

  ```ts
  /** R2 への保存と一致を確かめて終えたルームだけ、終了の記録を残して文書を消す */
  private async purgeDocument(): Promise<Response> {
    const { storage } = this.state;
    const ended = await storage.get<Uint8Array>("ended");
    if (ended?.length !== ENDED_DIGEST_BYTES) return new Response(null, { status: 409 });
    try {
      await this.persistence.flush();
      const keys = [...(await storage.list()).keys()].filter((key) => key !== "ended");
      for (let i = 0; i < keys.length; i += 128) await storage.delete(keys.slice(i, i + 128));
    } catch {
      logSafe("room-purge-failed");
      return new Response(null, { status: 503 });
    }
    return new Response(null, { status: 204 });
  }
  ```

- [x] 検証: `collab-worker/` で `npm run typecheck`、`npm test`

## Task 2: Next の store と room client

**Files:** 変更 `client/src/server/collab/collabStore.ts`、`collabRoomClient.ts`、`httpCollabRoomClient.ts`、`testing/memoryCollabStore.ts`、`testing/memoryCollabRoomClient.ts`、`client/src/domain/collab/collabLimits.ts`、`client/src/server/collab/collabTypes.ts`、`docs/setup/share-setup.md`（4.3 節の SQL だけ）、既存テスト（`collabStore.test.ts`・`collabQuota.test.ts`・`collabLimits.test.ts`・`handleCollabApi.test.ts` の手書きの room・`createCollabRoomClientFromConfig.test.ts`・`memoryCollabRoomClient.test.ts`・`httpCollabRoomClient.test.ts`・`shareSetup.test.ts`）。新規 `client/src/server/collab/__tests__/collabCleanupStore.test.ts`

**Interfaces（後続が使う）:**

```ts
// CollabRoomClient
purge(sessionId: string): Promise<{ ok: true } | { ok: false; reason: "purge-failed" }>;
// CollabStore
markRoomPurged(id: string): Promise<void>;
/** 終了確認済みで、ルーム文書が残っている行の ID。無作為な順 */
listUnpurgedRooms(ownerUserId: string, limit: number): Promise<string[]>;
/** 終了確認済みと初めて観測した時刻を記録し、猶予を過ぎた置き換え済みの成果物を無作為に選ぶ */
listSupersededArtifacts(ownerUserId: string, supersededBefore: string, limit: number): Promise<{ id: string; key: string }[]>;
clearArtifact(id: string, key: string): Promise<void>;
/** 初めて確認したときだけ ended_at を確認時刻にする */
confirmDisconnect(id: string, key: string, confirmedAt: string): Promise<boolean>;
// CollabSessionRow（列が無い環境では undefined）
roomPurged?: boolean;
// COLLAB_LIMITS
supersededArtifactRetentionMs: 7 * 24 * 60 * 60 * 1000
```

- [x] **RED**:
  - `collabCleanupStore.test.ts`: メモリ実装と実 `node:sqlite` の両方で、設計書「テスト」の D1 の項目をすべて確かめる。SQLite の表は手順書の SQL から作る。`limit` を超えて返さないこと、`limit` を超える候補があるとき繰り返し呼ぶと全候補がいずれ選ばれること（両方の一覧）、`clearArtifact` はキーが一致する行だけを変えること、`markRoomPurged` は終了確認済みの行だけを変えることも確かめる。
  - 手順書の移行用 `ALTER TABLE` を、列の無い表に実行できること（`shareSetup.test.ts`）。
  - 旧版の終了時刻が古くても、後処理が新しい成果物を初めて終了確認済みと観測してから 7 日は、前の成果物を選ばない。参照を消した行に別の成果物を保存しても前回の観測時刻を使わない。
  - `httpCollabRoomClient.test.ts`: `purge` は 204 だけを成功とし、200・404・409・503・例外は `purge-failed`。未実装の client も `purge-failed`（`createCollabRoomClientFromConfig.test.ts` の表に足す）。
  - `memoryCollabRoomClient.test.ts`: 一致を確かめて終えたルームだけ `purge` に成功する。未終了と TTL 終了は `purge-failed`。削除後の `destroyIfUnchanged` は、同じ本文なら成功、違えば失敗する。
- [x] **GREEN**:
  - 手順書 4.3 節の `CREATE TABLE collab_sessions` に `room_purged INTEGER NOT NULL DEFAULT 0` と `artifact_confirmed_observed_at TEXT` を足す。既存環境向けに両方の `ALTER TABLE` を示す。
  - 終了確認済みの条件は SQL の定数にまとめ、`findLatestEndedWithArtifact` とそろえる。候補取得の前に、その所有者の終了確認済み・観測時刻が `NULL` の行へ、初めて検出した DB 時刻を記録する。置き換え先は同じ所有者・同じマップに `ended_at` がより大きい終了確認済みの成果物があり、その `ended_at` と観測時刻がともに `supersededBefore` より小さいか（`EXISTS`）で判定する。`clearArtifact` はキーの一致を確かめて参照と観測時刻を同時に消す。
  - `getSession` は `SELECT *` にし、`room_purged` があれば `roomPurged` に写す。列が無い表でも今までどおり読めることをテストで確かめる。
  - メモリの room client は、`destroyIfUnchanged` で終えたルームだけ `purge` に成功し、文書を消す。終えたときの内容は照合用に別に残す。
- [x] 検証: `client/` で `npx jest src/server/collab src/server/share src/domain/collab`、`npm run typecheck`

## Task 3: 削除の実行

**Files:** 新規 `client/src/server/collab/collabCleanup.ts`、`__tests__/collabCleanup.test.ts`。変更 `collabClosure.ts`、`collabService.ts`、`handleCollabApi.ts`、`createCollabApiDeps.ts` と、それぞれのテスト

**Interfaces:**

```ts
// collabCleanup.ts
type CollabCleanupDeps = { store: CollabStore; room: CollabRoomClient };
/** 失敗は例外にする。呼び出し側が、終了の結果に影響させない */
purgeEndedRoom(deps: CollabCleanupDeps, id: string): Promise<void>;
/** 例外を投げない */
cleanUpOwner(deps: CollabCleanupDeps, ownerUserId: string, nowMs: number): Promise<void>;
// CollabService
cleanUp(session: ShareSession): Promise<void>;
// CollabApiDeps
runAfter?: (task: () => Promise<void>) => void;
```

- [x] **RED**:
  - `collabClosure.test.ts`: 終了確認の後にだけ `purge` を呼び、成功すれば印が付く。`purge` の失敗・例外、`markRoomPurged` の例外でも終了は成功する。`destroyIfUnchanged`・`confirmDisconnect` が失敗したら `purge` を呼ばない。
  - `collabCleanup.test.ts`: 未削除のルームの再試行、R2 → D1 の順、R2 の削除に失敗した行のキーが残ること、1 件の失敗でほかが進むこと、一覧の失敗でも例外を投げず `collab-cleanup-failed` を出すこと、最新・7 日以内・`disconnect_pending = 1` の成果物が残ること、1 回で処理するのがルーム 5 件・成果物 10 件までであること。再試行に成功した行の成果物は、条件を満たせば同じ回に消えてよい。
  - `collabService.test.ts`: `roomPurged` の行への `ingestEvacuate` は、成果物のキーが `NULL` でも保存・終了処理をせず成功する。`roomPurged` が無い行は今までどおり。
  - `handleCollabApi.test.ts`: 開始（`quota-exceeded` を含む）・終了・更新付き終了で `runAfter` に 1 回渡す。未ログイン・レート制限・不正な本文では渡さない。渡した処理は応答を作る前に実行されず、実行すると、その所有者の置き換えられた成果物が消え、別の所有者の分は残る。
  - `createCollabApiDeps.test.ts`: `runAfter` が `next/server` の `after` を使う。
- [x] **GREEN**: 上のとおり実装する。1 回の件数は、ルーム 5 件・成果物 10 件。ルームの再試行を終えてから成果物を選ぶ。件ごとの処理は `Promise.allSettled` で並行に行う。
- [x] 検証: `client/` で `npx jest src/server/collab src/server/share src/app/api`、`npm run typecheck`、`npm run test:layers`

## Task 4: 文書と全体の検証

**Files:** `docs/setup/share-setup.md`、`collab-worker/README.md`、`docs/architecture/collaboration.md`、`docs/specifications/features.md`、`ROADMAP.md`、`docs/roadmap-history.md`（直近の内容を移す必要があれば）

- [x] 手順書 4.4 節: 「保存量」と「保持成果物数」の説明を、自動削除の条件・残るもの・7 日の猶予に合わせて直す。最新の成果物だけで保持上限に達すると自動では解消しないことも書く。かんばん #230 へ分離した旨の記述と、「保持成果物上限はセッション終了や時間経過では解消しない」を直す。4.3 節の部分復旧の「R2 の原本は保持します」も、置き換えから 7 日を過ぎると消えることに合わせる。監査の SQL と、管理 API `purge` による手動削除の手順を足す。秘密をコマンド履歴に残さない形にする。409 の行は消さずに残すことも書く。
- [x] README: 管理 API の一覧に `purge` を足し、「保存方式」に削除の仕方と `deleteAll()` を使わない理由を書く。配備は Worker → Next の順（逆でも終了はでき、削除は後で再試行される）。D1 の列の追加を先に行う。
- [x] `collaboration.md`（Worker 管理 API の列挙に `purge` を足す）と `features.md`（共有解除の「成果物を R2 に残し」を含む）: 終了後の文書と古い成果物の扱いを、重複を避けて手順書へのリンクとともに書く。
- [x] `ROADMAP.md`: 該当する Phase に完了項目を足し、「現在地」と「最終更新」を直す。
- [ ] `client/` で `npm run verify`、`collab-worker/` で `npm run typecheck`・`npm test`（Node は `.nvmrc` の版）
