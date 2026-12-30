import { jest } from "@jest/globals";
import { COLLAB_EMPTY_ROOM_TTL_MS } from "../src/constants";
import { Y } from "../src/yjsProtocol";
import {
  createRoom,
  deferred,
  EVACUATE_URL,
  makeUpdate,
  NOW,
  registerRoomHooks,
  SERVICE_SECRET,
} from "./collabRoomFixture";

registerRoomHooks();

function streamPost(body: ReadableStream<Uint8Array>) {
  return { method: "POST", headers: { Authorization: `Bearer ${SERVICE_SECRET}` }, body, duplex: "half" };
}

/** 読み取りに到達せず応答した場合も待ち続けず、失敗時にも保留を解く。 */
async function destroyBeforeResume(
  admin: ReturnType<typeof createRoom>["admin"],
  pending: Promise<Response>,
  reading: Promise<unknown>,
  resume: () => void,
) {
  let response: Response;
  try {
    await expect(Promise.race([reading, pending])).resolves.toBeUndefined();
    expect((await admin("destroy", "POST")).status).toBe(204);
  } finally {
    resume();
    response = await pending;
  }
  return response;
}

it.each([
  { action: "seed", status: 410 },
  { action: "export", status: 404 },
])("POST $action の本文読み取り中に破棄すると、保存済みの文書を変えず $status を返す", async ({
  action, status,
}) => {
  const data = new Map<string, unknown>();
  const { admin, request, storage } = createRoom({}, data);
  const doc = new Y.Doc();
  doc.getMap("map").set("name", "saved");
  const saved = Y.encodeStateAsUpdate(doc);
  doc.getMap("map").set("name", "late");
  const late = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  expect((await admin("seed", "POST", saved)).status).toBe(204);
  expect(data.get("doc:0")).toEqual(saved);
  storage.put.mockClear();
  const expected = structuredClone(data);
  expected.set("ended", new Uint8Array());

  const reading = deferred();
  const resume = deferred();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      reading.resolve();
      await resume.promise;
      controller.enqueue(late);
      controller.close();
    },
  }, { highWaterMark: 0 }); // 先読みを止め、最初の read でだけ pull を始める。
  const pending = request(`/rooms/map/${action}`, streamPost(body));
  const response = await destroyBeforeResume(admin, pending, reading.promise, resume.resolve);

  expect(response.status).toBe(status);
  expect(storage.put.mock.calls).toEqual([["ended", new Uint8Array()]]);
  expect(data).toEqual(expected);
});

it("破棄済みなら空の POST export も本文の検証前に 404 で拒否する", async () => {
  const { admin, storage } = createRoom();
  expect((await admin("destroy", "POST")).status).toBe(204);
  expect((await admin("export", "POST", new Uint8Array())).status).toBe(404);
  expect(storage.put.mock.calls).toEqual([["ended", new Uint8Array()]]);
});

it("513 バイトの revoke-link は 413 で拒否し、リンクでの参加を妨げない", async () => {
  const { admin, open, storage } = createRoom();
  const linkId = "a".repeat(513);
  const response = await admin("revoke-link", "POST", new TextEncoder().encode(linkId));
  expect(response.status).toBe(413);
  expect(storage.put).not.toHaveBeenCalled();
  const guest = await open("guest", { linkId });
  await guest.authenticate("guest");
  expect(guest.close).not.toHaveBeenCalled();
  expect(guest.send).toHaveBeenCalledTimes(1);
});

it("destroy-if-unchanged は空のストリームを読み切ると 400 を返し、文書を保持する", async () => {
  const { admin, request, storage } = createRoom();
  const saved = makeUpdate("saved");
  expect((await admin("seed", "POST", saved)).status).toBe(204);
  storage.put.mockClear();
  const read = jest.fn();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      read();
      controller.close();
    },
  }, { highWaterMark: 0 });
  const response = await request("/rooms/map/destroy-if-unchanged", streamPost(body));
  expect(read).toHaveBeenCalledTimes(1);
  expect(response.status).toBe(400);
  expect(storage.put).not.toHaveBeenCalled();
  const current = await admin("export");
  expect(current.status).toBe(200);
  expect(new Uint8Array(await current.arrayBuffer())).toEqual(saved);
});

it("destroy-if-unchanged で終了印なしと読んだ後に破棄が完了すれば、不一致は 412 になる", async () => {
  const data = new Map<string, unknown>();
  const { admin, storage } = createRoom({}, data);
  expect((await admin("seed", "POST", makeUpdate("current"))).status).toBe(204);
  storage.put.mockClear();
  const read = storage.get;
  const ended = deferred<unknown>();
  const resume = deferred();
  jest.spyOn(storage, "get").mockImplementation(async key => {
    const value = await read(key);
    if (key === "ended") {
      ended.resolve(value);
      await resume.promise;
    }
    return value;
  });
  const pending = admin("destroy-if-unchanged", "POST", makeUpdate("stale"));
  const response = await destroyBeforeResume(admin, pending, ended.promise, resume.resolve);
  expect(response.status).toBe(412);
  expect(storage.put.mock.calls).toEqual([["ended", new Uint8Array()]]);
  expect(data.get("ended")).toEqual(new Uint8Array());
});

it("旧形式の snapshot しかない部屋は人数取得を 503 で拒否し、alarm を再設定せず退避もしない", async () => {
  const post = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  const snapshot = new Uint8Array(32).fill(7);
  const data = new Map<string, unknown>([["snapshot", snapshot.slice()]]);
  const { admin, room, storage } = createRoom({ ARTIFACT_EVACUATE_URL: EVACUATE_URL }, data);
  expect((await admin("connections")).status).toBe(503);
  await room.alarm();
  jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
  await room.alarm();
  expect(post).not.toHaveBeenCalled();
  expect(storage.setAlarm).not.toHaveBeenCalled();
  expect(storage.deleteAlarm).not.toHaveBeenCalled();
  expect(storage.put).not.toHaveBeenCalled();
  expect(data).toEqual(new Map([["snapshot", snapshot]]));
});
