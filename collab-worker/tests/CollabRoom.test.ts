import { jest } from "@jest/globals";
import { CollabRoom, type CollabEnv } from "../src/CollabRoom";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_EMPTY_ROOM_TTL_MS,
  COLLAB_MAX_CONNECTIONS,
  COLLAB_MAX_DOC_BYTES,
  COLLAB_MAX_DOC_STRUCTS,
  COLLAB_RECONNECT_GRACE_MS,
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

const NOW = Date.UTC(2026, 11, 3);
const SERVICE_SECRET = "service";
const TICKET_SECRET = "ticket";
const EVACUATE_URL = "https://api.example.test/evacuate";
const DROP_URL = "https://api.example.test/drop";

class TestSocket extends EventTarget {
  readonly accept = jest.fn();
  readonly send = jest.fn<(data: Uint8Array) => void>();
  readonly close = jest.fn<(code: number, reason: string) => void>();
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
    options: { sessionId?: string; binary?: boolean; failSend?: boolean } = {},
  ) {
    const ticket = await issueCollabTicket(
      { sessionId: options.sessionId ?? "map", userId },
      TICKET_SECRET,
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

function createRoom(options: Partial<CollabEnv> = {}) {
  const storage = {
    setAlarm: jest.fn<(deadline: number) => Promise<void>>().mockResolvedValue(),
    deleteAlarm: jest.fn<() => Promise<void>>().mockResolvedValue(),
    put: jest.fn<(key: string, update: Uint8Array) => Promise<void>>().mockResolvedValue(),
  };
  const room = new CollabRoom({ storage } as unknown as DurableObjectState, {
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

  async function open() {
    const response = await request("/collab/map", { headers: { Upgrade: "websocket" } });
    expect(response.status).toBe(101);
    expect(response.webSocket).toBeInstanceOf(TestSocket);
    const server = sockets.at(-1)!;
    expect(server.accept).toHaveBeenCalledTimes(1);
    return server;
  }

  return { room, storage, request, admin, open };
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
    for (const action of ["export", "connections"]) {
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

  it("手動破棄で接続を閉じて seed/export/再接続を拒否する", async () => {
    const { admin, open, request, storage } = createRoom();
    const editor = await open();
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
    expect(storage.put).not.toHaveBeenCalled();
  });

  it("既に開いていたソケットの認証を破棄後に拒否する", async () => {
    const { admin, open } = createRoom();
    const pending = await open();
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

    const wrongSession = await open();
    await wrongSession.authenticate("editor", { sessionId: "other" });
    expect(wrongSession.close).toHaveBeenCalledWith(4401, "unauthorized");
    expect(wrongSession.send).not.toHaveBeenCalled();

    const claims = { sessionId: "map", userId: "editor" };
    const rejectedTickets = [
      await issueCollabTicket(claims, "wrong-signing-key"),
      await issueCollabTicket({ ...claims, exp: 1 }, TICKET_SECRET),
    ];
    for (const ticket of rejectedTickets) {
      const socket = await open();
      const rejected = new Promise<void>((resolve) => {
        socket.close.mockImplementationOnce(() => resolve());
      });
      socket.message(`ticket:${ticket}`);
      await rejected;
      expect(socket.close).toHaveBeenCalledWith(4401, "unauthorized");
      expect(socket.send).not.toHaveBeenCalled();
    }

    jest.advanceTimersByTime(COLLAB_WS_AUTH_TIMEOUT_MS);
    expect(invalid.close).toHaveBeenCalledTimes(1);
  });

  it("接続上限と認証期限を適用し、認証済み接続を維持する", async () => {
    const { open, admin } = createRoom();
    const active = [];
    for (let index = 0; index < COLLAB_MAX_CONNECTIONS; index++) {
      const socket = await open();
      await socket.authenticate(`editor-${index}`);
      active.push(socket);
    }
    const extra = await open();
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

  it("文書と awareness を配信し、未認証ソケットと seed を配信対象から外す", async () => {
    const { open, admin } = createRoom();
    const sender = await open();
    const receiver = await open();
    const pending = await open();
    const broken = await open();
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
    expect(sender.send).toHaveBeenCalledWith(broadcast);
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
    expect(sender.send).toHaveBeenCalledWith(presence);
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
    const sender = await open();
    const receiver = await open();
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

describe("CollabRoom の alarm", () => {
  it.each([true, false])("再接続猶予を消化し、脱落通知を一度だけ送る（成功=%s）", async (ok) => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: ok ? 204 : 500 }));
    const { room, open, admin, storage } = createRoom({ PARTICIPANT_DROP_URL: DROP_URL });
    const owner = await open();
    await owner.authenticate("owner");
    const editor = await open();
    await editor.authenticate("editor");
    owner.dispatchEvent(new Event("close"));
    expect(storage.setAlarm).toHaveBeenLastCalledWith(NOW + COLLAB_RECONNECT_GRACE_MS);
    await expect((await admin("connections")).json()).resolves.toEqual({ count: 2 });

    jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
    await room.alarm();
    expect(fetchMock).toHaveBeenCalledWith(DROP_URL, {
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

  it.each(["ok", "http-failure", "network-failure", "local", "local-failure"])(
    "空室 TTL に達した文書を退避してルームを破棄する（%s）",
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
      if (outcome === "local-failure") {
        storage.put.mockRejectedValue(new Error("storage down"));
      }
      const editor = await open();
      await editor.authenticate("editor");
      await admin("seed", "POST", makeUpdate("Archived"));
      editor.dispatchEvent(new Event("error"));
      jest.setSystemTime(NOW + COLLAB_RECONNECT_GRACE_MS);
      await room.alarm();
      expect(console.log).toHaveBeenCalledWith("participant-drop-misconfigured");
      expect(storage.setAlarm).toHaveBeenLastCalledWith(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storage.put).not.toHaveBeenCalled();

      jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      const pending = await open();
      await room.alarm();
      expect(pending.close).toHaveBeenCalledWith(1000, "room-ttl");
      await expect(admin("export")).resolves.toMatchObject({ status: 404 });
      if (local) {
        expect(fetchMock).not.toHaveBeenCalled();
        expect(storage.put.mock.calls[0][0]).toBe("evacuatedUpdate");
        expect(readName(storage.put.mock.calls[0][1])).toBe("Archived");
        expect(console.log).toHaveBeenCalledWith(outcome === "local" ? "evacuate-stored" : "evacuate-store-failed");
      } else {
        expect(storage.put).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledWith(EVACUATE_URL, {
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
    const socket = await open();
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

  it.each(unusableSecrets)("TICKET_SECRET=%p では WS 認証を 4401 で閉じる", async (secret) => {
    const { open } = createRoom({ TICKET_SECRET: secret });
    // 空白だけの秘密は同じ値で署名したチケットでも通さない（他は別の秘密で署名）
    const signingSecret = secret === "   " ? secret : "other-secret";
    const ticket = await issueCollabTicket({ sessionId: "map", userId: "editor" }, signingSecret);
    const socket = await open();
    const rejected = new Promise<void>((resolve) => {
      socket.close.mockImplementationOnce(() => resolve());
    });
    socket.message(`ticket:${ticket}`);
    await rejected;
    expect(socket.close).toHaveBeenCalledWith(4401, "unauthorized");
    expect(socket.send).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith("ws-auth-failed reason=ticket-secret-missing");
    expect(console.log).not.toHaveBeenCalledWith("ws-auth-failed reason=invalid-ticket");
  });

  it.each(unusableSecrets)("SERVICE_SECRET=%p では参加者削除を送らない", async (secret) => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const { room, open } = createRoom({ PARTICIPANT_DROP_URL: DROP_URL, SERVICE_SECRET: secret });
    const owner = await open();
    await owner.authenticate("owner");
    const editor = await open();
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
        storage.put.mockRejectedValue(new Error("storage down"));
      }
      await room.alarm();

      jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
      jest.mocked(console.log).mockClear();
      await room.alarm();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storage.put.mock.calls[0][0]).toBe("evacuatedUpdate");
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
    expect(storage.put.mock.calls[0][0]).toBe("evacuatedUpdate");
    expect(console.log).toHaveBeenCalledWith("evacuate-stored");
    expect(console.log).not.toHaveBeenCalledWith("service-secret-missing");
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

describe("CollabRoom の文書の上限", () => {
  async function openPair() {
    const room = createRoom();
    const sender = await room.open();
    const receiver = await room.open();
    await sender.authenticate("sender");
    await receiver.authenticate("receiver");
    sender.send.mockClear();
    receiver.send.mockClear();
    return { ...room, sender, receiver };
  }

  function expectTooLarge(socket: TestSocket) {
    expect(socket.close).toHaveBeenCalledWith(
      COLLAB_CLOSE_TOO_LARGE,
      COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
    );
    expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=document-too-large");
    // 判定の結果ごとに副作用は 1 つだけ（上限超えを読めないメッセージとして扱わない）
    expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
  }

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
    const { admin, sender, receiver } = await openPair();
    sender.message(encodeSyncUpdate(overStructLimit()));
    expectTooLarge(sender);

    receiver.message(encodeSyncUpdate(makeUpdate("Peer")));

    expect(readName(await exportBytes(admin))).toBe("Peer");
    expect(receiver.send).toHaveBeenCalled();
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

  it("seed の body が上限を超えると適用せずに 413 を返す", async () => {
    const { admin } = createRoom();

    await expect(admin("seed", "POST", overStructLimit())).resolves.toMatchObject({ status: 413 });

    expect(console.log).toHaveBeenCalledWith("seed-too-large");
    expect(await exportBytes(admin)).toEqual(Y.encodeStateAsUpdate(new Y.Doc()));
    await expect(admin("seed", "POST", makeUpdate("Seed"))).resolves.toMatchObject({ status: 204 });
  });
});
