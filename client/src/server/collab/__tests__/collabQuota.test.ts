/** @jest-environment node */

import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";
import {
  createCloudflareCollabStore,
  type CollabStore,
} from "@/server/collab/collabStore";
import type { CollabSessionRow } from "@/server/collab/collabTypes";
import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";
import type { R2Client } from "@/server/common/r2Client";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

const BASE_MS = Date.parse("2026-12-28T12:00:00.000Z");
const BASE_ISO = new Date(BASE_MS).toISOString();
const WINDOW_START_ISO = computeWindowStartIso(BASE_ISO, BASE_MS);
const INSIDE_WINDOW_ISO = WINDOW_START_ISO;
const OUTSIDE_WINDOW_ISO = new Date(
  BASE_MS - COLLAB_LIMITS.sessionWindowMs - 1,
).toISOString();

function unusedR2(): R2Client {
  return {
    putObject: jest.fn(),
    getObject: jest.fn(),
    deleteObject: jest.fn(),
  };
}

type Harness = {
  store: CollabStore;
  seedSharedMap(params: {
    id: string;
    ownerUserId: string;
    localMapId: string;
    collabClosing?: number;
  }): Promise<void>;
  close(): void;
};

function createSqliteHarness(): Harness {
  const { d1, db } = createSqliteShareD1(["shared_maps", "collab_sessions"]);

  return {
    store: createCloudflareCollabStore(d1, unusedR2()),
    async seedSharedMap({ id, ownerUserId, localMapId, collabClosing = 0 }) {
      db.prepare(
        `INSERT INTO shared_maps (id, owner_user_id, local_map_id, collab_closing)
         VALUES (?, ?, ?, ?)`,
      ).run(id, ownerUserId, localMapId, collabClosing);
    },
    close() {
      db.close();
    },
  };
}

function createMemoryHarness(): Harness {
  const store = createMemoryCollabStore();
  return {
    store,
    async seedSharedMap({ id, ownerUserId, localMapId, collabClosing = 0 }) {
      if (collabClosing === 1) {
        // blockStarts が closing Set に入れるために active セッションなしで呼ぶ
        await store.blockStarts(id, ownerUserId);
      }
      void localMapId;
    },
    close() {
      // noop
    },
  };
}

function makeSession(overrides: Partial<CollabSessionRow> = {}): CollabSessionRow {
  return {
    id: "s-1",
    ownerUserId: "owner-a",
    localMapId: "map-1",
    sharedMapId: null,
    disconnectPending: false,
    status: "creating",
    artifactR2Key: null,
    createdAt: BASE_ISO,
    endedAt: null,
    ...overrides,
  };
}

describe.each([
  ["node:sqlite (createCloudflareCollabStore)", createSqliteHarness],
  ["memory (createMemoryCollabStore)", createMemoryHarness],
] as const)("CollabStore 制限判定: %s", (_name, createHarness) => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  afterEach(() => {
    harness.close();
  });

  it("未終了上限: 5 件ちょうど成功し、6 件目は quota-exceeded。5 件目競合の同時開始で 1 件だけ成功する", async () => {
    const { store } = harness;
    for (let i = 1; i <= COLLAB_LIMITS.openSessionsPerOwner - 1; i++) {
      const res = await store.insertSession(
        makeSession({ id: `s-${i}`, localMapId: `map-${i}` }),
        WINDOW_START_ISO,
      );
      expect(res).toBe("inserted");
    }

    const results = await Promise.all([
      store.insertSession(makeSession({ id: "race-1", localMapId: "map-r1" }), WINDOW_START_ISO),
      store.insertSession(makeSession({ id: "race-2", localMapId: "map-r2" }), WINDOW_START_ISO),
    ]);
    expect(results.sort()).toEqual(["inserted", "quota-exceeded"]);
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(
      store.insertSession(makeSession({ id: "s-6", localMapId: "map-6" }), WINDOW_START_ISO),
    ).resolves.toBe("quota-exceeded");
  });

  it("未終了カウントは ended+disconnect_pending=1 を含み、disconnect_pending=0 や failed を含まない", async () => {
    const { store } = harness;
    // 3 件: active 1, creating 1, ended+disconnect_pending=1 が 3 件 = 5 件で上限到達
    await store.insertSession(
      makeSession({ id: "open-creating", localMapId: "m-1", status: "creating" }),
      WINDOW_START_ISO,
    );
    await store.insertSession(
      makeSession({ id: "open-active", localMapId: "m-2", status: "active" }),
      WINDOW_START_ISO,
    );
    for (let i = 3; i <= 5; i++) {
      await store.insertSession(
        makeSession({ id: `pending-${i}`, localMapId: `m-${i}`, status: "active" }),
        WINDOW_START_ISO,
      );
      expect(
        await store.completeSession(`pending-${i}`, BASE_ISO, `art-${i}`),
      ).toBe(true);
    }
    // 窓外の failed 行と disconnect_pending=0 の ended 行は未終了数に含めない
    // まずは 5 件の状態で上限に当たっていることを確認
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);

    // 1 件だけ disconnect_pending=0 に確定させると空きが 1 つできる
    expect(await store.confirmDisconnect("pending-3", "art-3", new Date().toISOString())).toBe(true);
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(true);

    // failed 行を 1 件追加しても未終了上限は消費しない（窓外なので 24h 上限も消費しない）
    await expect(
      store.insertSession(
        makeSession({
          id: "failed-old",
          localMapId: "m-failed",
          status: "failed",
          createdAt: OUTSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("inserted");
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(true);

    await expect(
      store.insertSession(makeSession({ id: "fill-slot", localMapId: "m-fill" }), WINDOW_START_ISO),
    ).resolves.toBe("inserted");
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
  });

  it("直近 24 時間上限: 20 件ちょうど成功し（failed 含む）、20 件目競合の同時開始で 1 件だけ成功し 1 件は quota-exceeded。境界ちょうどは含み 1 ms 前で復帰する", async () => {
    const { store } = harness;
    // 境界ちょうど（createdAt === WINDOW_START_ISO）の failed 行を 19 件入れる
    for (let i = 1; i <= COLLAB_LIMITS.sessionsPerDayPerOwner - 1; i++) {
      const res = await store.insertSession(
        makeSession({
          id: `day-${i}`,
          localMapId: `map-${i}`,
          status: "failed",
          createdAt: INSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      );
      expect(res).toBe("inserted");
    }

    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(true);
    const race = await Promise.all([
      store.insertSession(
        makeSession({ id: "day-race-1", localMapId: "map-r1", status: "failed" }),
        WINDOW_START_ISO,
      ),
      store.insertSession(
        makeSession({ id: "day-race-2", localMapId: "map-r2", status: "failed" }),
        WINDOW_START_ISO,
      ),
    ]);
    expect(race.sort()).toEqual(["inserted", "quota-exceeded"]);
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(
      store.insertSession(makeSession({ id: "day-21", localMapId: "map-21" }), WINDOW_START_ISO),
    ).resolves.toBe("quota-exceeded");

    // 1 ms 進めた窓（既存の INSIDE_WINDOW_ISO が 1 ms 境界外になる）では復帰する
    const nextWindowStartIso = new Date(
      Date.parse(WINDOW_START_ISO) + 1,
    ).toISOString();
    await expect(store.checkStartQuota("owner-a", nextWindowStartIso)).resolves.toBe(true);
    await expect(
      store.insertSession(
        makeSession({ id: "day-recovered", localMapId: "map-rec" }),
        nextWindowStartIso,
      ),
    ).resolves.toBe("inserted");
  });

  it("保持成果物上限: 200 件ちょうど成功し、200 件目競合の同時開始で 1 件だけ成功し 1 件は quota-exceeded（NULL は数えない）", async () => {
    const { store } = harness;
    // 199 件の成果物あり ended（窓外）を入れる
    for (let i = 1; i <= COLLAB_LIMITS.retainedArtifactsPerOwner - 1; i++) {
      const res = await store.insertSession(
        makeSession({
          id: `art-${i}`,
          localMapId: `map-${i}`,
          status: "ended",
          artifactR2Key: `collab/art-${i}/end.ydoc`,
          createdAt: OUTSIDE_WINDOW_ISO,
          endedAt: OUTSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      );
      expect(res).toBe("inserted");
    }
    // artifactR2Key === null の窓外 ended 行は保持成果物数に含めない
    await expect(
      store.insertSession(
        makeSession({
          id: "art-null",
          localMapId: "map-null",
          status: "ended",
          artifactR2Key: null,
          createdAt: OUTSIDE_WINDOW_ISO,
          endedAt: OUTSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("inserted");

    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(true);
    const race = await Promise.all([
      store.insertSession(
        makeSession({
          id: "art-race-1",
          localMapId: "map-r1",
          status: "ended",
          artifactR2Key: "collab/r1/end.ydoc",
          createdAt: OUTSIDE_WINDOW_ISO,
          endedAt: OUTSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      ),
      store.insertSession(
        makeSession({
          id: "art-race-2",
          localMapId: "map-r2",
          status: "ended",
          artifactR2Key: "collab/r2/end.ydoc",
          createdAt: OUTSIDE_WINDOW_ISO,
          endedAt: OUTSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      ),
    ]);
    expect(race.sort()).toEqual(["inserted", "quota-exceeded"]);
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(
      store.insertSession(makeSession({ id: "art-201", localMapId: "map-201" }), WINDOW_START_ISO),
    ).resolves.toBe("quota-exceeded");
  });

  it("同一マップの同時開始は 1 件 inserted・1 件 already-exists", async () => {
    const { store } = harness;
    const race = await Promise.all([
      store.insertSession(makeSession({ id: "same-1", localMapId: "same-map" }), WINDOW_START_ISO),
      store.insertSession(makeSession({ id: "same-2", localMapId: "same-map" }), WINDOW_START_ISO),
    ]);
    expect(race.sort()).toEqual(["already-exists", "inserted"]);
  });

  it("優先順位: 同一マップ未終了かつ満枠のときは already-exists が quota-exceeded より優先される", async () => {
    const { store } = harness;
    for (let i = 1; i <= COLLAB_LIMITS.openSessionsPerOwner; i++) {
      await store.insertSession(
        makeSession({ id: `open-${i}`, localMapId: `map-${i}` }),
        WINDOW_START_ISO,
      );
    }
    await expect(
      store.insertSession(makeSession({ id: "dup", localMapId: "map-1" }), WINDOW_START_ISO),
    ).resolves.toBe("already-exists");
  });

  it("未終了上限: 24 時間窓外の未終了行（creating / active / disconnect_pending = 1）も上限 5 件に計上される", async () => {
    const { store } = harness;
    const rows = [
      makeSession({ id: "old-1", localMapId: "old-m1", status: "creating", createdAt: OUTSIDE_WINDOW_ISO }),
      makeSession({ id: "old-2", localMapId: "old-m2", status: "active", createdAt: OUTSIDE_WINDOW_ISO }),
      makeSession({ id: "old-3", localMapId: "old-m3", status: "active", createdAt: OUTSIDE_WINDOW_ISO }),
      makeSession({ id: "old-4", localMapId: "old-m4", status: "creating", createdAt: OUTSIDE_WINDOW_ISO }),
      makeSession({ id: "old-5", localMapId: "old-m5", status: "active", createdAt: OUTSIDE_WINDOW_ISO }),
    ];
    for (const row of rows) {
      await expect(store.insertSession(row, WINDOW_START_ISO)).resolves.toBe("inserted");
    }
    expect(
      await store.completeSession("old-3", OUTSIDE_WINDOW_ISO, "collab/old-3/end.ydoc"),
    ).toBe(true);
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(
      store.insertSession(makeSession({ id: "old-6", localMapId: "old-m6" }), WINDOW_START_ISO),
    ).resolves.toBe("quota-exceeded");
  });

  it("所有者分離: 所有者 A が未終了上限満枠でも所有者 B は inserted", async () => {
    const { store } = harness;
    for (let i = 1; i <= COLLAB_LIMITS.openSessionsPerOwner; i++) {
      await store.insertSession(
        makeSession({ id: `a-${i}`, ownerUserId: "owner-a", localMapId: `map-${i}` }),
        WINDOW_START_ISO,
      );
    }
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(store.checkStartQuota("owner-b", WINDOW_START_ISO)).resolves.toBe(true);
    await expect(
      store.insertSession(
        makeSession({ id: "b-1", ownerUserId: "owner-b", localMapId: "map-1" }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("inserted");
  });

  it("所有者分離: 所有者 A が直近 24 時間上限満枠でも所有者 B は inserted", async () => {
    const { store } = harness;
    for (let i = 1; i <= COLLAB_LIMITS.sessionsPerDayPerOwner; i++) {
      await store.insertSession(
        makeSession({
          id: `ad-${i}`,
          ownerUserId: "owner-a",
          localMapId: `map-d-${i}`,
          status: "failed",
          createdAt: INSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      );
    }
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(store.checkStartQuota("owner-b", WINDOW_START_ISO)).resolves.toBe(true);
    await expect(
      store.insertSession(
        makeSession({ id: "bd-1", ownerUserId: "owner-b", localMapId: "map-d-1" }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("inserted");
  });

  it("所有者分離: 所有者 A が保持成果物上限満枠でも所有者 B は inserted", async () => {
    const { store } = harness;
    for (let i = 1; i <= COLLAB_LIMITS.retainedArtifactsPerOwner; i++) {
      await store.insertSession(
        makeSession({
          id: `aa-${i}`,
          ownerUserId: "owner-a",
          localMapId: `map-a-${i}`,
          status: "ended",
          artifactR2Key: `collab/aa-${i}/end.ydoc`,
          createdAt: OUTSIDE_WINDOW_ISO,
          endedAt: OUTSIDE_WINDOW_ISO,
        }),
        WINDOW_START_ISO,
      );
    }
    await expect(store.checkStartQuota("owner-a", WINDOW_START_ISO)).resolves.toBe(false);
    await expect(store.checkStartQuota("owner-b", WINDOW_START_ISO)).resolves.toBe(true);
    await expect(
      store.insertSession(
        makeSession({ id: "ba-1", ownerUserId: "owner-b", localMapId: "map-a-1" }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("inserted");
  });

  it("shared_map_id が collab_closing = 1 のときは同一マップ重複や満枠より blocked が最優先", async () => {
    const { store } = harness;
    await harness.seedSharedMap({
      id: "shared-1",
      ownerUserId: "owner-a",
      localMapId: "map-1",
      collabClosing: 1,
    });
    for (let i = 1; i <= COLLAB_LIMITS.openSessionsPerOwner; i++) {
      await store.insertSession(
        makeSession({ id: `open-${i}`, localMapId: `map-${i}` }),
        WINDOW_START_ISO,
      );
    }
    await expect(
      store.insertSession(
        makeSession({ id: "blocked-1", localMapId: "map-1", sharedMapId: "shared-1" }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("blocked");
  });
});

describe("CollabStore shared_maps 所属検証 (node:sqlite 専用 / L-959)", () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createSqliteHarness();
  });

  afterEach(() => {
    harness.close();
  });

  it("有効な shared_maps 行があるときだけ inserted になり、不在・所有者不一致・local_map_id 不一致は blocked が最優先", async () => {
    const { store } = harness;
    await harness.seedSharedMap({
      id: "shared-valid",
      ownerUserId: "owner-a",
      localMapId: "map-1",
      collabClosing: 0,
    });
    // 同一マップ未終了・満枠状態でも、shared_maps 所属違反の blocked が優先される
    for (let i = 1; i <= COLLAB_LIMITS.openSessionsPerOwner; i++) {
      await store.insertSession(
        makeSession({ id: `open-${i}`, localMapId: `map-${i}` }),
        WINDOW_START_ISO,
      );
    }
    // 不在
    await expect(
      store.insertSession(
        makeSession({ id: "missing-map", localMapId: "map-1", sharedMapId: "no-such-map" }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("blocked");
    // 所有者不一致
    await expect(
      store.insertSession(
        makeSession({
          id: "wrong-owner",
          ownerUserId: "owner-b",
          localMapId: "map-1",
          sharedMapId: "shared-valid",
        }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("blocked");
    // local_map_id 不一致
    await expect(
      store.insertSession(
        makeSession({
          id: "wrong-local",
          ownerUserId: "owner-a",
          localMapId: "other-local",
          sharedMapId: "shared-valid",
        }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("blocked");
    // 正常ケース: 空きのある所有者・一致する local_map_id なら inserted
    await harness.seedSharedMap({
      id: "shared-b",
      ownerUserId: "owner-b",
      localMapId: "map-b",
      collabClosing: 0,
    });
    await expect(
      store.insertSession(
        makeSession({
          id: "valid-b",
          ownerUserId: "owner-b",
          localMapId: "map-b",
          sharedMapId: "shared-b",
        }),
        WINDOW_START_ISO,
      ),
    ).resolves.toBe("inserted");
  });
});
