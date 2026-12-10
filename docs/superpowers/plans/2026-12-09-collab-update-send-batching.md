# 共同編集のローカル update の送信を束ねる 実装プラン

> **For agentic workers:** このリポジトリでは AGENTS.md に従い、`superpowers:subagent-driven-development` でタスクごとにサブエージェントを起動して進める。チェックボックス（`- [ ]`）で進み具合を記録する。

**Goal:** 共同編集中のローカルの Y.Doc の update を WebSocket へ送る直前で束ね、送信を `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS`（56ms）間隔以上（どの 1 秒の半開区間でも 20 通以下）にする（かんばん #109）。送信待ちが `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` を超える大きな update が続くときと、終了・退出・破棄で flush するときは間隔を保たない（設計書 要件 2）。

**Architecture:** 送信待ちの管理を純粋な部品 `createCollabUpdateSendBatcher`（services/collab）に切り出し、`collabDocumentSession` の `onDocUpdate` のローカル由来の送信だけをそれに通す。手元の `Y.Doc` への書き込み・Undo/Redo・投影・awareness・sync の応答は今までどおり即時。終了・退出の API の前と `destroy` で送信待ちを送り切る。

**Tech Stack:** TypeScript、Yjs（`Y.mergeUpdates`）、Jest（jsdom）、React hooks。

**設計書:** `docs/superpowers/specs/2026-12-09-collab-update-send-batching-design.md`（要件 1〜9。値と契約の正本）

## Global Constraints

Task 6 では、以下のうち終了前の flush と Worker を変更しない条件を、Task 6 の保存手順で置き換える。

- 手元の `Y.Doc` への書き込み（`pushLocalDocument`）、Undo/Redo、投影（`notifyProjection`）、awareness の送信、`handleMessage` の sync の応答は即時のまま。束ねるのは `onDocUpdate` のローカル由来（`origin !== COLLAB_REMOTE_WS_ORIGIN`）の `options.send` だけ。
- 定数は `client/src/domain/collab/collabRoomPolicy.ts` の `COLLAB_DOC_UPDATE_LIMIT` の隣に置く: `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS = 56`、`COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES = 256 * 1024`。ほかのファイルに値を写さない（L-355）。
- 部品の契約（設計書 要件 2・6）:
  - `enqueue(update)`: 送信待ちが空で、前回の送信から間隔以上たっている（初期値 `-Infinity`、時計の巻き戻り `now < last` も経過済み）ならすぐ送る。そうでなければ積み、タイマーが無ければ「前回の送信 + 間隔」までの残り時間で 1 本掛ける。
  - 積むと送信待ちの合計バイト数が `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` を超えるとき: 送信待ちをすぐにまとめて送り（`flush` と同じ）、新しい update はまとめずにすぐ送る。1 通だけで上限を超える update もまとめずにすぐ送る（送信待ちがあれば先に送る）。どちらも「前回の送信」を更新する。
  - タイマーの満了: まだ間隔がたっていなければ残り時間で掛け直す。たっていれば `flush`。
  - `flush()`: 積みがあれば `Y.mergeUpdates` で 1 通にまとめて送り（1 件ならそのまま）、タイマーを消して ID を `null` に戻し、「前回の送信」を更新する。積みが空なら何もしない（時刻も更新しない）。
  - `dispose()`: タイマーを消して ID を `null` に戻し、積みを捨てる。以後の `enqueue`・`flush` は何もしない。
  - 既定の scheduler（`performance.now`・`setTimeout`・`clearTimeout`）は呼び出し時に参照する（モジュール読み込み時に束縛しない。L-060）。
- session: `CreateCollabDocumentSessionOptions` に任意の `scheduler` を足す。`flushPendingUpdates()` を公開する。`destroy` は最初（`destroyed = true` の前）に `flush()` → `dispose()`。
- hook: `onEndCollab`・`onLeaveCollab` は API（`endSession`・`leaveSession`）を呼ぶ前に `runtimeRef.current?.document.flushPendingUpdates()` を呼ぶ。
- collab-worker は変えない。
- テストの数値は定数から導く（L-295・L-355）。この文書のテストの手順に書いた `56`・`16ms`・`1000`・`20 通`・`30 通` は今の値での例で、テストでは次のように書く: 時計を進める量は `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS`、窓は `COLLAB_DOC_UPDATE_LIMIT.windowMs`、窓の中の件数の数え方は `maxSendsInWindow`（半開区間 [t, t+windowMs) の最大件数）を使い、窓の中の上限は `Math.ceil(windowMs / COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS)`、間隔より短い操作の周期は `Math.floor(COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS / 3)`、空振りを防ぐ下限は上限の 1.5 倍程度を式で。導出の式と意図をコメントに書く。20 通以下の検査に使う update は `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` 未満のものに限る。
- TDD: 実装より先にテストを書き、RED を確かめる。
- 各タスクの後に `client/` で該当テストを流し、最後のタスクで `npm run verify`。
- コミットはしない（dev-flow の commit-ja で分ける）。
- 文書・コメントは日本語。既存のコメントの書き方（理由を短く）に合わせる。

## 知見の確認結果

L-108（破棄後のタイマー・ID）、L-060（既定値の配線漏れ）、L-295・L-355（上限の数え方・数値の写し）、L-883・L-1332・L-861（未送信の編集を捨てる経路）、L-399（上限の無い遅延）、L-625・L-628（先行する編集を捨てない）。

---

### Task 1: 定数と上限の関係のテスト

**Files:**
- Modify: `client/src/domain/collab/collabRoomPolicy.ts`
- Test: `client/src/domain/collab/__tests__/collabRoomPolicy.localSend.test.ts`（新規）

- [ ] **Step 1: 失敗するテストを書く**

```ts
import {
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
  COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";

describe("ローカル update の送信の間隔と大きさ", () => {
  it("同じユーザーの 2 タブで通常送信に加えて step2 と終了時の flush の枠が残る", () => {
    // 窓の先頭でも送れるので、割り切れないときは切り上げる。
    const updatesPerTab = Math.ceil(
      COLLAB_DOC_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
    );
    const extraMessagesPerTab = 2; // step2 と終了時の flush が各 1 通。
    expect(2 * (updatesPerTab + extraMessagesPerTab)).toBeLessThanOrEqual(
      COLLAB_DOC_UPDATE_LIMIT.limit,
    );
  });

  it("まとめる大きさの上限は正の整数", () => {
    expect(Number.isInteger(COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES)).toBe(true);
    expect(COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: RED を確かめる** — `cd client && npx jest src/domain/collab/__tests__/collabRoomPolicy.localSend.test.ts`（import が無く失敗）。
- [ ] **Step 3: 実装** — `collabRoomPolicy.ts` の `COLLAB_DOC_UPDATE_LIMIT` の直後に足す。

```ts
/**
 * ローカルの doc update を WebSocket へ送る最小の間隔。
 * Worker は COLLAB_DOC_UPDATE_LIMIT をユーザー単位で（step2 の応答も含めて）数えるので、
 * 同じユーザーの 2 タブに通常送信を 18 通ずつ割り当て、step2 と終了時の flush に
 * 各タブ 2 通分を残す。56ms は 1 秒の窓に通常送信を 18 通までに収める最小の整数間隔。
 */
export const COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS = 56;

/**
 * 送信待ちをまとめる大きさの上限（byte）。Worker のメッセージサイズ制限に
 * 余裕を持たせる。Worker は入れ子の値の数も別途検査する。
 */
export const COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES = 256 * 1024;
```

- [ ] **Step 4: GREEN を確かめる** — 同じコマンドで成功。`npx jest src/domain/collab/__tests__/collabRoomPolicy` も成功（既存の同期テストを壊していない）。

**Interfaces（後のタスクが使う）:** `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS: 56`、`COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES: 262144`（`@/domain/collab/collabRoomPolicy` から import）。

---

### Task 2: 送信を束ねる部品

**Files:**
- Create: `client/src/services/collab/collabUpdateSendBatcher.ts`
- Create: `client/src/services/collab/testing/fakeCollabSendScheduler.ts`（テスト用の偽の scheduler。Task 3 のテストでも使う。`__tests__` の下に置くと Jest の testMatch に拾われ「テストが無い」で失敗するため、リポジトリの慣行（`src/server/collab/testing/` など）に合わせて `testing/` に置く）
- Create: `client/src/services/collab/testing/sendWindowCount.ts`（窓の数え方の共通ヘルパー `maxSendsInWindow`。半開区間 [t, t+windowMs) の最大件数を返す。実装後に追記）
- Test: `client/src/services/collab/__tests__/collabUpdateSendBatcher.test.ts`（新規）
- Test: `client/src/services/collab/__tests__/sendWindowCount.test.ts`（新規。`maxSendsInWindow` の単体テスト。実装後に追記）

- [ ] **Step 1: 失敗するテストを書く。** 偽の scheduler を `testing/fakeCollabSendScheduler.ts` の `createFakeCollabSendScheduler()` として書き、テストから import する（Jest の fake timers は使わない）。

```ts
type FakeTimer = { at: number; fn: () => void; id: number };
export function createFakeCollabSendScheduler() {
  let now = 0;
  let nextId = 1;
  const timers: FakeTimer[] = [];
  return {
    scheduler: {
      now: () => now,
      setTimeout: (fn: () => void, ms: number) => {
        const timer = { at: now + ms, fn, id: nextId++ };
        timers.push(timer);
        return timer.id;
      },
      clearTimeout: (handle: unknown) => {
        const index = timers.findIndex((t) => t.id === handle);
        if (index >= 0) timers.splice(index, 1);
      },
    },
    /** 時計を ms 進め、期限の来たタイマーを順に実行する */
    advance(ms: number) {
      const target = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const due = timers[0];
        if (!due || due.at > target) break;
        timers.shift();
        now = due.at;
        due.fn();
      }
      now = target;
    },
    setNow(value: number) { now = value; },
    pendingTimers: () => timers.length,
    /** いちばん早いタイマーを外し、時計を進めずに実行する（満了が早い場合の再現） */
    fireNextTimerEarly() {
      timers.sort((a, b) => a.at - b.at);
      const due = timers.shift();
      due?.fn();
    },
  };
}
```

テストケース（`mergeUpdates` は本物の `Y.mergeUpdates` を渡し、update は本物の `Y.Doc` の `update` イベントから取る）:
1. 最初の 1 通はすぐ送る（`send` 1 回、タイマー 0 本）。
2. 間隔内の 2 通目・3 通目は積まれ、タイマーは 1 本だけ。56ms 進めると 1 通にまとめて送られ、それを別の `Y.Doc` に適用すると送信元と同じ内容になる。
3. 60Hz（16ms ごと）に 120 回 enqueue し、最後に `advance(56)` で送り切る。送信の時刻は `send` の中で `scheduler.now()` を記録して取る。各 `i` について `times[i] <= times[j] < times[i] + 1000` を満たす `j` の数の最大が 20 以下であること。空振りを防ぐため、送信が 30 通以上あることも確かめる。
4. 満了時に時計が間隔に届いていないときは送らず、タイマーを掛け直す: 2 通目を積んだあと `fireNextTimerEarly()` → `send` が増えていない、`pendingTimers() === 1` → `advance(56)` で 1 回だけ送られる。
5. 時計の巻き戻り（`setNow` で前回の送信より前にする）では経過済みとみなし、すぐ送る。
6. 大きさの上限: 先に update `first`・`a`・`b`・`c` を作る。`maxBatchBytes = a.byteLength + b.byteLength` で部品を作り、`first` を送ったあと `send.mockClear()`。`a`・`b` を積み（間隔内）、`c` を `enqueue` すると `send` が 2 回で、2 回目が `c` と同じバイト列。1 通だけで上限を超える場合は別の部品（`maxBatchBytes = c.byteLength - 1`）で、送信待ちが空かつ間隔内でも `c` がすぐ 1 回で送られることを確かめる。
7. `flush()`: 積みがあればすぐ送り、タイマーが 0 本になる。積みが空なら `send` を呼ばず、次の `enqueue` の判定に使う「前回の送信」も進めない（空の flush の直後でも、間隔が空いていればすぐ送る）。
8. `dispose()`: タイマーが 0 本になり、積みは送られない。以後の `enqueue`・`flush` は `send` を呼ばない。
9. 既定の scheduler（引数を省略）で作ると、`jest.useFakeTimers()` を作成の後に入れても効く。手順: 作成 → `jest.useFakeTimers()` → `enqueue` を 2 回（1 回目はすぐ送る）→ 2 回目がまだ送られていない → `jest.advanceTimersByTime(56)` で 1 回送られる。最初の送信を fake timers の前にすると、`performance.now` が偽物の 0 に戻って巻き戻りとして扱われるため、必ずこの順にする。`jest.useRealTimers()` は `afterEach` で必ず戻す。

- [ ] **Step 2: RED を確かめる** — `npx jest src/services/collab/__tests__/collabUpdateSendBatcher.test.ts`。
- [ ] **Step 3: 実装**

```ts
import {
  COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
  COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";

export type CollabSendScheduler = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

/** 既定の scheduler。呼び出し時にグローバルを参照する（fake timers を後から入れても効く） */
export const defaultCollabSendScheduler: CollabSendScheduler = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type CollabUpdateSendBatcher = {
  enqueue: (update: Uint8Array) => void;
  flush: () => void;
  dispose: () => void;
};

export type CreateCollabUpdateSendBatcherOptions = {
  send: (update: Uint8Array) => void;
  mergeUpdates: (updates: Uint8Array[]) => Uint8Array;
  scheduler?: CollabSendScheduler;
  intervalMs?: number;
  maxBatchBytes?: number;
};

/**
 * ローカルの doc update の送信を束ねる。送信どうしの間隔を intervalMs 以上にし、
 * 間隔内の update は mergeUpdates で 1 通にまとめる。まとめると maxBatchBytes を
 * 超えるときは、まとめずに送る（Worker の 1 通の検査に掛けないため）。
 */
export function createCollabUpdateSendBatcher(
  options: CreateCollabUpdateSendBatcherOptions,
): CollabUpdateSendBatcher {
  const scheduler = options.scheduler ?? defaultCollabSendScheduler;
  const intervalMs = options.intervalMs ?? COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS;
  const maxBatchBytes = options.maxBatchBytes ?? COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES;
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;
  let disposed = false;

  const clearTimer = () => {
    if (timer === null) return;
    scheduler.clearTimeout(timer);
    timer = null;
  };

  /** 前回の送信から次に送れるまでの残り（巻き戻りは経過済み） */
  const remainingMs = (now: number) =>
    now < lastSentAt ? 0 : Math.max(0, lastSentAt + intervalMs - now);

  const sendNow = (update: Uint8Array) => {
    options.send(update);
    lastSentAt = scheduler.now();
  };

  const flush = () => {
    if (disposed || pending.length === 0) return;
    clearTimer();
    const updates = pending;
    pending = [];
    pendingBytes = 0;
    sendNow(updates.length === 1 ? updates[0]! : options.mergeUpdates(updates));
  };

  const onTimer = () => {
    timer = null;
    if (disposed) return;
    const rest = remainingMs(scheduler.now());
    if (rest > 0) {
      timer = scheduler.setTimeout(onTimer, rest);
      return;
    }
    flush();
  };

  return {
    enqueue(update) {
      if (disposed) return;
      if (pendingBytes + update.byteLength > maxBatchBytes) {
        flush();
        sendNow(update);
        return;
      }
      if (pending.length === 0 && remainingMs(scheduler.now()) === 0) {
        sendNow(update);
        return;
      }
      pending.push(update);
      pendingBytes += update.byteLength;
      if (timer === null) {
        timer = scheduler.setTimeout(onTimer, remainingMs(scheduler.now()));
      }
    },
    flush,
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimer();
      pending = [];
      pendingBytes = 0;
    },
  };
}
```

- [ ] **Step 4: GREEN を確かめる** — 同じコマンドで全件成功。

**Interfaces:** `createCollabUpdateSendBatcher(options)`、`CollabSendScheduler`、`defaultCollabSendScheduler`、`CollabUpdateSendBatcher`（`enqueue`・`flush`・`dispose`）。

---

### Task 3: session で送信を束ねる

**Files:**
- Modify: `client/src/services/collab/collabDocumentSession.ts`
- Test: `client/src/services/collab/__tests__/collabDocumentSession.test.ts`

- [ ] **Step 1: 失敗するテストを足す**（偽の scheduler は Task 2 の `client/src/services/collab/testing/fakeCollabSendScheduler.ts` を import する）。
  1. 完了条件（1 ノード分だけ）: 500 ノードの文書（`baseDoc` のルートに子 499 個。`label` は `ノード${i}` 程度）を `pushLocalDocument`（すぐ送られる）→ `send.mockClear()` → 1 ノードの `label` だけ変えて `pushLocalDocument` → 偽の時計を 56ms 進める → その間に `send` に渡ったバイト数の合計 × 10 < `Y.encodeStateAsUpdate(session.doc).byteLength`。awareness は `setLocalAwareness` を呼ばないので混ざらない。
  2. 20 通以下: 16ms ごとに 1 ノードの `x` を変えて `pushLocalDocument` を 120 回し、最後に `advance(56)` で送り切る。送信の時刻は `send` の中で偽の時計の `now()` を記録して取る。各 `i` について `times[i] <= times[j] < times[i] + 1000` を満たす `j` の数の最大が 20 以下で、送信が 30 通以上あること。数え方は `maxSendsInWindow`（半開区間 [t, t+windowMs) の最大件数）を使う。
  3. 内容を失わない: 2. で送られたすべてのメッセージ（最初の文書全体の送信を含む）を、受け手の `new Y.Doc()` に `handleCollabSyncMessage(receiver, message)`（`collabYjsProtocol.ts`）で順に適用する。`yDocToMapDocument(receiver)` の値が `session.readDocument()` と `toEqual` で等しい。
  4. `flushPendingUpdates()`: 積みがある状態で呼ぶとすぐ `send` され、そのあと時計を進めても追加の `send` は無い。
  5. `destroy`: 積みがある状態で `destroy` するとその場で送られ、そのあと時計を進めても `send` は呼ばれない（タイマーが 0 本）。
  6. 束ねないもの: リモートからの update（`handleMessage` で受けたもの）は `send` に出ない（今と同じ）。ローカルの doc の update が送信待ちにある状態（最初の push の直後に 2 回目の push）で `setLocalAwareness` を呼ぶと、時計を進めずに awareness のメッセージ（先頭の varUint が awareness の種別）がすぐ `send` される。
  7. 配線: scheduler を省略して作った session が束ねて送る（hook は `createCollabDocumentSession({ send })` で scheduler を渡さないので、これが hook の経路の配線の確認になる。`useMapEditorCollab.test.tsx` は session をファイル全体でモックしていて本物の経路が無い）。手順は Task 2 のテスト 9 と同じ順（作成 → `jest.useFakeTimers()` → push 2 回 → 2 回目は未送信 → `jest.advanceTimersByTime(56)` で送られる。`afterEach` で `jest.useRealTimers()`）。
- [ ] **Step 2: RED を確かめる。** 既存の 5 件は、最初の 1 通がすぐ送られるため変えずに通る見込み。通らないものがあれば、期待値は変えずに偽の scheduler で flush してから確かめる形に直す。
- [ ] **Step 3: 実装**
  - `CreateCollabDocumentSessionOptions` に `scheduler?: CollabSendScheduler` を足す（コメント: テスト用。省略時は `defaultCollabSendScheduler`）。
  - `CollabDocumentSession` に `flushPendingUpdates: () => void` を足す（コメント: 送信待ちの doc update をすぐ送る。終了・退出の前に呼ぶ）。
  - 作成時に `createCollabUpdateSendBatcher({ send: (update) => options.send(encodeSyncUpdate(update)), mergeUpdates: Y.mergeUpdates, scheduler: options.scheduler })`。`encodeSyncUpdate` はまとめたあとに 1 回だけ掛ける（まとめる対象は生の Yjs update）。
  - `onDocUpdate` のローカル由来の `options.send(encodeSyncUpdate(update))` を `batcher.enqueue(update)` に置き換える。投影の処理は変えない。
  - `flushPendingUpdates()` は `if (destroyed) return; batcher.flush();`。
  - `destroy()` の最初に `batcher.flush()` を試み、送信に失敗しても例外を伝播させず `batcher.dispose()` と後始末を続ける（実装後の追記: この例外は `catch` で握り、`destroy` の外へ投げ直さない。呼び出し元の `ws.disconnect()` を飛ばさないため）。
- [ ] **Step 4: GREEN を確かめる** — `npx jest src/services/collab` が全件成功。

**Interfaces:** `CollabDocumentSession.flushPendingUpdates(): void`、`CreateCollabDocumentSessionOptions.scheduler?: CollabSendScheduler`。

---

### Task 4: 終了・退出の前に送り切る

**Files:**
- Modify: `client/src/hooks/useMapEditorCollab.ts`
- Test: `client/src/hooks/__tests__/useMapEditorCollab.test.tsx`
- 確認: `client/src/components/map/__tests__/MapEditorCollabYjsPush.test.tsx`、`client/src/components/map/__tests__/MapEditorCollabPaletteMutating.test.tsx`

- [ ] **Step 1: 失敗するテストを足す**（既存のテストの session の作り方・モックに合わせる）
  1. `onEndCollab`: `endSession` が呼ばれる時点で、session の `flushPendingUpdates` がすでに呼ばれている（呼び出し順を `mock.invocationCallOrder` などで確かめる）。
  2. `onLeaveCollab`: 同様に `leaveSession` より前に `flushPendingUpdates` が呼ばれている。`status` が `error` で runtime がある場合も呼ばれる。runtime が無ければ例外にならない。
  - 準備: `useMapEditorCollab.test.tsx` の `jest.mock("@/services/collab/collabDocumentSession", …)` のモックに `flushPendingUpdates: mockFlushPendingUpdates`（`jest.fn()`）を足す。順序は `mockFlushPendingUpdates.mock.invocationCallOrder[0] < api.endSession.mock.invocationCallOrder[0]` の形で確かめる。
  - 配線のテストは Task 3 のテスト 7 で行う（hook のテストには本物の session の経路が無いため）。
- [ ] **Step 2: RED を確かめる。**
- [ ] **Step 3: 実装** — `onEndCollab` の `endSession` の前と、`onLeaveCollab` の `leaveSession` の前（`if (sessionId)` の中ではなく、`sessionId` の有無によらず API の判断の前）に `runtimeRef.current?.document.flushPendingUpdates();` を足す。コメント: 送信待ちの編集を Worker の最終文書に入れるため、API より先に送る。
  - 実装後の追記: `pagehide` のハンドラ（`useMapEditorCollab.ts`）でも `flushPendingUpdates()` を呼ぶ（タブを閉じる直前に送信待ちを送る。unmount 後の `pagehide` では送らない）。テストは `useMapEditorCollab.test.tsx` に 2 件。
- [ ] **Step 4: 既存テストの確認** — `npx jest src/hooks/__tests__/useMapEditorCollab.test.tsx src/components/map/__tests__/MapEditorCollabYjsPush.test.tsx src/components/map/__tests__/MapEditorCollabPaletteMutating.test.tsx`。MapEditor の 2 ファイルは `useMapEditorCollab` ごとモックしているので、実行して通ることだけ確かめる。
- [ ] **Step 5: GREEN を確かめる。**

---

### Task 5: ROADMAP と最終確認

**Files:**
- Modify: `ROADMAP.md`

- [ ] **Step 1:** 「現在地」の #108 の行の後に 1 行足す。最終更新は 2026-12-09 のまま（違えば今日の日付）。文面の雛形（実装の事実に合わせて直す）:

  `- #109（共同編集のローカル編集の送信を束ねる）が完了（ロードマップ外・かんばん #109）。カードの前半（文書全体を書き直さず変わったフィールドだけを Y.Doc に書く）は #120 で済んでいた。今回は、ローカルの doc の update を WebSocket へ送る直前で束ね、送信どうしの間隔を `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS` 以上にした（間隔内の update は `Y.mergeUpdates` で 1 通にまとめる。送信待ちが `COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES` を超えるときはまとめずに送る）。手元の Y.Doc への書き込み・Undo/Redo・投影・awareness・sync の応答は即時のまま。終了・退出の API の前と破棄のときに送信待ちを送り切る。client の Jest と `npm run verify` で確認済み。実ブラウザでの確認、Worker の実デプロイでの確認、update の実サイズの計測、終了の直前の編集が最終文書に入ること（WebSocket と HTTP の到着順）の実環境での確認は未実施。`

- [ ] **Step 2:** `cd client && npm run verify` が成功することを確かめる。


### Task 6: 終了 HTTP に所有者の Yjs update を含める

- [x] Worker の管理 `POST /rooms/:sessionId/export` を追加する。管理認証とサイズ制限を適用し、既存の受け入れ判定を通して room に適用してから同じターンで export する。本文不正や拒否では export しない。GET は維持する。WebSocket に未着の編集・削除と既着の他者編集が同じ export に入る回帰を先に RED にする。
- [x] Next.js の `POST /api/collab/sessions/:id/end-with-update`、service、room client とブラウザ API を必須のバイナリ本文で接続する。旧 `/end` は本文なし専用とし、新しいクライアントから旧版サーバーに接続した場合も旧ルートへ切り替えない。長さ申告の有無にかかわらず実読取も制限する。所有者の認可前に room を変更せず、拒否された場合は成果物・終了状態を確定しない。従来の本文なしリクエスト、エラー時の再試行を維持する。各境界のテストを先に RED にする。
- [x] hook は終了操作時の Y.Doc の update を HTTP に渡す。終了で WebSocket の送信や到着を待つ必要をなくす。退出の flush は維持する。テストを先に RED にする。
- [x] R2 キーを終了要求ごとに分け、D1 の条件付き更新で終了の成立を 1 件に限定する。別タブが先に終了した場合は失敗を返し、成功した要求の成果物を保持する。退避も確定済みの成果物への参照を保持する。逆順保存と Worker 拒否後の再試行を検証する。
- [x] ROADMAP の #109 記述と管理 API のデプロイ順を更新。Worker の test/typecheck と client の `npm run verify` を実行する。

**Interfaces:** `endSession(sessionId, update?)`、`exportYjsUpdate(sessionId, update?)` の update は `Uint8Array`。旧形式では省略可能。管理 POST はサービス認証付きでのみ使用し、提供された update を GET にフォールバックしない。
