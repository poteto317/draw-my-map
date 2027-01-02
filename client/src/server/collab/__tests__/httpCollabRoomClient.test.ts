/** @jest-environment node */

import { createHttpCollabRoomClient } from "@/server/collab/httpCollabRoomClient";
import { COLLAB_ROOM_FETCH_TIMEOUT_MS } from "@/server/common/externalFetchTimeouts";

describe("httpCollabRoomClient", () => {
  it("seed は POST /rooms/:id/seed にバイナリを送り成功を返す", async () => {
    const calls: Array<{ url: string; method: string; auth?: string | null }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? "GET",
        auth: (init?.headers as Record<string, string>)?.Authorization ?? null,
      });
      return new Response(null, { status: 204 });
    };

    const client = createHttpCollabRoomClient({
      origin: "wss://collab.example.test",
      serviceSecret: "svc-secret",
      fetchImpl,
    });
    const body = new Uint8Array([1, 2, 3]);
    expect(await client.seed("s1", body)).toEqual({ ok: true });
    expect(calls[0]?.url).toBe("https://collab.example.test/rooms/s1/seed");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.auth).toBe("Bearer svc-secret");
  });

  it("seed 失敗は seed-failed", async () => {
    const client = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () => new Response(null, { status: 500 }),
    });
    expect(await client.seed("s1", new Uint8Array([1]))).toEqual({
      ok: false,
      reason: "seed-failed",
    });
  });

  it("export 成功・空・失敗を区別する", async () => {
    const okClient = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () =>
        new Response(new Uint8Array([9, 9]), {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        }),
    });
    const exported = await okClient.exportYjsUpdate("s1");
    expect(exported.ok).toBe(true);
    if (exported.ok) expect([...exported.value]).toEqual([9, 9]);

    const empty = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () => new Response(null, { status: 404 }),
    });
    expect(await empty.exportYjsUpdate("s1")).toEqual({
      ok: false,
      reason: "export-empty",
    });

    const fail = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () => new Response(null, { status: 500 }),
    });
    expect(await fail.exportYjsUpdate("s1")).toEqual({
      ok: false,
      reason: "export-failed",
    });
  });

  it("終了 update は認証付き POST で送り、旧 Worker の 404 でも GET に切り替えない", async () => {
    const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(new Response(null, { status: 404 }));
    const client = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl,
    });
    const bytes = Uint8Array.of(0, 255, 128);

    await expect(client.exportYjsUpdate("s1", bytes)).resolves.toEqual({
      ok: false, reason: "export-failed",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    const request = new Request(url, init);
    expect(request.url).toBe("https://collab.example.test/rooms/s1/export");
    expect(request.method).toBe("POST");
    expect(request.headers.get("authorization")).toBe("Bearer svc");
    expect(request.headers.get("content-type")).toBe("application/octet-stream");
    expect(new Uint8Array(await request.arrayBuffer())).toEqual(bytes);
  });

  it("getConnectionCount を返す", async () => {
    const client = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () =>
        new Response(JSON.stringify({ count: 3 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    expect(await client.getConnectionCount("s1")).toEqual({ ok: true, value: 3 });
  });

  it("getConnectionCount 失敗は fail-closed（0 に倒さない）", async () => {
    const httpFail = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () => new Response(null, { status: 500 }),
    });
    expect(await httpFail.getConnectionCount("s1")).toEqual({
      ok: false,
      reason: "connection-count-failed",
    });

    const badJson = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () =>
        new Response("{}", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    expect(await badJson.getConnectionCount("s1")).toEqual({
      ok: false,
      reason: "connection-count-failed",
    });

    const networkFail = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl: async () => {
        throw new Error("network");
      },
    });
    expect(await networkFail.getConnectionCount("s1")).toEqual({
      ok: false,
      reason: "connection-count-failed",
    });
  });

  it("Authorization ヘッダに ticket 平文を載せない（service secret のみ）", async () => {
    const headersSeen: string[] = [];
    const client = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc-only",
      fetchImpl: async (_input, init) => {
        const h = init?.headers as Record<string, string>;
        headersSeen.push(JSON.stringify(h));
        return new Response(null, { status: 204 });
      },
    });
    await client.seed("s1", new Uint8Array([1]));
    expect(headersSeen.join("")).toContain("Bearer svc-only");
    expect(headersSeen.join("")).not.toMatch(/ticket/i);
  });
});

describe("httpCollabRoomClient の要求と成功の条件", () => {
  type Room = ReturnType<typeof createHttpCollabRoomClient>;

  const AUTH = { Authorization: "Bearer svc" };
  const BINARY = { ...AUTH, "content-type": "application/octet-stream" };
  const bytes = Uint8Array.of(0, 255, 128);

  function setup(status: number) {
    const fetchImpl = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(async () => new Response(null, { status }));
    const room = createHttpCollabRoomClient({
      origin: "https://collab.example.test",
      serviceSecret: "svc",
      fetchImpl,
    });
    return { fetchImpl, room };
  }

  it.each<{
    name: string;
    invoke: (room: Room) => Promise<unknown>;
    action: string;
    init: RequestInit;
  }>([
    {
      name: "seed",
      invoke: (room) => room.seed("a/b", bytes),
      action: "seed",
      init: { method: "POST", headers: BINARY, body: Buffer.from(bytes) },
    },
    {
      name: "exportYjsUpdate（GET）",
      invoke: (room) => room.exportYjsUpdate("a/b"),
      action: "export",
      init: { method: "GET", headers: AUTH },
    },
    {
      name: "exportYjsUpdate（POST）",
      invoke: (room) => room.exportYjsUpdate("a/b", bytes),
      action: "export",
      init: { method: "POST", headers: BINARY, body: Buffer.from(bytes) },
    },
    {
      name: "getConnectionCount",
      invoke: (room) => room.getConnectionCount("a/b"),
      action: "connections",
      init: { method: "GET", headers: AUTH },
    },
    {
      name: "revokeLink",
      invoke: (room) => room.revokeLink("a/b", "link-1"),
      action: "revoke-link",
      init: { method: "POST", headers: AUTH, body: "link-1" },
    },
    {
      name: "destroyIfUnchanged",
      invoke: (room) => room.destroyIfUnchanged("a/b", bytes),
      action: "destroy-if-unchanged",
      init: { method: "POST", headers: AUTH, body: Buffer.from(bytes) },
    },
    {
      name: "purge",
      invoke: (room) => room.purge("a/b"),
      action: "purge",
      init: { method: "POST", headers: AUTH },
    },
  ])("$name の URL と init 全体", async ({ invoke, action, init }) => {
    const { fetchImpl, room } = setup(204);

    await invoke(room);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, actual] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`https://collab.example.test/rooms/a%2Fb/${action}`);
    expect(actual).toStrictEqual({
      ...init,
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });

  // 想定外の 2xx を「切断できた」とみなすと、文書とリンクを消す処理へ進む
  it.each([200, 500])("revokeLink と destroyIfUnchanged は %i を成功とみなさない", async (status) => {
    const { room } = setup(status);
    expect(await room.revokeLink("s1", "link-1")).toEqual({ ok: false, reason: "revoke-failed" });
    expect(await room.destroyIfUnchanged("s1", bytes)).toEqual({
      ok: false,
      reason: "destroy-failed",
    });
  });

  it("purge は 204 だけを成功とする", async () => {
    await expect(setup(204).room.purge("s1")).resolves.toEqual({ ok: true });
  });

  // 削除できていないルームを削除済みと記録すると、文書が残ったまま再試行されなくなる
  it.each([200, 404, 409, 503])("purge は %i を成功とみなさない", async (status) => {
    await expect(setup(status).room.purge("s1")).resolves.toEqual({ ok: false, reason: "purge-failed" });
  });
});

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
      name: "revokeLink",
      invoke: (room) => room.revokeLink("s1", "link-1"),
      failed: { ok: false, reason: "revoke-failed" },
    },
    {
      name: "destroyIfUnchanged",
      invoke: (room) => room.destroyIfUnchanged("s1", new Uint8Array([1])),
      failed: { ok: false, reason: "destroy-failed" },
    },
    {
      name: "purge",
      invoke: (room) => room.purge("s1"),
      failed: { ok: false, reason: "purge-failed" },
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
      expect(fetchImpl.mock.calls[0]![1]?.redirect).toBe("error");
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

  it.each(operations)("$name は同期で投げた例外も失敗の理由にする", async ({ invoke, failed }) => {
    const room = createRoom(() => {
      throw new Error("sync");
    });
    await expect(invoke(room)).resolves.toEqual(failed);
  });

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

it("認証付きで切断を依頼し、保存後の差異と通信障害を区別する", async () => {
  const calls: Request[] = [];
  const statuses = [204, 409, 503, 204];
  const client = createHttpCollabRoomClient({
    origin: "wss://example.test",
    serviceSecret: "svc",
    fetchImpl: async (input, init) => {
      calls.push(new Request(input, init));
      return new Response(null, { status: statuses.shift() });
    },
  });
  expect(await client.revokeLink("s", "old")).toEqual({ ok: true });
  expect(calls[0].url).toBe("https://example.test/rooms/s/revoke-link");
  expect(await calls[0].text()).toBe("old");
  const update = new Uint8Array([1, 2]);
  for (const reason of ["room-changed", "destroy-failed"]) {
    expect(await client.destroyIfUnchanged("s", update)).toEqual({ ok: false, reason });
  }
  expect(await client.destroyIfUnchanged("s", update)).toEqual({ ok: true });
  expect(calls[1].url).toBe("https://example.test/rooms/s/destroy-if-unchanged");
  expect(new Uint8Array(await calls[1].arrayBuffer())).toEqual(update);
  for (const call of calls) {
    expect(call.redirect).toBe("error");
    expect(call.method).toBe("POST");
    expect(call.headers.get("Authorization")).toBe("Bearer svc");
  }
});

it.each(["ws://room.test", "http://room.test", "https://user@room.test", "invalid"])(
  "本番で直接生成しても %s へ送らない", async (origin) => {
    const replacement = jest.replaceProperty(process, "env", { NODE_ENV: "production" });
    try {
      const fetchImpl = jest.fn();
      const room = createHttpCollabRoomClient({ origin, serviceSecret: "svc", fetchImpl });
      await room.getConnectionCount("s");
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      replacement.restore();
    }
  },
);
