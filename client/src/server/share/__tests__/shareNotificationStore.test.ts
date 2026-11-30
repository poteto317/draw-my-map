/** @jest-environment node */

import type {
  ShareNotificationKind,
  ShareNotificationView,
} from "@/domain/share/shareNotification";
import {
  D1QueryError,
  type D1Client,
  type D1ExecResult,
} from "@/services/share/d1Client";
import {
  createCloudflareShareNotificationStore,
  SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP,
  type ShareNotificationInsert,
  type ShareNotificationStore,
} from "@/server/share/shareNotificationStore";
import {
  createMemoryShareNotificationStore,
  type MemoryShareNotificationStore,
} from "@/server/share/testing/memoryShareNotificationStore";

/*
 * D1 モックの応答形の根拠（L-059）:
 * Cloudflare API リファレンス「D1 > Database > Query D1 Database」の「Returns」節
 * （https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/query/ 、2026-11-30 確認）。
 * 成功応答は `{ success: true, result: [{ results: unknown[], success, meta: { changes: number, ... } }] }`。
 * 既存 `d1Client.ts` の exec はこの `result[0]` から `{ results, meta }` を取り出して返すので、
 * ここでは exec の戻り値として `{ results, meta: { changes } }` を返すモックにする。
 * `meta.changes` は「クエリで変更された行数のおおよその値」（sqlite3_total_changes 由来）。
 * 実環境確認項目は設計 §9（通知テーブル未作成・共有解除の no such table・trim 500）。
 */

const FIXED_READ_AT = "2026-11-30T12:00:00.000Z";

type ExecCall = { sql: string; params: unknown[] };

function createMockD1(responses: D1ExecResult[] = []): {
  d1: D1Client;
  calls: ExecCall[];
} {
  const calls: ExecCall[] = [];
  const queue = [...responses];
  const d1: D1Client = {
    async exec(sql, params = []) {
      calls.push({ sql, params });
      return queue.shift() ?? { results: [], meta: { changes: 0 } };
    },
  };
  return { d1, calls };
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

function insertRow(
  overrides: Partial<ShareNotificationInsert> &
    Pick<ShareNotificationInsert, "id" | "recipientUserId">,
): ShareNotificationInsert {
  return {
    sharedMapId: "m1",
    actorUserId: "actor-1",
    actorName: "行為者",
    kind: "reply",
    threadId: "t1",
    commentId: "c1",
    summary: "行為者が返信しました",
    createdAt: "2026-11-30T00:00:00.000Z",
    ...overrides,
  };
}

function viewOf(
  row: ShareNotificationInsert,
  readAt: string | null = null,
): ShareNotificationView {
  return {
    id: row.id,
    kind: row.kind,
    actorName: row.actorName,
    summary: row.summary,
    threadId: row.threadId,
    commentId: row.commentId,
    createdAt: row.createdAt,
    readAt,
  };
}

async function seed(
  store: ShareNotificationStore,
  rows: ShareNotificationInsert[],
): Promise<void> {
  for (const row of rows) {
    await store.insert(row);
  }
}

describe.each([
  [
    "memory",
    () => createMemoryShareNotificationStore() as ShareNotificationStore,
  ],
] as const)("ShareNotificationStore 契約 (%s)", (_label, createStore) => {
  it("insert は単件で追加し listForRecipient は当該受信者・マップだけ返す", async () => {
    const store = createStore();
    const a = insertRow({ id: "n1", recipientUserId: "u1", createdAt: "2026-11-30T00:00:01.000Z" });
    const b = insertRow({ id: "n2", recipientUserId: "u1", createdAt: "2026-11-30T00:00:02.000Z", kind: "mention" });
    const otherRecipient = insertRow({ id: "n3", recipientUserId: "u2" });
    const otherMap = insertRow({ id: "n4", recipientUserId: "u1", sharedMapId: "m2" });
    await seed(store, [a, b, otherRecipient, otherMap]);

    const listed = await store.listForRecipient("m1", "u1");
    expect(listed).toEqual([viewOf(b), viewOf(a)]);
  });

  it("countUnread は read_at が null の件数だけを返す", async () => {
    const store = createStore();
    await seed(store, [
      insertRow({ id: "n1", recipientUserId: "u1" }),
      insertRow({ id: "n2", recipientUserId: "u1", createdAt: "2026-11-30T00:00:01.000Z" }),
      insertRow({ id: "n3", recipientUserId: "u2" }),
    ]);
    await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
      ids: ["n1"],
    });

    await expect(store.countUnread("m1", "u1")).resolves.toBe(1);
    await expect(store.countUnread("m1", "u2")).resolves.toBe(1);
  });

  it("markRead は ids 省略または空配列で当該マップの自分宛をすべて既読にし readIds と unreadCount を返す", async () => {
    const store = createStore();
    await seed(store, [
      insertRow({ id: "n1", recipientUserId: "u1", createdAt: "2026-11-30T00:00:01.000Z" }),
      insertRow({ id: "n2", recipientUserId: "u1", createdAt: "2026-11-30T00:00:02.000Z" }),
      insertRow({ id: "n3", recipientUserId: "u2" }),
      insertRow({ id: "n4", recipientUserId: "u1", sharedMapId: "m2" }),
    ]);

    const all = await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
    });
    expect(all.readIds.sort()).toEqual(["n1", "n2"]);
    expect(all.unreadCount).toBe(0);
    expect((await store.listForRecipient("m1", "u1")).every((n) => n.readAt !== null)).toBe(
      true,
    );
    await expect(store.countUnread("m1", "u2")).resolves.toBe(1);
    await expect(store.countUnread("m2", "u1")).resolves.toBe(1);

    const store2 = createStore();
    await seed(store2, [
      insertRow({ id: "a1", recipientUserId: "u1" }),
      insertRow({ id: "a2", recipientUserId: "u1", createdAt: "2026-11-30T00:00:01.000Z" }),
    ]);
    const emptyIds = await store2.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
      ids: [],
    });
    expect(emptyIds.readIds.sort()).toEqual(["a1", "a2"]);
    expect(emptyIds.unreadCount).toBe(0);
  });

  it("markRead は指定 ids のうち範囲外・他受信者・他マップを無視する", async () => {
    const store = createStore();
    await seed(store, [
      insertRow({ id: "n1", recipientUserId: "u1" }),
      insertRow({ id: "n2", recipientUserId: "u2" }),
      insertRow({ id: "n3", recipientUserId: "u1", sharedMapId: "m2" }),
    ]);

    const result = await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
      ids: ["n1", "n2", "n3", "missing"],
    });
    expect(result.readIds).toEqual(["n1"]);
    expect(result.unreadCount).toBe(0);
    await expect(store.countUnread("m1", "u2")).resolves.toBe(1);
    await expect(store.countUnread("m2", "u1")).resolves.toBe(1);
  });

  it("既に既読の行を markRead しても readIds に含めず unreadCount は正しい", async () => {
    const store = createStore();
    await seed(store, [
      insertRow({ id: "n1", recipientUserId: "u1" }),
      insertRow({ id: "n2", recipientUserId: "u1", createdAt: "2026-11-30T00:00:01.000Z" }),
    ]);
    await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
      ids: ["n1"],
    });

    const again = await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
      ids: ["n1", "n2"],
    });
    expect(again.readIds).toEqual(["n2"]);
    expect(again.unreadCount).toBe(0);
  });

  it("markRead は渡された readAt を既読時刻として残す", async () => {
    const store = createStore();
    await seed(store, [insertRow({ id: "n1", recipientUserId: "u1" })]);
    await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
      ids: ["n1"],
    });
    const listed = await store.listForRecipient("m1", "u1");
    expect(listed[0]?.readAt).toBe(FIXED_READ_AT);
  });

  it("deleteByIds はこのリクエストで書いた行だけ消し、他は残す", async () => {
    const store = createStore();
    await seed(store, [
      insertRow({ id: "n1", recipientUserId: "u1" }),
      insertRow({ id: "n2", recipientUserId: "u1", createdAt: "2026-11-30T00:00:01.000Z" }),
      insertRow({ id: "n3", recipientUserId: "u2" }),
    ]);

    await store.deleteByIds(["n1", "n3", "missing"]);
    const left = await store.listForRecipient("m1", "u1");
    expect(left.map((n) => n.id)).toEqual(["n2"]);
    await expect(store.countUnread("m1", "u2")).resolves.toBe(0);
  });

  it("listForRecipient は trim 上限と同じ件数までに切り詰める", async () => {
    const store = createStore();
    const rows = Array.from({ length: SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP + 2 }, (_, i) =>
      insertRow({
        id: `n-${String(i).padStart(4, "0")}`,
        recipientUserId: "u1",
        createdAt: `2026-11-30T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
      }),
    );
    await seed(store, rows);
    const listed = await store.listForRecipient("m1", "u1");
    expect(listed).toHaveLength(SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP);
  });

  it("trimToLimit は (recipient, map) ごとに古い順に削って limit 件に収める（既定 500）", async () => {
    const store = createStore();
    const rows: ShareNotificationInsert[] = [];
    for (let i = 0; i < 5; i += 1) {
      rows.push(
        insertRow({
          id: `n${i}`,
          recipientUserId: "u1",
          createdAt: `2026-11-30T00:00:0${i}.000Z`,
        }),
      );
    }
    rows.push(
      insertRow({
        id: "other-u",
        recipientUserId: "u2",
        createdAt: "2026-11-30T00:00:00.000Z",
      }),
      insertRow({
        id: "other-m",
        recipientUserId: "u1",
        sharedMapId: "m2",
        createdAt: "2026-11-30T00:00:00.000Z",
      }),
    );
    await seed(store, rows);

    await store.trimToLimit("m1", "u1", 3);
    expect((await store.listForRecipient("m1", "u1")).map((n) => n.id)).toEqual([
      "n4",
      "n3",
      "n2",
    ]);
    await expect(store.countUnread("m1", "u2")).resolves.toBe(1);
    await expect(store.countUnread("m2", "u1")).resolves.toBe(1);

    expect(SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP).toBe(500);
  });

  it("deleteBySharedMapId はそのマップの通知だけ消し、テーブル欠落は成功扱いできる実装側で許容する", async () => {
    const store = createStore();
    await seed(store, [
      insertRow({ id: "n1", recipientUserId: "u1" }),
      insertRow({ id: "n2", recipientUserId: "u2", sharedMapId: "m2" }),
    ]);

    await store.deleteBySharedMapId("m1");
    await expect(store.listForRecipient("m1", "u1")).resolves.toEqual([]);
    expect((await store.listForRecipient("m2", "u2")).map((n) => n.id)).toEqual([
      "n2",
    ]);
  });
});

describe("createMemoryShareNotificationStore", () => {
  it("missingTables なら deleteBySharedMapId は D1QueryError(no-such-table) を投げる（呼び出し側が許容）", async () => {
    const store = createMemoryShareNotificationStore({ missingTables: true });
    let thrown: unknown;
    try {
      await store.deleteBySharedMapId("m1");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(D1QueryError);
    expect((thrown as D1QueryError).kind).toBe("no-such-table");
  });

  it("failOnce は指定メソッドの次の 1 回だけ failed を投げる", async () => {
    const store = createMemoryShareNotificationStore({ failOnce: ["insert"] });
    await expect(
      store.insert(insertRow({ id: "n1", recipientUserId: "u1" })),
    ).rejects.toMatchObject({ kind: "failed" });
    await expect(
      store.insert(insertRow({ id: "n1", recipientUserId: "u1" })),
    ).resolves.toBeUndefined();
  });

  it("rows をテストから直接確認できる", async () => {
    const store: MemoryShareNotificationStore =
      createMemoryShareNotificationStore();
    await store.insert(insertRow({ id: "n1", recipientUserId: "u1" }));
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0].recipientUserId).toBe("u1");
    expect(store.rows[0].readAt).toBeNull();
  });
});

describe("createCloudflareShareNotificationStore", () => {
  const NOTIFICATION_COLUMNS =
    "id, shared_map_id, recipient_user_id, actor_user_id, actor_name, kind, thread_id, comment_id, summary, created_at, read_at";

  it("insert は単件 INSERT のみ（insertMany 無し）", async () => {
    const { d1, calls } = createMockD1([{ results: [], meta: { changes: 1 } }]);
    const store = createCloudflareShareNotificationStore(d1);
    const row = insertRow({ id: "n1", recipientUserId: "u1" });

    await store.insert(row);

    expect(normalizeSql(calls[0].sql)).toBe(
      `INSERT INTO share_notifications (${NOTIFICATION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    );
    expect(calls[0].params).toEqual([
      "n1",
      "m1",
      "u1",
      "actor-1",
      "行為者",
      "reply",
      "t1",
      "c1",
      "行為者が返信しました",
      "2026-11-30T00:00:00.000Z",
    ]);
  });

  it("listForRecipient は recipient と map で絞り created_at, id 降順で View に写す", async () => {
    const { d1, calls } = createMockD1([
      {
        results: [
          {
            id: "n2",
            kind: "mention" satisfies ShareNotificationKind,
            actor_name: "行為者",
            summary: "要約",
            thread_id: "t1",
            comment_id: "c1",
            created_at: "2026-11-30T00:00:02.000Z",
            read_at: null,
          },
        ],
        meta: {},
      },
    ]);
    const store = createCloudflareShareNotificationStore(d1);

    const listed = await store.listForRecipient("m1", "u1");

    expect(listed).toEqual([
      {
        id: "n2",
        kind: "mention",
        actorName: "行為者",
        summary: "要約",
        threadId: "t1",
        commentId: "c1",
        createdAt: "2026-11-30T00:00:02.000Z",
        readAt: null,
      },
    ]);
    expect(normalizeSql(calls[0].sql)).toBe(
      "SELECT id, kind, actor_name, summary, thread_id, comment_id, created_at, read_at FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
    );
    expect(calls[0].params).toEqual([
      "m1",
      "u1",
      SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP,
    ]);
  });

  it("countUnread は read_at IS NULL を数える", async () => {
    const { d1, calls } = createMockD1([
      { results: [{ c: 3 }], meta: {} },
    ]);
    const store = createCloudflareShareNotificationStore(d1);

    await expect(store.countUnread("m1", "u1")).resolves.toBe(3);
    expect(normalizeSql(calls[0].sql)).toBe(
      "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? AND read_at IS NULL",
    );
  });

  it("markRead は ids 省略時に当該範囲をすべて既読にする SQL を発行する", async () => {
    const { d1, calls } = createMockD1([
      {
        results: [{ id: "n1" }, { id: "n2" }],
        meta: { changes: 2 },
      },
      { results: [{ c: 0 }], meta: {} },
    ]);
    const store = createCloudflareShareNotificationStore(d1);

    const result = await store.markRead({
      sharedMapId: "m1",
      recipientUserId: "u1",
      readAt: FIXED_READ_AT,
    });

    expect(result).toEqual({ readIds: ["n1", "n2"], unreadCount: 0 });
    expect(normalizeSql(calls[0].sql)).toBe(
      "UPDATE share_notifications SET read_at = ? WHERE recipient_user_id = ? AND shared_map_id = ? AND read_at IS NULL RETURNING id",
    );
    expect(calls[0].params).toEqual([FIXED_READ_AT, "u1", "m1"]);
  });

  it("markRead は空 ids も全件既読、非空 ids は IN 句で範囲外を無視", async () => {
    const empty = createMockD1([
      { results: [{ id: "a1" }], meta: { changes: 1 } },
      { results: [{ c: 0 }], meta: {} },
    ]);
    const emptyStore = createCloudflareShareNotificationStore(empty.d1);
    await expect(
      emptyStore.markRead({
        sharedMapId: "m1",
        recipientUserId: "u1",
        readAt: FIXED_READ_AT,
        ids: [],
      }),
    ).resolves.toEqual({ readIds: ["a1"], unreadCount: 0 });
    expect(normalizeSql(empty.calls[0].sql)).not.toContain("IN (");

    const keyed = createMockD1([
      { results: [{ id: "n1" }], meta: { changes: 1 } },
      { results: [{ c: 0 }], meta: {} },
    ]);
    const keyedStore = createCloudflareShareNotificationStore(keyed.d1);
    await expect(
      keyedStore.markRead({
        sharedMapId: "m1",
        recipientUserId: "u1",
        readAt: FIXED_READ_AT,
        ids: ["n1", "missing"],
      }),
    ).resolves.toEqual({ readIds: ["n1"], unreadCount: 0 });
    expect(normalizeSql(keyed.calls[0].sql)).toContain("AND id IN (?, ?)");
    expect(keyed.calls[0].params).toEqual([
      FIXED_READ_AT,
      "u1",
      "m1",
      "n1",
      "missing",
    ]);
  });

  it("deleteByIds は空なら no-op、非空なら IN で消す", async () => {
    const empty = createMockD1();
    const emptyStore = createCloudflareShareNotificationStore(empty.d1);
    await emptyStore.deleteByIds([]);
    expect(empty.calls).toHaveLength(0);

    const { d1, calls } = createMockD1([{ results: [], meta: { changes: 2 } }]);
    const store = createCloudflareShareNotificationStore(d1);
    await store.deleteByIds(["n1", "n2"]);
    expect(normalizeSql(calls[0].sql)).toBe(
      "DELETE FROM share_notifications WHERE id IN (?, ?)",
    );
    expect(calls[0].params).toEqual(["n1", "n2"]);
  });

  it("trimToLimit は古い行から削る DELETE ... ORDER BY created_at ASC, id ASC LIMIT", async () => {
    const { d1, calls } = createMockD1([
      { results: [{ c: 503 }], meta: {} },
      { results: [], meta: { changes: 3 } },
    ]);
    const store = createCloudflareShareNotificationStore(d1);

    await store.trimToLimit("m1", "u1");

    expect(normalizeSql(calls[0].sql)).toBe(
      "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ?",
    );
    expect(normalizeSql(calls[1].sql)).toBe(
      "DELETE FROM share_notifications WHERE id IN (SELECT id FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? ORDER BY created_at ASC, id ASC LIMIT ?)",
    );
    expect(calls[1].params).toEqual(["m1", "u1", 3]);
  });

  it("deleteBySharedMapId は shared_map_id で一括削除する", async () => {
    const { d1, calls } = createMockD1([{ results: [], meta: { changes: 2 } }]);
    const store = createCloudflareShareNotificationStore(d1);

    await store.deleteBySharedMapId("m1");
    expect(normalizeSql(calls[0].sql)).toBe(
      "DELETE FROM share_notifications WHERE shared_map_id = ?",
    );
    expect(calls[0].params).toEqual(["m1"]);
  });

  it("D1 の例外はそのまま伝える（no-such-table の判定を呼び出し側に残す）", async () => {
    const d1: D1Client = {
      exec: jest.fn().mockRejectedValue(new D1QueryError("no-such-table")),
    };
    const store = createCloudflareShareNotificationStore(d1);
    await expect(store.deleteBySharedMapId("m1")).rejects.toMatchObject({
      kind: "no-such-table",
    });
  });
});
