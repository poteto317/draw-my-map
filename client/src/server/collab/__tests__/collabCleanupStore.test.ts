/** @jest-environment node */

import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { createCloudflareCollabStore, type CollabStore } from "@/server/collab/collabStore";
import type { CollabSessionStatus } from "@/server/collab/collabTypes";
import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";
import type { R2Client } from "@/server/common/r2Client";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

const NOW_MS = Date.parse("2027-01-02T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW_MS - days * DAY_MS).toISOString();
const SUPERSEDED_BEFORE = new Date(NOW_MS - COLLAB_LIMITS.supersededArtifactRetentionMs).toISOString();
const MANY = 100;

type Harness = { store: CollabStore; close(): void };
type TimedHarness = Harness & { setNow(iso: string): void };

function createSqliteHarness() {
  const { d1, db } = createSqliteShareD1(["shared_maps", "collab_sessions"]);
  return { store: createCloudflareCollabStore(d1, {} as R2Client), db, close: () => db.close() };
}

function createTimedSqliteHarness(): TimedHarness {
  const harness = createSqliteHarness();
  let now = daysAgo(0);
  harness.db.function("strftime", { varargs: true }, () => now);
  return { ...harness, setNow: (iso) => { now = iso; } };
}

function createMemoryHarness(): TimedHarness {
  let now = daysAgo(0);
  return { store: createMemoryCollabStore(() => now), close: () => undefined, setNow: (iso) => { now = iso; } };
}

type EndedSession = {
  id: string;
  endedAt: string;
  ownerUserId?: string;
  localMapId?: string;
  purged?: boolean;
};

const keyOf = (id: string) => `collab/${id}/end.ydoc`;

/** 開始から終了確認までを store の操作だけで進める */
async function addEnded(
  store: CollabStore,
  { id, endedAt, ownerUserId = "owner", localMapId = "map", purged = true }: EndedSession,
) {
  await expect(store.insertSession({
    id, ownerUserId, localMapId, sharedMapId: null, status: "active",
    artifactR2Key: null, createdAt: daysAgo(40), endedAt: null,
  }, daysAgo(1))).resolves.toBe("inserted");
  await expect(store.completeSession(id, endedAt, keyOf(id))).resolves.toBe(true);
  await expect(store.confirmDisconnect(id, keyOf(id), endedAt)).resolves.toBe(true);
  if (purged) await store.markRoomPurged(id);
}

/** ほかの列を変えずに、終了確認前（disconnect_pending = 1）へ戻す */
async function unconfirm(store: CollabStore, id: string, endedAt: string) {
  await store.updateStatus(id, "active");
  await expect(store.completeSession(id, endedAt, keyOf(id))).resolves.toBe(true);
}

const UNFINISHED: CollabSessionStatus[] = ["creating", "active", "failed"];

describe.each<[string, () => TimedHarness]>([
  ["node:sqlite (createCloudflareCollabStore)", createTimedSqliteHarness],
  ["memory (createMemoryCollabStore)", createMemoryHarness],
])("CollabStore の削除対象: %s", (_name, createHarness) => {
  let harness: TimedHarness;
  let store: CollabStore;

  beforeEach(() => {
    harness = createHarness();
    store = harness.store;
  });

  afterEach(() => harness.close());

  async function supersededIds(ownerUserId = "owner") {
    const rows = await store.listSupersededArtifacts(ownerUserId, SUPERSEDED_BEFORE, MANY);
    return rows.map((row) => row.id).sort();
  }

  /** このテストの通常データは、終了を確認した日に後処理が走っている。 */
  async function addObservedEnded(row: EndedSession) {
    await addEnded(store, row);
    harness.setNow(row.endedAt);
    await store.listSupersededArtifacts(row.ownerUserId ?? "owner", row.endedAt, 0);
    harness.setNow(daysAgo(0));
  }

  /** old だけが削除の条件をすべて満たす組 */
  async function addPair() {
    await addObservedEnded({ id: "old", endedAt: daysAgo(30) });
    await addObservedEnded({ id: "new", endedAt: daysAgo(8) });
  }

  describe("listUnpurgedRooms と markRoomPurged", () => {
    it("終了確認済みでルーム文書が残る、その所有者の行だけを返す", async () => {
      await addEnded(store, { id: "left", endedAt: daysAgo(1), purged: false });
      await addEnded(store, { id: "purged", endedAt: daysAgo(1) });
      await addEnded(store, { id: "other", endedAt: daysAgo(1), ownerUserId: "other", purged: false });
      await expect(store.listUnpurgedRooms("owner", MANY)).resolves.toEqual(["left"]);
    });

    it("削除を記録した行は一覧から外れ、getSession で roomPurged になる", async () => {
      await addEnded(store, { id: "s", endedAt: daysAgo(1), purged: false });
      await expect(store.getSession("s")).resolves.toMatchObject({ roomPurged: false });
      await store.markRoomPurged("s");
      await expect(store.getSession("s")).resolves.toMatchObject({ roomPurged: true });
      await expect(store.listUnpurgedRooms("owner", MANY)).resolves.toEqual([]);
    });

    it.each(UNFINISHED)("%s の行は一覧に出さず、削除済みにもしない", async (status) => {
      await addEnded(store, { id: "s", endedAt: daysAgo(1), purged: false });
      await store.updateStatus("s", status);
      await expect(store.listUnpurgedRooms("owner", MANY)).resolves.toEqual([]);
      await store.markRoomPurged("s");
      await expect(store.getSession("s")).resolves.toMatchObject({ roomPurged: false });
    });

    it("終了確認前の行は一覧に出さず、削除済みにもしない", async () => {
      await addEnded(store, { id: "s", endedAt: daysAgo(1), purged: false });
      await unconfirm(store, "s", daysAgo(1));
      await expect(store.listUnpurgedRooms("owner", MANY)).resolves.toEqual([]);
      await store.markRoomPurged("s");
      await expect(store.getSession("s")).resolves.toMatchObject({ roomPurged: false });
    });

    it("成果物の無い終了済みの行は一覧に出さず、削除済みにもしない", async () => {
      await addEnded(store, { id: "s", endedAt: daysAgo(1), purged: false });
      await store.clearArtifact("s", keyOf("s"));
      await expect(store.listUnpurgedRooms("owner", MANY)).resolves.toEqual([]);
      await store.markRoomPurged("s");
      await expect(store.getSession("s")).resolves.toMatchObject({ roomPurged: false });
    });

    it("limit を超えて返さず、繰り返すと全候補がいずれ選ばれる", async () => {
      const ids = ["a", "b", "c", "d"];
      for (const id of ids) await addEnded(store, { id, endedAt: daysAgo(1), purged: false });
      const seen = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const rooms = await store.listUnpurgedRooms("owner", 2);
        expect(new Set(rooms).size).toBe(2);
        rooms.forEach((id) => seen.add(id));
      }
      expect([...seen].sort()).toEqual(ids);
    });
  });

  describe("listSupersededArtifacts", () => {
    it("新しい側の終了確認が遅れたら、確認した時刻から 7 日を数える", async () => {
      await addEnded(store, { id: "old", endedAt: daysAgo(30) });
      await addEnded(store, { id: "new", endedAt: daysAgo(8) });
      await unconfirm(store, "new", daysAgo(8));
      await expect(store.confirmDisconnect("new", keyOf("new"), daysAgo(0))).resolves.toBe(true);
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it("終了確認済みの行をもう一度確認しても、終了時刻は変わらない", async () => {
      await addPair();
      await expect(store.confirmDisconnect("old", keyOf("old"), daysAgo(0))).resolves.toBe(true);
      await expect(store.getSession("old")).resolves.toMatchObject({ endedAt: daysAgo(30) });
      await expect(supersededIds()).resolves.toEqual(["old"]);
    });

    it("参照を消した行に別の成果物を保存すると、以前の観測時刻を使わない", async () => {
      await addPair();
      await expect(supersededIds()).resolves.toEqual(["old"]);
      await store.clearArtifact("new", keyOf("new"));

      const replacedKey = "collab/new/late.ydoc";
      await expect(store.completeSession("new", daysAgo(8), replacedKey, true)).resolves.toBe(true);
      await expect(store.confirmDisconnect("new", replacedKey, daysAgo(8))).resolves.toBe(true);
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it("置き換えから 7 日を過ぎた成果物の ID とキーを返し、最新は返さない", async () => {
      await addPair();
      await expect(store.listSupersededArtifacts("owner", SUPERSEDED_BEFORE, MANY))
        .resolves.toEqual([{ id: "old", key: keyOf("old") }]);
    });

    it.each(UNFINISHED)("古い側が %s なら選ばない", async (status) => {
      await addPair();
      await store.updateStatus("old", status);
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it.each(UNFINISHED)("新しい側が %s なら選ばない", async (status) => {
      await addPair();
      await store.updateStatus("new", status);
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it.each([["old", 30], ["new", 8]] as const)("%s が終了確認前なら選ばない", async (id, days) => {
      await addPair();
      await unconfirm(store, id, daysAgo(days));
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it.each(["old", "new"])("%s に成果物が無ければ選ばない", async (id) => {
      await addPair();
      await store.clearArtifact(id, keyOf(id));
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it("古い側のルーム文書が未削除なら選ばない", async () => {
      await addEnded(store, { id: "old", endedAt: daysAgo(30), purged: false });
      await addEnded(store, { id: "new", endedAt: daysAgo(8) });
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it("新しい側のルーム文書が未削除でも、古い側は選ぶ", async () => {
      await addEnded(store, { id: "old", endedAt: daysAgo(30) });
      await addObservedEnded({ id: "new", endedAt: daysAgo(8), purged: false });
      await expect(supersededIds()).resolves.toEqual(["old"]);
    });

    it("終了時刻が同じ最新の行は、どちらも選ばない", async () => {
      await addEnded(store, { id: "a", endedAt: daysAgo(30) });
      await addEnded(store, { id: "b", endedAt: daysAgo(30) });
      await expect(supersededIds()).resolves.toEqual([]);
    });

    it.each([["7 日ちょうど", 7], ["今日", 0]])(
      "古い側が 30 日前でも、新しい側の終了が%sなら選ばない", async (_label, days) => {
        await addEnded(store, { id: "old", endedAt: daysAgo(30) });
        await addEnded(store, { id: "new", endedAt: daysAgo(days) });
        await expect(supersededIds()).resolves.toEqual([]);
      },
    );

    it("新しい側の終了から 7 日を 1 ミリ秒でも過ぎれば選ぶ", async () => {
      await addEnded(store, { id: "old", endedAt: daysAgo(30) });
      await addObservedEnded({ id: "new", endedAt: new Date(Date.parse(SUPERSEDED_BEFORE) - 1).toISOString() });
      await expect(supersededIds()).resolves.toEqual(["old"]);
    });

    it("猶予中の最新があっても、7 日より前に置き換えられた成果物は選ぶ", async () => {
      await addPair();
      await addEnded(store, { id: "latest", endedAt: daysAgo(0) });
      await expect(supersededIds()).resolves.toEqual(["old"]);
    });

    it.each([
      ["所有者", { ownerUserId: "other" }],
      ["マップ", { localMapId: "other" }],
    ])("新しい側が別の%sなら選ばない", async (_label, overrides) => {
      await addEnded(store, { id: "old", endedAt: daysAgo(30) });
      await addEnded(store, { id: "new", endedAt: daysAgo(8), ...overrides });
      await expect(supersededIds()).resolves.toEqual([]);
      await expect(supersededIds("other")).resolves.toEqual([]);
    });

    it("別の所有者の成果物は返さない", async () => {
      await addPair();
      await expect(supersededIds("other")).resolves.toEqual([]);
    });

    it("limit を超えて返さず、繰り返すと全候補がいずれ選ばれる", async () => {
      const ids = ["a", "b", "c", "d"];
      for (const id of ids) await addEnded(store, { id, endedAt: daysAgo(30) });
      await addObservedEnded({ id: "new", endedAt: daysAgo(8) });
      const seen = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const rows = await store.listSupersededArtifacts("owner", SUPERSEDED_BEFORE, 2);
        expect(new Set(rows.map((row) => row.id)).size).toBe(2);
        rows.forEach((row) => seen.add(row.id));
      }
      expect([...seen].sort()).toEqual(ids);
    });
  });

  it("clearArtifact はキーが一致する行だけを NULL にする", async () => {
    await addPair();
    await store.clearArtifact("old", keyOf("new"));
    await expect(store.getSession("old")).resolves.toMatchObject({ artifactR2Key: keyOf("old") });
    await store.clearArtifact("old", keyOf("old"));
    await expect(store.getSession("old")).resolves.toMatchObject({
      status: "ended", artifactR2Key: null, endedAt: daysAgo(30), roomPurged: true,
    });
    await expect(store.getSession("new")).resolves.toMatchObject({ artifactR2Key: keyOf("new") });
  });
});

it("旧版の終了時刻が古くても、初めて終了確認済みとして観測してから 7 日は前の成果物を保護する", async () => {
  const { store, db, close } = createSqliteHarness();
  try {
    const recentEndedAt = "2020-01-09T00:00:00.000Z";
    await addEnded(store, { id: "old", endedAt: "2020-01-01T00:00:00.000Z" });
    await addEnded(store, { id: "new", endedAt: recentEndedAt, purged: false });
    await unconfirm(store, "new", recentEndedAt);
    // 旧版は切断確認時に ended_at を書き換えない。
    db.prepare("UPDATE collab_sessions SET disconnect_pending = 0 WHERE id = ?").run("new");

    const cutoff = new Date(Date.now() - COLLAB_LIMITS.supersededArtifactRetentionMs).toISOString();
    await expect(store.listSupersededArtifacts("owner", cutoff, MANY)).resolves.toEqual([]);
    const observedAt = db.prepare("SELECT artifact_confirmed_observed_at FROM collab_sessions WHERE id = ?")
      .get("new")?.artifact_confirmed_observed_at as string;
    expect(observedAt).toBe(new Date(observedAt).toISOString());
    await expect(store.listSupersededArtifacts("owner", observedAt, MANY)).resolves.toEqual([]);
    const afterCutoff = new Date(Date.parse(observedAt) + 1).toISOString();
    await expect(store.listSupersededArtifacts("owner", afterCutoff, MANY))
      .resolves.toEqual([{ id: "old", key: keyOf("old") }]);
  } finally {
    close();
  }
});

it("削除用の列が無い表でも開始から終了確認まで動き、削除の処理だけが失敗する", async () => {
  const { store, db, close } = createSqliteHarness();
  try {
    db.exec("ALTER TABLE collab_sessions DROP COLUMN room_purged");
    db.exec("ALTER TABLE collab_sessions DROP COLUMN artifact_confirmed_observed_at");
    await addEnded(store, { id: "s", endedAt: daysAgo(1), purged: false });
    const row = await store.getSession("s");
    expect(row).toMatchObject({ id: "s", status: "ended", disconnectPending: false, artifactR2Key: keyOf("s") });
    expect(row?.roomPurged).toBeUndefined();
    await expect(store.findLatestEndedWithArtifact("owner", "map")).resolves.toMatchObject({ id: "s" });
    await expect(store.listUnpurgedRooms("owner", MANY)).rejects.toThrow("d1-query-failed");
    await expect(store.listSupersededArtifacts("owner", SUPERSEDED_BEFORE, MANY)).rejects.toThrow("d1-query-failed");
    await expect(store.markRoomPurged("s")).rejects.toThrow("d1-query-failed");
  } finally {
    close();
  }
});
