/** @jest-environment node */

import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { cleanUpOwner, purgeEndedRoom } from "@/server/collab/collabCleanup";
import type { CollabSessionRow } from "@/server/collab/collabTypes";
import { createMemoryCollabRoomClient } from "@/server/collab/testing/memoryCollabRoomClient";
import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";

const NOW_MS = Date.parse("2027-01-02T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW_MS - days * DAY_MS).toISOString();
const BODY = Uint8Array.of(1, 2, 3);
const keyOf = (id: string) => `collab/${id}/end.ydoc`;

let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

function setup() {
  let observedAt = daysAgo(0);
  const store = createMemoryCollabStore(() => observedAt);
  const room = createMemoryCollabRoomClient({ ticketSecret: "ticket-secret" });
  const deps = { store, room };

  /** 終了確認済みで、ルームも一致を確かめて終えた行を足す */
  async function addEnded(id: string, endedDaysAgo: number, overrides: Partial<CollabSessionRow> = {}) {
    await expect(store.insertSession({
      id, ownerUserId: "owner", localMapId: "map", sharedMapId: null, status: "ended",
      createdAt: daysAgo(40), endedAt: daysAgo(endedDaysAgo), artifactR2Key: keyOf(id), roomPurged: true,
      ...overrides,
    })).resolves.toBe("inserted");
    await store.putArtifact(keyOf(id), BODY);
    await room.seed(id, BODY);
    await expect(room.destroyIfUnchanged(id, BODY)).resolves.toEqual({ ok: true });
    observedAt = daysAgo(endedDaysAgo);
    await store.listSupersededArtifacts(overrides.ownerUserId ?? "owner", observedAt, 0);
    observedAt = daysAgo(0);
  }

  const cleanUp = () => cleanUpOwner(deps, "owner", NOW_MS);
  const isPurged = async (id: string) => (await store.getSession(id))?.roomPurged;
  async function expectArtifact(id: string, kept: boolean) {
    expect((await store.getSession(id))?.artifactR2Key).toBe(kept ? keyOf(id) : null);
    expect(await store.getArtifact(keyOf(id))).toEqual(kept ? BODY : null);
  }
  return { store, room, deps, addEnded, cleanUp, isPurged, expectArtifact };
}

describe("purgeEndedRoom", () => {
  it("ルーム文書を消せたときだけ、削除済みと記録する", async () => {
    const { room, deps, addEnded, isPurged } = setup();
    await addEnded("s", 1, { roomPurged: false });
    jest.spyOn(room, "purge").mockResolvedValueOnce({ ok: false, reason: "purge-failed" });

    await expect(purgeEndedRoom(deps, "s")).rejects.toThrow(/^purge-failed$/);
    expect(await isPurged("s")).toBe(false);
    await expect(purgeEndedRoom(deps, "s")).resolves.toBeUndefined();
    expect(await isPurged("s")).toBe(true);
  });
});

describe("cleanUpOwner", () => {
  it("未削除のルームを再試行し、条件を満たす成果物は同じ回に消す", async () => {
    const { addEnded, cleanUp, isPurged, expectArtifact } = setup();
    await addEnded("old", 30, { roomPurged: false });
    await addEnded("new", 8);

    await cleanUp();
    expect(await isPurged("old")).toBe(true);
    await expectArtifact("old", false);
    await expectArtifact("new", true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("R2 のオブジェクトを消してから D1 の参照を消す", async () => {
    const { store, addEnded, cleanUp } = setup();
    await addEnded("old", 30);
    await addEnded("new", 8);
    const calls: string[] = [];
    const { deleteArtifact, clearArtifact } = store;
    jest.spyOn(store, "deleteArtifact").mockImplementation(async (key) => {
      calls.push(`R2 開始 ${key}`);
      await new Promise((resolve) => setImmediate(resolve));
      await deleteArtifact(key);
      calls.push("R2 完了");
    });
    jest.spyOn(store, "clearArtifact").mockImplementation(async (id, key) => {
      calls.push(`D1 ${id} ${key}`);
      await clearArtifact(id, key);
    });

    await cleanUp();
    expect(calls).toEqual([`R2 開始 ${keyOf("old")}`, "R2 完了", `D1 old ${keyOf("old")}`]);
  });

  it("R2 の削除に失敗した行はキーを残し、ほかの行は消して、次の回で消す", async () => {
    const { store, addEnded, cleanUp, expectArtifact } = setup();
    await addEnded("bad", 30);
    await addEnded("good", 29);
    await addEnded("new", 8);
    const remove = store.deleteArtifact;
    const spy = jest.spyOn(store, "deleteArtifact").mockImplementation(async (key) => {
      if (key === keyOf("bad")) throw new Error(`r2 ${key}`);
      await remove(key);
    });

    await cleanUp();
    await expectArtifact("bad", true);
    await expectArtifact("good", false);
    expect(warn.mock.calls).toEqual([["collab-cleanup-failed"]]);

    spy.mockRestore();
    await cleanUp();
    await expectArtifact("bad", false);
  });

  it("D1 の更新前に止まっても、次の回で R2 の削除からやり直す", async () => {
    const { store, addEnded, cleanUp, expectArtifact } = setup();
    await addEnded("old", 30);
    await addEnded("new", 8);
    jest.spyOn(store, "clearArtifact").mockRejectedValueOnce(new Error("d1"));

    await cleanUp();
    expect((await store.getSession("old"))?.artifactR2Key).toBe(keyOf("old"));
    await cleanUp();
    await expectArtifact("old", false);
  });

  it("1 件のルームの削除に失敗しても、ほかのルームと成果物は進む", async () => {
    const { room, addEnded, cleanUp, isPurged, expectArtifact } = setup();
    await addEnded("bad", 30, { roomPurged: false });
    await addEnded("good", 29, { roomPurged: false });
    await addEnded("new", 8);
    const purge = room.purge;
    jest.spyOn(room, "purge").mockImplementation(async (id) => {
      if (id === "bad") throw new Error(`room ${id}`);
      return purge(id);
    });

    await cleanUp();
    expect(await isPurged("bad")).toBe(false);
    await expectArtifact("bad", true);
    expect(await isPurged("good")).toBe(true);
    await expectArtifact("good", false);
    expect(warn.mock.calls).toEqual([["collab-cleanup-failed"]]);
  });

  it.each(["listUnpurgedRooms", "listSupersededArtifacts"] as const)(
    "%s が失敗しても例外を投げず、もう一方は進む", async (method) => {
      const { store, addEnded, cleanUp, isPurged, expectArtifact } = setup();
      await addEnded("old", 30);
      await addEnded("new", 8, { roomPurged: false });
      jest.spyOn(store, method).mockRejectedValueOnce(new Error("owner の一覧"));

      await expect(cleanUp()).resolves.toBeUndefined();
      const roomsListed = method !== "listUnpurgedRooms";
      expect(await isPurged("new")).toBe(roomsListed);
      await expectArtifact("old", roomsListed);
      expect(warn.mock.calls).toEqual([["collab-cleanup-failed"]]);
    },
  );

  it("最新・置き換えから 7 日以内・終了確認前の成果物は残す", async () => {
    const { room, addEnded, cleanUp, isPurged, expectArtifact } = setup();
    await addEnded("latest", 30, { localMapId: "single" });
    await addEnded("replaced", 30, { localMapId: "recent" });
    await addEnded("replacing", COLLAB_LIMITS.supersededArtifactRetentionMs / DAY_MS, { localMapId: "recent" });
    await addEnded("confirmed", 8, { localMapId: "pending" });
    await addEnded("pending", 30, { localMapId: "pending", disconnectPending: true, roomPurged: false });
    const purge = jest.spyOn(room, "purge");

    await cleanUp();
    for (const id of ["latest", "replaced", "replacing", "pending", "confirmed"]) {
      await expectArtifact(id, true);
    }
    expect(purge).not.toHaveBeenCalled();
    expect(await isPurged("pending")).toBe(false);
  });

  it("1 回で処理するのは、ルーム 5 件・成果物 10 件まで", async () => {
    const { store, room, addEnded, cleanUp } = setup();
    for (let i = 0; i < 6; i++) await addEnded(`room-${i}`, 1, { localMapId: `map-${i}`, roomPurged: false });
    for (let i = 0; i < 11; i++) await addEnded(`old-${i}`, 30);
    await addEnded("new", 8);
    const purge = jest.spyOn(room, "purge");
    const remove = jest.spyOn(store, "deleteArtifact");

    await cleanUp();
    expect(purge).toHaveBeenCalledTimes(5);
    expect(remove).toHaveBeenCalledTimes(10);
    await cleanUp();
    expect(purge).toHaveBeenCalledTimes(6);
    expect(remove).toHaveBeenCalledTimes(11);
  });
});
