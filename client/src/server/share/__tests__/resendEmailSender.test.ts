/** @jest-environment node */

import { createResendEmailSender } from "@/server/share/resendEmailSender";
import { RESEND_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";

describe("createResendEmailSender", () => {
  it("2xx なら { ok: true } を返し Resend API に正しい body を送る", async () => {
    const calls: Array<{ url: string; method?: string; headers: HeadersInit | undefined; body: string }> =
      [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method,
        headers: init?.headers,
        body: String(init?.body),
      });
      return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
    };

    const sender = createResendEmailSender({
      apiKey: "re_test",
      from: "notify@example.com",
      fetchImpl,
    });
    const result = await sender.send({
      to: "user@example.com",
      subject: "返信がありました",
      text: "要約テキスト",
    });

    expect(result).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.resend.com/emails");
    expect(calls[0]?.method).toBe("POST");
    const headers = new Headers(calls[0]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer re_test");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      from: "notify@example.com",
      to: "user@example.com",
      subject: "返信がありました",
      text: "要約テキスト",
    });
  });

  it("401 など非 2xx なら throw せず { ok: false }", async () => {
    const sender = createResendEmailSender({
      apiKey: "re_test",
      from: "notify@example.com",
      fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
    });
    await expect(
      sender.send({ to: "user@example.com", subject: "s", text: "t" }),
    ).resolves.toEqual({ ok: false, reason: expect.any(String) });
  });

  it("ネットワーク失敗でも throw せず { ok: false }", async () => {
    const sender = createResendEmailSender({
      apiKey: "re_test",
      from: "notify@example.com",
      fetchImpl: async () => {
        throw new Error("network down");
      },
    });
    await expect(
      sender.send({ to: "user@example.com", subject: "s", text: "t" }),
    ).resolves.toEqual({ ok: false, reason: expect.any(String) });
  });

  it("未設定（apiKey/from 空、または enabled===false）はネットワークせず { ok: true }", async () => {
    const fetchImpl = jest.fn() as jest.MockedFunction<typeof fetch>;

    for (const options of [
      { apiKey: "", from: "notify@example.com", fetchImpl },
      { apiKey: "re_test", from: "", fetchImpl },
      { apiKey: "re_test", from: "notify@example.com", enabled: false as const, fetchImpl },
    ]) {
      fetchImpl.mockClear();
      const sender = createResendEmailSender(options);
      await expect(
        sender.send({ to: "user@example.com", subject: "s", text: "t" }),
      ).resolves.toEqual({ ok: true });
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });
});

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
