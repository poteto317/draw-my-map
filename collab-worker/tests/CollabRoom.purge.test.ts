import { jest } from "@jest/globals";
import { COLLAB_EMPTY_ROOM_TTL_MS } from "../src/constants";
import { encodeSyncUpdate } from "../src/yjsProtocol";
import { createRoom, deferred, makeUpdate, NOW, registerRoomHooks } from "./collabRoomFixture";

registerRoomHooks();

const saved = makeUpdate("saved");

/** R2 への保存と一致を確かめて終えた、文書の残っているルーム */
async function createEndedRoom() {
  const data = new Map<string, unknown>();
  const room = createRoom({}, data);
  expect((await room.admin("seed", "POST", saved)).status).toBe(204);
  expect((await room.admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  expect(data.has("document")).toBe(true);
  const ended = structuredClone(data.get("ended"));
  expect(ended).toHaveLength(32);
  return { ...room, data, onlyEnded: new Map([["ended", ended]]) };
}

it("一致を確かめて終えたルームは、終了の記録だけを変えずに残して文書を消す", async () => {
  const { admin, data, onlyEnded } = await createEndedRoom();
  expect((await admin("purge", "POST")).status).toBe(204);
  expect(data).toEqual(onlyEnded);
  expect(console.log).not.toHaveBeenCalledWith("room-purge-failed");
});

it("1 回で消せる 128 件を超えるキーもすべて消し、削除済みでも 204 を返す", async () => {
  const { admin, data, onlyEnded, storage } = await createEndedRoom();
  for (let i = 0; i < 300; i++) data.set(`used:${i}`, i);
  expect((await admin("purge", "POST")).status).toBe(204);
  expect(data).toEqual(onlyEnded);
  storage.delete.mockClear();
  expect((await admin("purge", "POST")).status).toBe(204);
  expect(storage.delete).not.toHaveBeenCalled();
  expect(data).toEqual(onlyEnded);
});

it.each(["未終了", "destroy で終えた"])("%sルームは 409 で拒否し、何も消さない", async (state) => {
  const data = new Map<string, unknown>();
  const { admin } = createRoom({}, data);
  expect((await admin("seed", "POST", saved)).status).toBe(204);
  if (state !== "未終了") expect((await admin("destroy", "POST")).status).toBe(204);
  const before = structuredClone(data);
  expect((await admin("purge", "POST")).status).toBe(409);
  expect(data).toEqual(before);
});

it("退避先なしで TTL 終了したルームは 409 で拒否し、DO にしか無い文書を残す", async () => {
  const data = new Map<string, unknown>();
  const { admin, room } = createRoom({}, data);
  expect((await admin("seed", "POST", saved)).status).toBe(204);
  jest.setSystemTime(NOW + COLLAB_EMPTY_ROOM_TTL_MS);
  await room.alarm();
  expect(data.get("ended")).toEqual(new Uint8Array());
  const before = structuredClone(data);
  expect((await admin("purge", "POST")).status).toBe(409);
  expect(data).toEqual(before);
  expect(data.get("doc:0")).toEqual(saved);
  expect(data.get("evacuatedUpdate")).toEqual(saved);
});

it("途中で削除に失敗すると 503 で終了の記録を残し、再実行で残りを消す", async () => {
  const { admin, data, onlyEnded, storage } = await createEndedRoom();
  for (let i = 0; i < 300; i++) data.set(`used:${i}`, i);
  const remove = storage.delete.getMockImplementation()!;
  storage.delete.mockImplementationOnce(remove).mockRejectedValueOnce(new Error("storage down"));
  expect((await admin("purge", "POST")).status).toBe(503);
  expect(data.get("ended")).toEqual(onlyEnded.get("ended"));
  expect(data.size).toBeGreaterThan(1);
  expect(console.log).toHaveBeenCalledWith("room-purge-failed");
  expect((await admin("purge", "POST")).status).toBe(204);
  expect(data).toEqual(onlyEnded);
});

it("文書の書き込みの完了を待ってから消し、遅れた書き込みを残さない", async () => {
  const data = new Map<string, unknown>();
  const { admin, open, storage } = createRoom({}, data);
  const editor = await open();
  await editor.authenticate("editor");
  const put = storage.put.getMockImplementation()!;
  const resume = deferred();
  const stored = deferred();
  storage.put.mockImplementationOnce(async (key, value) => {
    await resume.promise;
    await put(key, value);
    stored.resolve();
  });
  editor.message(encodeSyncUpdate(saved));
  expect((await admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  expect(data.has("document")).toBe(false);
  const purging = admin("purge", "POST");
  // 書き込みを待たない実装なら、ここで削除まで終わる。
  await jest.advanceTimersByTimeAsync(0);
  expect(storage.delete).not.toHaveBeenCalled();
  resume.resolve();
  await stored.promise;
  expect((await purging).status).toBe(204);
  expect([...data.keys()]).toEqual(["ended"]);
});

it("文書の書き込みが失敗したままなら 503 を返し、再実行で消す", async () => {
  const data = new Map<string, unknown>();
  const { admin, open, storage } = createRoom({}, data);
  const editor = await open();
  await editor.authenticate("editor");
  const put = storage.put.getMockImplementation()!;
  storage.put.mockImplementation(async (key, value) => {
    if (key !== "ended") throw new Error("storage down");
    await put(key, value);
  });
  editor.message(encodeSyncUpdate(saved));
  expect((await admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  expect((await admin("purge", "POST")).status).toBe(503);
  expect(data.get("ended")).toHaveLength(32);
  expect(console.log).toHaveBeenCalledWith("room-purge-failed");
  storage.put.mockImplementation(put);
  expect((await admin("purge", "POST")).status).toBe(204);
  expect([...data.keys()]).toEqual(["ended"]);
});

it("削除後に作り直したルームも終了済みのまま、seed と接続を拒否し、同じ本文の終了だけ成功する", async () => {
  const { admin, data, onlyEnded } = await createEndedRoom();
  expect((await admin("purge", "POST")).status).toBe(204);
  const restart = createRoom({}, data);
  expect((await restart.admin("seed", "POST", saved)).status).toBe(410);
  expect((await restart.upgrade("unused")).status).toBe(410);
  expect((await restart.admin("destroy-if-unchanged", "POST", saved)).status).toBe(204);
  expect((await restart.admin("destroy-if-unchanged", "POST", makeUpdate("other"))).status).toBe(412);
  expect((await restart.admin("purge", "POST")).status).toBe(204);
  expect(data).toEqual(onlyEnded);
});
