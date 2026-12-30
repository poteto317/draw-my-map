import { jest } from "@jest/globals";
import { CollabRoom, type CollabEnv } from "../src/CollabRoom";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_EMPTY_ROOM_TTL_MS,
  COLLAB_MAX_AWARENESS_MESSAGE_BYTES,
  COLLAB_MAX_AWARENESS_STATE_NESTED,
  COLLAB_MAX_CONNECTIONS,
  COLLAB_MAX_DOC_BYTES,
  COLLAB_MAX_DOC_NESTED_VALUES,
  COLLAB_MAX_DOC_STRUCTS,
  COLLAB_MAX_MESSAGE_BYTES,
  COLLAB_MAX_STRUCT_VALUES,
  COLLAB_MAX_SYNC_STEP1_BYTES,
  COLLAB_MAX_TICKET_MESSAGE_BYTES,
  COLLAB_RECONNECT_GRACE_MS,
  MSG_AWARENESS,
  MSG_SYNC,
} from "../src/constants";
import { issueCollabTicket } from "../src/ticket";
import { COLLAB_WS_AUTH_TIMEOUT_MS } from "../src/wsAuthTimeout";
import {
  createAwareness,
  encodeAwarenessUpdate,
  encodeSyncStep1,
  encodeSyncUpdate,
  handleAwarenessMessage,
  handleSyncMessage,
  Y,
} from "../src/yjsProtocol";
import { scanUpdate } from "../src/yjsUpdateScan";

const NOW = Date.UTC(2026, 11, 3);
const SERVICE_SECRET = "s".repeat(32);
const TICKET_SECRET = "t".repeat(32);
const EVACUATE_URL = "https://api.example.test/evacuate";
const DROP_URL = "https://api.example.test/drop";

/** 外から解決できる Promise。await の途中で止める・そこまで進んだと知らせるのに使う */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

class TestSocket extends EventTarget {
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

const sockets: TestSocket[] = [];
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

function createRoom(options: Partial<CollabEnv> = {}, data = new Map<string, unknown>()) {
  let queue = Promise.resolve();
  const storage = {
    transaction: jest.fn<(callback: (txn: unknown) => Promise<boolean>) => Promise<boolean>>()
      .mockImplementation(callback => {
        const result = queue.then(() => callback({
          list: async ({ prefix }: { prefix: string }) => new Map([...data].filter(([key]) => key.startsWith(prefix))),
          delete: async (keys: string[]) => keys.forEach(key => data.delete(key)),
          put: async (key: string, value: number) => data.set(key, value),
        }));
        queue = result.then(() => {}, () => {});
        return result;
      }),
    get: async (key: string) => data.get(key),
    list: async ({ prefix }: { prefix: string }) => new Map([...data].filter(([key]) => key.startsWith(prefix))),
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
  const room = new CollabRoom({ storage, waitUntil } as unknown as DurableObjectState, {
    COLLAB_ROOM: {} as DurableObjectNamespace,
    TICKET_SECRET,
    SERVICE_SECRET,
    ...options,
  });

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

  return { room, storage, background, request, admin, open, upgrade };
}

function makeUpdate(value: string) {
  const doc = new Y.Doc();
  doc.getMap("map").set("name", value);
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

function readName(update: Uint8Array) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const value = doc.getMap("map").get("name");
  doc.destroy();
  return value;
}

const runtimeGlobals = {
  WebSocket: TestSocket,
  WebSocketPair: TestWebSocketPair,
  Response: UpgradeResponse,
};
const nativeDescriptors = Object.fromEntries(
  Object.keys(runtimeGlobals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);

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

describe("CollabRoom の管理リクエスト", () => {
  it("認証と HTTP メソッドを検証し、Yjs 文書を seed/export する", async () => {
    const { request, admin } = createRoom();
    await expect(request("/rooms/map/export")).resolves.toMatchObject({ status: 401 });
    await expect(request("/rooms/map/export", {
      headers: { Authorization: "Bearer wrongxx" },
    })).resolves.toMatchObject({ status: 401 });
    await expect(request("/rooms")).resolves.toMatchObject({ status: 404 });
    await expect(request("/collab")).resolves.toMatchObject({ status: 404 });
    await expect(request("/collab/map")).resolves.toMatchObject({ status: 404 });
    for (const action of ["seed", "destroy", "unknown"]) {
      await expect(admin(action)).resolves.toMatchObject({ status: 404 });
    }
    for (const action of ["connections"]) {
      await expect(admin(action, "POST")).resolves.toMatchObject({ status: 404 });
    }
    await expect(admin("seed", "POST")).resolves.toMatchObject({ status: 400 });

    // Yjs は空文書も有効な update としてシリアライズする。
    const emptyDoc = new Y.Doc();
    const empty = await admin("export");
    expect(empty.status).toBe(200);
    expect(new Uint8Array(await empty.arrayBuffer())).toEqual(Y.encodeStateAsUpdate(emptyDoc));
    emptyDoc.destroy();

    await expect(admin("seed", "POST", makeUpdate("Seed"))).resolves.toMatchObject({ status: 204 });
    const result = await admin("export");
    expect(result.headers.get("content-type")).toBe("application/octet-stream");
    expect(readName(new Uint8Array(await result.arrayBuffer()))).toBe("Seed");
  });

  it("終了時は未着の削除・編集を適用し、既着の別参加者の編集と一緒に export する", async () => {
    const { admin, open } = createRoom();
    const owner = new Y.Doc();
    const participant = new Y.Doc();
    const result = new Y.Doc();
    try {
      const ownerMap = owner.getMap("map");
      ownerMap.set("remove", "old");
      const seed = Y.encodeStateAsUpdate(owner);
      await admin("seed", "POST", seed);
      Y.applyUpdate(participant, seed);
      const socket = await open("participant");
      await socket.authenticate("participant");
      participant.getMap("map").set("participant-edit", "already sent");
      const participantUpdate = Y.encodeStateAsUpdate(participant);
      socket.message(encodeSyncUpdate(participantUpdate));
      socket.send.mockClear();

      ownerMap.delete("remove");
      ownerMap.set("owner-edit", "not yet sent");
      const update = Y.encodeStateAsUpdate(owner);
      const response = await admin("export", "POST", update);
      expect(response.status).toBe(200);
      const exported = new Uint8Array(await response.arrayBuffer());
      Y.applyUpdate(result, exported);
      expect(result.getMap("map").toJSON()).toEqual({
        "participant-edit": "already sent",
        "owner-edit": "not yet sent",
      });
      expect(socket.send).toHaveBeenCalledTimes(1);
      const retry = await admin("export", "POST", update);
      expect(new Uint8Array(await retry.arrayBuffer())).toEqual(exported);
      expect(socket.send).toHaveBeenCalledTimes(1);
    } finally {
      owner.destroy();
      participant.destroy();
      result.destroy();
    }
  });

  it("終了 update が未認証・空・不正・上限超過なら適用しない", async () => {
    const { admin, request } = createRoom();
    await admin("seed", "POST", makeUpdate("original"));
    await expect(request("/rooms/map/export", {
      method: "POST",
      body: makeUpdate("not authorized"),
    })).resolves.toMatchObject({ status: 401 });
    await expect(admin("export", "POST")).resolves.toMatchObject({ status: 400 });
    await expect(admin("export", "POST", Uint8Array.of(255))).resolves.toMatchObject({ status: 400 });
    await expect(admin("export", "POST", new Uint8Array(COLLAB_MAX_MESSAGE_BYTES + 1)))
      .resolves.toMatchObject({ status: 413 });
    expect(readName(new Uint8Array(await (await admin("export")).arrayBuffer()))).toBe("original");
  });

  it("手動破棄で接続を閉じて seed/export/再接続を拒否する", async () => {
    const { admin, open, request, storage } = createRoom();
    const editor = await open("editor", { binary: true });
    await editor.authenticate("editor", { binary: true });
    const broken = await open();
    broken.close.mockImplementationOnce(() => { throw new Error("close failed"); });
    const pending = await open();

    await expect(admin("destroy", "POST")).resolves.toMatchObject({ status: 204 });
    for (const socket of [editor, broken, pending]) {
      expect(socket.close).toHaveBeenCalledWith(1000, "room-ended");
    }
    await expect(admin("export")).resolves.toMatchObject({ status: 404 });
    await expect(admin("seed", "POST", makeUpdate("too late"))).resolves.toMatchObject({ status: 410 });
    await expect(request("/collab/map", { headers: { Upgrade: "websocket" } }))
      .resolves.toMatchObject({ status: 410 });
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 0 });
    expect(storage.put).not.toHaveBeenCalledWith("evacuatedUpdate", expect.anything());
  });

  it("既に開いていたソケットの認証を破棄後に拒否する", async () => {
    const { admin, open } = createRoom();
    const pending = await open("late");
    await admin("destroy", "POST");
    await pending.authenticate("late");
    expect(pending.close).toHaveBeenLastCalledWith(4410, "room-gone");
    expect(pending.send).not.toHaveBeenCalled();
  });
});

describe("CollabRoom の WebSocket", () => {
  it("無効なデータを無視し、ticket の形式・署名・期限・セッションを検証する", async () => {
    const { open } = createRoom();
    const invalid = await open();
    invalid.message({ unsupported: true });
    expect(invalid.close).not.toHaveBeenCalled();
    invalid.message(new TextEncoder().encode("not a ticket"));
    expect(invalid.close).toHaveBeenCalledWith(4401, "unauthorized");
    invalid.dispatchEvent(new Event("error"));

    const { upgrade } = createRoom();
    const claims = { sessionId: "map", userId: "editor", linkId: null };
    const rejectedTickets = [
      await issueCollabTicket({ ...claims, sessionId: "other" }, TICKET_SECRET),
      await issueCollabTicket(claims, "wrong-signing-key"),
      await issueCollabTicket({ ...claims, exp: 1 }, TICKET_SECRET),
    ];
    for (const ticket of rejectedTickets) {
      expect((await upgrade(ticket)).status).toBe(401);
    }

    jest.advanceTimersByTime(COLLAB_WS_AUTH_TIMEOUT_MS);
    expect(invalid.close).toHaveBeenCalledTimes(1);
  });

  it("接続上限と認証期限を適用し、認証済み接続を維持する", async () => {
    const { open, admin } = createRoom();
    const active = [];
    for (let index = 0; index < COLLAB_MAX_CONNECTIONS; index++) {
      const socket = await open(`editor-${index}`);
      await socket.authenticate(`editor-${index}`);
      active.push(socket);
    }
    const extra = await open("extra");
    await extra.authenticate("extra");
    expect(extra.close).toHaveBeenCalledWith(4429, "too-many-connections");
    const pending = await open();
    jest.advanceTimersByTime(COLLAB_WS_AUTH_TIMEOUT_MS - 1);
    expect(pending.close).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(pending.close).toHaveBeenCalledWith(4401, "unauthorized");
    for (const socket of active) {
      expect(socket.close).not.toHaveBeenCalled();
    }
    await expect((await admin("connections")).json()).resolves.toEqual({ count: COLLAB_MAX_CONNECTIONS });
  });

  it("別のチケットでも同じ利用者の 5 本目だけを 4429 で閉じ、既存の 4 本は配信を続ける", async () => {
    const { open, admin } = createRoom();
    async function connect(linkId?: string) {
      const socket = await open("editor", { linkId });
      await socket.authenticate("editor");
      return socket;
    }

    const active = [await connect(), await connect("a"), await connect("b"), await connect("c")];
    for (const socket of active) {
      expect(socket.send).toHaveBeenCalledTimes(1);
      socket.send.mockClear();
    }
    const extra = await connect("d");
    expect(extra.close).toHaveBeenCalledWith(4429, "too-many-connections");
    extra.dispatchEvent(new Event("close"));
    extra.dispatchEvent(new Event("error"));
    const retry = await connect();
    expect(retry.close).toHaveBeenCalledWith(4429, "too-many-connections");
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 1 });

    active[0].message(encodeSyncUpdate(makeUpdate("continued")));
    for (const socket of active) expect(socket.close).not.toHaveBeenCalled();
    for (const receiver of active.slice(1)) expect(receiver.send).toHaveBeenCalledTimes(1);
    expect(extra.send).not.toHaveBeenCalled();
    expect(retry.send).not.toHaveBeenCalled();

    active[0].dispatchEvent(new Event("close"));
    const replacement = await connect("d");
    expect(replacement.send).toHaveBeenCalledTimes(1);
    expect(replacement.close).not.toHaveBeenCalled();
    expect((await connect()).close).toHaveBeenCalledWith(4429, "too-many-connections");
  });

  it("文書と awareness を配信し、未認証ソケットと seed を配信対象から外す", async () => {
    const { open, admin } = createRoom();
    const sender = await open("sender");
    const receiver = await open("receiver");
    const pending = await open();
    const broken = await open("broken", { failSend: true });
    await sender.authenticate("sender");
    await broken.authenticate("broken", { failSend: true });
    await receiver.authenticate("receiver");
    expect(console.log).toHaveBeenCalledWith("ws-sync-send-failed");

    const peerDoc = new Y.Doc();
    const peerAwareness = createAwareness(peerDoc);
    expect(handleSyncMessage(peerDoc, sender.send.mock.calls[0][0])).not.toBeNull();
    sender.send.mockClear();
    receiver.send.mockClear();
    const seed = makeUpdate("Seed");
    await admin("seed", "POST", seed);
    expect(receiver.send).not.toHaveBeenCalled();

    Y.applyUpdate(peerDoc, seed);
    peerDoc.getMap("map").set("name", "Socket");

    broken.send.mockImplementationOnce(() => { throw new Error("broadcast failed"); });
    sender.message(encodeSyncUpdate(Y.encodeStateAsUpdate(peerDoc)));
    expect(receiver.send).toHaveBeenCalledTimes(1);
    const replica = new Y.Doc();
    Y.applyUpdate(replica, seed);
    const broadcast = receiver.send.mock.calls[0][0];
    expect(sender.send).not.toHaveBeenCalled();
    expect(handleSyncMessage(replica, broadcast)).toBeNull();
    expect(replica.getMap("map").get("name")).toBe("Socket");
    replica.destroy();
    expect(pending.send).not.toHaveBeenCalled();

    const source = new Y.Doc();
    const awareness = createAwareness(source);
    awareness.setLocalState({ name: "Editor" });
    sender.message(encodeAwarenessUpdate(awareness, [source.clientID]));
    expect(receiver.send).toHaveBeenCalledTimes(2);
    const presence = receiver.send.mock.calls[1][0];
    expect(sender.send).not.toHaveBeenCalled();
    handleAwarenessMessage(peerAwareness, presence);
    expect(peerAwareness.getStates().get(source.clientID)).toEqual({ name: "Editor" });

    sender.send.mockClear();
    sender.message(encodeSyncStep1(peerDoc));
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(handleSyncMessage(peerDoc, sender.send.mock.calls[0][0])).toBeNull();
    sender.send.mockImplementationOnce(() => { throw new Error("reply failed"); });
    sender.message(encodeSyncStep1(peerDoc));
    sender.message(Uint8Array.of(99));
    expect(sender.send).toHaveBeenCalledTimes(2);

    peerDoc.destroy();
    source.destroy();
  });

  it("ユーザー単位の更新制限を適用し、窓が過ぎると再開する", async () => {
    const { open } = createRoom();
    const sender = await open("sender");
    const receiver = await open("receiver");
    await sender.authenticate("sender");
    await receiver.authenticate("receiver");
    sender.send.mockClear();
    receiver.send.mockClear();
    const doc = new Y.Doc();
    const awareness = createAwareness(doc);
    const step1 = encodeSyncStep1(doc);

    for (let count = 0; count <= COLLAB_DOC_UPDATE_LIMIT.limit; count++) {
      sender.message(step1);
    }
    expect(sender.send).toHaveBeenCalledTimes(COLLAB_DOC_UPDATE_LIMIT.limit);
    receiver.message(step1);
    expect(receiver.send).toHaveBeenCalledTimes(1);
    receiver.send.mockClear();

    for (let count = 0; count <= COLLAB_AWARENESS_UPDATE_LIMIT.limit; count++) {
      awareness.setLocalState({ count });
      sender.message(encodeAwarenessUpdate(awareness, [doc.clientID]));
    }
    expect(receiver.send).toHaveBeenCalledTimes(COLLAB_AWARENESS_UPDATE_LIMIT.limit);

    const otherDoc = new Y.Doc();
    const otherAwareness = createAwareness(otherDoc);
    otherAwareness.setLocalState({ name: "Other editor" });
    const otherPresence = encodeAwarenessUpdate(otherAwareness, [otherDoc.clientID]);
    sender.send.mockClear();
    receiver.message(otherPresence);
    expect(sender.send.mock.calls[0][0]).toEqual(otherPresence);
    otherDoc.destroy();

    sender.send.mockClear();
    receiver.send.mockClear();
    jest.setSystemTime(NOW + COLLAB_DOC_UPDATE_LIMIT.windowMs);
    sender.message(step1);
    expect(sender.send).toHaveBeenCalledTimes(1);
    awareness.setLocalState({ count: "after window" });
    sender.message(encodeAwarenessUpdate(awareness, [doc.clientID]));
    expect(receiver.send).toHaveBeenCalledTimes(1);
    doc.destroy();
  });
});

describe("CollabRoom の脱落通知", () => {
  async function roomAfterGrace(users: string[], elapsed = COLLAB_RECONNECT_GRACE_MS) {
    const context = createRoom({ PARTICIPANT_DROP_URL: DROP_URL, ARTIFACT_EVACUATE_URL: EVACUATE_URL });
    for (const id of users) {
      const socket = await openAs(context.open, id);
      socket.dispatchEvent(new Event("close"));
    }
    jest.setSystemTime(NOW + elapsed);
    context.storage.setAlarm.mockClear();
    context.storage.deleteAlarm.mockClear();
    expect(context.background).toHaveLength(0);

    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    function recipients() {
      return post.mock.calls.map(([, init]) => new Headers(init?.headers).get("x-collab-user-id"));
    }
    return { ...context, post, recipients };
  }

  /** 2 人とも猶予を過ぎた状態から、通知先の応答を個別に制御する。 */
  async function holdTwoDrops(elapsed = COLLAB_RECONNECT_GRACE_MS) {
    const context = await roomAfterGrace(["a", "b"], elapsed);
    const started = deferred();
    const first = deferred<Response>();
    const second = deferred<Response>();
    context.post
      .mockImplementationOnce(() => {
        started.resolve();
        return first.promise;
      })
      .mockImplementationOnce(() => second.promise);
    function release() {
      first.resolve(new Response(null, { status: 503 }));
      second.resolve(new Response(null, { status: 204 }));
    }
    return { ...context, started: started.promise, first, second, release };
  }

  it.each([
    { users: ["a", "b"], expected: ["b"] },
    { users: ["a"], expected: [] },
  ])(
    "猶予切れの $users のうち a が alarm より先に再参加したら、a は次の猶予切れでだけ通知する",
    async ({ users, expected }) => {
      const { open, room, background, recipients } = await roomAfterGrace(users);
      const socket = await openAs(open, "a");
      await Promise.all(background);
      expect(socket.close).not.toHaveBeenCalled();
      expect(recipients()).toEqual(expected);
      expect(background).toHaveLength(expected.length ? 1 : 0);

      socket.dispatchEvent(new Event("close"));
      await room.alarm();
      expect(recipients()).toEqual(expected);
      jest.setSystemTime(Date.now() + COLLAB_RECONNECT_GRACE_MS);
      await room.alarm();
      await room.alarm();
      expect(recipients()).toEqual([...expected, "a"]);
    },
  );

  it.each([false, true])(
    "通知を待たずに初回同期と alarm 解除を行い、切断後は再送しない（同期送信例外=%s）",
    async (failSend) => {
      const { room, open, admin, storage, background, started, second, recipients, release } =
        await holdTwoDrops();
      const socket = await open("new");
      const auth = socket.authenticate("new", { failSend });
      try {
        await started;
        await flushMicrotasks();
        expect(socket.send).toHaveBeenCalledTimes(1);
        expect(socket.send.mock.calls[0][0].slice(0, 2))
          .toEqual(Uint8Array.of(MSG_SYNC, syncProtocol.messageYjsSyncStep1));
        if (failSend) expect(console.log).toHaveBeenCalledWith("ws-sync-send-failed");
        expect(storage.deleteAlarm).toHaveBeenCalledTimes(1);
        expect(recipients()).toEqual(["a", "b"]);
        expect(background).toHaveLength(1);
        const completed = jest.fn();
        void background[0].then(completed);
        socket.dispatchEvent(new Event("close"));
        second.resolve(new Response(null, { status: 204 }));
        await flushMicrotasks();
        expect(console.log).toHaveBeenCalledWith("participant-drop-ok");
        expect(completed).not.toHaveBeenCalled();
      } finally {
        release();
        await Promise.all([auth, ...background]);
      }
      expect(console.log).toHaveBeenCalledWith("participant-drop-failed");
      expect(socket.send).toHaveBeenCalledTimes(1);
      expect(storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + COLLAB_RECONNECT_GRACE_MS);
      await expect((await admin("connections")).json()).resolves.toEqual({ count: 1 });
      await room.alarm();
      expect(recipients()).toEqual(["a", "b"]);
      expect(background).toHaveLength(1);
    },
  );

  it("人数照会は通知の完了を待たず、次の照会や alarm は同じ脱落を取り出さない", async () => {
    const { room, admin, background, started, first, recipients, release } = await holdTwoDrops();
    const counted = jest.fn();
    const request = admin("connections").then(response => response.json()).then(counted);
    try {
      await started;
      await jest.advanceTimersByTimeAsync(0);
      expect(counted).toHaveBeenCalledWith({ count: 0 });
      expect(recipients()).toEqual(["a", "b"]);
      expect(background).toHaveLength(1);
      const completed = jest.fn();
      void background[0].then(completed);
      first.resolve(new Response(null, { status: 503 }));
      const repeated = jest.fn();
      void Promise.all([admin("connections"), room.alarm()]).then(repeated);
      await jest.advanceTimersByTimeAsync(0);
      expect(console.log).toHaveBeenCalledWith("participant-drop-failed");
      expect(completed).not.toHaveBeenCalled();
      expect(repeated).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await Promise.all([request, ...background]);
    }
    expect(recipients()).toEqual(["a", "b"]);
    expect(background).toHaveLength(1);
    expect(console.log).toHaveBeenCalledWith("participant-drop-ok");
  });

  it.each([false, true])(
    "alarm は 1 件目が失敗しても全員の通知後に再予約または退避する（空室 TTL 到達=%s）",
    async (expired) => {
      const elapsed = expired ? COLLAB_EMPTY_ROOM_TTL_MS : COLLAB_RECONNECT_GRACE_MS;
      const { room, storage, background, started, first, post, recipients, release } =
        await holdTwoDrops(elapsed);
      const completed = jest.fn();
      const alarm = room.alarm().then(completed);
      try {
        await started;
        expect(recipients()).toEqual(["a", "b"]);
        first.reject(new Error("network down"));
        await flushMicrotasks();
        expect(console.log).toHaveBeenCalledWith("participant-drop-failed");
        expect(completed).not.toHaveBeenCalled();
        expect(post).toHaveBeenCalledTimes(2);
        expect(storage.setAlarm).not.toHaveBeenCalled();
        expect(storage.deleteAlarm).not.toHaveBeenCalled();
      } finally {
        release();
        await alarm;
      }
      expect(background).toHaveLength(0);
      expect(console.log).toHaveBeenCalledWith("participant-drop-ok");
      if (expired) {
        expect(post).toHaveBeenNthCalledWith(3, EVACUATE_URL, expect.anything());
      } else {
        expect(storage.setAlarm).toHaveBeenCalledWith(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      }
    },
  );
});

describe("CollabRoom の alarm", () => {
  const invalidTargets = ["http://api.test", "http://localhost", "https://user@api.test", "invalid"];

  it.each(invalidTargets)("不正な %s への通知を省略して枠を解放する", async (url) => {
    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
    const { room, open, admin } = createRoom({ PARTICIPANT_DROP_URL: url });
    const owner = await open("owner");
    await owner.authenticate("owner");
    const editor = await open("editor");
    await editor.authenticate("editor");
    owner.dispatchEvent(new Event("close"));
    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    await room.alarm();
    expect(post).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith("participant-drop-misconfigured");
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 1 });
  });

  it.each(invalidTargets)("不正な %s に退避せず保存する", async (url) => {
    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
    const { room, storage } = createRoom({ ARTIFACT_EVACUATE_URL: url });
    await room.alarm();
    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    await room.alarm();
    expect(post).not.toHaveBeenCalled();
    expect(storage.put).toHaveBeenCalledWith("evacuatedUpdate", expect.any(Uint8Array));
  });

  it.each([true, false])("再接続猶予を消化し、脱落通知を一度だけ送る（成功=%s）", async (ok) => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: ok ? 204 : 500 }));
    const { room, open, admin, storage } = createRoom({ PARTICIPANT_DROP_URL: DROP_URL });
    const owner = await open("owner");
    await owner.authenticate("owner");
    const editor = await open("editor");
    await editor.authenticate("editor");
    owner.dispatchEvent(new Event("close"));
    expect(storage.setAlarm).toHaveBeenLastCalledWith(NOW + COLLAB_RECONNECT_GRACE_MS);
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 2 });

    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    await room.alarm();
    expect(fetchMock).toHaveBeenCalledWith(DROP_URL, {
      signal: expect.any(AbortSignal),
      redirect: "error",
      method: "POST",
      headers: {
        Authorization: `Bearer ${SERVICE_SECRET}`,
        "x-collab-session-id": "map",
        "x-collab-user-id": "owner",
      },
    });
    expect(console.log).toHaveBeenCalledWith(ok ? "participant-drop-ok" : "participant-drop-failed");
    expect(storage.deleteAlarm).toHaveBeenCalled();
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 1 });
    await room.alarm();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("5 本目の拒否が他の利用者の猶予期限と重なっても alarm を残し、脱落を一度だけ通知する", async () => {
    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const { room, open, storage } = createRoom({ PARTICIPANT_DROP_URL: DROP_URL });
    for (let i = 0; i < 4; i++) {
      expect((await openAs(open, "a")).close).not.toHaveBeenCalled();
    }
    const leaving = await openAs(open, "b");
    leaving.dispatchEvent(new Event("close"));
    const deadline = NOW + COLLAB_RECONNECT_GRACE_MS;
    expect(storage.setAlarm).toHaveBeenLastCalledWith(deadline);
    storage.deleteAlarm.mockClear();

    jest.setSystemTime(deadline);
    const extra = await openAs(open, "a");
    expect(extra.close).toHaveBeenCalledWith(4429, "too-many-connections");
    expect(storage.deleteAlarm).not.toHaveBeenCalled();
    expect(storage.setAlarm).toHaveBeenLastCalledWith(deadline);
    expect(post).not.toHaveBeenCalled();

    await room.alarm();
    expect(post).toHaveBeenCalledWith(DROP_URL, expect.objectContaining({
      headers: expect.objectContaining({ "x-collab-user-id": "b" }),
    }));
    await room.alarm();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each(["ok", "http-failure", "network-failure", "local", "local-failure"])(
    "空室 TTL の退避成功後だけルームを破棄する（%s）",
    async (outcome) => {
      const local = outcome.startsWith("local");
      const fetchMock = jest.spyOn(globalThis, "fetch");
      if (outcome === "network-failure") {
        fetchMock.mockRejectedValue(new Error("network down"));
      } else {
        fetchMock.mockResolvedValue(new Response(null, { status: outcome === "http-failure" ? 503 : 204 }));
      }
      const { room, open, admin, storage } = createRoom({
        ARTIFACT_EVACUATE_URL: local ? undefined : EVACUATE_URL,
      });
      const editor = await open("editor");
      await editor.authenticate("editor");
      await admin("seed", "POST", makeUpdate("Archived"));
      editor.dispatchEvent(new Event("error"));
      storage.put.mockClear();
      if (outcome === "local-failure") {
        storage.put.mockRejectedValueOnce(new Error("storage down"));
      }
      jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
      await room.alarm();
      expect(console.log).toHaveBeenCalledWith("participant-drop-misconfigured");
      expect(storage.setAlarm).toHaveBeenLastCalledWith(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storage.put).not.toHaveBeenCalledWith("evacuatedUpdate", expect.anything());

      jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      const pending = await open();
      await room.alarm();
      if (outcome.endsWith("-failure")) {
        expect(pending.close).not.toHaveBeenCalled();
        expect(readName(new Uint8Array(await (await admin("export")).arrayBuffer()))).toBe("Archived");
        expect(storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + 60_000);
        fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

        jest.setSystemTime(Date.now() + 60_000);
        await room.alarm();
      }
      expect(pending.close).toHaveBeenCalledWith(1000, "room-ttl");
      await expect(admin("export")).resolves.toMatchObject({ status: 404 });
      if (local) {
        expect(fetchMock).not.toHaveBeenCalled();
        expect(storage.put).toHaveBeenCalledWith("evacuatedUpdate", expect.any(Uint8Array));
        expect(readName(storage.put.mock.calls[0][1])).toBe("Archived");
        expect(console.log).toHaveBeenCalledWith(outcome === "local" ? "evacuate-stored" : "evacuate-store-failed");
      } else {
        expect(storage.put).not.toHaveBeenCalledWith("evacuatedUpdate", expect.anything());
        expect(fetchMock).toHaveBeenCalledWith(EVACUATE_URL, {
          signal: expect.any(AbortSignal),
          redirect: "error",
          method: "POST",
          headers: {
            Authorization: `Bearer ${SERVICE_SECRET}`,
            "content-type": "application/octet-stream",
            "x-collab-session-id": "map",
          },
          body: expect.any(Uint8Array),
        });
        expect(readName(fetchMock.mock.calls[0][1]!.body as Uint8Array)).toBe("Archived");
        expect(console.log).toHaveBeenCalledWith(outcome === "ok" ? "evacuate-ok" : "evacuate-failed");
      }
    },
  );

  it("接続履歴のないルームは最初の alarm から TTL を計り、空の Yjs 文書を退避する", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));
    const { room, storage, request } = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
    await room.alarm();
    expect(storage.setAlarm).toHaveBeenLastCalledWith(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    expect(fetchMock).not.toHaveBeenCalled();

    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    await room.alarm();
    const empty = new Y.Doc();
    expect(fetchMock).toHaveBeenCalledWith(EVACUATE_URL, {
      signal: expect.any(AbortSignal),
      redirect: "error",
      method: "POST",
      headers: {
        Authorization: `Bearer ${SERVICE_SECRET}`,
        "content-type": "application/octet-stream",
        "x-collab-session-id": "",
      },
      body: Y.encodeStateAsUpdate(empty),
    });
    empty.destroy();
    await expect(request("/collab/map", { headers: { Upgrade: "websocket" } }))
      .resolves.toMatchObject({ status: 410 });
  });

  it("ストレージの alarm 操作が失敗しても次回に再設定できる", async () => {
    const { room, open, storage } = createRoom();
    storage.deleteAlarm.mockRejectedValueOnce(new Error("delete failed"));
    storage.setAlarm.mockRejectedValueOnce(new Error("set failed"));
    const socket = await open("editor");
    await socket.authenticate("editor");
    expect(storage.deleteAlarm).toHaveBeenCalledTimes(1);
    socket.dispatchEvent(new Event("close"));
    await room.alarm();
    expect(console.log).toHaveBeenCalledWith("alarm-schedule-failed");
    expect(storage.setAlarm.mock.calls).toEqual([
      [NOW + COLLAB_RECONNECT_GRACE_MS],
      [NOW + COLLAB_RECONNECT_GRACE_MS],
    ]);
  });
});

describe("CollabRoom の秘密が使えないとき", () => {
  const unusableSecrets = [undefined, "", "   "];

  it.each(unusableSecrets)("SERVICE_SECRET=%p では管理 API をすべて 401 にする", async (secret) => {
    const headers = ["Bearer undefined", "Bearer ", "Bearer"];
    const actions = [
      ["seed", "POST"],
      ["export", "GET"],
      ["connections", "GET"],
      ["destroy", "POST"],
    ] as const;
    for (const authorization of headers) {
      for (const [action, method] of actions) {
        const { request } = createRoom({ SERVICE_SECRET: secret });
        jest.mocked(console.log).mockClear();
        await expect(request(`/rooms/map/${action}`, {
          method,
          headers: { Authorization: authorization },
        })).resolves.toMatchObject({ status: 401 });
        expect(console.log).toHaveBeenCalledWith("service-secret-missing");
      }
    }
  });

  it.each(unusableSecrets)("TICKET_SECRET=%p では Upgrade を 401 で拒否する", async (secret) => {
    const { upgrade } = createRoom({ TICKET_SECRET: secret });
    // 空白だけの秘密は同じ値で署名したチケットでも通さない（他は別の秘密で署名）
    const signingSecret = secret === "   " ? secret : "other-secret";
    const ticket = await issueCollabTicket({ sessionId: "map", userId: "editor", linkId: null }, signingSecret);
    expect((await upgrade(ticket)).status).toBe(401);
  });

  it.each(unusableSecrets)("SERVICE_SECRET=%p では参加者削除を送らない", async (secret) => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const { room, open } = createRoom({ PARTICIPANT_DROP_URL: DROP_URL, SERVICE_SECRET: secret });
    const owner = await open("owner");
    await owner.authenticate("owner");
    const editor = await open("editor");
    await editor.authenticate("editor");
    owner.dispatchEvent(new Event("close"));

    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    jest.mocked(console.log).mockClear();
    await room.alarm();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith("service-secret-missing");
  });

  it.each(unusableSecrets.flatMap((secret) => [true, false].map((stored) => [secret, stored] as const)))(
    "SERVICE_SECRET=%p では退避を送らずストレージに保存する（保存成功=%s）",
    async (secret, stored) => {
      const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
      const { room, storage } = createRoom({
        ARTIFACT_EVACUATE_URL: EVACUATE_URL,
        SERVICE_SECRET: secret,
      });
      if (!stored) {
        storage.put.mockRejectedValueOnce(new Error("storage down"));
      }
      await room.alarm();

      jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      jest.mocked(console.log).mockClear();
      await room.alarm();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storage.put).toHaveBeenCalledWith("evacuatedUpdate", expect.any(Uint8Array));
      expect(console.log).toHaveBeenCalledWith("service-secret-missing");
      expect(console.log).toHaveBeenCalledWith(stored ? "evacuate-stored" : "evacuate-store-failed");
    },
  );

  it.each(unusableSecrets)("退避先 URL が無ければ SERVICE_SECRET=%p でも秘密の欠落を記録せずに保存する", async (secret) => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const { room, storage } = createRoom({
      ARTIFACT_EVACUATE_URL: undefined,
      SERVICE_SECRET: secret,
    });
    await room.alarm();

    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    jest.mocked(console.log).mockClear();
    await room.alarm();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storage.put).toHaveBeenCalledWith("evacuatedUpdate", expect.any(Uint8Array));
    expect(console.log).toHaveBeenCalledWith("evacuate-stored");
    expect(console.log).not.toHaveBeenCalledWith("service-secret-missing");
  });
});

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

  it("TICKET_SECRET が 31 文字なら同じ値で署名したチケットでも 401（32 文字なら認証できる）", async () => {
    const short = createRoom({ TICKET_SECRET: SHORT });
    const ticket = await issueCollabTicket({ sessionId: "map", userId: "editor", linkId: null }, SHORT);
    expect((await short.upgrade(ticket)).status).toBe(401);
    expectNoSecretInLogs(SHORT);

    const enough = createRoom({ TICKET_SECRET: ENOUGH });
    const enoughSocket = await enough.open("editor", { secret: ENOUGH });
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
    const owner = await open("owner");
    await owner.authenticate("owner");
    const editor = await open("editor");
    await editor.authenticate("editor");
    owner.dispatchEvent(new Event("close"));

    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    jest.mocked(console.log).mockClear();
    await room.alarm();
    if (sent) {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(DROP_URL, {
        signal: expect.any(AbortSignal),
        redirect: "error",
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
      expect(storage.put).not.toHaveBeenCalledWith("evacuatedUpdate", expect.anything());
      expect(console.log).toHaveBeenCalledWith("evacuate-ok");
      expect(console.log).not.toHaveBeenCalledWith("service-secret-too-short");
    } else {
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storage.put).toHaveBeenCalledWith("evacuatedUpdate", expect.any(Uint8Array));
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
    expect(storage.put).toHaveBeenCalledWith("evacuatedUpdate", expect.any(Uint8Array));
    expect(console.log).toHaveBeenCalledWith("evacuate-stored");
    expect(console.log).not.toHaveBeenCalledWith("service-secret-too-short");
  });
});

function encodeSyncStep2(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep2);
  encoding.writeVarUint8Array(encoder, update);
  return encoding.toUint8Array(encoder);
}

/** 1 つの Map に base36 の短いキーで値 0 を count 個（150,001 個で約 1.75 MB） */
function manyKeysUpdate(count: number): Uint8Array {
  const doc = new Y.Doc();
  const map = doc.getMap("m");
  doc.transact(() => {
    for (let i = 0; i < count; i++) map.set(i.toString(36), 0);
  });
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

/** 1 つの Map のキーに {} を count 個の配列を入れた update（入れ子の値は count + 1） */
function emptyObjectsUpdate(key: string, count: number): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap("m").set(key, Array.from({ length: count }, () => ({})));
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

let overStructLimitUpdate: Uint8Array | undefined;
/** struct の上限を 1 つ超える update（作るのが重いので 1 度だけ作る） */
function overStructLimit(): Uint8Array {
  overStructLimitUpdate ??= manyKeysUpdate(COLLAB_MAX_DOC_STRUCTS + 1);
  return overStructLimitUpdate;
}

/** 差分書き込みの地図に似た文書（ノードごとの Y.Map と、長さ 1 の値だけ） */
function editedMapDoc(nodes: number, edits: number): Y.Doc {
  const doc = new Y.Doc();
  const nodesMap = doc.getMap<Y.Map<unknown>>("nodes");
  doc.transact(() => {
    for (let id = 1; id <= nodes; id++) {
      const yNode = new Y.Map<unknown>();
      nodesMap.set(String(id), yNode);
      for (const [key, value] of Object.entries({
        id, parentId: id === 1 ? null : 1, label: `node-${id}`,
        x: id * 10, y: id * 5, width: 160, height: 64, importance: "medium",
      })) yNode.set(key, value);
    }
  });
  for (let edit = 0; edit < edits; edit++) {
    const yNode = nodesMap.get(String(1 + (edit % nodes)))!;
    if (edit % 2 === 0) yNode.set("label", `label-${edit}`);
    else yNode.set("x", edit);
  }
  return doc;
}

async function exportBytes(admin: ReturnType<typeof createRoom>["admin"]): Promise<Uint8Array> {
  return new Uint8Array(await (await admin("export")).arrayBuffer());
}

function readSize(update: Uint8Array, name: string): number {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const size = doc.getMap(name).size;
  doc.destroy();
  return size;
}

/** 開いて userId で認証した接続（認証時の送信は消しておく） */
async function openAs(open: (userId: string) => Promise<TestSocket>, userId: string): Promise<TestSocket> {
  const socket = await open(userId);
  await socket.authenticate(userId);
  socket.send.mockClear();
  return socket;
}

/** 認証済みの 2 つの接続（送り手と受け手）を開き、認証時の send の記録を消す */
async function openPair(senderUserId = "sender", receiverUserId = "receiver") {
  const room = createRoom();
  const sender = await openAs(room.open, senderUserId);
  const receiver = await openAs(room.open, receiverUserId);
  return { ...room, sender, receiver };
}

describe("CollabRoom の文書の上限", () => {
  function expectTooLarge(socket: TestSocket) {
    expect(socket.close).toHaveBeenCalledWith(
      COLLAB_CLOSE_TOO_LARGE,
      COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
    );
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=document-too-large");
    // 判定の結果ごとに副作用は 1 つだけ（上限超えを読めないメッセージとして扱わない）
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
    // 1 通の上限の内側の update は 1 通の上限では拒否しない（文書の上限で判定する）
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=message-too-large");
  }

  it("文書全体の入れ子の値が上限を超える 2 通目は適用せずに document-too-large で閉じる", async () => {
    // 1 通の入れ子（150,001）は上限の内側、2 通の合計（300,002）は上限を超える
    expect(150_001).toBeLessThanOrEqual(COLLAB_MAX_DOC_NESTED_VALUES);
    expect(300_002).toBeGreaterThan(COLLAB_MAX_DOC_NESTED_VALUES);
    const { admin, sender, receiver } = await openPair();
    sender.message(encodeSyncUpdate(emptyObjectsUpdate("a", 150_000)));
    expect(sender.close).not.toHaveBeenCalled();
    const before = await exportBytes(admin);
    receiver.send.mockClear();

    sender.message(encodeSyncUpdate(emptyObjectsUpdate("b", 150_000)));

    expectTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
  }, 60_000);

  it("適用後の struct の数が上限を超える update は適用・配信せずに 4413 で閉じる", async () => {
    const { admin, sender, receiver } = await openPair();
    const update = overStructLimit();
    expect(update.byteLength).toBeLessThan(COLLAB_MAX_DOC_BYTES);
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(sender.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
    expect(receiver.close).not.toHaveBeenCalled();
  });

  it("適用後の byte 数が上限を超える update は適用・配信せずに 4413 で閉じる", async () => {
    const { admin, sender, receiver } = await openPair();
    const doc = new Y.Doc();
    doc.getMap("map").set("name", "x".repeat(COLLAB_MAX_DOC_BYTES + 1));
    const update = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(sender.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
    expect(receiver.close).not.toHaveBeenCalled();
  });

  it("拒否の後も他の接続は続き、その接続の update は適用・配信される", async () => {
    const { admin, open, sender, receiver } = await openPair();
    const observer = await openAs(open, "observer");
    sender.message(encodeSyncUpdate(overStructLimit()));
    expectTooLarge(sender);

    receiver.message(encodeSyncUpdate(makeUpdate("Peer")));

    expect(readName(await exportBytes(admin))).toBe("Peer");
    expect(observer.send).toHaveBeenCalledTimes(1);
    expect(receiver.close).not.toHaveBeenCalled();
  });

  it("閉じた接続から後に届いたメッセージは処理しない", async () => {
    const { admin, sender, receiver } = await openPair();
    sender.message(encodeSyncUpdate(overStructLimit()));
    expectTooLarge(sender);

    sender.message(encodeSyncUpdate(makeUpdate("After")));
    expect(readName(await exportBytes(admin))).toBeUndefined();
    expect(receiver.send).not.toHaveBeenCalled();

    sender.message(encodeSyncStep1(new Y.Doc()));
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("読めない sync メッセージは適用せずに invalid-message を出し、接続は閉じない", async () => {
    const { admin, sender, receiver } = await openPair();

    sender.message(encodeSyncUpdate(Uint8Array.of(1, 2, 3)));
    sender.message(Uint8Array.of(MSG_SYNC, 9));

    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
    expect(
      (console.log as jest.Mock).mock.calls.filter(
        ([message]) => message === "ws-message-rejected reason=invalid-message",
      ),
    ).toHaveLength(2);
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=document-too-large");
    expect(sender.close).not.toHaveBeenCalled();
    expect(receiver.send).not.toHaveBeenCalled();

    sender.message(encodeSyncUpdate(makeUpdate("Valid")));
    expect(readName(await exportBytes(admin))).toBe("Valid");
  });

  it("使わない内容の種類（Y.Text）の update は適用せずに invalid-message を出し、接続は閉じない", async () => {
    const { admin, sender, receiver } = await openPair();
    const doc = new Y.Doc();
    doc.getText("t").insert(0, "abc");
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(Y.encodeStateAsUpdate(doc)));

    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
    expect(sender.close).not.toHaveBeenCalled();
    expect(receiver.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
    sender.message(encodeSyncUpdate(makeUpdate("Valid")));
    expect(readName(await exportBytes(admin))).toBe("Valid");
  });

  it("Worker の作り直し後、複数の接続が同じ文書を step2 で戻しても通る", async () => {
    for (const [nodes, edits] of [[500, 1_000], [2_000, 10_000]] as const) {
      const { admin, sender, receiver } = await openPair();
      const source = editedMapDoc(nodes, edits);
      const full = Y.encodeStateAsUpdate(source);
      source.destroy();

      sender.message(encodeSyncStep2(full));
      expect(sender.close).not.toHaveBeenCalled();
      receiver.message(encodeSyncStep2(full));
      expect(receiver.close).not.toHaveBeenCalled();

      expect(readSize(await exportBytes(admin), "nodes")).toBe(nodes);
    }
  });

  it("上限の近くまで育てた文書は空のルームへ step2 で戻しても通る（回帰）", async () => {
    const { admin, sender } = await openPair();
    const count = Math.floor(COLLAB_MAX_DOC_STRUCTS * 0.9);
    const near = manyKeysUpdate(count);
    // 一律 × 3 の見積もりなら拒否される文書
    expect(Y.decodeUpdate(near).structs.length * 3).toBeGreaterThan(COLLAB_MAX_DOC_STRUCTS);
    expect(near.byteLength).toBeLessThan(COLLAB_MAX_DOC_BYTES);

    sender.message(encodeSyncStep2(near));

    expect(sender.close).not.toHaveBeenCalled();
    expect(readSize(await exportBytes(admin), "m")).toBe(count);
  });

  it("上限の半分を超える文書を別の接続が step2 で送り直しても、すでにある内容は数えずに通す", async () => {
    const { sender, receiver } = await openPair();
    const full = makeUpdate("x".repeat(COLLAB_MAX_DOC_BYTES * 0.75));

    sender.message(encodeSyncStep2(full));
    receiver.message(encodeSyncStep2(full));

    expect(sender.close).not.toHaveBeenCalled();
    expect(receiver.close).not.toHaveBeenCalled();
  });

  it("step1 は判定せずに step2 で応答する（回帰）", async () => {
    const { sender } = await openPair();
    sender.message(encodeSyncStep1(new Y.Doc()));
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.close).not.toHaveBeenCalled();
  });

  it("レート制限を使い切った後の update は上限を判定せずに捨てる", async () => {
    const { sender } = await openPair();
    const step1 = encodeSyncStep1(new Y.Doc());
    for (let count = 0; count < COLLAB_DOC_UPDATE_LIMIT.limit; count++) {
      sender.message(step1);
    }
    expect(sender.send).toHaveBeenCalledTimes(COLLAB_DOC_UPDATE_LIMIT.limit);

    sender.message(encodeSyncUpdate(overStructLimit()));

    expect(sender.close).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=document-too-large");
  });

  it("seed は申告・実測の超過時に反映せず、文書上限まで受け取る", async () => {
    const { request, admin, storage } = createRoom();
    const update = makeUpdate("Seed");
    const send = (size: number, length?: number) => {
      const body = new Uint8Array(size);
      body.set(update);
      return request("/rooms/map/seed", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SERVICE_SECRET}`,
          ...(length === undefined ? {} : { "content-length": String(length) }),
        },
        body,
      });
    };
    const limit = COLLAB_MAX_DOC_BYTES;
    expect((await send(update.length, limit + 1)).status).toBe(413);
    expect((await send(limit + 1)).status).toBe(413);
    expect((await send(limit + 1, 1)).status).toBe(413);
    expect(storage.put).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(Y.encodeStateAsUpdate(new Y.Doc()));
    expect((await send(limit, limit)).status).toBe(204);
    expect(readName(await exportBytes(admin))).toBe("Seed");
  });

  it("seed の body が上限を超えると適用せずに 413 を返す", async () => {
    const { admin } = createRoom();

    await expect(admin("seed", "POST", overStructLimit())).resolves.toMatchObject({ status: 413 });

    expect(console.log).toHaveBeenCalledWith("seed-too-large");
    expect(await exportBytes(admin)).toEqual(Y.encodeStateAsUpdate(new Y.Doc()));
    await expect(admin("seed", "POST", makeUpdate("Seed"))).resolves.toMatchObject({ status: 204 });
  });

  it("文書全体の入れ子の値が上限を超える seed は適用せずに 413 を返す", async () => {
    const { admin, sender } = await openPair();
    sender.message(encodeSyncUpdate(emptyObjectsUpdate("a", 150_000)));
    expect(sender.close).not.toHaveBeenCalled();
    const before = await exportBytes(admin);

    await expect(
      admin("seed", "POST", emptyObjectsUpdate("b", 150_000)),
    ).resolves.toMatchObject({ status: 413 });

    expect(console.log).toHaveBeenCalledWith("seed-too-large");
    expect(await exportBytes(admin)).toEqual(before);
  }, 60_000);
});

function expectMessageTooLarge(socket: TestSocket) {
  expect(socket.close).toHaveBeenCalledWith(COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE);
  expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=message-too-large");
  expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=document-too-large");
  expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
}

/**
 * 全体がちょうど totalBytes の step1。state vector は正しい 1 件（client 1・clock 0）の後ろを 0 で埋める
 * （y-protocols の readSyncStep1 は state vector の後ろの byte を読まない）。
 */
function step1OfSize(totalBytes: number): Uint8Array {
  let svLength = totalBytes - 2;
  for (;;) {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep1);
    const sv = new Uint8Array(svLength);
    sv.set([1, 1, 0]); // 件数 1、client 1、clock 0
    encoding.writeVarUint8Array(encoder, sv);
    const message = encoding.toUint8Array(encoder);
    if (message.byteLength === totalBytes) return message;
    svLength -= message.byteLength - totalBytes;
  }
}

/**
 * 次のチケットの検証を、署名の計算を済ませた後の await の途中で止める。
 * signed は止まったときに解決し、release で検証を再開する。
 * チケットの発行も sign を呼ぶので、チケットはこれより前に発行する。
 */
function pauseNextTicketVerification() {
  const sign = crypto.subtle.sign.bind(crypto.subtle);
  const signed = deferred();
  const gate = deferred();
  jest.spyOn(crypto.subtle, "sign").mockImplementationOnce(async (...args) => {
    const mac = await sign(...args);
    signed.resolve();
    await gate.promise;
    return mac;
  });
  return { signed: signed.promise, release: gate.resolve };
}

/** 署名の計算を済ませた検証の残りは、マイクロタスクだけで進む */
async function flushMicrotasks() {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

/**
 * 正当なチケットの検証の await の途中で、同じ接続に interrupt をする。
 * 検証を終わらせた後、接続が登録されないことを確かめる。
 */
async function expectNotRegisteredAfterInterruptDuringVerification(
  interrupt: (socket: TestSocket) => void,
) {
  const { open, admin } = createRoom();
  const ticket = await issueCollabTicket({ sessionId: "map", userId: "editor", linkId: null }, TICKET_SECRET);
  const socket = await open("", { ticket });
  const paused = pauseNextTicketVerification();

  try {
    socket.message(`ticket:${ticket}`);
    await paused.signed;
    interrupt(socket);
  } finally {
    paused.release();
  }
  const closeCalls = socket.close.mock.calls.length;
  await flushMicrotasks();

  expect(socket.send).not.toHaveBeenCalled();
  expect(socket.close).toHaveBeenCalledTimes(closeCalls);
  await expect((await admin("connections")).json()).resolves.toEqual({ count: 0 });
}

/** second で接続が 4401 で閉じた後、検証が成功しても登録しないことを確かめる */
async function expectNotRegisteredAfterRejectDuringVerification(second: string) {
  await expectNotRegisteredAfterInterruptDuringVerification((socket) => {
    socket.message(second);
    expect(socket.close).toHaveBeenCalledWith(4401, "unauthorized");
    expect(socket.close).toHaveBeenCalledTimes(1);
  });
}

describe("CollabRoom の 1 通の上限", () => {
  it("step1 はちょうど上限なら step2 で応答し、1 byte 超えると message-too-large で閉じる", async () => {
    const { sender } = await openPair();

    sender.message(step1OfSize(COLLAB_MAX_SYNC_STEP1_BYTES));
    expect(sender.close).not.toHaveBeenCalled();
    expect(sender.send).toHaveBeenCalledTimes(1);

    sender.message(step1OfSize(COLLAB_MAX_SYNC_STEP1_BYTES + 1));
    expectMessageTooLarge(sender);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("認証後の 1 通はちょうど上限なら閉じず、1 byte 超えると message-too-large で閉じる", async () => {
    for (const asBuffer of [false, true]) {
      const { sender } = await openPair();
      // 先頭 99 は未知の種類（大きさの判定だけを見る）
      const exact = new Uint8Array(COLLAB_MAX_MESSAGE_BYTES).fill(99);
      sender.message(asBuffer ? exact.buffer : exact);
      expect(sender.close).not.toHaveBeenCalled();

      const over = new Uint8Array(COLLAB_MAX_MESSAGE_BYTES + 1).fill(99);
      sender.message(asBuffer ? over.buffer : over);
      expectMessageTooLarge(sender);
      jest.mocked(console.log).mockClear();
    }
  });

  it("上限を超える sync の update は適用も配信もせずに message-too-large で閉じる", async () => {
    const { admin, sender, receiver } = await openPair();
    const doc = new Y.Doc();
    doc.getMap("map").set("name", "x".repeat(COLLAB_MAX_MESSAGE_BYTES));
    const update = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectMessageTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
  });

  it("文字列のメッセージは length で先に拒否し、UTF-8 の byte 数でも拒否する", async () => {
    const { open } = createRoom();
    const ascii = await open("ascii");
    await ascii.authenticate("ascii");
    const encode = jest.spyOn(TextEncoder.prototype, "encode");

    ascii.message("a".repeat(COLLAB_MAX_MESSAGE_BYTES + 1));

    expectMessageTooLarge(ascii);
    expect(encode).not.toHaveBeenCalled();
    encode.mockRestore();
    jest.mocked(console.log).mockClear();

    const multibyte = await open("multibyte");
    await multibyte.authenticate("multibyte");
    const text = "あ".repeat(Math.floor(COLLAB_MAX_MESSAGE_BYTES / 3) + 1);
    expect(text.length).toBeLessThanOrEqual(COLLAB_MAX_MESSAGE_BYTES);
    expect(new TextEncoder().encode(text).byteLength).toBeGreaterThan(COLLAB_MAX_MESSAGE_BYTES);

    multibyte.message(text);

    expectMessageTooLarge(multibyte);
  });

  it("認証前の 1 通が上限を超えると同期的に 4401 で閉じ、ちょうど上限なら大きさでは拒否しない", async () => {
    const { open } = createRoom();
    const oversized = `ticket:${"a".repeat(COLLAB_MAX_TICKET_MESSAGE_BYTES)}`;
    for (const data of [oversized, new TextEncoder().encode(oversized).buffer]) {
      const socket = await open();
      socket.message(data);
      expect(socket.close).toHaveBeenCalledWith(4401, "unauthorized");
      expect(console.log).toHaveBeenCalledWith("ws-auth-failed reason=message-too-large");
      expect(console.log).not.toHaveBeenCalledWith("ws-auth-failed reason=invalid-ticket");
      jest.mocked(console.log).mockClear();
    }

    const exact = await open();
    const rejected = new Promise<void>((resolve) => {
      exact.close.mockImplementationOnce(() => resolve());
    });
    exact.message(`ticket:${"a".repeat(COLLAB_MAX_TICKET_MESSAGE_BYTES - "ticket:".length)}`);
    await rejected;
    expect(exact.close).toHaveBeenCalledWith(4401, "unauthorized");
    expect(console.log).toHaveBeenCalledWith("ws-auth-failed reason=invalid-ticket");
    expect(console.log).not.toHaveBeenCalledWith("ws-auth-failed reason=message-too-large");
  });

  it("チケットの検証中に上限を超える 1 通で閉じた接続は、検証が成功しても登録しない", async () => {
    await expectNotRegisteredAfterRejectDuringVerification(
      "a".repeat(COLLAB_MAX_TICKET_MESSAGE_BYTES + 1),
    );
    expect(console.log).toHaveBeenCalledWith("ws-auth-failed reason=message-too-large");
  });

  it("1 通の上限で閉じた後のメッセージは処理しない", async () => {
    const { admin, sender, receiver } = await openPair();
    sender.message(new Uint8Array(COLLAB_MAX_MESSAGE_BYTES + 1).fill(99));
    expectMessageTooLarge(sender);

    sender.message(encodeSyncUpdate(makeUpdate("After")));
    const awareness = createAwareness(new Y.Doc());
    awareness.setLocalState({ name: "x" });
    sender.message(encodeAwarenessUpdate(awareness, [awareness.clientID]));

    expect(readName(await exportBytes(admin))).toBeUndefined();
    expect(receiver.send).not.toHaveBeenCalled();
  });
});

describe("CollabRoom の認証の途中の割り込み", () => {
  it("チケットの検証中に ticket: で始まらない 2 通目で閉じた接続は、検証が成功しても登録しない", async () => {
    await expectNotRegisteredAfterRejectDuringVerification("not a ticket");
  });

  it("チケットの検証中に client が接続を閉じたら、検証が成功しても登録しない", async () => {
    await expectNotRegisteredAfterInterruptDuringVerification((socket) => {
      socket.dispatchEvent(new Event("close"));
    });
  });

  it("チケットの検証中に認証の期限が来て閉じた接続は、検証が成功しても登録しない", async () => {
    await expectNotRegisteredAfterInterruptDuringVerification((socket) => {
      jest.advanceTimersByTime(COLLAB_WS_AUTH_TIMEOUT_MS);
      expect(socket.close).toHaveBeenCalledWith(4401, "unauthorized");
    });
  });

  it("チケットの検証中に閉じた接続は、検証が失敗してもログを出さず、閉じ直さない", async () => {
    const { open } = createRoom();
    const socket = await open("editor");
    const { ticket } = socket.credential!;
    // 接続のときは有効で、検証のときには期限が切れている
    jest.setSystemTime(NOW + 24 * 60 * 60 * 1000);
    const paused = pauseNextTicketVerification();
    socket.message(`ticket:${ticket}`);
    await paused.signed;
    socket.dispatchEvent(new Event("close"));
    paused.release();
    await flushMicrotasks();

    expect(console.log).not.toHaveBeenCalledWith(expect.stringMatching(/^ws-auth-failed/));
    expect(socket.close).not.toHaveBeenCalled();
    expect(socket.send).not.toHaveBeenCalled();
  });

  it("リンクの失効の確認中に閉じた接続は、確認が済んでも登録しない", async () => {
    const { open, admin, storage } = createRoom();
    const socket = await open("editor", { linkId: "link" });
    const read = storage.get;
    const reading = deferred();
    const gate = deferred();
    storage.get = async (key) => {
      if (key === "revoked:link") {
        reading.resolve();
        await gate.promise;
      }
      return read(key);
    };

    socket.message(`ticket:${socket.credential!.ticket}`);
    await reading.promise;
    socket.dispatchEvent(new Event("close"));
    gate.resolve();
    await flushMicrotasks();

    expect(socket.send).not.toHaveBeenCalled();
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 0 });
  });

  it("リンクの失効の確認で失効なしと読んだ後に失効が届いたら、4403 で閉じて登録しない", async () => {
    const { open, admin, storage } = createRoom();
    const socket = await open("editor", { linkId: "link" });
    const read = storage.get;
    const alreadyRead = deferred<unknown>();
    const gate = deferred();
    storage.get = async (key) => {
      const value = await read(key);
      if (key === "revoked:link") {
        alreadyRead.resolve(value);
        await gate.promise;
      }
      return value;
    };

    socket.message(`ticket:${socket.credential!.ticket}`);
    await expect(alreadyRead.promise).resolves.toBeUndefined();
    expect((await admin("revoke-link", "POST", new TextEncoder().encode("link"))).status).toBe(204);
    expect(socket.close).not.toHaveBeenCalled();
    gate.resolve();
    await flushMicrotasks();

    expect(socket.close.mock.calls).toEqual([[4403, "link-revoked"]]);
    expect(socket.send).not.toHaveBeenCalled();
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 0 });
  });

  it("同じ接続で正当なチケットを 2 通続けて送っても 1 回だけ登録し、切断後の猶予で枠が空く", async () => {
    const { room, open, admin } = createRoom();
    const first = await issueCollabTicket({ sessionId: "map", userId: "editor", linkId: null }, TICKET_SECRET);
    const second = first;
    const socket = await open("", { ticket: first });
    const paused = pauseNextTicketVerification();
    const secondAuthed = new Promise<void>((resolve) => {
      socket.send.mockImplementationOnce(() => resolve());
    });

    socket.message(`ticket:${first}`);
    await paused.signed;
    socket.message(`ticket:${second}`);
    await secondAuthed;
    paused.release();
    await flushMicrotasks();

    expect(socket.send).toHaveBeenCalledTimes(1);
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 1 });
    socket.dispatchEvent(new Event("close"));
    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    await room.alarm();
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 0 });
  });
});

/** 1 つの Map のキーに 0 を count 個の配列を入れた update（1 struct の値の数は count + 1、入れ子は 1） */
function zerosUpdate(count: number): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap("m").set("k", new Array(count).fill(0));
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

/** struct を持たず、client 1 の削除範囲（clock 2i から長さ 1）を count 個持つ V1 の update */
function deleteRangesUpdate(count: number): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0); // struct の client の数
  encoding.writeVarUint(encoder, 1); // 削除範囲の client の数
  encoding.writeVarUint(encoder, 1);
  encoding.writeVarUint(encoder, count);
  for (let i = 0; i < count; i++) {
    encoding.writeVarUint(encoder, i * 2);
    encoding.writeVarUint(encoder, 1);
  }
  return encoding.toUint8Array(encoder);
}

/** meta の groups だけの文書（1 件が { id, nodeIds: [2 個], label: "" }、id は 13 桁） */
function groupsOnlyUpdate(count: number): Uint8Array {
  const doc = new Y.Doc();
  const base = 1_700_000_000_000;
  doc.getMap("meta").set(
    "groups",
    Array.from({ length: count }, (_, i) => ({
      id: base + i * 3,
      nodeIds: [base + i * 3 + 1, base + i * 3 + 2],
      label: "",
    })),
  );
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

describe("CollabRoom の 1 通の中の数", () => {
  /** 1 通の中の数では拒否されず、接続も閉じない */
  function expectNotRejected(socket: TestSocket) {
    expect(socket.close).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=message-too-large");
  }

  it("1 通の入れ子の値が上限を超える update は適用も配信もせずに message-too-large で閉じる", async () => {
    const { admin, sender, receiver } = await openPair();
    const update = emptyObjectsUpdate("k", 1_000_000);
    expect(update.byteLength).toBeLessThan(COLLAB_MAX_MESSAGE_BYTES);
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectMessageTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
  }, 60_000);

  it("struct ごとの値は上限の内側でも、1 通全体の入れ子の値が上限を超える update は message-too-large で閉じる", async () => {
    const { admin, sender, receiver } = await openPair();
    const doc = new Y.Doc();
    const map = doc.getMap("m");
    map.set("a", Array.from({ length: 130_000 }, () => ({})));
    map.set("b", Array.from({ length: 130_000 }, () => ({})));
    const update = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    const scan = scanUpdate(update);
    expect(scan.maxStructValues).toBeLessThan(COLLAB_MAX_STRUCT_VALUES);
    expect(scan.nested).toBeGreaterThan(COLLAB_MAX_DOC_NESTED_VALUES);
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectMessageTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
  }, 60_000);

  it("1 通の入れ子の値がちょうど上限なら閉じずに適用・配信する", async () => {
    const { admin, sender, receiver } = await openPair();
    // 入れ子の値は配列 1 個 + {} で、ちょうど上限
    const update = emptyObjectsUpdate("k", COLLAB_MAX_DOC_NESTED_VALUES - 1);
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectNotRejected(sender);
    expect(receiver.send).toHaveBeenCalled();
    expect(await exportBytes(admin)).not.toEqual(before);
  }, 60_000);

  it("1 struct の値の数が上限を超える update は適用も配信もせずに message-too-large で閉じる", async () => {
    const { admin, sender, receiver } = await openPair();
    const update = zerosUpdate(COLLAB_MAX_STRUCT_VALUES);
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectMessageTooLarge(sender);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(await exportBytes(admin)).toEqual(before);
  }, 60_000);

  it("1 struct の値の数がちょうど上限なら閉じずに適用・配信する", async () => {
    const { admin, sender, receiver } = await openPair();
    const update = zerosUpdate(COLLAB_MAX_STRUCT_VALUES - 1);
    // 文書の上限の内側（文書の上限では拒否されない）
    expect(update.byteLength).toBeLessThan(COLLAB_MAX_DOC_BYTES);
    const before = await exportBytes(admin);

    sender.message(encodeSyncUpdate(update));

    expectNotRejected(sender);
    expect(receiver.send).toHaveBeenCalled();
    expect(await exportBytes(admin)).not.toEqual(before);
  }, 60_000);

  it("削除範囲の数が上限を超える update は message-too-large で閉じる", async () => {
    const { sender } = await openPair();

    sender.message(encodeSyncUpdate(deleteRangesUpdate(COLLAB_MAX_DOC_STRUCTS + 1)));

    expectMessageTooLarge(sender);
  }, 60_000);

  it("削除範囲の数がちょうど上限なら閉じない", async () => {
    const { sender } = await openPair();

    // Worker に無い client への削除範囲だけなので pending の削除になり、update は配信されない
    sender.message(encodeSyncUpdate(deleteRangesUpdate(COLLAB_MAX_DOC_STRUCTS)));

    expectNotRejected(sender);
  }, 60_000);

  it("バイト上限内でも値の個数が多すぎる終了 update は 413 で拒否し文書を保つ", async () => {
    const { admin } = createRoom();
    await expect(admin("seed", "POST", makeUpdate("original"))).resolves.toMatchObject({ status: 204 });
    const before = await exportBytes(admin);
    const update = zerosUpdate(COLLAB_MAX_STRUCT_VALUES);
    expect(update.byteLength).toBeLessThanOrEqual(COLLAB_MAX_MESSAGE_BYTES);

    await expect(admin("export", "POST", update)).resolves.toMatchObject({ status: 413 });
    expect(await exportBytes(admin)).toEqual(before);
  }, 60_000);

  it("1 通の中の数が上限を超える seed は適用せずに 413 を返す", async () => {
    const { admin } = createRoom();

    await expect(
      admin("seed", "POST", zerosUpdate(COLLAB_MAX_STRUCT_VALUES)),
    ).resolves.toMatchObject({ status: 413 });

    expect(console.log).toHaveBeenCalledWith("seed-too-large");
    expect(await exportBytes(admin)).toEqual(Y.encodeStateAsUpdate(new Y.Doc()));
    await expect(admin("seed", "POST", makeUpdate("Seed"))).resolves.toMatchObject({ status: 204 });
  }, 60_000);

  it("使わない内容の種類（Y.Text）の seed は例外になり、適用しない", async () => {
    const { admin } = createRoom();
    const doc = new Y.Doc();
    doc.getText("t").insert(0, "text");
    const update = Y.encodeStateAsUpdate(doc);
    doc.destroy();

    await expect(admin("seed", "POST", update)).rejects.toThrow();

    expect(await exportBytes(admin)).toEqual(Y.encodeStateAsUpdate(new Y.Doc()));
  });

  it("正当な形の最大に近い文書の step2 は空のルームで通る（回帰）", async () => {
    const { admin, sender } = await openPair();
    const count = Math.floor((COLLAB_MAX_DOC_BYTES * 0.9) / 50);
    const update = groupsOnlyUpdate(count);
    expect(update.byteLength).toBeGreaterThanOrEqual(COLLAB_MAX_DOC_BYTES * 0.85);
    expect(update.byteLength).toBeLessThan(COLLAB_MAX_DOC_BYTES);
    // 上限の近くを試していることの確認
    const scan = scanUpdate(update);
    expect(scan.nested).toBeGreaterThan(180_000);
    expect(scan.nested).toBeLessThanOrEqual(COLLAB_MAX_DOC_NESTED_VALUES);
    expect(scan.maxStructValues).toBeGreaterThan(330_000);
    expect(scan.maxStructValues).toBeLessThanOrEqual(COLLAB_MAX_STRUCT_VALUES);

    sender.message(encodeSyncStep2(update));

    expect(sender.close).not.toHaveBeenCalled();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, await exportBytes(admin));
    expect((doc.getMap("meta").get("groups") as unknown[]).length).toBe(count);
    doc.destroy();
  }, 60_000);
});

describe("1 通の上限の定数", () => {
  it("認証後の 1 通の上限は文書の byte 数の上限より大きい（文書の上限を上げたときの上げ忘れを防ぐ）", () => {
    expect(COLLAB_MAX_MESSAGE_BYTES).toBeGreaterThan(COLLAB_MAX_DOC_BYTES);
  });
});

/** awareness メッセージ（MSG_AWARENESS 付き）を項目から作る。stateJson を渡せば JSON として読めない状態も作れる */
function awarenessMessage(
  entries: Array<{ clientID: number; clock: number; state?: unknown; stateJson?: string }>,
): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const entry of entries) {
    encoding.writeVarUint(inner, entry.clientID);
    encoding.writeVarUint(inner, entry.clock);
    encoding.writeVarString(inner, entry.stateJson ?? JSON.stringify(entry.state ?? null));
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}

/** Worker 自身の Awareness の clientID（private なのでテストだけ型で開ける） */
function roomClientId(room: CollabRoom): number {
  return (room as unknown as { awareness: { clientID: number } }).awareness.clientID;
}

/**
 * 受け取った awareness の配信を y-protocols の Awareness に適用した結果。
 * Awareness は期限切れを確かめる interval を持つので、結果を写してから doc を destroy する。
 */
function receivedStates(socket: TestSocket): Map<number, unknown> {
  const doc = new Y.Doc();
  const observer = createAwareness(doc);
  for (const [data] of socket.send.mock.calls) {
    if (data[0] === MSG_AWARENESS) handleAwarenessMessage(observer, data);
  }
  const states = new Map<number, unknown>(observer.getStates());
  doc.destroy();
  return states;
}

/** 全体がちょうど totalBytes の、状態付き 1 項目の awareness メッセージ（pad の文字列で合わせる） */
function awarenessOfSize(clientID: number, totalBytes: number, clock: number): Uint8Array {
  let pad = totalBytes;
  for (;;) {
    const message = awarenessMessage([{ clientID, clock, state: { pad: "x".repeat(pad) } }]);
    if (message.byteLength === totalBytes) return message;
    pad -= message.byteLength - totalBytes;
  }
}

/** 送った awareness の配信の数（MSG_AWARENESS で始まる send） */
function awarenessSends(socket: TestSocket): Uint8Array[] {
  return socket.send.mock.calls.map(([data]) => data).filter((data) => data[0] === MSG_AWARENESS);
}

describe("CollabRoom の awareness", () => {
  afterEach(() => {
    // ログには理由だけを出し、clientID・userId を含めない
    for (const [line] of jest.mocked(console.log).mock.calls) {
      expect(String(line)).not.toMatch(/101|102|201|555|556|alice|bob/);
    }
  });

  it("1 つの接続は 2 つ目の clientID を状態付きで名乗れず、1 つ目の更新は通り続ける", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    sender.message(awarenessMessage([{ clientID: 101, clock: 1, state: { name: "a" } }]));
    expect(receivedStates(receiver).get(101)).toEqual({ name: "a" });

    sender.message(awarenessMessage([{ clientID: 102, clock: 1, state: { name: "x" } }]));
    expect(receivedStates(receiver).has(102)).toBe(false);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
    expect(sender.close).not.toHaveBeenCalled();

    sender.message(awarenessMessage([{ clientID: 101, clock: 2, state: { name: "b" } }]));
    expect(receivedStates(receiver).get(101)).toEqual({ name: "b" });
  });

  it("1 通に通す clientID と 2 つ目の clientID が混ざると、通す項目だけを配信する", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    sender.message(
      awarenessMessage([
        { clientID: 101, clock: 1, state: { name: "a" } },
        { clientID: 102, clock: 1, state: { name: "x" } },
      ]),
    );

    const states = receivedStates(receiver);
    expect(states.get(101)).toEqual({ name: "a" });
    expect(states.has(102)).toBe(false);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
    expect(sender.close).not.toHaveBeenCalled();
  });

  it("1 通に自分の clientID と Worker の clientID の状態が混ざると、自分の分だけを配信する", async () => {
    const { room, sender, receiver } = await openPair("alice", "bob");
    const own = roomClientId(room);
    const before = (room as unknown as { awareness: { getLocalState(): unknown } }).awareness.getLocalState();
    sender.message(
      awarenessMessage([
        { clientID: 101, clock: 1, state: { name: "a" } },
        { clientID: own, clock: 100, state: { evil: true } },
      ]),
    );

    const states = receivedStates(receiver);
    expect(states.get(101)).toEqual({ name: "a" });
    expect(states.has(own)).toBe(false);
    expect(
      (room as unknown as { awareness: { getLocalState(): unknown } }).awareness.getLocalState(),
    ).toEqual(before);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
    expect(sender.close).not.toHaveBeenCalled();
  });

  it("別の userId の接続は、名乗られた clientID を状態付きで使えない", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    sender.message(awarenessMessage([{ clientID: 101, clock: 1, state: { name: "a" } }]));
    receiver.message(awarenessMessage([{ clientID: 101, clock: 5, state: { name: "evil" } }]));

    expect(awarenessSends(sender)).toHaveLength(0);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
    expect(receiver.close).not.toHaveBeenCalled();
  });

  it("同じ userId の新しい接続は、名乗られた clientID を引き継げる", async () => {
    const { open, sender, receiver } = await openPair("alice", "bob");
    sender.message(awarenessMessage([{ clientID: 101, clock: 1, state: { name: "a" } }]));
    const alice2 = await openAs(open, "alice");

    alice2.message(awarenessMessage([{ clientID: 101, clock: 2, state: { name: "a2" } }]));
    expect(receivedStates(receiver).get(101)).toEqual({ name: "a2" });
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
  });

  it("Worker 自身の clientID の状態は配信しない", async () => {
    const { room, sender, receiver } = await openPair("alice", "bob");
    const own = roomClientId(room);
    sender.message(awarenessMessage([{ clientID: own, clock: 100, state: { evil: true } }]));

    expect(awarenessSends(receiver)).toHaveLength(0);
    expect(receivedStates(receiver).has(own)).toBe(false);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
    expect(sender.close).not.toHaveBeenCalled();
  });

  it("見ていない clientID の null は黙って落とし、後でその clientID を名乗れる", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    sender.message(awarenessMessage([{ clientID: 555, clock: 1000, state: null }]));

    expect(receiver.send).not.toHaveBeenCalled();
    expect(sender.close).not.toHaveBeenCalled();
    const rejections = jest
      .mocked(console.log)
      .mock.calls.filter(([line]) => String(line).startsWith("ws-message-rejected"));
    expect(rejections).toHaveLength(0);

    receiver.message(awarenessMessage([{ clientID: 555, clock: 1, state: { name: "b" } }]));
    expect(receivedStates(sender).get(555)).toEqual({ name: "b" });
  });

  it("持ち主が接続中の他人の clientID の null は、同じ clock で繰り返し送っても適用せず、ログも出さない", async () => {
    const { open, sender, receiver } = await openPair("alice", "bob");
    const observer = await openAs(open, "carol");
    receiver.message(awarenessMessage([{ clientID: 201, clock: 1, state: { name: "b" } }]));
    expect(receivedStates(sender).get(201)).toEqual({ name: "b" });
    const sendsBefore = awarenessSends(observer).length;

    sender.message(awarenessMessage([{ clientID: 201, clock: 1, state: null }]));
    expect(awarenessSends(observer)).toHaveLength(sendsBefore);
    expect(receivedStates(observer).get(201)).toEqual({ name: "b" });

    // 持ち主が次の clock で更新するたびに、同じ clock の null を送り返す攻撃でも消えない
    receiver.message(awarenessMessage([{ clientID: 201, clock: 2, state: { name: "b2" } }]));
    const sendsAfterUpdate = awarenessSends(observer).length;
    sender.message(awarenessMessage([{ clientID: 201, clock: 2, state: null }]));
    expect(awarenessSends(observer)).toHaveLength(sendsAfterUpdate);
    expect(receivedStates(observer).get(201)).toEqual({ name: "b2" });
    expect(receivedStates(sender).get(201)).toEqual({ name: "b2" });

    expect(sender.close).not.toHaveBeenCalled();
    const rejections = jest
      .mocked(console.log)
      .mock.calls.filter(([line]) => String(line).startsWith("ws-message-rejected"));
    expect(rejections).toHaveLength(0);
  });

  it("他人の clientID の null を見ている clock より大きな clock で送っても、持ち主の次の状態は届く", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    receiver.message(awarenessMessage([{ clientID: 201, clock: 1, state: { name: "b" } }]));
    const sendsBefore = awarenessSends(receiver).length;

    sender.message(
      awarenessMessage([{ clientID: 201, clock: Number.MAX_SAFE_INTEGER, state: null }]),
    );
    expect(awarenessSends(receiver)).toHaveLength(sendsBefore);
    expect(sender.close).not.toHaveBeenCalled();
    const rejections = jest
      .mocked(console.log)
      .mock.calls.filter(([line]) => String(line).startsWith("ws-message-rejected"));
    expect(rejections).toHaveLength(0);

    receiver.message(awarenessMessage([{ clientID: 201, clock: 2, state: { name: "b2" } }]));
    expect(receivedStates(sender).get(201)).toEqual({ name: "b2" });
  });

  it("1 通の大きさが上限を超える awareness は配信せず、接続は閉じない", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    const atLimit = awarenessOfSize(101, COLLAB_MAX_AWARENESS_MESSAGE_BYTES, 1);
    sender.message(atLimit);
    expect(awarenessSends(receiver)).toHaveLength(1);

    receiver.send.mockClear();
    // clock 2 なので、上限が無ければ適用・配信されるはずのメッセージ
    sender.message(awarenessOfSize(101, COLLAB_MAX_AWARENESS_MESSAGE_BYTES + 1, 2));
    expect(awarenessSends(receiver)).toHaveLength(0);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-too-large");
    expect(sender.close).not.toHaveBeenCalled();
  });

  it("状態の入れ子が上限を超える awareness は配信せず、client が実際に送る形は通す", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    const atLimit = { a: Array.from({ length: COLLAB_MAX_AWARENESS_STATE_NESTED - 3 }, () => ({})) };
    sender.message(awarenessMessage([{ clientID: 101, clock: 1, state: atLimit }]));
    expect(receivedStates(receiver).get(101)).toEqual(atLimit);

    const overLimit = { a: Array.from({ length: COLLAB_MAX_AWARENESS_STATE_NESTED - 2 }, () => ({})) };
    sender.message(awarenessMessage([{ clientID: 101, clock: 2, state: overLimit }]));
    expect(receivedStates(receiver).get(101)).toEqual(atLimit);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-too-large");
    expect(sender.close).not.toHaveBeenCalled();

    const clientState = {
      userId: "alice",
      displayName: "A",
      color: "#c2410c",
      selectedNodeIds: Array.from({ length: 11_000 }, (_, i) => 1_700_000_000_000 + i),
      viewportCenter: { x: 1, y: 2 },
    };
    const clientMessage = awarenessMessage([{ clientID: 101, clock: 3, state: clientState }]);
    expect(clientMessage.byteLength).toBeLessThanOrEqual(COLLAB_MAX_AWARENESS_MESSAGE_BYTES);
    sender.message(clientMessage);
    expect(receivedStates(receiver).get(101)).toEqual(clientState);
  });

  it("読めない awareness は配信せず、invalid-message のログだけを出して接続は閉じない", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    sender.message(Uint8Array.of(MSG_AWARENESS, 5, 1));
    sender.message(awarenessMessage([{ clientID: 101, clock: 1, stateJson: "{" }]));

    expect(awarenessSends(receiver)).toHaveLength(0);
    expect(jest.mocked(console.log).mock.calls).toEqual([
      ["ws-message-rejected reason=invalid-message"],
      ["ws-message-rejected reason=invalid-message"],
    ]);
    expect(sender.close).not.toHaveBeenCalled();
  });

  it("レート制限を使い切った後の awareness は判定せずに捨てる", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    for (let count = 0; count < COLLAB_AWARENESS_UPDATE_LIMIT.limit; count++) {
      sender.message(awarenessMessage([{ clientID: 101, clock: count + 1, state: { name: "a" } }]));
    }
    expect(awarenessSends(receiver)).toHaveLength(COLLAB_AWARENESS_UPDATE_LIMIT.limit);

    sender.message(awarenessMessage([{ clientID: 101, clock: 100, stateJson: "{" }]));

    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
  });
});

describe("CollabRoom の切断時の awareness", () => {
  const docs: Y.Doc[] = [];

  /** client 側の y-protocols の Awareness（afterEach で doc を destroy して interval を止める） */
  function clientAwareness() {
    const doc = new Y.Doc();
    docs.push(doc);
    return createAwareness(doc);
  }

  /** 自分の clientID の現在の状態を送る awareness メッセージ */
  function ownState(aw: ReturnType<typeof createAwareness>): Uint8Array {
    return encodeAwarenessUpdate(aw, [aw.clientID]);
  }

  afterEach(() => {
    for (const doc of docs) doc.destroy();
    docs.length = 0;
  });

  it("閉じた接続の awareness の状態は、期限切れを待たずに削除が配信される", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    sender.message(ownState(a));
    expect(receivedStates(receiver).get(a.clientID)).toEqual({ name: "A" });
    const sendsBefore = receiver.send.mock.calls.length;
    const senderAwarenessBefore = awarenessSends(sender).length;

    sender.dispatchEvent(new Event("close"));

    expect(receiver.send.mock.calls.length).toBeGreaterThan(sendsBefore);
    expect(receivedStates(receiver).has(a.clientID)).toBe(false);
    // 閉じた接続には削除を配信しない
    expect(awarenessSends(sender)).toHaveLength(senderAwarenessBefore);
  });

  it("閉じた接続の awareness の削除が、残っている全員に届く", async () => {
    const { open, sender, receiver } = await openPair("alice", "bob");
    const observer = await openAs(open, "carol");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    sender.message(ownState(a));

    sender.dispatchEvent(new Event("close"));

    for (const socket of [receiver, observer]) {
      expect(awarenessSends(socket)).toHaveLength(2);
      expect(receivedStates(socket).has(a.clientID)).toBe(false);
    }
  });

  it("再接続した同じ userId の接続は、clock を進めた名乗りで presence をすぐ戻せる", async () => {
    const { open, sender, receiver } = await openPair("alice", "bob");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    const first = ownState(a);
    sender.message(first);
    sender.dispatchEvent(new Event("close"));
    const alice2 = await openAs(open, "alice");

    // 同じ clock の送り直しは y-protocols が適用しない（配信もしない）
    const receiverAwarenessBefore = awarenessSends(receiver).length;
    alice2.message(first);
    expect(awarenessSends(receiver)).toHaveLength(receiverAwarenessBefore);
    expect(receivedStates(receiver).has(a.clientID)).toBe(false);

    a.setLocalState({ name: "A" });
    alice2.message(ownState(a));
    expect(receivedStates(receiver).get(a.clientID)).toEqual({ name: "A" });
  });

  it("持ち主が新しい接続へ移った後に古い接続が閉じても、状態を消さない", async () => {
    const { open, sender, receiver } = await openPair("alice", "bob");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    sender.message(ownState(a));
    const alice2 = await openAs(open, "alice");
    a.setLocalState({ name: "A2" });
    alice2.message(ownState(a));

    sender.dispatchEvent(new Event("close"));
    expect(receivedStates(receiver).get(a.clientID)).toEqual({ name: "A2" });

    a.setLocalState({ name: "A3" });
    alice2.message(ownState(a));
    expect(receivedStates(receiver).get(a.clientID)).toEqual({ name: "A3" });

    receiver.message(awarenessMessage([{ clientID: a.clientID, clock: 100, state: { name: "evil" } }]));
    expect(awarenessSends(alice2)).toHaveLength(0);
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=awareness-client-limit");
  });

  it("新しい接続が名乗る前に古い接続が閉じても、削除を受けた後の名乗りで presence が戻る", async () => {
    const { open, sender, receiver } = await openPair("alice", "bob");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    sender.message(ownState(a));
    const alice2 = await openAs(open, "alice");

    sender.dispatchEvent(new Event("close"));
    const removals = awarenessSends(alice2);
    expect(removals).toHaveLength(1);
    // 自分の clientID の null を受けた client は clock を進め、状態は残す
    handleAwarenessMessage(a, removals[0]);
    expect(a.getLocalState()).toEqual({ name: "A" });

    a.setLocalState({ name: "A" });
    alice2.message(ownState(a));
    expect(receivedStates(receiver).get(a.clientID)).toEqual({ name: "A" });
  });

  it("close と error の両方が届いても、削除の配信は 1 回だけ", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    sender.message(ownState(a));
    const sendsBefore = awarenessSends(receiver).length;

    sender.dispatchEvent(new Event("close"));
    sender.dispatchEvent(new Event("error"));

    expect(awarenessSends(receiver)).toHaveLength(sendsBefore + 1);
    expect(receivedStates(receiver).has(a.clientID)).toBe(false);
  });

  it("error と close の両方が届いても、同じ userId の別の接続は数えられたまま", async () => {
    const { room, open, admin } = createRoom();
    const first = await openAs(open, "alice");
    await openAs(open, "alice");

    first.dispatchEvent(new Event("error"));
    first.dispatchEvent(new Event("close"));
    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    await room.alarm();

    await expect((await admin("connections")).json()).resolves.toEqual({ count: 1 });
  });

  it("閉じた後に届いた awareness は適用・配信しない", async () => {
    const { sender, receiver } = await openPair("alice", "bob");
    const a = clientAwareness();
    a.setLocalState({ name: "A" });
    sender.dispatchEvent(new Event("close"));

    sender.message(ownState(a));

    expect(awarenessSends(receiver)).toHaveLength(0);
    expect(receivedStates(receiver).has(a.clientID)).toBe(false);
  });
});

describe("CollabRoom の送信元を除く配信", () => {
  const docs: Y.Doc[] = [];

  function newDoc(): Y.Doc {
    const doc = new Y.Doc();
    docs.push(doc);
    return doc;
  }

  afterEach(() => {
    for (const doc of docs) doc.destroy();
    docs.length = 0;
  });

  /** 溜まっている文書の配信（step2 の応答を含む）を doc に適用し、送信の記録を消す */
  function receiveSync(socket: TestSocket, doc: Y.Doc): void {
    for (const [data] of socket.send.mock.calls) {
      if (data[0] === MSG_SYNC) handleSyncMessage(doc, data);
    }
    socket.send.mockClear();
  }

  /** doc に edit を加え、その差分だけの sync メッセージを返す */
  function editMessage(doc: Y.Doc, edit: () => void): Uint8Array {
    let update: Uint8Array | undefined;
    doc.once("update", (data: Uint8Array) => {
      update = data;
    });
    doc.transact(edit);
    return encodeSyncUpdate(update!);
  }

  function contents(doc: Y.Doc) {
    return { list: doc.getArray("list").toJSON(), map: doc.getMap("map").toJSON() };
  }

  /** サーバーの文書（private なのでテストだけ型で開ける） */
  function serverDoc(room: CollabRoom): Y.Doc {
    return (room as unknown as { doc: Y.Doc }).doc;
  }

  it("文書の update と awareness は送信元に届かず、ほかの全員に 1 通ずつ届き、step1 の応答は送信元だけに届く", async () => {
    const { open, sender, receiver } = await openPair();
    const other = await openAs(open, "other");
    const doc = newDoc();

    sender.message(editMessage(doc, () => doc.getMap("map").set("name", "A")));
    expect(sender.send).not.toHaveBeenCalled();
    for (const socket of [receiver, other]) {
      expect(socket.send).toHaveBeenCalledTimes(1);
      const replica = newDoc();
      receiveSync(socket, replica);
      expect(replica.getMap("map").get("name")).toBe("A");
    }

    sender.message(awarenessMessage([{ clientID: 101, clock: 1, state: { name: "a" } }]));
    expect(sender.send).not.toHaveBeenCalled();
    for (const socket of [receiver, other]) {
      expect(socket.send).toHaveBeenCalledTimes(1);
      expect(receivedStates(socket).get(101)).toEqual({ name: "a" });
      socket.send.mockClear();
    }

    sender.message(encodeSyncStep1(newDoc()));
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(receiver.send).not.toHaveBeenCalled();
    expect(other.send).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "構造",
      prepare: (doc: Y.Doc) => doc.getArray("list").push(["B"]),
      depend: (doc: Y.Doc) => doc.getArray("list").push(["A"]),
      pending: { structs: true, ds: false },
      expected: { list: ["B", "A"], map: {} },
    },
    {
      label: "削除",
      prepare: (doc: Y.Doc) => doc.getMap("map").set("key", "B"),
      depend: (doc: Y.Doc) => doc.getMap("map").delete("key"),
      pending: { structs: false, ds: true },
      expected: { list: [], map: {} },
    },
  ])("依存待ちの$labelが解けた update は送信元にも届き、全員の文書が一致する", async ({ prepare, depend, pending, expected }) => {
    const { room, open } = createRoom();
    const a = await openAs(open, "a");
    const b = await openAs(open, "b");
    const c = await openAs(open, "c");
    const docA = newDoc();
    const docB = newDoc();
    const docC = newDoc();
    const server = serverDoc(room);

    // A は B の内容を持っているが、サーバーは失っている
    const premise = editMessage(docB, () => prepare(docB));
    handleSyncMessage(docA, premise);
    a.message(editMessage(docA, () => depend(docA)));
    expect(server.store.pendingStructs !== null).toBe(pending.structs);
    expect(server.store.pendingDs !== null).toBe(pending.ds);
    for (const socket of [a, b, c]) expect(socket.send).not.toHaveBeenCalled();

    b.message(premise);
    expect(server.store.pendingStructs).toBeNull();
    expect(server.store.pendingDs).toBeNull();
    for (const socket of [a, b, c]) expect(socket.send).toHaveBeenCalledTimes(1);
    receiveSync(a, docA);
    receiveSync(b, docB);
    receiveSync(c, docC);
    for (const doc of [docA, docB, docC, server]) expect(contents(doc)).toEqual(expected);

    b.message(editMessage(docB, () => docB.getMap("map").set("after", 1)));
    expect(b.send).not.toHaveBeenCalled();
    expect(a.send).toHaveBeenCalledTimes(1);
    expect(c.send).toHaveBeenCalledTimes(1);
  });

  it("切断中に別の参加者が編集しても、再接続して step1・step2 を交わすと文書が一致する", async () => {
    const { room, open } = createRoom();
    const a = await openAs(open, "a");
    const b = await openAs(open, "b");
    const docA = newDoc();
    const docB = newDoc();
    a.message(editMessage(docA, () => docA.getMap("map").set("first", "A")));
    receiveSync(b, docB);

    a.dispatchEvent(new Event("close"));
    b.message(editMessage(docB, () => docB.getMap("map").set("while-away", "B")));
    docA.getMap("map").set("offline", "A");

    const again = await open("a");
    await again.authenticate("a");
    // サーバーの step1 に step2 で答え、自分の step1 も送る
    const step2 = handleSyncMessage(docA, again.send.mock.calls[0]![0]);
    again.send.mockClear();
    again.message(step2!);
    again.message(encodeSyncStep1(docA));
    receiveSync(again, docA);
    receiveSync(b, docB);

    const expected = { list: [], map: { first: "A", "while-away": "B", offline: "A" } };
    for (const doc of [docA, docB, serverDoc(room)]) expect(contents(doc)).toEqual(expected);
  });
});

describe("client が step1 を送って受け取ってから書く契約", () => {
  it.each([1, 2_000])(
    "seed の後の step1 に step2 が返り、差分の編集が export に出る（clientID %i）",
    async (clientId) => {
      const { admin, open } = createRoom();
      const seed = new Y.Doc();
      seed.clientID = 1_000;
      const node = new Y.Map<unknown>();
      seed.getMap<Y.Map<unknown>>("nodes").set("1", node);
      node.set("label", "child");
      await expect(admin("seed", "POST", Y.encodeStateAsUpdate(seed))).resolves.toMatchObject({ status: 204 });
      const socket = await openAs(open, "client");
      const doc = new Y.Doc();
      doc.clientID = clientId;

      socket.message(encodeSyncStep1(doc));
      expect(socket.send).toHaveBeenCalledTimes(1);
      handleSyncMessage(doc, socket.send.mock.calls[0]![0]);
      const before = Y.encodeStateVector(doc);
      doc.getMap<Y.Map<unknown>>("nodes").get("1")!.set("label", "EDITED");
      socket.message(encodeSyncUpdate(Y.encodeStateAsUpdate(doc, before)));

      const exported = new Y.Doc();
      Y.applyUpdate(exported, await exportBytes(admin));
      expect(exported.getMap<Y.Map<unknown>>("nodes").get("1")!.get("label")).toBe("EDITED");
      seed.destroy();
      doc.destroy();
      exported.destroy();
    },
  );
});

it("同一ユーザーの対象リンクだけを停止し、認証中と再生成後も旧券を拒否する", async () => {
  const data = new Map<string, unknown>();
  const { open, admin, request } = createRoom({}, data);
  const owner = await open("u");
  const old = await open("u", { linkId: "old" });
  const other = await open("u", { linkId: "other" });
  await owner.authenticate("u");
  await old.authenticate("u", { linkId: "old" });
  await other.authenticate("u", { linkId: "other" });
  expect((await request("/rooms/map/revoke-link", { method: "POST" })).status).toBe(401);
  expect((await admin("revoke-link", "POST", new Uint8Array([32]))).status).toBe(400);
  const pending = await open("u", { linkId: "old" });
  const auth = pending.authenticate("u", { linkId: "old" });
  for (let i = 0; i < 2; i++) {
    expect((await admin("revoke-link", "POST", new TextEncoder().encode("old"))).status).toBe(204);
  }
  await auth;
  const retry = await createRoom({}, data).open("u", { linkId: "old" });
  await retry.authenticate("u", { linkId: "old" });
  for (const socket of [old, pending, retry]) expect(socket.close).toHaveBeenCalledWith(4403, "link-revoked");
  old.message(encodeSyncUpdate(makeUpdate("ignored")));
  expect(owner.send).toHaveBeenCalledTimes(1);
  owner.message(encodeSyncUpdate(makeUpdate("allowed")));
  expect(other.send).toHaveBeenCalledTimes(2);
  expect(old.send).toHaveBeenCalledTimes(1);
  expect(owner.close).not.toHaveBeenCalled();
  expect(other.close).not.toHaveBeenCalled();
});

it("保存後の変更時は切断せず、一致時だけ終了して再生成後も再試行できる", async () => {
  const data = new Map<string, unknown>();
  const { open, admin } = createRoom({}, data);
  const owner = await open("u");
  await owner.authenticate("u");
  const snapshot = async () => new Uint8Array(await (await admin("export")).arrayBuffer());
  const before = await snapshot();
  owner.message(encodeSyncUpdate(makeUpdate("new")));
  expect((await admin("destroy-if-unchanged", "POST", before)).status).toBe(409);
  expect(owner.close).not.toHaveBeenCalled();
  const saved = await snapshot();
  expect((await admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  expect(owner.close).toHaveBeenCalledWith(4410, "room-ended");
  const retry = createRoom({}, data);
  expect((await retry.admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  expect((await retry.request("/collab/map", { headers: { Upgrade: "websocket" } })).status).toBe(410);
});

it.each(["pending", "lost"])("TTL 退避が未確認なら文書を保持し、明示的に終了できる（%s）", async (status) => {
  const fetchMock = jest.spyOn(globalThis, "fetch");
  if (status === "lost") fetchMock.mockRejectedValue(new Error("response lost"));
  else fetchMock.mockResolvedValue(new Response(null, { status: 409 }));
  const { room, admin, open } = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
  const editor = await open("editor");
  await editor.authenticate("editor");
  const saved = makeUpdate("saved");
  await admin("seed", "POST", saved);
  editor.dispatchEvent(new Event("close"));
  jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
  await room.alarm();
  expect((await admin("export")).status).toBe(200);
  expect((await admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
});

it("分割保存した seed と編集を再生成後に復元し、最新の書き出しだけで終了する", async () => {
  const data = new Map<string, unknown>();
  const live = createRoom({}, data);
  const seed = makeUpdate("s".repeat(180_000));
  expect((await live.admin("seed", "POST", seed)).status).toBe(204);
  const editor = await live.open("u");
  await editor.authenticate("u");
  const doc = new Y.Doc();
  Y.applyUpdate(doc, seed);
  doc.getMap("map").set("changed", true);
  editor.message(encodeSyncUpdate(Y.encodeStateAsUpdate(doc)));
  doc.destroy();
  const restart = createRoom({}, data);
  const exported = await restart.admin("export");
  expect(exported.status).toBe(200);
  const saved = new Uint8Array(await exported.arrayBuffer());
  const restored = new Y.Doc();
  Y.applyUpdate(restored, saved);
  expect(restored.getMap("map").get("changed")).toBe(true);
  expect(restored.getMap("map").get("name")).toHaveLength(180_000);
  restored.destroy();
  for (const value of data.values()) {
    if (value instanceof Uint8Array) expect(value.length).toBeLessThan(128 * 1024);
  }
  await (await restart.open("u")).authenticate("u");
  expect((await restart.admin("destroy-if-unchanged", "POST", seed)).status).toBe(409);
  expect((await restart.admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
});

it("再生成後の alarm も元の空室期限とセッション ID で退避する", async () => {
  const data = new Map<string, unknown>();
  const live = createRoom({}, data);
  await live.admin("seed", "POST", makeUpdate("saved"));
  const editor = await live.open("u");
  await editor.authenticate("u");
  editor.dispatchEvent(new Event("close"));
  const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
  jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
  await createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL }, data).room.alarm();
  expect(post).toHaveBeenCalledWith(EVACUATE_URL, expect.objectContaining({
    headers: expect.objectContaining({ "x-collab-session-id": "map" }),
  }));
  expect(readName(post.mock.calls[0][1]!.body as Uint8Array)).toBe("saved");
});

it("旧形式の印しかない場合は空文書を公開しない", async () => {
  const restart = createRoom({}, new Map([["snapshot", new Uint8Array()]]));
  expect((await restart.admin("export")).status).toBe(503);
  expect((await restart.request("/collab/map", { headers: { Upgrade: "websocket" } })).status).toBe(503);
  expect((await restart.admin("destroy-if-unchanged", "POST", makeUpdate("wrong"))).status).toBe(412);
});

describe("destroy-if-unchanged の保存値との比較", () => {
  async function digestOf(update: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", update as Uint8Array<ArrayBuffer>));
  }

  /** 長さは同じで、最後の 1 byte だけ違う写し（長さだけの比較では見分けられない） */
  function withLastByteFlipped(bytes: Uint8Array): Uint8Array {
    const copy = bytes.slice();
    copy[copy.length - 1]! ^= 0xff;
    return copy;
  }

  async function destroyIfUnchanged(room: ReturnType<typeof createRoom>, body: Uint8Array): Promise<number> {
    return (await room.admin("destroy-if-unchanged", "POST", body)).status;
  }

  it("destroy で終わった部屋は、再生成の前も後も 412", async () => {
    const data = new Map<string, unknown>();
    const room = createRoom({}, data);
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const saved = await exportBytes(room.admin);
    expect((await room.admin("destroy", "POST")).status).toBe(204);
    expect(data.get("ended")).toEqual(new Uint8Array());
    expect(await destroyIfUnchanged(room, saved)).toBe(412);
    expect(await destroyIfUnchanged(createRoom({}, data), saved)).toBe(412);
  });

  it.each(["ended", "snapshot"])("%s の digest が同じ本文なら 204、1 byte 違えば 412", async (key) => {
    const body = makeUpdate("saved");
    const digest = await digestOf(body);
    const changed = createRoom({}, new Map([[key, withLastByteFlipped(digest)]]));
    expect(await destroyIfUnchanged(changed, body)).toBe(412);
    const data = new Map<string, unknown>([[key, digest]]);
    expect(await destroyIfUnchanged(createRoom({}, data), body)).toBe(204);
    expect(data.get("ended")).toEqual(digest);
  });

  it.each(["ended", "snapshot"])("%s の先頭が digest と同じでも、長ければ 412", async (key) => {
    const body = makeUpdate("saved");
    const longer = new Uint8Array(33);
    longer.set(await digestOf(body));
    expect(await destroyIfUnchanged(createRoom({}, new Map([[key, longer]])), body)).toBe(412);
  });

  it("旧形式の snapshot が空の配列なら 412 で、終了を記録しない", async () => {
    const data = new Map<string, unknown>([["snapshot", new Uint8Array()]]);
    expect(await destroyIfUnchanged(createRoom({}, data), makeUpdate("saved"))).toBe(412);
    expect(data.has("ended")).toBe(false);
  });

  it("今の文書と 1 byte 違う本文は 409 で、同じ本文なら 204", async () => {
    const room = createRoom();
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const saved = await exportBytes(room.admin);
    expect(await destroyIfUnchanged(room, withLastByteFlipped(saved))).toBe(409);
    expect(await destroyIfUnchanged(room, saved)).toBe(204);
  });
});

it("別の有効なチケットへの差し替えを拒否する", async () => {
  const socket = await createRoom().open("one");
  await socket.authenticate("two");
  expect(socket.close).toHaveBeenCalledWith(4401, "unauthorized");
  expect(socket.send).not.toHaveBeenCalled();
});

it("認証待ち8本まで許し、認証・切断・期限切れで枠を一度だけ戻す", async () => {
  const { open, request } = createRoom();
  const pending = [];
  for (let i = 0; i < 8; i++) pending.push(await open());
  async function full() {
    const ticket = await issueCollabTicket({ sessionId: "map", userId: "editor", linkId: null }, TICKET_SECRET);
    const count = sockets.length;
    const response = await request("/collab/map", {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": `dmm-v1, ticket.${ticket}` },
    });
    expect(response.status).toBe(429);
    expect(sockets.length).toBe(count);
  }
  await full();
  await pending[0].authenticate("editor");
  await open();
  await full();
  pending[1].dispatchEvent(new Event("close"));
  pending[1].dispatchEvent(new Event("error"));
  await open();
  await full();
  jest.advanceTimersByTime(COLLAB_WS_AUTH_TIMEOUT_MS);
  for (let i = 0; i < 8; i++) await open();
  await full();
});

describe("チケットの一回利用", () => {
  const issue = () => issueCollabTicket({ sessionId: "map", userId: "editor", linkId: null }, TICKET_SECRET);

  it("同時に一度だけ受理し、初回送信前の切断・再生成後も再利用を拒否する", async () => {
    const data = new Map<string, unknown>();
    const { upgrade } = createRoom({}, data);
    const ticket = await issue();
    const responses = await Promise.all([upgrade(ticket), upgrade(ticket)]);
    expect(responses.map(r => r.status).sort()).toEqual([101, 401]);
    sockets.at(-1)!.dispatchEvent(new Event("close"));
    expect((await upgrade(ticket)).status).toBe(401);
    const next = createRoom({}, data);
    expect((await next.upgrade(ticket)).status).toBe(401);
    const socket = await next.open();
    await socket.authenticate("editor");
    expect(socket.send).toHaveBeenCalled();
    expect(next.storage.transaction).toHaveBeenCalledTimes(2);
  });

  it("記録失敗時は受理しない", async () => {
    const { storage, upgrade } = createRoom();
    storage.transaction.mockRejectedValueOnce(new Error("failed"));
    expect((await upgrade(await issue())).status).toBe(503);
    expect(sockets).toHaveLength(0);
  });

  it("次回消費時に期限切れの記録を回収する", async () => {
    const data = new Map<string, unknown>();
    const { open } = createRoom({}, data);
    await open();
    const keys = () => [...data.keys()].filter(k => k.startsWith("used:"));
    expect(keys()).toHaveLength(1);
    const [old] = keys();
    jest.advanceTimersByTime(60000);
    await open();
    expect(keys()).toHaveLength(1);
    expect(data.has(old)).toBe(false);
  });
});

describe("文書の差分保存", () => {
  type Room = ReturnType<typeof createRoom>;

  /** 文書の保存だけを数える・止める・失敗させる（ほかのキーの保存は通す） */
  function controlDocumentWrites({ storage }: Room) {
    const save = storage.put.getMockImplementation()!;
    const control = { keys: [] as string[][], gate: async () => {} };
    storage.put.mockImplementation(async (key: unknown, value) => {
      const keys = typeof key === "string" ? [key] : Object.keys(key as object);
      if (keys.some((name) => /^(document|doc:|upd:)/.test(name))) {
        control.keys.push(keys);
        await control.gate();
      }
      return save(key as string, value);
    });
    return control;
  }

  function hold() {
    const { promise, resolve } = deferred();
    return { gate: () => promise, release: resolve };
  }

  const fail = async () => { throw new Error("storage down"); };
  const settle = () => jest.advanceTimersByTimeAsync(0);

  function edit(socket: TestSocket, key: string, value: unknown) {
    const doc = new Y.Doc();
    doc.getMap("map").set(key, value);
    socket.message(encodeSyncUpdate(Y.encodeStateAsUpdate(doc)));
    doc.destroy();
  }

  function readMap(update: Uint8Array) {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, update);
    const value = doc.getMap("map").toJSON();
    doc.destroy();
    return value;
  }

  it("参加者の update 1 通では文書の断片を書き直さず、差分だけを同じターンで書く", async () => {
    const room = createRoom();
    await room.admin("seed", "POST", makeUpdate("s".repeat(180_000)));
    const socket = await openAs(room.open, "editor");
    const writes = controlDocumentWrites(room);
    edit(socket, "x", 1);
    edit(socket, "y", 2);
    expect(writes.keys).toEqual([["upd:1:000000"], ["upd:1:000001"]]);
  });

  it("再生成後も差分を含めて export し、そのバイト列で終了できる", async () => {
    const data = new Map<string, unknown>();
    const live = createRoom({}, data);
    await live.admin("seed", "POST", makeUpdate("Seed"));
    const socket = await openAs(live.open, "editor");
    for (let i = 0; i < 20; i++) edit(socket, `k${i}`, i);
    const before = await exportBytes(live.admin);
    expect([...data.keys()].filter((key) => key.startsWith("upd:"))).toHaveLength(20);

    const restart = createRoom({}, data);
    const saved = await exportBytes(restart.admin);
    expect(readMap(saved)).toEqual(readMap(before));
    expect(readMap(saved)).toMatchObject({ name: "Seed", k0: 0, k19: 19 });
    expect((await restart.admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  });

  it("先の書き込みが失敗したままの export は成功を返さず、回復後は全編集を保存して返す", async () => {
    const data = new Map<string, unknown>();
    const room = createRoom({}, data);
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const socket = await openAs(room.open, "editor");
    const writes = controlDocumentWrites(room);
    writes.gate = fail;
    edit(socket, "x", 1);
    await expect(room.admin("export")).rejects.toThrow("storage down");
    expect(console.log).toHaveBeenCalledWith("room-write-failed");

    writes.gate = async () => {};
    expect((await room.admin("export")).status).toBe(200);
    expect(readMap(await exportBytes(createRoom({}, data).admin))).toEqual({ name: "Seed", x: 1 });
  });

  it("export は保存の保留中に別の update が届いたら 503 を返す", async () => {
    const room = createRoom();
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const socket = await openAs(room.open, "editor");
    const writes = controlDocumentWrites(room);
    const { gate, release } = hold();
    writes.gate = gate;
    edit(socket, "x", 1);
    const exported = room.admin("export");
    await settle();
    edit(socket, "y", 2);
    release();
    expect((await exported).status).toBe(503);
    expect((await room.admin("export")).status).toBe(200);
  });

  it("seed は保存の保留中は応答せず、確定後に 204 を返す", async () => {
    const room = createRoom();
    const writes = controlDocumentWrites(room);
    const { gate, release } = hold();
    writes.gate = gate;
    let status = 0;
    const seeded = room.admin("seed", "POST", makeUpdate("Seed")).then((response) => { status = response.status; });
    await settle();
    expect(writes.keys).toEqual([["document", "doc:0"]]);
    expect(status).toBe(0);
    release();
    await seeded;
    expect(status).toBe(204);
  });

  it("seed は保存が失敗し続ければ例外にする", async () => {
    const room = createRoom();
    controlDocumentWrites(room).gate = fail;
    await expect(room.admin("seed", "POST", makeUpdate("Seed"))).rejects.toThrow("storage down");
  });

  it("URL への退避は保存が失敗し続ける間は送らず、60 秒後の alarm を張る", async () => {
    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const room = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const socket = await openAs(room.open, "editor");
    const writes = controlDocumentWrites(room);
    writes.gate = fail;
    edit(socket, "x", 1);
    socket.dispatchEvent(new Event("close"));
    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    await room.room.alarm();
    expect(post).not.toHaveBeenCalled();
    expect(jest.mocked(console.log).mock.calls.filter(([line]) => line === "evacuate-failed")).toHaveLength(1);
    expect(room.storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + 60_000);

    writes.gate = async () => {};
    jest.setSystemTime(Date.now() + 60_000);
    await room.room.alarm();
    expect(readMap(post.mock.calls[0][1]!.body as Uint8Array)).toEqual({ name: "Seed", x: 1 });
  });

  it("URL への退避は、保存を待つ間に別の人が編集したら送らずに続ける", async () => {
    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const room = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const socket = await openAs(room.open, "editor");
    const writes = controlDocumentWrites(room);
    const { gate, release } = hold();
    writes.gate = gate;
    edit(socket, "x", 1);
    socket.dispatchEvent(new Event("close"));
    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    const alarm = room.room.alarm();
    await settle();
    const late = await openAs(room.open, "late");
    edit(late, "y", 2);
    release();
    await alarm;

    expect(post).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalledWith(expect.stringMatching(/^evacuate-/));
    expect(room.storage.setAlarm).not.toHaveBeenCalledWith(Date.now() + 60_000);
    expect(late.close).not.toHaveBeenCalled();
    expect(readMap(await exportBytes(room.admin))).toEqual({ name: "Seed", x: 1, y: 2 });
  });

  it("URL への退避は、保存を待つ間に接続なしで文書が変わったら送らず、空室の期限で alarm を張り直す", async () => {
    const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const room = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
    await room.admin("seed", "POST", makeUpdate("Seed"));
    const socket = await openAs(room.open, "editor");
    const writes = controlDocumentWrites(room);
    const { gate, release } = hold();
    writes.gate = gate;
    edit(socket, "x", 1);
    socket.dispatchEvent(new Event("close"));
    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    const alarm = room.room.alarm();
    await settle();
    const doc = new Y.Doc();
    doc.getMap("map").set("y", 2);
    const exported = room.admin("export", "POST", Y.encodeStateAsUpdate(doc));
    doc.destroy();
    await settle();
    // 終了用の update は適用済みで、その保存も止まっている
    expect(writes.keys).toHaveLength(2);
    room.storage.setAlarm.mockClear();
    release();
    await alarm;

    // 接続が無いままなので、空室になった時刻からの期限は変わらない
    expect(room.storage.setAlarm.mock.calls).toEqual([[NOW + COLLAB_EMPTY_ROOM_TTL_MS]]);
    expect(post).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalledWith(expect.stringMatching(/^evacuate-/));
    expect((await exported).status).toBe(200);
    expect(readMap(await exportBytes(room.admin))).toEqual({ name: "Seed", x: 1, y: 2 });
  });

  function pauseEvacuation() {
    const timeout = new AbortController();
    jest.spyOn(AbortSignal, "timeout").mockReturnValueOnce(timeout.signal);
    const posting = deferred();
    const gate = deferred<Response>();
    const post = jest.spyOn(globalThis, "fetch")
      .mockImplementationOnce((_, init) => {
        posting.resolve();
        const signal = init?.signal;
        signal?.addEventListener("abort", () => gate.reject(signal.reason), { once: true });
        return gate.promise;
      })
      .mockResolvedValue(new Response(null, { status: 204 }));
    function release(timedOut: boolean) {
      if (timedOut) timeout.abort();
      gate.resolve(new Response(null, { status: 204 }));
    }
    return { timeout, posting, post, release };
  }

  it("退避が時間切れなら文書を残し、60 秒後の再試行が成功したら破棄する", async () => {
    const { timeout, posting, post, release } = pauseEvacuation();
    const { room, admin, storage } = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
    const saved = makeUpdate("Seed");
    await admin("seed", "POST", saved);
    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    const alarm = room.alarm();
    try {
      await posting.promise;
      expect(post.mock.calls[0][1]?.signal).toBe(timeout.signal);
    } finally {
      release(true);
      await alarm;
    }
    expect(console.log).toHaveBeenCalledWith("evacuate-failed");
    expect(await exportBytes(admin)).toEqual(saved);
    expect(storage.setAlarm).toHaveBeenLastCalledWith(Date.now() + 60_000);

    jest.setSystemTime(Date.now() + 60_000);
    await room.alarm();
    expect(post).toHaveBeenNthCalledWith(2, EVACUATE_URL, expect.objectContaining({ body: saved }));
    expect(console.log).toHaveBeenCalledWith("evacuate-ok");
    expect((await admin("export")).status).toBe(404);
  });

  it.each([false, true])(
    "退避の応答前に終了したら、終了の記録を上書きせず再予約しない（時間切れ=%s）",
    async (timedOut) => {
      const { timeout, posting, post, release } = pauseEvacuation();
      const { room, admin, storage } = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL });
      const saved = makeUpdate("Seed");
      await admin("seed", "POST", saved);
      storage.setAlarm.mockClear();
      jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      const alarm = room.alarm();
      try {
        await posting.promise;
        expect(post.mock.calls[0][1]?.signal).toBe(timeout.signal);
        expect((await admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
      } finally {
        release(timedOut);
        await alarm;
      }
      expect(console.log).toHaveBeenCalledWith(timedOut ? "evacuate-failed" : "evacuate-ok");
      expect((await admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
      expect(storage.setAlarm).not.toHaveBeenCalled();
    },
  );

  it("64 KiB を超える退避では、文書全体を保存してから印を書く", async () => {
    const data = new Map<string, unknown>();
    const room = createRoom({}, data);
    await room.admin("seed", "POST", makeUpdate("s".repeat(100_000)));
    const socket = await openAs(room.open, "editor");
    edit(socket, "x", 1);
    socket.dispatchEvent(new Event("close"));
    const writes = controlDocumentWrites(room);
    writes.gate = fail;
    jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
    await room.room.alarm();
    expect(data.has("evacuatedUpdate")).toBe(false);

    writes.gate = async () => {};
    writes.keys.length = 0;
    jest.setSystemTime(Date.now() + 60_000);
    await room.room.alarm();
    expect(writes.keys).toEqual([["document", "doc:0", "doc:65536"]]);
    expect(data.get("evacuatedUpdate")).toEqual({ source: "document" });
    data.delete("ended");
    expect(readMap(await exportBytes(createRoom({}, data).admin))).toMatchObject({ x: 1 });
  });
});
