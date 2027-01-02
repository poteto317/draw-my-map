import { jest } from "@jest/globals";
import { CollabRoom, type CollabEnv } from "../src/CollabRoom";
import { issueCollabTicket } from "../src/ticket";
import { Y } from "../src/yjsProtocol";

export const NOW = Date.UTC(2026, 11, 3);
export const SERVICE_SECRET = "s".repeat(32);
export const TICKET_SECRET = "t".repeat(32);
export const EVACUATE_URL = "https://api.example.test/evacuate";
export const DROP_URL = "https://api.example.test/drop";

/** 外から解決できる Promise。await の途中で止める・そこまで進んだと知らせるのに使う */
export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

export class TestSocket extends EventTarget {
  readonly accept = jest.fn();
  readonly send = jest.fn<(data: Uint8Array) => void>();
  readonly close = jest.fn<(code: number, reason: string) => void>();
  credential?: { userId: string; ticket: string };
  private onAuthResult?: () => void;

  constructor() {
    super();
    this.send.mockImplementation(() => this.onAuthResult?.());
    this.close.mockImplementation(() => this.onAuthResult?.());
  }

  message(data: unknown) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }

  async authenticate(
    userId: string,
    options: { linkId?: string; sessionId?: string; binary?: boolean; failSend?: boolean; secret?: string } = {},
  ) {
    const ticket = this.credential?.userId === userId ? this.credential.ticket : await issueCollabTicket(
      { sessionId: options.sessionId ?? "map", userId, linkId: options.linkId ?? null },
      options.secret ?? TICKET_SECRET,
    );
    if (options.failSend) {
      this.send.mockImplementationOnce(() => {
        this.onAuthResult?.();
        throw new Error("send failed");
      });
    }
    await new Promise<void>((resolve) => {
      this.onAuthResult = resolve;
      const text = `ticket:${ticket}`;
      this.message(options.binary ? new TextEncoder().encode(text).buffer : text);
    });
    this.onAuthResult = undefined;
  }
}

class TestWebSocketPair {
  readonly 0 = new TestSocket();
  readonly 1 = new TestSocket();

  constructor() {
    sockets.push(this[1]);
  }
}

export const sockets: TestSocket[] = [];
const NativeResponse = Response;

class UpgradeResponse extends NativeResponse {
  override readonly webSocket: WebSocket | null;

  constructor(body: BodyInit | null, init?: ResponseInit & { webSocket?: TestSocket }) {
    super(body, init?.status === 101 ? { ...init, status: 200 } : init);
    this.webSocket = init?.webSocket ? (init.webSocket as unknown as WebSocket) : null;
  }

  override get status() {
    return this.webSocket ? 101 : super.status;
  }
}

export function createRoom(options: Partial<CollabEnv> = {}, data = new Map<string, unknown>()) {
  let queue = Promise.resolve();
  const list = async ({ prefix = "" }: { prefix?: string } = {}) =>
    new Map([...data].filter(([key]) => key.startsWith(prefix)));
  // 本物と同じく、1 回に消せるのは 128 件まで。
  const remove = async (keys: string[]) => {
    if (keys.length > 128) throw new Error("too many keys");
    return keys.filter(key => data.delete(key)).length;
  };
  const storage = {
    transaction: jest.fn<(callback: (txn: unknown) => Promise<boolean>) => Promise<boolean>>()
      .mockImplementation(callback => {
        const result = queue.then(() => callback({
          list,
          delete: remove,
          put: async (key: string, value: number) => data.set(key, value),
        }));
        queue = result.then(() => {}, () => {});
        return result;
      }),
    get: async (key: string) => data.get(key),
    list,
    delete: jest.fn<(keys: string[]) => Promise<number>>().mockImplementation(remove),
    setAlarm: jest.fn<(deadline: number) => Promise<void>>().mockResolvedValue(),
    deleteAlarm: jest.fn<() => Promise<void>>().mockResolvedValue(),
    put: jest.fn<(key: string, update: Uint8Array) => Promise<void>>()
      .mockImplementation(async (key, value) => {
        if (typeof key === "string") data.set(key, value);
        else for (const [k, v] of Object.entries(key)) data.set(k, v);
      }),
  };
  const background: Promise<unknown>[] = [];
  const waitUntil = (task: Promise<unknown>) => { background.push(task); };
  const env: CollabEnv = {
    COLLAB_ROOM: {} as DurableObjectNamespace,
    TICKET_SECRET,
    SERVICE_SECRET,
    ...options,
  };
  const room = new CollabRoom({ storage, waitUntil } as unknown as DurableObjectState, env);

  function request(path: string, init?: RequestInit) {
    return room.fetch(new Request(`https://worker.example.test${path}`, init));
  }

  function admin(action: string, method = "GET", body?: Uint8Array) {
    return request(`/rooms/map/${action}`, {
      method,
      headers: { Authorization: `Bearer ${SERVICE_SECRET}` },
      body,
    });
  }

  function upgrade(ticket: string) {
    return request("/collab/map", { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": `dmm-v1, ticket.${ticket}` } });
  }

  async function open(userId = "editor", opts: NonNullable<Parameters<TestSocket["authenticate"]>[1]> & { ticket?: string } = {}) {
    const ticket = opts.ticket ?? await issueCollabTicket(
      { sessionId: opts.sessionId ?? "map", userId, linkId: opts.linkId ?? null },
      opts.secret ?? TICKET_SECRET,
    );
    const response = await upgrade(ticket);
    expect(response.status).toBe(101);
    expect(response.headers.get("Sec-WebSocket-Protocol")).toBe("dmm-v1");
    expect(response.webSocket).toBeInstanceOf(TestSocket);
    const server = sockets.at(-1)!;
    expect(server.accept).toHaveBeenCalledTimes(1);
    server.credential = { userId, ticket };
    return server;
  }

  return { room, env, storage, background, request, admin, open, upgrade };
}

export function makeUpdate(value: string) {
  const doc = new Y.Doc();
  doc.getMap("map").set("name", value);
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

const runtimeGlobals = {
  WebSocket: TestSocket,
  WebSocketPair: TestWebSocketPair,
  Response: UpgradeResponse,
};
const nativeDescriptors = Object.fromEntries(
  Object.keys(runtimeGlobals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);

export function registerRoomHooks() {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    // Node lacks WebSocketPair and its Response constructor rejects status 101.
    for (const [name, value] of Object.entries(runtimeGlobals)) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    for (const [name, descriptor] of Object.entries(nativeDescriptors)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    sockets.length = 0;
  });
}
