/** @jest-environment node */

import { R2_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
import { createR2Client } from "@/services/share/r2Client";

const config = {
  accessKeyId: "AKIAEXAMPLE",
  secretAccessKey: "secretAccessKeyValue",
  bucket: "share-bucket",
  endpoint: "https://acct.r2.cloudflarestorage.com",
};

describe("createR2Client", () => {
  it("putObject は SigV4 付き PUT を送り、秘密を URL に載せない", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const client = createR2Client(config, fetchImpl);
    const body = new TextEncoder().encode('{"nodes":[]}');

    await client.putObject("shares/map-1/rev-1.json", body, "application/json");

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://acct.r2.cloudflarestorage.com/share-bucket/shares/map-1/rev-1.json");
    expect(String(url)).not.toContain(config.secretAccessKey);
    expect(init.method).toBe("PUT");
    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/json");
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(headers["x-amz-content-sha256"]).toMatch(/^[a-f0-9]{64}$/);
    expect(headers["x-amz-date"]).toMatch(/^\d{8}T\d{6}Z$/);
    expect(Buffer.from(init.body as Buffer)).toEqual(Buffer.from(body));
  });

  it("getObject は 200 で本文を返し、404 は null", async () => {
    const payload = new TextEncoder().encode('{"ok":true}');
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(new Response(payload, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    const client = createR2Client(config, fetchImpl);

    const found = await client.getObject("shares/map-1/rev-1.json");
    const missing = await client.getObject("shares/missing.json");

    expect(found).toEqual(payload);
    expect(missing).toBeNull();
    expect(fetchImpl.mock.calls[0][1].method).toBe("GET");
    expect(fetchImpl.mock.calls[1][1].method).toBe("GET");
  });

  it("deleteObject は DELETE を送り、2xx なら成功する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const client = createR2Client(config, fetchImpl);

    await expect(client.deleteObject("shares/map-1/rev-1.json")).resolves.toBeUndefined();

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://acct.r2.cloudflarestorage.com/share-bucket/shares/map-1/rev-1.json");
    expect(init.method).toBe("DELETE");
    expect((init.headers as Record<string, string>).authorization).toMatch(/^AWS4-HMAC-SHA256 /);
  });

  it("非 2xx（404 以外の get 失敗含む）は固定文言で失敗する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response("nope", { status: 500 }));
    const client = createR2Client(config, fetchImpl);

    await expect(client.putObject("k", new Uint8Array([1]))).rejects.toThrow("r2-request-failed");
    await expect(client.getObject("k")).rejects.toThrow("r2-request-failed");
    await expect(client.deleteObject("k")).rejects.toThrow("r2-request-failed");
  });
});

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
      expire() {
        controllers[controllers.length - 1]!.abort(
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
