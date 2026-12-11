# 外向き fetch のタイムアウト 実装プラン

> **For agentic workers:** AGENTS.md に従い `superpowers:subagent-driven-development` でタスクごとに進める。タスクは順番に 1 つずつ、前タスクのレビュー完了後に次へ進む。

**Goal:** D1・R2・共同編集 Worker・Resend の 9 箇所の fetch に、呼び出しごとの `AbortSignal.timeout`（D1 8 秒、R2 10 秒、共同編集 10 秒、Resend 8 秒）を付ける。時間切れは新しいエラー種別を足さず、既存の失敗（`D1QueryError("failed")`、`r2-request-failed`、各 `*-failed`、`resend-network-error`）になる。

**Architecture:** 定数を `client/src/services/share/externalFetchTimeouts.ts` に集約し、4 クライアントがそれぞれ import して `fetch` の `init.signal` に渡す。本文の読み込みは fetch と同じ `try` の中に置く（R2 の `getObject` だけ直す）。呼び出し側（共有・コメント・共同編集サービス）は変更せず、既存の失敗応答・握りつぶしに載ることをテストで確かめる。

**設計書:** `docs/superpowers/specs/2026-12-12-external-fetch-timeout-design.md`

**Tech Stack:** TypeScript（strict）、Jest（`/** @jest-environment node */`）、Node の `AbortSignal.timeout`。

## Global Constraints

- TDD。先にテストを書き、`cd client && npx jest <path>` で RED（失敗）を確認してから実装し、GREEN を確認する。最後に `cd client && npm run verify`。
- **コミットはしない**（このリポジトリの開発フローが後でまとめてコミットする）。新依存禁止。一括フォーマット禁止。
- テストで実ネットワークに出ない。すべて注入した `fetchImpl`、または `jest.spyOn(globalThis, "fetch")` の偽物を使う。
- 秘密（トークン・キー）を出力・コミットしない。`.env.local` には触れない。テストの秘密は `config` の偽の値だけを使う。
- テストに数値を直書きしない。時間切れの値は `externalFetchTimeouts.ts` の定数を import して使う。実装側も他の場所に数値を書かない。
- **Jest の偽タイマーで `AbortSignal.timeout` を進めない**。`jest.spyOn(AbortSignal, "timeout")` が手元の `AbortController` の signal を返す方式にし、`controller.abort(new DOMException("timeout", "TimeoutError"))` で時間切れを起こす（実時間を待たない）。
- この spy の補助関数（`mockTimeoutSignals`・`rejectOnAbort` など）は、**各テストファイルの中の小さなローカル関数**として置く。共通ファイルは作らない。テストは `afterEach(() => jest.restoreAllMocks())` を書く（Jest 設定は自動で復元しない）。
- 新しいエラー種別・時間切れ専用の reason・`error.name` による時間切れ判定を足さない（L-582）。ログ（`console`）を足さない。
- 既存のテストの期待（URL・メソッド・ヘッダー・本文・戻り値・非 2xx の写像・`no-such-table` の判定）は変えない。`init` に `signal` を足すだけ。
- TypeScript strict、既存の ESLint ルールに従う。テストは既存のテストファイルが使っている `/** @jest-environment node */` を維持する。
- 守る知見:
  - L-054: fetch のタイムアウトは本文の読み込みまで守る（signal を fetch に渡す、本文の読み込みを同じ `try` に入れる、呼び出しごとに新しい `AbortSignal.timeout`、spy で値と同一性を確認する）。
  - L-052: 外部の待機に上限を設ける。リトライ・状態の巻き戻しは対象外。
  - L-582: 時間切れと一般の失敗を、エラーの名前だけで判定しない（時間切れを区別しない）。
  - L-575: 後始末（補償削除）の失敗で、確定済みの主処理の結果を変えない。
  - L-002: 失敗を「空」「null」にしない（共同編集の時間切れを `export-empty` に、R2 の時間切れを 404 の `null` にしない）。
  - L-001: 結果を呼び出し元に伝える（既存の失敗の戻り値・例外で返す）。
  - L-017: 例外の文言に秘密を混ぜない（固定文言。テストで確認する）。
  - L-060: 配線の確認（実際の組み立て関数が signal を付けた状態になること）。

---

### Task 1: 調査と定数ファイル

**Files**

- 追加: `client/src/services/share/externalFetchTimeouts.ts`
- 読むだけ（変更しない）: `client/src/server/share/shareService.ts`、`shareCommentService.ts`、`shareNotificationService.ts`、`client/src/server/collab/collabService.ts`、`client/src/server/share/handleShareApi.ts`、`handleShareCommentsApi.ts`、`client/src/server/collab/handleCollabApi.ts`、各ストア（`shareStore.ts`、`shareCommentStore.ts`、`shareNotificationStore.ts`、`collabStore.ts` ほか D1 / R2 を呼ぶもの）

**Interfaces（このタスクが作る）**

```ts
// client/src/services/share/externalFetchTimeouts.ts
export const D1_FETCH_TIMEOUT_MS = 8_000;
export const R2_FETCH_TIMEOUT_MS = 10_000;
export const COLLAB_ROOM_FETCH_TIMEOUT_MS = 10_000;
export const RESEND_FETCH_TIMEOUT_MS = 8_000;
```

**テストの判断:** 定数だけのファイルに専用テストは足さない。各クライアントのテスト（Task 2〜5）が「`AbortSignal.timeout` が定数の値で呼ばれる」ことを確かめるので、値の配線は定数 import 経由で守られる。値そのものの固定は数値の直書きになるので避ける。

**手順**

- [x] 定数ファイルを作る（下のコードのとおり）。
- [x] `cd client && npx tsc --noEmit` が通ることを確認する。
- [x] **調査（コードは変えない。結果は完了報告に書く。新しい文書は作らない）**。次の 3 点を、実際にコードを読んで報告する。
  1. **経路ごとの、直列の外部呼び出しの最大回数と最悪値（秒）**。対象は共有の作成（`POST /api/share/maps`）・公開更新（publish）・リンク作成・共有解除（DELETE）・閲覧（`GET /api/share/view/:token`）・コメント作成（スレッド作成・返信・解決・削除）・コメント一覧・通知（アプリ内通知の D1 とメール送信）・共同編集の開始・参加・終了・退出・ticket 再発行・接続数確認。成功パスと、失敗時に補償が走る最悪パスの両方で、`D1 回数 × 8 秒 + R2 回数 × 10 秒 + 共同編集 Worker 回数 × 10 秒 + Resend 回数 × 8 秒` を数える。`Promise.all` で並列な呼び出しは 1 回として数える。`handleShareApi` などの前段（セッション取得、レート制限、所有者確認の D1 読み取り）も含める。コメント作成と通知は直列に D1 を数回呼ぶので、通知のメール送信（受信者ごとに `getEmail` の D1 と Resend を直列）の最悪値も別に書く。出力は「経路 / 直列の呼び出し内訳 / 最悪値（秒）」の表と、最大の経路 1 つ。
  2. **書き込み経路で時間切れが既存の失敗応答か握りつぶしに載ること**の確認。`shareService.ts` の create（`:246` の `store.deleteDocument(r2Key).catch(() => undefined)` と、補償全体を囲む `try/catch`）・publish・unshare・createLink、`shareCommentService.ts` の `guardStorage` と補償削除、`shareNotificationService.ts:183-193` のメール送信の `try/catch`、`collabService.ts` の `putArtifact` → `completeSession`（例外のとき成果物を消さない設計）→ `room.destroy` → `reopenEndedSession`、`startSession` / `joinSession` の seed 失敗時の扱い。それぞれ「時間切れ（`D1QueryError("failed")` / `Error("r2-request-failed")` / `*-failed` の結果）が起きたとき、どの既存の応答（502 `storage-error` など）になるか、または握りつぶされるか」を 1 行ずつ書く。**既存の失敗応答にも握りつぶしにも載らない呼び出しが見つかったら、直さずに報告する**（直すかはレビューで決める）。
  3. **Task 6 の判断材料**: 「R2 put 成功 → D1 時間切れ」の形の既存の失敗系テストがどこにあるか（`handleShareApi.test.ts` の「初回共有ロールバックは current null を先に行う」など）と、コメント一覧のストア経由で `fetchImpl` を注入できる箇所（`createD1Client(config, fetchImpl)` を `createCloudflareShareStore` / `createCloudflareShareCommentStore` に渡せること）を確認して報告する。

```ts
// client/src/services/share/externalFetchTimeouts.ts
/**
 * 外向き fetch のタイムアウト（ミリ秒）。呼び出しごとに新しい `AbortSignal.timeout` へ渡す（#115）。
 * 環境変数にはしない（設定ミスで無制限に戻るのを避ける）。値の見直しはこのファイル 1 箇所で行う。
 */

/** D1 REST の 1 文（JSON のやり取り）。通常は数十〜数百 ms。コメント作成は直列に数回呼ぶので 1 回の上限は短めにする */
export const D1_FETCH_TIMEOUT_MS = 8_000;

/** R2 の put / get / delete。本文は最大でも数百 KiB（共有の本文上限 256 KiB）なので D1 よりやや長くする */
export const R2_FETCH_TIMEOUT_MS = 10_000;

/** 共同編集 Worker の管理 API。Durable Object の起動と Yjs の seed / export を含むためやや長いが、管理 API なので 10 秒を上限にする */
export const COLLAB_ROOM_FETCH_TIMEOUT_MS = 10_000;

/** Resend の送信。小さな JSON で、メールは best-effort なのでコメント API を長く待たせない */
export const RESEND_FETCH_TIMEOUT_MS = 8_000;
```

**完了条件:** 定数ファイルがあり `tsc` が通る。報告に調査 3 点（最悪値の表を含む）がある。

---

### Task 2: D1 クライアントの signal

**Files**

- 変更: `client/src/services/share/d1Client.ts`
- 変更: `client/src/services/share/__tests__/d1Client.test.ts`

**Interfaces（前タスクから）:** `D1_FETCH_TIMEOUT_MS`（`@/services/share/externalFetchTimeouts`）。

**手順**

- [x] テスト先頭の import を次のように直す。

```ts
import { createD1Client, D1QueryError, isD1MissingTableError } from "@/services/share/d1Client";
import { D1_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

- [x] ファイル末尾に、次の `describe` を追記する（既存の `config` と `jsonResponse` を使う）。

```ts
describe("fetch タイムアウト（#115）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** AbortSignal.timeout を、手元の AbortController の signal を返す spy に差し替える */
  function mockTimeoutSignals() {
    const controllers: AbortController[] = [];
    const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    return {
      spy,
      controllers,
      /** 時間切れを起こす（理由に秘密を混ぜ、外へ漏れないことも確かめる） */
      expire(index = controllers.length - 1) {
        controllers[index]!.abort(new DOMException(`timeout ${config.apiToken}`, "TimeoutError"));
      },
    };
  }

  /** signal が中断されたときだけ reject する（すでに中断済みなら即 reject） */
  function rejectOnAbort(signal: AbortSignal | null | undefined): Promise<never> {
    return new Promise<never>((_resolve, reject) => {
      if (!signal) return;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }

  /** 応答が来ない fetch（中断でだけ reject する） */
  function noResponseFetch() {
    return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>((_input, init) =>
      rejectOnAbort(init?.signal),
    );
  }

  /** ヘッダーは返るが本文が止まる fetch（cloudflareImageGenerator.test.ts の stalledBodyFetch と同型） */
  function stalledBodyFetch() {
    let started!: () => void;
    const bodyReadStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
      async (_input, init) =>
        ({
          ok: true,
          status: 200,
          json: () => {
            started();
            return rejectOnAbort(init?.signal);
          },
        }) as unknown as Response,
    );
    return { fetchImpl, bodyReadStarted };
  }

  async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error("expected rejection");
  }

  /**
   * 呼び出しの直後（何も await せず）に使う。exec は fetch の前に await しないので、
   * fetchImpl はこの時点で呼ばれている。実装前はここで即座に失敗する（待ち続けない）
   */
  function expectTimeoutSignalPassedSync(
    fetchImpl: { mock: { calls: unknown[][] } },
    timeouts: ReturnType<typeof mockTimeoutSignals>,
  ) {
    expect(timeouts.spy).toHaveBeenCalledTimes(1);
    expect(timeouts.spy).toHaveBeenCalledWith(D1_FETCH_TIMEOUT_MS);
    expect(fetchImpl.mock.calls).toHaveLength(1);
    const init = fetchImpl.mock.calls[0]![1] as RequestInit | undefined;
    expect(init?.signal).toBe(timeouts.controllers[0]!.signal);
  }

  function expectTimeoutFailure(error: unknown) {
    expect(error).toBeInstanceOf(D1QueryError);
    expect((error as D1QueryError).kind).toBe("failed");
    expect((error as D1QueryError).message).toBe("d1-query-failed");
    expect((error as D1QueryError).message).not.toContain(config.apiToken);
    expect(isD1MissingTableError(error)).toBe(false);
  }

  it("fetch へ定数の値で作った signal を、呼び出しごとに新しく渡す", async () => {
    const timeouts = mockTimeoutSignals();
    const fetchImpl = jest.fn().mockImplementation(async () =>
      jsonResponse({ success: true, result: [{ results: [], success: true }], errors: [] }),
    );
    const client = createD1Client(config, fetchImpl);

    await client.exec("SELECT 1");
    await client.exec("SELECT 2");

    expect(timeouts.spy).toHaveBeenCalledTimes(2);
    expect(timeouts.spy).toHaveBeenNthCalledWith(1, D1_FETCH_TIMEOUT_MS);
    expect(timeouts.spy).toHaveBeenNthCalledWith(2, D1_FETCH_TIMEOUT_MS);
    const first = (fetchImpl.mock.calls[0] as [string, RequestInit])[1].signal;
    const second = (fetchImpl.mock.calls[1] as [string, RequestInit])[1].signal;
    expect(first).toBe(timeouts.controllers[0]!.signal);
    expect(second).toBe(timeouts.controllers[1]!.signal);
    expect(first).not.toBe(second);
  });

  it("応答が来ないまま時間切れになると、D1QueryError(failed) で失敗する（no-such-table にしない）", async () => {
    const timeouts = mockTimeoutSignals();
    const fetchImpl = noResponseFetch();
    const client = createD1Client(config, fetchImpl);

    const pending = captureRejection(client.exec("SELECT 1"));
    // 時間切れを起こす前に、定数で作った signal が fetch に渡っていること（実装前はここで失敗する）
    expectTimeoutSignalPassedSync(fetchImpl, timeouts);
    timeouts.expire();

    expectTimeoutFailure(await pending);
  });

  it("ヘッダー受信後に本文が止まったまま時間切れになっても、D1QueryError(failed) で失敗する", async () => {
    const timeouts = mockTimeoutSignals();
    const { fetchImpl, bodyReadStarted } = stalledBodyFetch();
    const client = createD1Client(config, fetchImpl);

    const pending = captureRejection(client.exec("SELECT 1"));
    // 本文の読み込みを待つ前に同期で確認する（fetch は先に解決するので、ここで signal が見える）
    expectTimeoutSignalPassedSync(fetchImpl, timeouts);
    await bodyReadStarted;
    timeouts.expire();

    expectTimeoutFailure(await pending);
  });
});
```

- [x] RED を確認する: `cd client && npx jest src/services/share/__tests__/d1Client.test.ts`。3 つの新テストが、待たずに即座に失敗すること（`AbortSignal.timeout` の spy が呼ばれていない、`fetchImpl` に渡った `init.signal` が `undefined`）。Jest の 5 秒タイムアウトで失敗していないことも確かめる。既存のテストは緑のまま。
- [x] 実装する。`d1Client.ts` の先頭に import を足す。

```ts
import { D1_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

  `exec` の `fetchImpl(url, {...})` の init に `signal` を足す。

```ts
        response = await fetchImpl(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sql, params }),
          signal: AbortSignal.timeout(D1_FETCH_TIMEOUT_MS),
        });
```

  ほかは変えない（fetch と `response.json().catch(() => null)` は既に同じ `try` の中にあり、本文が止まれば body が `null` になって `classifyD1Failure(null)` が `failed` を返す）。
- [x] GREEN を確認する: `cd client && npx jest src/services/share/__tests__/d1Client.test.ts`。続けて `cd client && npx tsc --noEmit`。コミットはしない。

**完了条件:** D1 の新しい 3 テストと既存テストがすべて緑。`tsc` が通る。

---

### Task 3: R2 クライアントの signal と本文読み込み

**Files**

- 変更: `client/src/services/share/r2Client.ts`
- 変更: `client/src/services/share/__tests__/r2Client.test.ts`

**Interfaces（前タスクから）:** `R2_FETCH_TIMEOUT_MS`。

**手順**

- [x] テスト先頭の import に足す。

```ts
import { R2_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

- [x] ファイル末尾に追記する（既存の `config` を使う）。

```ts
describe("createR2Client の fetch タイムアウト（#115）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function mockTimeoutSignals() {
    const controllers: AbortController[] = [];
    const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    return {
      spy,
      controllers,
      expire(index = controllers.length - 1) {
        controllers[index]!.abort(
          new DOMException(`timeout ${config.secretAccessKey}`, "TimeoutError"),
        );
      },
    };
  }

  function rejectOnAbort(signal: AbortSignal | null | undefined): Promise<never> {
    return new Promise<never>((_resolve, reject) => {
      if (!signal) return;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }

  function noResponseFetch() {
    return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>((_input, init) =>
      rejectOnAbort(init?.signal),
    );
  }

  async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error("expected rejection");
  }

  /**
   * 呼び出しの直後（何も await せず）に使う。signedRequest は fetch の前に await せず
   * （SigV4 は node:crypto の同期処理）、fetchImpl はこの時点で呼ばれている。
   * 実装前はここで即座に失敗する（待ち続けない）
   */
  function expectTimeoutSignalPassedSync(
    fetchImpl: { mock: { calls: unknown[][] } },
    timeouts: ReturnType<typeof mockTimeoutSignals>,
  ) {
    expect(timeouts.spy).toHaveBeenCalledTimes(1);
    expect(timeouts.spy).toHaveBeenCalledWith(R2_FETCH_TIMEOUT_MS);
    expect(fetchImpl.mock.calls).toHaveLength(1);
    const init = fetchImpl.mock.calls[0]![1] as RequestInit | undefined;
    expect(init?.signal).toBe(timeouts.controllers[0]!.signal);
  }

  function expectR2Failure(error: unknown) {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("r2-request-failed");
    expect((error as Error).message).not.toContain(config.secretAccessKey);
  }

  const KEY = "shares/map-1/rev-1.json";
  const BODY = new TextEncoder().encode("{}");
  const operations = [
    { name: "putObject", invoke: (client: ReturnType<typeof createR2Client>) => client.putObject(KEY, BODY) },
    { name: "getObject", invoke: (client: ReturnType<typeof createR2Client>) => client.getObject(KEY) },
    { name: "deleteObject", invoke: (client: ReturnType<typeof createR2Client>) => client.deleteObject(KEY) },
  ];

  it.each(operations)(
    "$name は定数の値で作った signal を、呼び出しごとに新しく fetch へ渡す",
    async ({ invoke }) => {
      const timeouts = mockTimeoutSignals();
      const fetchImpl = jest
        .fn()
        .mockImplementation(async () => new Response(new Uint8Array([1]), { status: 200 }));
      const client = createR2Client(config, fetchImpl);

      await invoke(client);
      await invoke(client);

      expect(timeouts.spy).toHaveBeenCalledTimes(2);
      expect(timeouts.spy).toHaveBeenNthCalledWith(1, R2_FETCH_TIMEOUT_MS);
      expect(timeouts.spy).toHaveBeenNthCalledWith(2, R2_FETCH_TIMEOUT_MS);
      const first = (fetchImpl.mock.calls[0] as [string, RequestInit])[1].signal;
      const second = (fetchImpl.mock.calls[1] as [string, RequestInit])[1].signal;
      expect(first).toBe(timeouts.controllers[0]!.signal);
      expect(second).toBe(timeouts.controllers[1]!.signal);
      expect(first).not.toBe(second);
    },
  );

  it.each(operations)(
    "$name は応答が来ないまま時間切れになると r2-request-failed（null や成功にしない）",
    async ({ invoke }) => {
      const timeouts = mockTimeoutSignals();
      const fetchImpl = noResponseFetch();
      const client = createR2Client(config, fetchImpl);

      const pending = captureRejection(invoke(client));
      // 時間切れを起こす前に、定数で作った signal が fetch に渡っていること（実装前はここで失敗する）
      expectTimeoutSignalPassedSync(fetchImpl, timeouts);
      timeouts.expire();

      expectR2Failure(await pending);
    },
  );

  it("getObject は本文の読み込みが止まったまま時間切れになると r2-request-failed（生の例外を出さない）", async () => {
    const timeouts = mockTimeoutSignals();
    let started!: () => void;
    const bodyReadStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
      async (_input, init) =>
        ({
          ok: true,
          status: 200,
          arrayBuffer: () => {
            started();
            return rejectOnAbort(init?.signal);
          },
        }) as unknown as Response,
    );
    const client = createR2Client(config, fetchImpl);

    const pending = captureRejection(client.getObject(KEY));
    // 本文の読み込みを待つ前に同期で確認する（fetch は先に解決するので、ここで signal が見える）
    expectTimeoutSignalPassedSync(fetchImpl, timeouts);
    await bodyReadStarted;
    timeouts.expire();

    expectR2Failure(await pending);
  });

  it("getObject の 404 は signal を付けても null のまま", async () => {
    mockTimeoutSignals();
    const fetchImpl = jest.fn().mockResolvedValue(new Response(null, { status: 404 }));
    const client = createR2Client(config, fetchImpl);

    await expect(client.getObject("shares/missing.json")).resolves.toBeNull();
  });

  it("signal は SigV4 の署名対象ヘッダーに含まれない", async () => {
    mockTimeoutSignals();
    const fetchImpl = jest.fn().mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }));
    const client = createR2Client(config, fetchImpl);

    await client.getObject(KEY);

    const init = (fetchImpl.mock.calls[0] as [string, RequestInit])[1];
    const headers = init.headers as Record<string, string>;
    expect(Object.keys(headers)).not.toContain("signal");
    expect(headers.authorization).toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date,");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
```

- [x] RED を確認する: `cd client && npx jest src/services/share/__tests__/r2Client.test.ts`。応答なし 3 件と本文停止 1 件が、待たずに即座に失敗すること（`AbortSignal.timeout` の spy が呼ばれていない、`init.signal` が `undefined`）。Jest の 5 秒タイムアウトで失敗していないことも確かめる。signal の回数・同一性のテストも同じ理由で赤。
- [x] 実装する。`r2Client.ts` の先頭に import を足す。

```ts
import { R2_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

  `signedRequest` の fetch に signal を足す。

```ts
    try {
      return await fetchImpl(url, {
        method,
        headers,
        // Node の fetch BodyInit は Uint8Array<ArrayBufferLike> を拒むため Buffer に揃える
        body: options.body ? Buffer.from(options.body) : undefined,
        // 署名対象の headers には含めない。呼び出しごとに新しい signal（本文の読み込みにも効く）
        signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS),
      });
    } catch {
      throw new Error("r2-request-failed");
    }
```

  `getObject` の `arrayBuffer()` を `try` に入れる。

```ts
    async getObject(key) {
      const response = await signedRequest("GET", key);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("r2-request-failed");
      try {
        return new Uint8Array(await response.arrayBuffer());
      } catch {
        // 本文の読み込みが時間切れ・中断された場合も固定文言にする（null にはしない）
        throw new Error("r2-request-failed");
      }
    },
```

- [x] GREEN を確認する: `cd client && npx jest src/services/share/__tests__/r2Client.test.ts`、`cd client && npx tsc --noEmit`。コミットはしない。

**完了条件:** R2 の新テストと既存テスト（URL・ヘッダー・404 は null）が緑。

---

### Task 4: 共同編集 Worker クライアントの signal

**Files**

- 変更: `client/src/server/collab/httpCollabRoomClient.ts`
- 変更: `client/src/server/collab/__tests__/httpCollabRoomClient.test.ts`

**Interfaces（前タスクから）:** `COLLAB_ROOM_FETCH_TIMEOUT_MS`。結果型は既存（`CollabRoomClient`: `seed` / `exportYjsUpdate` / `getConnectionCount` / `destroy`。失敗理由は `seed-failed`・`export-failed`・`export-empty`・`connection-count-failed`・`destroy-failed`）。

**手順**

- [x] テスト先頭の import に足す。

```ts
import { COLLAB_ROOM_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

- [x] ファイル末尾に追記する。

```ts
describe("httpCollabRoomClient の fetch タイムアウト（#115）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const SECRET = "svc-secret";

  function mockTimeoutSignals() {
    const controllers: AbortController[] = [];
    const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    return {
      spy,
      controllers,
      expire(index = controllers.length - 1) {
        controllers[index]!.abort(new DOMException(`timeout ${SECRET}`, "TimeoutError"));
      },
    };
  }

  function rejectOnAbort(signal: AbortSignal | null | undefined): Promise<never> {
    return new Promise<never>((_resolve, reject) => {
      if (!signal) return;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }

  function noResponseFetch() {
    return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>((_input, init) =>
      rejectOnAbort(init?.signal),
    );
  }

  /** ヘッダーは返るが本文（arrayBuffer / json）が止まる fetch */
  function stalledBodyFetch() {
    let started!: () => void;
    const bodyReadStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
      async (_input, init) => {
        const stall = () => {
          started();
          return rejectOnAbort(init?.signal);
        };
        return { ok: true, status: 200, arrayBuffer: stall, json: stall } as unknown as Response;
      },
    );
    return { fetchImpl, bodyReadStarted };
  }

  /**
   * 呼び出しの直後（何も await せず）に使う。各メソッドは fetch の前に await しないので、
   * fetchImpl はこの時点で呼ばれている。実装前はここで即座に失敗する（待ち続けない）
   */
  function expectTimeoutSignalPassedSync(
    fetchImpl: { mock: { calls: unknown[][] } },
    timeouts: ReturnType<typeof mockTimeoutSignals>,
  ) {
    expect(timeouts.spy).toHaveBeenCalledTimes(1);
    expect(timeouts.spy).toHaveBeenCalledWith(COLLAB_ROOM_FETCH_TIMEOUT_MS);
    expect(fetchImpl.mock.calls).toHaveLength(1);
    const init = fetchImpl.mock.calls[0]![1] as RequestInit | undefined;
    expect(init?.signal).toBe(timeouts.controllers[0]!.signal);
  }

  type Room = ReturnType<typeof createHttpCollabRoomClient>;

  function createRoom(fetchImpl: typeof fetch): Room {
    return createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: SECRET,
      fetchImpl,
    });
  }

  const operations: Array<{
    name: string;
    invoke: (room: Room) => Promise<unknown>;
    failed: unknown;
  }> = [
    {
      name: "seed",
      invoke: (room) => room.seed("s1", new Uint8Array([1])),
      failed: { ok: false, reason: "seed-failed" },
    },
    {
      name: "exportYjsUpdate（GET）",
      invoke: (room) => room.exportYjsUpdate("s1"),
      failed: { ok: false, reason: "export-failed" },
    },
    {
      name: "exportYjsUpdate（POST）",
      invoke: (room) => room.exportYjsUpdate("s1", new Uint8Array([1])),
      failed: { ok: false, reason: "export-failed" },
    },
    {
      name: "getConnectionCount",
      invoke: (room) => room.getConnectionCount("s1"),
      failed: { ok: false, reason: "connection-count-failed" },
    },
    {
      name: "destroy",
      invoke: (room) => room.destroy("s1"),
      failed: { ok: false, reason: "destroy-failed" },
    },
  ];

  it.each(operations)(
    "$name は定数の値で作った signal を、呼び出しごとに新しく fetch へ渡す",
    async ({ invoke }) => {
      const timeouts = mockTimeoutSignals();
      const fetchImpl = jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockImplementation(async () => new Response(JSON.stringify({ count: 1 }), { status: 200 }));
      const room = createRoom(fetchImpl);

      await invoke(room);
      await invoke(room);

      expect(timeouts.spy).toHaveBeenCalledTimes(2);
      expect(timeouts.spy).toHaveBeenNthCalledWith(1, COLLAB_ROOM_FETCH_TIMEOUT_MS);
      expect(timeouts.spy).toHaveBeenNthCalledWith(2, COLLAB_ROOM_FETCH_TIMEOUT_MS);
      const first = fetchImpl.mock.calls[0]![1]?.signal;
      const second = fetchImpl.mock.calls[1]![1]?.signal;
      expect(first).toBe(timeouts.controllers[0]!.signal);
      expect(second).toBe(timeouts.controllers[1]!.signal);
      expect(first).not.toBe(second);
    },
  );

  it.each(operations)(
    "$name は応答が来ないまま時間切れになると、既存の失敗理由を返す（throw せず、export-empty にもしない）",
    async ({ invoke, failed }) => {
      const timeouts = mockTimeoutSignals();
      const fetchImpl = noResponseFetch();
      const room = createRoom(fetchImpl);

      const pending = invoke(room);
      // 時間切れを起こす前に、定数で作った signal が fetch に渡っていること（実装前はここで失敗する）
      expectTimeoutSignalPassedSync(fetchImpl, timeouts);
      timeouts.expire();

      const result = await pending;
      expect(result).toEqual(failed);
      expect(JSON.stringify(result)).not.toContain(SECRET);
    },
  );

  it.each(operations.filter((operation) => /export|getConnectionCount/.test(operation.name)))(
    "$name は本文の読み込みが止まったまま時間切れになっても、既存の失敗理由を返す",
    async ({ invoke, failed }) => {
      const timeouts = mockTimeoutSignals();
      const { fetchImpl, bodyReadStarted } = stalledBodyFetch();
      const room = createRoom(fetchImpl);

      const pending = invoke(room);
      // 本文の読み込みを待つ前に同期で確認する（fetch は先に解決するので、ここで signal が見える）
      expectTimeoutSignalPassedSync(fetchImpl, timeouts);
      await bodyReadStarted;
      timeouts.expire();

      await expect(pending).resolves.toEqual(failed);
    },
  );

  it("export の GET と POST で、URL・メソッドは変わらず signal だけが付く", async () => {
    const timeouts = mockTimeoutSignals();
    const fetchImpl = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(async () => new Response(new Uint8Array([1]), { status: 200 }));
    const room = createRoom(fetchImpl);

    await room.exportYjsUpdate("s1");
    await room.exportYjsUpdate("s1", new Uint8Array([2]));

    const [getUrl, getInit] = fetchImpl.mock.calls[0]!;
    const [postUrl, postInit] = fetchImpl.mock.calls[1]!;
    expect(String(getUrl)).toBe("https://collab.example.test/rooms/s1/export");
    expect(getInit?.method).toBe("GET");
    expect(getInit?.signal).toBe(timeouts.controllers[0]!.signal);
    expect(String(postUrl)).toBe("https://collab.example.test/rooms/s1/export");
    expect(postInit?.method).toBe("POST");
    expect(postInit?.signal).toBe(timeouts.controllers[1]!.signal);
  });
});
```

- [x] RED を確認する: `cd client && npx jest src/server/collab/__tests__/httpCollabRoomClient.test.ts`。応答なし 5 件と本文停止（export 2 種と接続数）が、待たずに即座に失敗すること（`AbortSignal.timeout` の spy が呼ばれていない、`init.signal` が `undefined`）。Jest の 5 秒タイムアウトで失敗していないことも確かめる。signal の回数・同一性のテストも同じ理由で赤。既存テストは緑。
- [x] 実装する。`httpCollabRoomClient.ts` を次の内容にする（URL・ヘッダー・本文・戻り値は既存のまま、各 fetch に `signal` を足すだけ）。

```ts
import type {
  CollabConnectionCountResult,
  CollabRoomClient,
  CollabRoomExportResult,
} from "@/server/collab/collabRoomClient";
import { COLLAB_ROOM_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";

export type HttpCollabRoomClientOptions = {
  /** CF_COLLAB_WS_ORIGIN と同じ origin（wss/https どちらでも可） */
  origin: string;
  /** Next → Worker 管理 API 用共有秘密（ticket ではない） */
  serviceSecret: string;
  fetchImpl?: typeof fetch;
};

function toHttpOrigin(origin: string): string {
  const trimmed = origin.replace(/\/$/, "");
  if (trimmed.startsWith("wss://")) return `https://${trimmed.slice("wss://".length)}`;
  if (trimmed.startsWith("ws://")) return `http://${trimmed.slice("ws://".length)}`;
  return trimmed;
}

function authHeaders(serviceSecret: string): Record<string, string> {
  return { Authorization: `Bearer ${serviceSecret}` };
}

/**
 * Durable Object Worker の管理 HTTP へ seed / export / connections を委譲する。
 * ticket 平文は送らない（service secret のみ）。
 * 各 fetch には呼び出しごとの `AbortSignal.timeout` を渡し、時間切れは各メソッドの既存の失敗理由になる
 * （fetch と本文の読み込みは同じ try の中。export-empty には倒さない）。
 */
export function createHttpCollabRoomClient(
  options: HttpCollabRoomClientOptions,
): CollabRoomClient {
  const base = toHttpOrigin(options.origin);
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async seed(sessionId, yjsUpdate) {
      try {
        const response = await fetchImpl(`${base}/rooms/${encodeURIComponent(sessionId)}/seed`, {
          method: "POST",
          headers: {
            ...authHeaders(options.serviceSecret),
            "content-type": "application/octet-stream",
          },
          body: Buffer.from(yjsUpdate),
          signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
        });
        if (!response.ok) return { ok: false, reason: "seed-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "seed-failed" };
      }
    },

    async exportYjsUpdate(sessionId, update): Promise<CollabRoomExportResult> {
      try {
        const response = await fetchImpl(
          `${base}/rooms/${encodeURIComponent(sessionId)}/export`,
          update === undefined
            ? {
                method: "GET",
                headers: authHeaders(options.serviceSecret),
                signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
              }
            : {
                method: "POST",
                headers: {
                  ...authHeaders(options.serviceSecret),
                  "content-type": "application/octet-stream",
                },
                body: Buffer.from(update),
                signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
              },
        );
        if (response.status === 404 && update === undefined) {
          return { ok: false, reason: "export-empty" };
        }
        if (!response.ok) {
          return { ok: false, reason: "export-failed" };
        }
        const buffer = new Uint8Array(await response.arrayBuffer());
        if (buffer.byteLength === 0) {
          return { ok: false, reason: "export-empty" };
        }
        return { ok: true, value: buffer };
      } catch {
        return { ok: false, reason: "export-failed" };
      }
    },

    async getConnectionCount(sessionId): Promise<CollabConnectionCountResult> {
      try {
        const response = await fetchImpl(
          `${base}/rooms/${encodeURIComponent(sessionId)}/connections`,
          {
            method: "GET",
            headers: authHeaders(options.serviceSecret),
            signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
          },
        );
        if (!response.ok) {
          return { ok: false, reason: "connection-count-failed" };
        }
        const body: unknown = await response.json().catch(() => null);
        if (
          typeof body === "object" &&
          body !== null &&
          typeof (body as { count?: unknown }).count === "number" &&
          Number.isFinite((body as { count: number }).count)
        ) {
          return { ok: true, value: (body as { count: number }).count };
        }
        return { ok: false, reason: "connection-count-failed" };
      } catch {
        return { ok: false, reason: "connection-count-failed" };
      }
    },

    async destroy(sessionId) {
      try {
        const response = await fetchImpl(
          `${base}/rooms/${encodeURIComponent(sessionId)}/destroy`,
          {
            method: "POST",
            headers: authHeaders(options.serviceSecret),
            signal: AbortSignal.timeout(COLLAB_ROOM_FETCH_TIMEOUT_MS),
          },
        );
        if (!response.ok) return { ok: false, reason: "destroy-failed" };
        return { ok: true };
      } catch {
        return { ok: false, reason: "destroy-failed" };
      }
    },
  };
}
```

- [x] GREEN を確認する: `cd client && npx jest src/server/collab/__tests__/httpCollabRoomClient.test.ts`、`cd client && npx tsc --noEmit`。コミットはしない。

**完了条件:** 5 操作（export は GET / POST）の signal・応答なし・本文停止（export 2 種と接続数）のテストと既存テストが緑。

---

### Task 5: Resend クライアントの signal

**Files**

- 変更: `client/src/server/share/resendEmailSender.ts`
- 変更: `client/src/server/share/__tests__/resendEmailSender.test.ts`

**Interfaces（前タスクから）:** `RESEND_FETCH_TIMEOUT_MS`。`EmailSendResult` は既存（`{ ok: true }` / `{ ok: false, reason: string }`）。

**手順**

- [x] テスト先頭の import に足す。

```ts
import { RESEND_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

- [x] ファイル末尾に追記する。

```ts
describe("createResendEmailSender の fetch タイムアウト（#115）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const API_KEY = "re_test_secret";
  const MESSAGE = { to: "user@example.com", subject: "s", text: "t" };

  function mockTimeoutSignals() {
    const controllers: AbortController[] = [];
    const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    return {
      spy,
      controllers,
      expire(index = controllers.length - 1) {
        controllers[index]!.abort(new DOMException(`timeout ${API_KEY}`, "TimeoutError"));
      },
    };
  }

  function rejectOnAbort(signal: AbortSignal | null | undefined): Promise<never> {
    return new Promise<never>((_resolve, reject) => {
      if (!signal) return;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }

  /**
   * 呼び出しの直後（何も await せず）に使う。send は configured のときに fetch の前で await しないので、
   * fetchImpl はこの時点で呼ばれている。実装前はここで即座に失敗する（待ち続けない）
   */
  function expectTimeoutSignalPassedSync(
    fetchImpl: { mock: { calls: unknown[][] } },
    timeouts: ReturnType<typeof mockTimeoutSignals>,
  ) {
    expect(timeouts.spy).toHaveBeenCalledTimes(1);
    expect(timeouts.spy).toHaveBeenCalledWith(RESEND_FETCH_TIMEOUT_MS);
    expect(fetchImpl.mock.calls).toHaveLength(1);
    const init = fetchImpl.mock.calls[0]![1] as RequestInit | undefined;
    expect(init?.signal).toBe(timeouts.controllers[0]!.signal);
  }

  it("定数の値で作った signal を、呼び出しごとに新しく fetch へ渡す", async () => {
    const timeouts = mockTimeoutSignals();
    const fetchImpl = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(async () => new Response(JSON.stringify({ id: "m" }), { status: 200 }));
    const sender = createResendEmailSender({ apiKey: API_KEY, from: "notify@example.com", fetchImpl });

    await sender.send(MESSAGE);
    await sender.send(MESSAGE);

    expect(timeouts.spy).toHaveBeenCalledTimes(2);
    expect(timeouts.spy).toHaveBeenNthCalledWith(1, RESEND_FETCH_TIMEOUT_MS);
    expect(timeouts.spy).toHaveBeenNthCalledWith(2, RESEND_FETCH_TIMEOUT_MS);
    const first = fetchImpl.mock.calls[0]![1]?.signal;
    const second = fetchImpl.mock.calls[1]![1]?.signal;
    expect(first).toBe(timeouts.controllers[0]!.signal);
    expect(second).toBe(timeouts.controllers[1]!.signal);
    expect(first).not.toBe(second);
  });

  it("応答が来ないまま時間切れになると、resend-network-error を返す（throw しない）", async () => {
    const timeouts = mockTimeoutSignals();
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>((_input, init) =>
      rejectOnAbort(init?.signal),
    );
    const sender = createResendEmailSender({ apiKey: API_KEY, from: "notify@example.com", fetchImpl });

    const pending = sender.send(MESSAGE);
    // 時間切れを起こす前に、定数で作った signal が fetch に渡っていること（実装前はここで失敗する）
    expectTimeoutSignalPassedSync(fetchImpl, timeouts);
    timeouts.expire();

    const result = await pending;
    expect(result).toEqual({ ok: false, reason: "resend-network-error" });
    expect(JSON.stringify(result)).not.toContain(API_KEY);
  });

  it("非 2xx は signal を付けても resend-http-<status> のまま", async () => {
    mockTimeoutSignals();
    const sender = createResendEmailSender({
      apiKey: API_KEY,
      from: "notify@example.com",
      fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
    });

    await expect(sender.send(MESSAGE)).resolves.toEqual({
      ok: false,
      reason: "resend-http-401",
    });
  });

  it("未設定（no-op）のときは fetch も AbortSignal.timeout も呼ばない", async () => {
    const timeouts = mockTimeoutSignals();
    const fetchImpl = jest.fn() as jest.MockedFunction<typeof fetch>;

    for (const options of [
      { apiKey: "", from: "notify@example.com", fetchImpl },
      { apiKey: API_KEY, from: "", fetchImpl },
      { apiKey: API_KEY, from: "notify@example.com", enabled: false as const, fetchImpl },
    ]) {
      const sender = createResendEmailSender(options);
      await expect(sender.send(MESSAGE)).resolves.toEqual({ ok: true });
    }

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(timeouts.spy).not.toHaveBeenCalled();
  });
});
```

- [x] RED を確認する: `cd client && npx jest src/server/share/__tests__/resendEmailSender.test.ts`。「応答が来ない」テストが、待たずに即座に失敗すること（`AbortSignal.timeout` の spy が呼ばれていない、`init.signal` が `undefined`）。Jest の 5 秒タイムアウトで失敗していないことも確かめる。signal の回数・同一性のテストも同じ理由で赤（no-op のテストは実装前から緑でよい）。
- [x] 実装する。`resendEmailSender.ts` の先頭に import を足す。

```ts
import { RESEND_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
```

  `send` の fetch の init に足す（`configured` でないときの早期 return は変えない。signal は fetch の直前、`try` の中で作る）。

```ts
        const response = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: options.from,
            to: input.to,
            subject: input.subject,
            text: input.text,
          }),
          signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS),
        });
```

  時間切れは既存の `catch` に入り `{ ok: false, reason: "resend-network-error" }` になる（専用の reason・`name` 判定は足さない）。ドキュメントコメントに「時間切れは resend-network-error」の 1 行を足してよい。
- [x] GREEN を確認する: `cd client && npx jest src/server/share/__tests__/resendEmailSender.test.ts`、`cd client && npx tsc --noEmit`。コミットはしない。

**完了条件:** Resend の新 4 テストと既存テストが緑。

---

### Task 6: 呼び出し側の結合テストと配線の確認

**Files**

- 変更: `client/src/server/share/__tests__/handleShareApi.test.ts`（補償の失敗系を 1 本追加）
- 追加: `client/src/server/share/__tests__/shareCommentService.timeout.test.ts`（#114 の `Promise.all` との合成）
- 追加: `client/src/server/share/__tests__/externalFetchTimeoutWiring.test.ts`（配線。L-060）

**Interfaces（前タスクから）:** `D1_FETCH_TIMEOUT_MS`・`R2_FETCH_TIMEOUT_MS`・`COLLAB_ROOM_FETCH_TIMEOUT_MS`・`RESEND_FETCH_TIMEOUT_MS`。`createD1Client(config, fetchImpl)`（時間切れは `D1QueryError("failed")`）。Task 1 の調査 2・3 の結果（既存の失敗応答に載らない呼び出しがあれば、その扱いを先にレビューで決めてから進める）。

**既存テストとの関係（決定）:** 「R2 put 成功 → D1 失敗 → 補償削除」の形の既存テストは `handleShareApi.test.ts` の「初回共有ロールバックは current null を先に行う」（`insertLink` が失敗）。ただしこれは補償の順序を見るテストで、(1) 失敗が D1 の時間切れの形（`D1QueryError("failed")`）であること、(2) 補償の `deleteDocument` 自体が時間切れ（`r2-request-failed`）でも元の応答 502 `storage-error` が変わらずマップ行が残らないこと（L-575）は確かめていない。そのため新しいテストを 1 本足す。

**手順**

**(a) 初回共有: R2 put 成功 → D1 時間切れ → 補償の削除も時間切れ**

- [x] `handleShareApi.test.ts` の import に足す（`@/server/...` の import 群のあと、`@/testing/createTestNode` の前）。

```ts
import { D1QueryError } from "@/services/share/d1Client";
```

- [x] 「初回共有ロールバックは current null を先に行う」テストの直後（`it("publish 途中失敗でも旧 current_revision_id を維持する"` の直前）に追加する。

```ts
  it("初回共有で R2 put 成功後に D1 が時間切れになると 502 storage-error。補償の削除も時間切れでも結果は変わらずマップ行を残さない", async () => {
    const store = createMemoryShareStore();
    const deletedKeys: string[] = [];
    const flaky: typeof store = {
      ...store,
      // D1 の時間切れ（d1Client は D1QueryError("failed") にする）
      async insertRevision() {
        throw new D1QueryError("failed");
      },
      // 補償の R2 削除も時間切れ（r2Client は Error("r2-request-failed") にする）
      async deleteDocument(key) {
        deletedKeys.push(key);
        throw new Error("r2-request-failed");
      },
    };

    const response = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "l",
        title: "t",
        documentJson: validDocumentJson(),
      }),
      deps({ store: flaky }),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, reason: "storage-error" });
    expect(deletedKeys).toHaveLength(1);
    expect(await store.getMap("id-1")).toBeNull();
  });
```

- [x] `cd client && npx jest src/server/share/__tests__/handleShareApi.test.ts -t "R2 put 成功後に D1 が時間切れ"`。既存の実装で緑になる（呼び出し側は変更しないため。RED は存在しない）。もし赤なら、調査で見落とした既存の失敗経路があるので、実装を直さずに報告する。

**(b) コメント一覧: D1 が時間切れなら storage-error（#114 の `Promise.all` との合成）**

- [x] `shareCommentService.timeout.test.ts` を新規に作る（ストアは実物の `createCloudflareShareStore` / `createCloudflareShareCommentStore`、D1 クライアントは実物の `createD1Client` に偽の `fetchImpl` を注入する）。

```ts
/** @jest-environment node */

import { tokenHash } from "@/domain/share/tokenHash";
import { createShareCommentService } from "@/server/share/shareCommentService";
import {
  createCloudflareShareCommentStore,
  type ShareCommentStore,
} from "@/server/share/shareCommentStore";
import { createShareNotificationService } from "@/server/share/shareNotificationService";
import { createCloudflareShareStore, type ShareStore } from "@/server/share/shareStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import { createD1Client } from "@/services/share/d1Client";
import { D1_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
import type { R2Client } from "@/services/share/r2Client";

const SECRET = "token-secret";
const TOKEN = "plain-token";
const MAP_ID = "map-id";
const D1_CONFIG = {
  accountId: "acct-123",
  apiToken: "api-token-secret",
  databaseId: "db-uuid-456",
};

const threadRow = {
  id: "t1",
  shared_map_id: MAP_ID,
  node_id: 1,
  node_label_snapshot: "根",
  status: "open",
  created_by_user_id: "sub-alice",
  created_at: "2026-12-11T00:00:00.000Z",
  updated_at: "2026-12-11T00:00:00.000Z",
  resolved_by_user_id: null,
  resolved_by_name: null,
  resolved_at: null,
};

const commentRow = {
  id: "c1",
  thread_id: "t1",
  shared_map_id: MAP_ID,
  author_user_id: "sub-alice",
  author_name: "Alice",
  body: "本文",
  created_at: "2026-12-11T00:00:01.000Z",
};

function joinedRow() {
  return {
    link_id: "link-id",
    link_shared_map_id: MAP_ID,
    link_token_hash: tokenHash(TOKEN, SECRET),
    map_permission: "comment",
    link_created_at: "2026-12-03T01:00:00.000Z",
    link_revoked_at: null,
    link_expires_at: null,
    map_id: MAP_ID,
    map_owner_user_id: "owner",
    map_local_map_id: "local",
    map_title: "地図",
    map_current_revision_id: "revision-id",
    map_created_at: "2026-11-01T00:00:00.000Z",
    map_updated_at: "2026-12-03T02:00:00.000Z",
  };
}

type QueryKind = "resolve" | "threads" | "comments";

/** 想定外の SQL は null（fetchImpl の中で throw すると D1QueryError("failed") に飲まれて間違いが隠れるため） */
function queryKind(sql: string): QueryKind | null {
  const normalized = sql.replace(/\s+/g, " ");
  if (normalized.includes("FROM share_comment_threads")) return "threads";
  if (normalized.includes("FROM share_comments")) return "comments";
  if (normalized.includes("share_links") && normalized.includes("shared_maps")) return "resolve";
  return null;
}

function rowsFor(kind: QueryKind): unknown[] {
  if (kind === "resolve") return [joinedRow()];
  if (kind === "threads") return [threadRow];
  return [commentRow];
}

function d1Response(results: unknown[]): Response {
  return new Response(
    JSON.stringify({ success: true, result: [{ results, success: true }], errors: [], messages: [] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

/** AbortSignal.timeout を、手元の AbortController の signal を返す spy に差し替える */
function mockTimeoutSignals() {
  const controllers: AbortController[] = [];
  const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const controller = new AbortController();
    controllers.push(controller);
    return controller.signal;
  });
  return {
    spy,
    /** その signal の時間切れを起こす（理由に秘密を混ぜ、外へ漏れないことも確かめる） */
    expireSignal(signal: AbortSignal | null | undefined) {
      controllers
        .find((controller) => controller.signal === signal)
        ?.abort(new DOMException(`timeout ${D1_CONFIG.apiToken}`, "TimeoutError"));
    },
  };
}

function rejectOnAbort(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (!signal) return;
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

/**
 * hanging の種類の SQL だけ応答が来ず（時間切れになる）、ほかは成功する D1 REST の偽 fetch。
 * hanging が null なら、どの SQL も成功する（対照）。
 * 呼び出しごとに { kind, signal } を calls へ記録する。想定外の SQL は unexpectedSql に記録する
 * （throw しない。throw は D1QueryError("failed") に飲まれて、テストが偶然通ってしまう）
 */
function setup(hanging: QueryKind | null, timeouts: ReturnType<typeof mockTimeoutSignals>) {
  const calls: Array<{ kind: QueryKind | null; signal: AbortSignal | null | undefined }> = [];
  const unexpectedSql: string[] = [];
  const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>((_input, init) => {
    const { sql } = JSON.parse(String(init?.body)) as { sql: string };
    const kind = queryKind(sql);
    calls.push({ kind, signal: init?.signal });
    if (kind === null) {
      unexpectedSql.push(sql);
      return Promise.resolve(d1Response([]));
    }
    if (kind === hanging) {
      queueMicrotask(() => timeouts.expireSignal(init?.signal));
      return rejectOnAbort(init?.signal);
    }
    return Promise.resolve(d1Response(rowsFor(kind)));
  });
  const d1 = createD1Client(D1_CONFIG, fetchImpl);
  const r2: R2Client = { putObject: jest.fn(), getObject: jest.fn(), deleteObject: jest.fn() };
  const store = createCloudflareShareStore(d1, r2);
  const commentStore = createCloudflareShareCommentStore(d1);
  return { fetchImpl, calls, unexpectedSql, store, commentStore };
}

function createService(store: ShareStore, commentStore: ShareCommentStore) {
  return createShareCommentService({
    store,
    commentStore,
    notificationService: createShareNotificationService({
      commentStore,
      notificationStore: createMemoryShareNotificationStore(),
    }),
    tokenSecret: SECRET,
    getSession: async () => null,
    getCommenter: async () => null,
    emailLinkOrigin: null,
  });
}

describe("コメント一覧（D1 の時間切れ・#115 と #114 の合成）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function resolveAndList(service: ReturnType<typeof createService>) {
    const access = await service.resolveAccess(
      { kind: "token", token: TOKEN },
      { requireActor: false },
    );
    expect(access.ok).toBe(true);
    if (!access.ok) throw new Error("resolveAccess failed");
    return service.list(access.value);
  }

  it("対照: どの D1 も時間切れにならなければ list は ok（storage-error の期待が空振りでないことの確認）", async () => {
    const timeouts = mockTimeoutSignals();
    const { fetchImpl, calls, unexpectedSql, store, commentStore } = setup(null, timeouts);
    const service = createService(store, commentStore);

    const listed = await resolveAndList(service);

    expect(listed.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(calls.map((call) => call.kind).sort()).toEqual(["comments", "resolve", "threads"]);
    expect(unexpectedSql).toEqual([]);
  });

  it.each(["threads", "comments"] as const)(
    "%s の D1 が時間切れになると、Promise.all の片方失敗で一覧全体が storage-error（秘密を含めない）",
    async (hanging) => {
      const timeouts = mockTimeoutSignals();
      const { fetchImpl, calls, unexpectedSql, store, commentStore } = setup(hanging, timeouts);
      const service = createService(store, commentStore);

      const listed = await resolveAndList(service);

      expect(listed).toEqual({ ok: false, reason: "storage-error" });
      expect(JSON.stringify(listed)).not.toContain(D1_CONFIG.apiToken);
      // 解決 1 + 一覧 2。D1 の 1 回ごとに、定数の値で新しい signal を作っている
      expect(fetchImpl).toHaveBeenCalledTimes(3);
      expect(timeouts.spy).toHaveBeenCalledTimes(3);
      for (const call of timeouts.spy.mock.calls) {
        expect(call).toEqual([D1_FETCH_TIMEOUT_MS]);
      }
      // 時間切れになったのは、止まらせた 1 本の signal だけ（ほかは中断されていない）
      expect(calls).toHaveLength(3);
      for (const call of calls) {
        expect(call.signal?.aborted).toBe(call.kind === hanging);
      }
      expect(calls.filter((call) => call.signal?.aborted)).toHaveLength(1);
      expect(unexpectedSql).toEqual([]);
    },
  );

  it("リンク解決の D1 が時間切れなら resolveAccess が storage-error で、一覧の D1 は呼ばれない", async () => {
    const timeouts = mockTimeoutSignals();
    const { fetchImpl, calls, unexpectedSql, store, commentStore } = setup("resolve", timeouts);
    const service = createService(store, commentStore);

    const access = await service.resolveAccess(
      { kind: "token", token: TOKEN },
      { requireActor: false },
    );

    expect(access).toEqual({ ok: false, reason: "storage-error" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.kind).toBe("resolve");
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(unexpectedSql).toEqual([]);
  });
});
```

- [x] `cd client && npx jest src/server/share/__tests__/shareCommentService.timeout.test.ts`。Task 2 の後なので緑になる。念のため RED を確かめるなら、`d1Client.ts` の `signal:` の行を一時的に消して赤を確認し、戻す（戻したことを再実行で確認する）。型エラーで落ちたら、`shareCommentService.listD1.test.ts` の `createService` / `setupD1` と引数の形を合わせる。

**(c) 配線: 実際の組み立て関数が signal 付きで fetch を呼ぶ（L-060）**

- [x] `externalFetchTimeoutWiring.test.ts` を新規に作る。`fetchImpl` を渡さない本番の組み立て（`createShareClientsFromConfig`・`createCollabRoomClientFromConfig`・`createResendEmailSender`）が、グローバル `fetch` へ signal 付きで呼ぶことを確かめる。組み立ては spy の設置後に行う（既定引数のグローバル `fetch` は組み立て時に読まれるため）。

```ts
/** @jest-environment node */

import { createCollabRoomClientFromConfig } from "@/server/collab/createCollabApiDeps";
import { createResendEmailSender } from "@/server/share/resendEmailSender";
import { createShareClientsFromConfig } from "@/server/share/shareConfig";
import {
  COLLAB_ROOM_FETCH_TIMEOUT_MS,
  D1_FETCH_TIMEOUT_MS,
  R2_FETCH_TIMEOUT_MS,
  RESEND_FETCH_TIMEOUT_MS,
} from "@/services/share/externalFetchTimeouts";

describe("外向き fetch のタイムアウトの配線（本番の組み立て・#115）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function setup() {
    const controllers: AbortController[] = [];
    const timeoutSpy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    // 実ネットワークに出さない。D1・R2・collab・Resend のどれにも成功する応答
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ success: true, result: [{ results: [], success: true }], errors: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    return { controllers, timeoutSpy, fetchSpy };
  }

  function lastInit(fetchSpy: jest.SpyInstance): RequestInit {
    return fetchSpy.mock.calls[fetchSpy.mock.calls.length - 1]![1] as RequestInit;
  }

  const shareConfig = {
    tokenSecret: "token-secret",
    d1: { accountId: "acct", apiToken: "api-token-secret", databaseId: "db" },
    r2: {
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "secretAccessKeyValue",
      bucket: "share-bucket",
      endpoint: "https://acct.r2.cloudflarestorage.com",
    },
  };

  it("createShareClientsFromConfig の D1 は D1 の定数、R2 は R2 の定数で signal を付ける", async () => {
    const { controllers, timeoutSpy, fetchSpy } = setup();
    const { d1, r2 } = createShareClientsFromConfig(shareConfig);

    await d1.exec("SELECT 1");
    expect(timeoutSpy).toHaveBeenLastCalledWith(D1_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);

    await r2.putObject("shares/a.json", new Uint8Array([1]));
    expect(timeoutSpy).toHaveBeenLastCalledWith(R2_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);
  });

  it("createCollabRoomClientFromConfig（serviceSecret あり）は共同編集の定数で signal を付ける", async () => {
    const { controllers, timeoutSpy, fetchSpy } = setup();
    const room = createCollabRoomClientFromConfig({
      wsOrigin: "https://collab.example.test",
      serviceSecret: "svc",
    });

    await room.seed("s1", new Uint8Array([1]));

    expect(timeoutSpy).toHaveBeenLastCalledWith(COLLAB_ROOM_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);
  });

  it("createResendEmailSender（fetchImpl 省略）は Resend の定数で signal を付ける", async () => {
    const { controllers, timeoutSpy, fetchSpy } = setup();
    const sender = createResendEmailSender({ apiKey: "re_test", from: "notify@example.com" });

    await sender.send({ to: "user@example.com", subject: "s", text: "t" });

    expect(timeoutSpy).toHaveBeenLastCalledWith(RESEND_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);
  });
});
```

- [x] `cd client && npx jest src/server/share/__tests__/externalFetchTimeoutWiring.test.ts src/server/share/__tests__/handleShareApi.test.ts`、`cd client && npx tsc --noEmit`。コミットはしない。

**完了条件:** 3 つのテストファイルが緑。呼び出し側（`shareService.ts` など）のコードは変えていない。調査で見つかった「既存の失敗に載らない呼び出し」があれば報告に書いてある。

---

### Task 7: ドキュメントと検証

**Files**

- 変更: `docs/architecture/overview.md`
- 変更: `docs/specifications/api.md`
- 変更: `ROADMAP.md`

**Interfaces（前タスクから）:** Task 1 の調査結果の「最大の経路」と最悪値（秒）。実装した定数の値（D1 8 秒、R2 10 秒、共同編集 10 秒、Resend 8 秒）。実装していない項目（本番の実測）は完了にしない。

**手順**

- [x] `docs/architecture/overview.md`: 閲覧・コメント一覧の D1 往復の段落（`#114` を述べている段落。末尾が「D1 は 4 回から 3 回（解決 1 + 一覧 2）になる。」）の直後に、新しい段落として次を挿入する。アンカーは `D1 は 4 回から 3 回（解決 1 + 一覧 2）になる。`（`grep -c` で 1 件であることを確認してから `Edit`）。

```markdown
D1・R2・共同編集 Worker・Resend への外向き fetch には、呼び出しごとに新しい `AbortSignal.timeout` を渡す（#115。値は `client/src/services/share/externalFetchTimeouts.ts` に集約し、D1 は 8 秒、R2 は 10 秒、共同編集 Worker は 10 秒、Resend は 8 秒）。時間切れは新しいエラー種別を足さず既存の失敗になる。D1 は `D1QueryError`（`failed`。`no-such-table` とは区別しない）、R2 は `r2-request-failed`（`getObject` の本文の読み込みも同じ）、共同編集は各メソッドの失敗理由（`seed-failed`・`export-failed`・`connection-count-failed`・`destroy-failed`。`export-empty` にはしない）、Resend は `resend-network-error`。共有・コメント API では従来どおりの 502 `storage-error` になり、メール送信の時間切れは握りつぶされてコメントとアプリ内通知の結果を変えない。リトライはしない。collab-worker（Worker 側）の外向き fetch は対象外。
```

- [x] `docs/architecture/overview.md`: 共同編集の節の API の箇条書き（末尾が「全員切断後 TTL 5 分で成果物退避。」）の末尾に追記する。アンカーは `全員切断後 TTL 5 分で成果物退避。`（1 件であることを確認）。

```markdown
 Node から Worker 管理 API への fetch（seed・export・connections・destroy）は 10 秒で打ち切り、時間切れは各メソッドの既存の失敗理由になる（`export-empty` にはしない。#115）。
```

- [x] `docs/specifications/api.md`: 共有コメントのエラー表の `storage-error` の行（`| \`storage-error\` | 502 | D1 / R2 の失敗（コメント用テーブル未作成を含む） |` で始まる行）の原因欄を次のように置き換える。

  - 置換前: `D1 / R2 の失敗（コメント用テーブル未作成を含む）`
  - 置換後: `D1 / R2 の失敗（コメント用テーブル未作成と、D1（8 秒）・R2（10 秒）の fetch の時間切れを含む）`
- [x] `docs/specifications/api.md` に共同編集の失敗理由（`seed-failed`・`export-failed`・`destroy-failed` など）を説明する箇所があるか `grep -n "seed-failed\|export-failed\|destroy-failed\|connection-count-failed" docs/specifications/api.md` で確かめる。事前の調査では該当なし。該当が見つかった場合だけ、その説明に「Worker への fetch の時間切れ（10 秒）も同じ理由になる」を 1 文足す。無ければ追加しない。
- [x] `ROADMAP.md`: 先頭の `最終更新: 2026-12-11` を `最終更新: 2026-12-12` にする。
- [x] `ROADMAP.md` の「現在地」に、#114 の行（`- #114（共有閲覧とコメント API の D1 往復をまとめる）が完了` で始まる行）の直後、`- Phase 26（視覚表現と資料添付）は**進行中**` の直前へ、次の 1 行を挿入する。アンカーは `本番のレイテンシ実測は未実施。\n- Phase 26（視覚表現と資料添付）`（`Edit` の old_string に使う）。`<…>` の部分は Task 1 の報告の値で置き換え、置き換え後に `<` が残っていないことを `grep` で確認する。

```markdown
- #115（D1・R2・共同編集 Worker・Resend への fetch にタイムアウトを入れる）が完了（ロードマップ外・かんばん #115）。4 つのクライアントの 9 箇所の fetch に、呼び出しごとの `AbortSignal.timeout` を渡した（定数は `client/src/services/share/externalFetchTimeouts.ts`: D1 8 秒、R2 10 秒、共同編集 Worker 10 秒、Resend 8 秒。環境変数にはしない）。時間切れは新しいエラー種別を足さず既存の失敗になる（D1 は `D1QueryError`（`failed`）、R2 は `r2-request-failed`（`getObject` の本文の読み込みも同じ `try` に入れた）、共同編集は `seed-failed`・`export-failed`・`connection-count-failed`・`destroy-failed`（`export-empty` にはしない）、Resend は `resend-network-error`）。共有・コメント API では 502 `storage-error`、メール送信は握りつぶし。最悪の待ち時間は、直列の呼び出しが最も多い経路（<経路名>）で <最悪値> 秒（<内訳>）で、これまでの約 300 秒（undici の既定）より短い。ホスティング側の関数の実行時間の上限は確かめていない。リトライと collab-worker 側の外向き fetch は対象外。client の Jest と `npm run verify` で確認済み。本番の実測（時間切れ率・レイテンシ）は未実施。
```

- [x] `grep -n "<経路名>\|<最悪値>\|<内訳>" ROADMAP.md` が空であること、`grep -c "^- #115" ROADMAP.md` が 1 であることを確認する。
- [x] `cd client && npm run verify` を実行し、成功を確認する（時間がかかる。失敗したら該当のテスト・型・lint を直してから再実行する）。
- [x] `git status` で、変更が本プランの Files に挙げたファイルだけであること、`.env.local` に触れていないことを確認する。コミットはしない。

**完了条件:** overview・api.md・ROADMAP が更新され、ROADMAP の最終更新が 2026-12-12 で #115 の行に最悪値の 1 文がある。`npm run verify` が成功する。

---

## Spec coverage

| 設計書の要件・方針 | Task |
| --- | --- |
| 要件 1: 定数 4 つを 1 ファイルに置き、他に数値を書かない | 1（定数）、2〜6（テストは定数を import） |
| 要件 2: D1 の signal、応答なし・本文停止の両方で `D1QueryError(failed)`、`no-such-table` にしない、秘密を含めない | 2 |
| 要件 3: R2 の signal（`signedRequest` 1 箇所）、`getObject` の `arrayBuffer()` を `try` に、404 は `null` | 3 |
| 要件 4: 共同編集 4 メソッド（export は GET / POST）、`export-failed`（`export-empty` にしない）、接続数の本文停止 | 4 |
| 要件 5: Resend の signal、`resend-network-error`、非 2xx はそのまま、no-op は fetch も signal も作らない | 5 |
| 要件 6: 正常系を変えない（既存テストが緑、SigV4 署名に signal を含めない） | 2〜5（既存テストを維持）、3（署名ヘッダーの確認） |
| 要件 7: 秘密を出さない（エラー・結果に載せない） | 2〜6（時間切れの理由に秘密を混ぜて漏れないことを確認） |
| 要件 8: テストでの確認と 3 文書の更新 | 2〜7 |
| テスト方針: spy で signal を差し替え、定数の値・同一性・呼び出しごとに新しいことを確認 | 2〜5 |
| テスト方針: `Promise.all` との合成（コメント一覧が `storage-error`） | 6(b) |
| リスク: 書き込み成功後のクライアント時間切れ、補償削除の失敗は握りつぶし（L-575） | 1（調査）、6(a) |
| リスク: 最悪の待ち時間の調査と ROADMAP への記録 | 1（調査）、7（ROADMAP） |
| L-060: 配線の確認 | 6(c) |
| 対象外（collab-worker、リトライ、環境変数、新エラー種別、ログ） | Global Constraints、7（文書に明記） |
