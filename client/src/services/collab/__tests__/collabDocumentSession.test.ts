import { TextDecoder, TextEncoder } from "util";
import {
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
  COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";
import { yDocToMapDocument } from "@/domain/collab/mapDocumentYjsRead";
import { applyMapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import {
  createCollabDocumentSession,
  type CollabDocumentSession,
} from "@/services/collab/collabDocumentSession";
import {
  classifyCollabMessage,
  COLLAB_REMOTE_WS_ORIGIN,
  encodeSyncStep1,
  encodeSyncUpdate,
  handleCollabSyncMessage,
  Y,
} from "@/services/collab/collabYjsProtocol";
import { createFakeCollabSendScheduler } from "@/services/collab/testing/fakeCollabSendScheduler";
import { maxSendsInWindow } from "@/services/collab/testing/sendWindowCount";
import type { MapDocumentV3 } from "@/types/mapDocument";

Object.assign(globalThis, { TextEncoder, TextDecoder });

const baseDoc: MapDocumentV3 = {
  version: 3,
  layoutMode: "manual",
  nodes: [
    {
      id: 1,
      parentId: null,
      label: "ルート",
      importance: "high",
      x: 0,
      y: 0,
      width: 100,
      height: 40,
    },
  ],
};

describe("createCollabDocumentSession", () => {
  it("最初の push の後は Undo できず、2 回目の自操作だけを Undo し、リモートのノードは残す", () => {
    const session = createCollabDocumentSession({ send: () => {} });

    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(session.undo.canUndo()).toBe(false);

    expect(
      session.pushLocalDocument({
        ...baseDoc,
        nodes: [{ ...baseDoc.nodes[0]!, label: "自分" }],
      }),
    ).toBe(true);
    expect(session.undo.canUndo()).toBe(true);

    applyMapDocumentToYDoc(
      session.doc,
      {
        ...baseDoc,
        nodes: [
          { ...baseDoc.nodes[0]!, label: "自分" },
          {
            id: 2,
            parentId: 1,
            label: "他者",
            importance: "low",
            x: 1,
            y: 1,
            width: 10,
            height: 10,
          },
        ],
      },
      COLLAB_REMOTE_WS_ORIGIN,
    );

    expect(session.undo.undo()).toBe(true);
    const after = session.readDocument();
    // 自操作（label=自分）だけが戻る。他者ノードはリモート origin のため残る
    expect(after?.nodes.find((n) => n.id === 1)?.label).toBe("ルート");
    expect(after?.nodes.some((n) => n.id === 2)).toBe(true);
    session.destroy();
  });

  it("最初の push は Undo の対象にならず、sync update として送られる", () => {
    const send = jest.fn();
    const session = createCollabDocumentSession({ send });
    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(session.undo.canUndo()).toBe(false);
    expect(session.undo.undo()).toBe(false);
    expect(session.readDocument()).toEqual(baseDoc);
    session.destroy();
  });

  it("最初の push が検証に失敗したら、次の push が最初の書き込みになる", () => {
    const send = jest.fn();
    const session = createCollabDocumentSession({ send });
    const invalid: MapDocumentV3 = {
      ...baseDoc,
      nodes: [{ ...baseDoc.nodes[0]!, parentId: 99 }],
    };
    expect(session.pushLocalDocument(invalid)).toBe(false);
    expect(send).not.toHaveBeenCalled();

    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(session.undo.canUndo()).toBe(false);
    session.destroy();
  });

  it("awareness から参加者を読む", () => {
    const session = createCollabDocumentSession({ send: () => {} });
    session.setLocalAwareness({
      userId: "u1",
      displayName: "太郎",
      selectedNodeIds: [1],
      viewportCenter: { x: 0, y: 0 },
    });
    const participants = session.readParticipants();
    expect(participants).toEqual([
      expect.objectContaining({ userId: "u1", displayName: "太郎" }),
    ]);
    expect(participants[0]?.color).toMatch(/^#/);
    session.destroy();
  });

  it("readPresenceMaps は excludeUserId の自分を落とし、選択とビューポートを載せる", () => {
    const session = createCollabDocumentSession({ send: () => {} });
    session.setLocalAwareness({
      userId: "me",
      displayName: "自分",
      selectedNodeIds: [1],
      viewportCenter: { x: 10, y: 20 },
    });
    const selfOnly = session.readPresenceMaps("me");
    expect(selfOnly.remoteSelections.size).toBe(0);
    expect(selfOnly.remoteViewports.size).toBe(0);

    const asOther = session.readPresenceMaps("other");
    expect(asOther.remoteSelections.get("me")).toEqual([1]);
    expect(asOther.remoteViewports.get("me")).toEqual({ x: 10, y: 20 });
    session.destroy();
  });
});

const INTERVAL = COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS;

/** ルートに子を (nodeCount - 1) 個つないだ文書 */
function makeLargeDoc(nodeCount: number): MapDocumentV3 {
  const root = baseDoc.nodes[0]!;
  const children = Array.from({ length: nodeCount - 1 }, (_, i) => ({
    id: i + 2,
    parentId: root.id,
    label: `ノード${i + 2}`,
    importance: "low" as const,
    x: i * 10,
    y: i * 10,
    width: 80,
    height: 30,
  }));
  return { ...baseDoc, nodes: [root, ...children] };
}

function withNode(
  document: MapDocumentV3,
  nodeId: number,
  patch: Partial<MapDocumentV3["nodes"][number]>,
): MapDocumentV3 {
  return {
    ...document,
    nodes: document.nodes.map((n) =>
      n.id === nodeId ? { ...n, ...patch } : n,
    ),
  };
}

function setupBatched() {
  const fake = createFakeCollabSendScheduler();
  const send = jest.fn<void, [Uint8Array]>();
  const session = createCollabDocumentSession({
    send,
    scheduler: fake.scheduler,
  });
  return { fake, send, session };
}

describe("createCollabDocumentSession の送信の束ね", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("1 ノードだけ変えたときは、文書全体の 1/10 未満のバイト数しか送らない", () => {
    const { fake, send, session } = setupBatched();
    const large = makeLargeDoc(500);
    expect(session.pushLocalDocument(large)).toBe(true);
    send.mockClear();

    expect(
      session.pushLocalDocument(withNode(large, 250, { label: "変更" })),
    ).toBe(true);
    fake.advance(INTERVAL);

    const sentBytes = send.mock.calls.reduce(
      (sum, [data]) => sum + data.byteLength,
      0,
    );
    expect(sentBytes).toBeGreaterThan(0);
    expect(sentBytes * 10).toBeLessThan(
      Y.encodeStateAsUpdate(session.doc).byteLength,
    );
    session.destroy();
  });

  /**
   * 間隔より短い周期で操作し続けたときの送信の時刻を集める。
   * - 窓の中の上限: windowMs / 間隔を切り上げる（窓の先頭でも送れる）
   * - 操作の周期: 間隔の 1/3（間隔の中に複数の操作が入り、束ねが効く）
   * - 送信の数の下限: 上限の 1.5 倍（窓を 1 つ以上またいで数え、空振りを防ぐ）
   * - 操作の回数: 下限の 2 倍の送信が起きるだけの時間ぶん
   */
  function runRapidEdits() {
    const { fake, send, session } = setupBatched();
    const maxPerWindow = Math.ceil(COLLAB_DOC_UPDATE_LIMIT.windowMs / INTERVAL);
    const period = Math.floor(INTERVAL / 3);
    const minSends = Math.ceil(maxPerWindow * 1.5);
    const operations = Math.ceil((minSends * 2 * INTERVAL) / period);
    const times: number[] = [];
    const messages: Uint8Array[] = [];
    send.mockImplementation((data) => {
      times.push(fake.scheduler.now());
      messages.push(data);
    });

    let current = makeLargeDoc(3);
    expect(session.pushLocalDocument(current)).toBe(true);
    for (let i = 1; i <= operations; i++) {
      fake.advance(period);
      current = withNode(current, 2, { x: i });
      expect(session.pushLocalDocument(current)).toBe(true);
    }
    fake.advance(INTERVAL);
    return { fake, session, times, messages, maxPerWindow, minSends };
  }

  it("間隔より短い周期で操作しても、窓の中の送信は上限以下になる", () => {
    const { session, times, messages, maxPerWindow, minSends } =
      runRapidEdits();
    // 上限の検査は、まとめずに送る大きさを超えない update に限る
    for (const message of messages) {
      expect(message.byteLength).toBeLessThan(
        COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
      );
    }
    expect(times.length).toBeGreaterThanOrEqual(minSends);
    expect(
      maxSendsInWindow(times, COLLAB_DOC_UPDATE_LIMIT.windowMs),
    ).toBeLessThanOrEqual(maxPerWindow);
    session.destroy();
  });

  it("束ねて送ったメッセージを順に適用すると、手元の文書と同じになる", () => {
    const { session, messages } = runRapidEdits();
    const receiver = new Y.Doc();
    for (const message of messages) {
      handleCollabSyncMessage(receiver, message);
    }
    const received = yDocToMapDocument(receiver);
    expect(received.ok).toBe(true);
    expect(received.ok ? received.value : null).toEqual(session.readDocument());
    receiver.destroy();
    session.destroy();
  });

  it("終了 update には WebSocket で未送信の編集と削除が入る", () => {
    const { send, session } = setupBatched();
    const receiver = new Y.Doc();
    try {
      const initial = makeLargeDoc(2);
      expect(session.pushLocalDocument(initial)).toBe(true);
      handleCollabSyncMessage(receiver, send.mock.calls[0]![0]!);

      const edited = withNode(initial, 1, { label: "終了直前の編集" });
      const final = { ...edited, nodes: edited.nodes.filter((node) => node.id !== 2) };
      expect(session.pushLocalDocument(final)).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);

      Y.applyUpdate(receiver, session.encodeEndUpdate());
      expect(yDocToMapDocument(receiver)).toEqual({ ok: true, value: final });
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      receiver.destroy();
      session.destroy();
    }
  });

  it("flushPendingUpdates は送信待ちをすぐ送り、そのあと時計を進めても送らない", () => {
    const { fake, send, session } = setupBatched();
    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(
      session.pushLocalDocument(withNode(baseDoc, 1, { label: "a" })),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);

    session.flushPendingUpdates();
    expect(send).toHaveBeenCalledTimes(2);
    fake.advance(INTERVAL);
    expect(send).toHaveBeenCalledTimes(2);
    session.destroy();
  });

  it("destroy は送信待ちをその場で送り、タイマーを残さない", () => {
    const { fake, send, session } = setupBatched();
    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(
      session.pushLocalDocument(withNode(baseDoc, 1, { label: "a" })),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);

    session.destroy();
    expect(send).toHaveBeenCalledTimes(2);
    expect(fake.pendingTimers()).toBe(0);
    fake.advance(INTERVAL);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("リモートからの update は送らない", () => {
    const { fake, send, session } = setupBatched();
    const remote = new Y.Doc();
    applyMapDocumentToYDoc(remote, baseDoc, "remote-test");
    const reply = jest.fn();
    session.handleMessage(
      encodeSyncUpdate(Y.encodeStateAsUpdate(remote)),
      reply,
    );
    fake.advance(INTERVAL);
    expect(send).not.toHaveBeenCalled();
    expect(session.readDocument()).toEqual(baseDoc);
    remote.destroy();
    session.destroy();
  });

  it("doc の update が送信待ちでも、awareness はすぐ送る", () => {
    const { send, session } = setupBatched();
    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(
      session.pushLocalDocument(withNode(baseDoc, 1, { label: "a" })),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);

    session.setLocalAwareness({
      userId: "u1",
      displayName: "太郎",
      selectedNodeIds: [1],
      viewportCenter: { x: 0, y: 0 },
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(classifyCollabMessage(send.mock.calls[1]![0])).toBe("awareness");
    session.destroy();
  });

  it("破棄中の送信が失敗しても、destroy は例外を伝播せず後始末する", () => {
    const { fake, send, session } = setupBatched();
    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(
      session.pushLocalDocument(withNode(baseDoc, 1, { label: "a" })),
    ).toBe(true);
    expect(fake.pendingTimers()).toBeGreaterThan(0);
    send.mockImplementation(() => {
      throw new Error("send failed");
    });

    expect(() => session.destroy()).not.toThrow();

    expect(fake.pendingTimers()).toBe(0);
    expect(
      session.pushLocalDocument(withNode(baseDoc, 1, { label: "b" })),
    ).toBe(false);
  });

  it("scheduler を省略しても、既定の scheduler で束ねて送る", () => {
    const send = jest.fn();
    const session = createCollabDocumentSession({ send });
    // 作成の後に入れる（既定の scheduler は呼び出し時にグローバルを参照する）
    jest.useFakeTimers();
    expect(session.pushLocalDocument(baseDoc)).toBe(true);
    expect(
      session.pushLocalDocument(withNode(baseDoc, 1, { label: "a" })),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(INTERVAL);
    expect(send).toHaveBeenCalledTimes(2);
    session.destroy();
  });
});

const SEED_CLIENT_ID = 1_000;

function seededServer(): Y.Doc {
  const server = new Y.Doc();
  server.clientID = SEED_CLIENT_ID;
  applyMapDocumentToYDoc(server, makeLargeDoc(2), "seed");
  return server;
}

/** Worker と同じ順で往復する（client の step1、Worker の step1、双方の step2） */
function connect(session: CollabDocumentSession, server: Y.Doc) {
  const toServer: Uint8Array[] = [];
  const send = (data: Uint8Array) => {
    toServer.push(data);
  };
  session.requestSync(send);
  session.handleMessage(encodeSyncStep1(server), send);
  for (const message of toServer) {
    const reply = handleCollabSyncMessage(server, message);
    if (reply) session.handleMessage(reply, send);
  }
}

/** session の送信をそのままサーバーへ適用する */
function sessionFor(server: Y.Doc) {
  return createCollabDocumentSession({
    send: (data) => {
      handleCollabSyncMessage(server, data);
    },
    scheduler: createFakeCollabSendScheduler().scheduler,
  });
}

function exportedLabels(server: Y.Doc): string[] {
  const exported = new Y.Doc();
  Y.applyUpdate(exported, Y.encodeStateAsUpdate(server));
  const result = yDocToMapDocument(exported);
  exported.destroy();
  if (!result.ok) throw new Error(result.reason);
  return [...result.value.nodes].sort((a, b) => a.id - b.id).map((n) => n.label);
}

function structCount(doc: Y.Doc): number {
  return Y.decodeUpdate(Y.encodeStateAsUpdate(doc)).structs.length;
}

describe("createCollabDocumentSession の初回同期", () => {
  it.each([1, 2_000])(
    "受け取ってから書けば、clientID %i でも編集がサーバーの書き出しに出る",
    (clientId) => {
      const server = seededServer();
      const session = sessionFor(server);
      session.doc.clientID = clientId;
      connect(session, server);
      const received = session.readDocument()!;

      expect(session.pushLocalDocument(withNode(received, 2, { label: "EDITED" }))).toBe(true);
      session.flushPendingUpdates();

      expect(exportedLabels(server)).toEqual(["ルート", "EDITED"]);
      session.destroy();
    },
  );

  it("つなぎ直すと他者の変更が届き、step2 の適用は投影を通知しない", () => {
    const server = seededServer();
    const session = sessionFor(server);
    const listener = jest.fn<void, [MapDocumentV3]>();
    session.onRemoteOrUndoDocument(listener);
    connect(session, server);
    applyMapDocumentToYDoc(server, withNode(makeLargeDoc(2), 2, { label: "OTHER" }), "other");

    connect(session, server);

    expect(session.readDocument()?.nodes.find((n) => n.id === 2)?.label).toBe("OTHER");
    expect(listener).not.toHaveBeenCalled();
    session.destroy();
  });

  it("join を繰り返しても struct が増えない", () => {
    const server = seededServer();
    const before = structCount(server);
    for (let i = 0; i < 4; i++) {
      const session = sessionFor(server);
      connect(session, server);
      expect(session.pushLocalDocument(session.readDocument()!)).toBe(true);
      session.flushPendingUpdates();
      session.destroy();
    }
    expect(structCount(server)).toBe(before);
  });

  it("syncStatus は step2 の前は pending、空は empty、読める文書は ready を返す", () => {
    const empty = new Y.Doc();
    const session = sessionFor(empty);
    expect(session.syncStatus()).toBe("pending");
    connect(session, empty);
    expect(session.syncStatus()).toBe("empty");
    session.destroy();

    const server = seededServer();
    const seeded = sessionFor(server);
    connect(seeded, server);
    expect(seeded.syncStatus()).toBe("ready");
    seeded.requestSync(() => {});
    expect(seeded.syncStatus()).toBe("pending");
    seeded.destroy();

    const broken = new Y.Doc();
    broken.getMap("nodes").set("1", new Y.Map());
    const unreadable = sessionFor(broken);
    connect(unreadable, broken);
    expect(unreadable.syncStatus()).toBe("pending");
    unreadable.destroy();
  });

  it("step2 を受け取るまではリモートの更新を投影しない", () => {
    const server = seededServer();
    const session = sessionFor(server);
    const listener = jest.fn<void, [MapDocumentV3]>();
    session.onRemoteOrUndoDocument(listener);
    session.requestSync(() => {});

    session.handleMessage(encodeSyncUpdate(Y.encodeStateAsUpdate(server)), () => {});

    expect(listener).not.toHaveBeenCalled();
    expect(session.syncStatus()).toBe("pending");
    session.destroy();
  });

  it("受け取った文書への最初の編集は Undo できる", () => {
    const server = seededServer();
    const session = sessionFor(server);
    connect(session, server);

    session.pushLocalDocument(withNode(session.readDocument()!, 2, { label: "EDITED" }));

    expect(session.undo.canUndo()).toBe(true);
    expect(session.undo.undo()).toBe(true);
    expect(session.readDocument()?.nodes.find((n) => n.id === 2)?.label).toBe("ノード2");
    session.destroy();
  });
});

it("受信をフレーム単位で投影し、待機中の自操作と統合する。破棄後は通知しない", () => {
  jest.useFakeTimers();
  const server = seededServer();
  const session = sessionFor(server);
  try {
    connect(session, server);
    const initial = session.readDocument({ initialProjection: true })!;
    const received: MapDocumentV3[] = [];
    session.onRemoteOrUndoDocument(doc => received.push(doc));
    const remote = (label: string) => {
      server.getMap<Y.Map<unknown>>("nodes").get("2")!.set("label", label);
      session.handleMessage(encodeSyncUpdate(Y.encodeStateAsUpdate(server)), () => {});
    };
    remote("A");
    remote("B");
    expect(received).toHaveLength(0);
    jest.advanceTimersByTime(20);
    expect(received).toHaveLength(1);
    expect(received[0]!.nodes[0]).toBe(initial.nodes[0]);
    expect(received[0]!.nodes[1]?.label).toBe("B");
    remote("C");
    expect(session.pushLocalDocument(withNode(received[0]!, 2, { x: 999 }))).toBe(true);
    jest.advanceTimersByTime(20);
    expect(received).toHaveLength(2);
    expect(received[1]!.nodes[1]).toMatchObject({ label: "C", x: 999 });
    remote("D");
    session.destroy();
    jest.advanceTimersByTime(200);
    expect(received).toHaveLength(2);
  } finally {
    server.destroy();
    jest.useRealTimers();
  }
});

it("空の同期後に届いた初回文書は即時反映だけで、通常の読み出しは次の通知を消さない", () => {
  jest.useFakeTimers();
  const server = new Y.Doc();
  const session = sessionFor(server);
  try {
    connect(session, server);
    expect(session.syncStatus()).toBe("empty");
    const listener = jest.fn();
    session.onRemoteOrUndoDocument(listener);
    const sendUpdate = () =>
      session.handleMessage(encodeSyncUpdate(Y.encodeStateAsUpdate(server)), () => {});
    applyMapDocumentToYDoc(server, baseDoc);
    sendUpdate();
    expect(session.syncStatus()).toBe("ready");
    const initial = session.readDocument({ initialProjection: true })!;
    expect(initial.nodes[0]?.label).toBe("ルート");
    jest.advanceTimersByTime(120);
    expect(listener).not.toHaveBeenCalled();

    server.getMap<Y.Map<unknown>>("nodes").get("1")!.set("label", "受信");
    sendUpdate();
    expect(session.readDocument()?.nodes[0]?.label).toBe("受信");
    session.pushLocalDocument(withNode(initial, 1, { x: 99 }));
    jest.advanceTimersByTime(120);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({
      nodes: [expect.objectContaining({ label: "受信", x: 99 })],
    }));
  } finally {
    session.destroy();
    server.destroy();
    jest.useRealTimers();
  }
});
