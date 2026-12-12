/** @jest-environment node */

import {
  classifyCollabMessage,
  COLLAB_REMOTE_WS_ORIGIN,
  createCollabAwareness,
  encodeCollabAwarenessUpdate,
  encodeSyncStep1,
  encodeSyncUpdate,
  handleCollabAwarenessMessage,
  handleCollabSyncMessage,
  isCollabSyncStep2,
  Y,
} from "@/services/collab/collabYjsProtocol";

describe("collabYjsProtocol", () => {
  let sender: InstanceType<typeof Y.Doc>;
  let receiver: InstanceType<typeof Y.Doc>;

  beforeEach(() => {
    sender = new Y.Doc();
    receiver = new Y.Doc();
  });

  afterEach(() => {
    sender.destroy();
    receiver.destroy();
  });

  it("sync 要求には差分を返信し、受信側はリモート origin で適用して返信を止める", () => {
    sender.getMap("nodes").set("root", "共有タイトル");
    const request = encodeSyncStep1(receiver);
    expect(classifyCollabMessage(request)).toBe("sync");
    const response = handleCollabSyncMessage(sender, request);
    expect(response).toBeInstanceOf(Uint8Array);
    if (!response) throw new Error("sync 応答がない");
    const receiverUpdated = jest.fn();
    receiver.on("update", receiverUpdated);
    expect(handleCollabSyncMessage(receiver, response)).toBeNull();
    expect(receiver.getMap("nodes").get("root")).toBe("共有タイトル");
    expect(receiverUpdated).toHaveBeenCalledWith(
      expect.any(Uint8Array), COLLAB_REMOTE_WS_ORIGIN, receiver, expect.anything(),
    );
  });

  it("単体の更新パケットを適用し、再受信しても同じ値を保つ", () => {
    sender.getArray("nodes").insert(0, ["一つ目", "二つ目"]);
    const packet = encodeSyncUpdate(Y.encodeStateAsUpdate(sender));
    expect(classifyCollabMessage(packet)).toBe("sync");
    expect(handleCollabSyncMessage(receiver, packet)).toBeNull();
    expect(handleCollabSyncMessage(receiver, packet)).toBeNull();
    expect(receiver.getArray("nodes").toArray()).toEqual(["一つ目", "二つ目"]);
  });

  it("awareness の追加と退出をリモート origin で伝播する", () => {
    const local = createCollabAwareness(sender);
    const remote = createCollabAwareness(receiver);
    const remoteChanged = jest.fn();
    remote.on("change", remoteChanged);
    const state = { userId: "editor", selectedNodeIds: [4], viewportCenter: { x: 10, y: 20 } };
    local.setLocalState(state);
    const packet = encodeCollabAwarenessUpdate(local, [sender.clientID]);
    expect(classifyCollabMessage(packet)).toBe("awareness");
    handleCollabAwarenessMessage(remote, packet);
    expect(remote.getStates().get(sender.clientID)).toEqual(state);
    expect(remoteChanged).toHaveBeenLastCalledWith(
      { added: [sender.clientID], updated: [], removed: [] }, COLLAB_REMOTE_WS_ORIGIN,
    );

    local.setLocalState(null);
    handleCollabAwarenessMessage(remote, encodeCollabAwarenessUpdate(local, [sender.clientID]));
    expect(remote.getStates().has(sender.clientID)).toBe(false);
    expect(remoteChanged).toHaveBeenLastCalledWith(
      { added: [], updated: [], removed: [sender.clientID] }, COLLAB_REMOTE_WS_ORIGIN,
    );
  });

  it.each([[[]], [[0xff]], [[2]], [[0x80, 0x01]]])("種別の欠落・未知データ %j は unknown", (data) => {
    expect(classifyCollabMessage(new Uint8Array(data))).toBe("unknown");
  });
});

describe("isCollabSyncStep2", () => {
  it("step2 だけを true にし、step1・update・awareness・空は false にする", () => {
    const server = new Y.Doc();
    const client = new Y.Doc();
    const step2 = handleCollabSyncMessage(server, encodeSyncStep1(client))!;
    expect(isCollabSyncStep2(step2)).toBe(true);
    expect(isCollabSyncStep2(encodeSyncStep1(client))).toBe(false);
    expect(isCollabSyncStep2(encodeSyncUpdate(Y.encodeStateAsUpdate(server)))).toBe(false);
    expect(isCollabSyncStep2(Uint8Array.of(1, 1))).toBe(false);
    expect(isCollabSyncStep2(new Uint8Array())).toBe(false);
    server.destroy();
    client.destroy();
  });
});
