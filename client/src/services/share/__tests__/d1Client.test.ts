/** @jest-environment node */

import { createD1Client, D1QueryError, isD1MissingTableError } from "@/services/share/d1Client";
import { D1_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";

const config = {
  accountId: "acct-123",
  apiToken: "api-token-secret",
  databaseId: "db-uuid-456",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("createD1Client", () => {
  it("exec は D1 query REST へ sql と params を POST する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        result: [{ results: [{ id: "1" }], success: true }],
        errors: [],
        messages: [],
      }),
    );
    const client = createD1Client(config, fetchImpl);

    const result = await client.exec("SELECT * FROM users WHERE id = ?", ["1"]);

    expect(result).toEqual({
      results: [{ id: "1" }],
      meta: undefined,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acct-123/d1/database/db-uuid-456/query",
    );
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual(
      expect.objectContaining({
        Authorization: "Bearer api-token-secret",
        "Content-Type": "application/json",
      }),
    );
    expect(JSON.parse(String(init.body))).toEqual({
      sql: "SELECT * FROM users WHERE id = ?",
      params: ["1"],
    });
  });

  it("params 省略時は空配列を送る", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        result: [{ results: [], success: true }],
        errors: [],
        messages: [],
      }),
    );
    const client = createD1Client(config, fetchImpl);

    await client.exec("SELECT 1");

    expect(JSON.parse(String(fetchImpl.mock.calls[0][1].body))).toEqual({
      sql: "SELECT 1",
      params: [],
    });
  });

  it("success:false や非 2xx はエラーにする（秘密をメッセージに載せない）", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({ success: false, errors: [{ message: "bad" }], result: [] }, 400),
    );
    const client = createD1Client(config, fetchImpl);

    await expect(client.exec("SELECT 1")).rejects.toThrow("d1-query-failed");
  });

  it("ネットワーク失敗も固定文言で失敗する", async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new Error("ECONNRESET api-token-secret"));
    const client = createD1Client(config, fetchImpl);

    await expect(client.exec("SELECT 1")).rejects.toThrow("d1-query-failed");
  });

  /*
   * 失敗応答の形の根拠（L-059）:
   * Cloudflare API リファレンス「D1 > Database > Query D1 Database」の「Returns」節
   * （https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/query/ 、2026-11-27 確認）。
   * 応答は `{ success: boolean, errors: Array<{ code: number; message: string; documentation_url?; source? }>, messages, result }`。
   * 「no such table: <name>」という文言自体は公式ドキュメントに例が無く、SQLite のエラー文言（D1 は SQLite）を
   * `errors[].message` に載せる前提で判定する。大文字小文字・接頭辞（例: "D1_ERROR: "）の違いに備えて
   * 小文字化した部分一致にする。実環境の文言は手動テスト（Phase 38 の DDL 未実行環境で共有解除が成功）で確かめる。
   */
  describe("D1QueryError", () => {
    async function captureError(fetchImpl: jest.Mock): Promise<unknown> {
      const client = createD1Client(config, fetchImpl);
      try {
        await client.exec("DELETE FROM share_comments WHERE shared_map_id = ?", ["m1"]);
      } catch (error) {
        return error;
      }
      throw new Error("expected exec to throw");
    }

    it("errors[].message に no such table を含む失敗応答は kind が no-such-table（生メッセージは載せない）", async () => {
      const error = await captureError(
        jest.fn().mockResolvedValue(
          jsonResponse(
            {
              success: false,
              errors: [{ code: 7500, message: "no such table: share_comments: SQLITE_ERROR" }],
              messages: [],
              result: [],
            },
            400,
          ),
        ),
      );

      expect(error).toBeInstanceOf(D1QueryError);
      expect((error as D1QueryError).kind).toBe("no-such-table");
      expect((error as D1QueryError).message).toBe("d1-query-failed");
      expect((error as D1QueryError).name).toBe("D1QueryError");
      expect(isD1MissingTableError(error)).toBe(true);
    });

    it("大文字の接頭辞付きや 2 件目の errors でも no such table を判定する", async () => {
      const error = await captureError(
        jest.fn().mockResolvedValue(
          jsonResponse(
            {
              success: false,
              errors: [
                { code: 7500, message: 123 },
                { code: 7500, message: "D1_ERROR: No Such Table: share_comment_threads" },
              ],
              result: [],
            },
            400,
          ),
        ),
      );

      expect((error as D1QueryError).kind).toBe("no-such-table");
    });

    it("それ以外の失敗応答は kind が failed", async () => {
      const error = await captureError(
        jest.fn().mockResolvedValue(
          jsonResponse(
            { success: false, errors: [{ code: 7500, message: "no such column: foo" }], result: [] },
            400,
          ),
        ),
      );

      expect(error).toBeInstanceOf(D1QueryError);
      expect((error as D1QueryError).kind).toBe("failed");
      expect((error as D1QueryError).message).toBe("d1-query-failed");
      expect(isD1MissingTableError(error)).toBe(false);
    });

    it("errors が配列でない失敗応答は kind が failed", async () => {
      const error = await captureError(
        jest.fn().mockResolvedValue(
          jsonResponse({ success: false, errors: "no such table: share_comments" }, 400),
        ),
      );

      expect((error as D1QueryError).kind).toBe("failed");
    });

    it("2xx でも success が true でなければ kind が failed", async () => {
      const error = await captureError(
        jest.fn().mockResolvedValue(jsonResponse({ success: false, errors: [], result: [] })),
      );

      expect((error as D1QueryError).kind).toBe("failed");
    });

    it("fetch の例外は kind が failed（生メッセージを載せない）", async () => {
      const error = await captureError(
        jest.fn().mockRejectedValue(new Error("no such table: share_comments api-token-secret")),
      );

      expect(error).toBeInstanceOf(D1QueryError);
      expect((error as D1QueryError).kind).toBe("failed");
      expect((error as D1QueryError).message).toBe("d1-query-failed");
    });

    it("JSON でない本文は kind が failed", async () => {
      const error = await captureError(
        jest.fn().mockResolvedValue(new Response("no such table: share_comments", { status: 500 })),
      );

      expect(error).toBeInstanceOf(D1QueryError);
      expect((error as D1QueryError).kind).toBe("failed");
    });
  });

  describe("isD1MissingTableError", () => {
    it("D1QueryError 以外は false", () => {
      expect(isD1MissingTableError(new Error("no such table: share_comments"))).toBe(false);
      expect(isD1MissingTableError(null)).toBe(false);
      expect(isD1MissingTableError(new D1QueryError("failed"))).toBe(false);
      expect(isD1MissingTableError(new D1QueryError("no-such-table"))).toBe(true);
    });
  });
});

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
