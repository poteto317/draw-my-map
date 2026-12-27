/** @jest-environment node */
import type { D1Client } from "@/server/common/d1Client";
import { createShareService } from "@/server/share/shareService";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";
import { createCloudflareShareStore } from "@/server/share/shareStore";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import { unusedClients } from "@/server/share/testing/memoryShareStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

const OWNER = { userId: "owner", email: "a@example.com", displayName: null };

function mapRecord(id: string, updatedAt: string, ownerUserId = OWNER.userId): SharedMapRecord {
  return {
    id,
    ownerUserId,
    localMapId: `local-${id}`,
    title: `地図 ${id}`,
    currentRevisionId: `revision-${id}`,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt,
  };
}

function linkRecord(
  id: string,
  sharedMapId: string,
  overrides: Partial<ShareLinkRecord> = {},
): ShareLinkRecord {
  return {
    id,
    sharedMapId,
    tokenHash: `hash-${id}`,
    permission: "view",
    createdAt: "2026-12-02T00:00:00.000Z",
    revokedAt: null,
    expiresAt: null,
    ...overrides,
  };
}

function setup() {
  const { d1, db, calls } = createSqliteShareD1(["shared_maps", "share_links"]);
  const { r2 } = unusedClients();
  // 準備の書き込みは calls に残るため、一覧の直前に空にする
  const seedStore = createCloudflareShareStore(d1, r2);
  async function seed(maps: SharedMapRecord[], links: ShareLinkRecord[]) {
    for (const map of maps) await seedStore.insertMap(map);
    for (const link of links) await seedStore.insertLink(link);
  }
  function listMaps(client: D1Client = d1) {
    calls.length = 0;
    return createShareService({
      store: createCloudflareShareStore(client, r2),
      commentStore: createMemoryShareCommentStore(),
      notificationStore: createMemoryShareNotificationStore(),
      tokenSecret: "secret",
      publicOrigin: "http://localhost",
    }).listMaps(OWNER);
  }
  return { d1, db, calls, seed, listMaps };
}

describe("listMaps", () => {
  it("マップごとのリンクを混ぜずに返し、D1 の呼び出しは 2 回", async () => {
    const { calls, seed, listMaps } = setup();
    await seed(
      [
        mapRecord("m1", "2026-12-03T00:00:00.000Z"),
        mapRecord("m2", "2026-12-05T00:00:00.000Z"),
        mapRecord("m3", "2026-12-04T00:00:00.000Z"),
        mapRecord("m4", "2026-12-06T00:00:00.000Z", "other"),
      ],
      [
        linkRecord("new", "m1", { createdAt: "2026-12-02T03:00:00.000Z" }),
        linkRecord("only", "m3", { permission: "comment", createdAt: "2026-12-02T02:00:00.000Z" }),
        linkRecord("old", "m1", {
          permission: "edit",
          createdAt: "2026-12-02T01:00:00.000Z",
          revokedAt: "2026-12-02T02:30:00.000Z",
        }),
        linkRecord("others", "m4"),
      ],
    );

    await expect(listMaps()).resolves.toEqual({
      ok: true,
      value: [
        {
          id: "m2",
          localMapId: "local-m2",
          title: "地図 m2",
          currentRevisionId: "revision-m2",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-05T00:00:00.000Z",
          links: [],
        },
        {
          id: "m3",
          localMapId: "local-m3",
          title: "地図 m3",
          currentRevisionId: "revision-m3",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-04T00:00:00.000Z",
          links: [
            {
              id: "only",
              permission: "comment",
              createdAt: "2026-12-02T02:00:00.000Z",
              revokedAt: null,
              expiresAt: null,
            },
          ],
        },
        {
          id: "m1",
          localMapId: "local-m1",
          title: "地図 m1",
          currentRevisionId: "revision-m1",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-03T00:00:00.000Z",
          links: [
            {
              id: "old",
              permission: "edit",
              createdAt: "2026-12-02T01:00:00.000Z",
              revokedAt: "2026-12-02T02:30:00.000Z",
              expiresAt: null,
            },
            {
              id: "new",
              permission: "view",
              createdAt: "2026-12-02T03:00:00.000Z",
              revokedAt: null,
              expiresAt: null,
            },
          ],
        },
      ],
    });
    expect(calls).toHaveLength(2);
  });

  it("マップが 0 件ならリンクを取得しない", async () => {
    const { calls, listMaps } = setup();
    await expect(listMaps()).resolves.toEqual({ ok: true, value: [] });
    expect(calls).toHaveLength(1);
  });

  it("リンクの取得に失敗したら storage-error", async () => {
    const { db, calls, seed, listMaps } = setup();
    await seed([mapRecord("m1", "2026-12-03T00:00:00.000Z")], []);
    db.exec("DROP TABLE share_links");
    await expect(listMaps()).resolves.toEqual({ ok: false, reason: "storage-error" });
    expect(calls).toHaveLength(2);
  });

  it("マップの取得の後に作られた共有のリンクは無視する", async () => {
    const { d1, calls, seed, listMaps } = setup();
    await seed([mapRecord("m1", "2026-12-03T00:00:00.000Z")], [linkRecord("a", "m1")]);
    let execCount = 0;
    const result = await listMaps({
      async exec(sql, params) {
        const response = await d1.exec(sql, params);
        execCount += 1;
        if (execCount === 1) {
          await seed([mapRecord("late", "2026-12-04T00:00:00.000Z")], [linkRecord("b", "late")]);
        }
        return response;
      },
    });

    expect(result).toMatchObject({ ok: true, value: [{ id: "m1", links: [{ id: "a" }] }] });
    expect(execCount).toBe(2);
    // 割り込みで入れたリンクが 2 回目の取得の対象に入っていることを確かめる
    const { results } = await d1.exec(calls.at(-1)!.sql, calls.at(-1)!.params);
    expect(results).toHaveLength(2);
  });
});
