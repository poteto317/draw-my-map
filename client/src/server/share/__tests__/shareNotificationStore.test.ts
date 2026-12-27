/** @jest-environment node */

import type {
  ShareNotificationKind,
  ShareNotificationView,
} from "@/domain/share/shareNotification";
import {
  D1QueryError,
  type D1Client,
  type D1ExecResult,
} from "@/server/common/d1Client";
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
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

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
  await store.insertMany(rows);
}

describe.each([
  [
    "memory",
    () => createMemoryShareNotificationStore() as ShareNotificationStore,
  ],
  [
    "sqlite",
    () =>
      createCloudflareShareNotificationStore(
        createSqliteShareD1(["share_notifications"]).d1,
      ),
  ],
] as const)("ShareNotificationStore 契約 (%s)", (_label, createStore) => {
  it("insertMany で入れた行のうち listForRecipient は当該受信者・マップだけ返す", async () => {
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

  it("trimRecipientsToLimit は (recipient, map) ごとに古い順に削って limit 件に収める（既定 500）", async () => {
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

    await store.trimRecipientsToLimit("m1", ["u1"], 3);
    expect((await store.listForRecipient("m1", "u1")).map((n) => n.id)).toEqual([
      "n4",
      "n3",
      "n2",
    ]);
    await expect(store.countUnread("m1", "u2")).resolves.toBe(1);
    await expect(store.countUnread("m2", "u1")).resolves.toBe(1);

    expect(SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP).toBe(500);
  });

  it("insertMany は 101 件を全件入れ、NULL・日本語・引用符・改行をそのまま残す", async () => {
    const store = createStore();
    const rows = Array.from({ length: 101 }, (_, i) =>
      insertRow({
        id: `n-${String(i).padStart(3, "0")}`,
        recipientUserId: "u1",
        kind: i % 2 === 0 ? "reply" : "resolve",
        commentId: i % 2 === 0 ? "c1" : null,
        actorName: `行為者 "O'Neil" ${i}`,
        summary: `1 行目 '引用' "二重" \\ 😀\n2 行目 ${i}`,
      }),
    );

    await store.insertMany(rows);

    expect(await store.listForRecipient("m1", "u1")).toEqual(
      [...rows].reverse().map((row) => viewOf(row)),
    );
  });

  it("insertMany は actorName と summary の対にならないサロゲートを U+FFFD 1 文字にする", async () => {
    const store = createStore();
    await store.insertMany([
      insertRow({
        id: "n1",
        recipientUserId: "u1",
        actorName: "名\udc00前",
        summary: "概要😀\ud83d",
      }),
    ]);
    expect(await store.listForRecipient("m1", "u1")).toEqual([
      expect.objectContaining({
        actorName: "名\ufffd前",
        summary: "概要😀\ufffd",
      }),
    ]);
  });

  it.each([
    ["既存の行と", ["n2", "n1"]],
    ["渡した行どうしで", ["n2", "n2"]],
  ])("insertMany は%s id が重複すれば 1 件も入れない", async (_, ids) => {
    const store = createStore();
    await store.insertMany([insertRow({ id: "n1", recipientUserId: "u1" })]);
    await expect(
      store.insertMany(ids.map((id) => insertRow({ id, recipientUserId: "u2" }))),
    ).rejects.toMatchObject({ kind: "failed" });
    expect(await store.listForRecipient("m1", "u2")).toEqual([]);
    expect(await store.listForRecipient("m1", "u1")).toHaveLength(1);
  });

  it("trimRecipientsToLimit は既定の上限ちょうどでは消さず、1 件超えたら最も古い 1 件を消す", async () => {
    const store = createStore();
    const rows = Array.from(
      { length: SHARE_NOTIFICATION_MAX_PER_RECIPIENT_MAP },
      (_, i) =>
        insertRow({
          id: `n-${String(i).padStart(3, "0")}`,
          recipientUserId: "u1",
          createdAt: new Date(Date.UTC(2026, 10, 30) + i).toISOString(),
        }),
    );
    await store.insertMany(rows);
    await store.trimRecipientsToLimit("m1", ["u1"]);
    await expect(store.countUnread("m1", "u1")).resolves.toBe(rows.length);

    // id の順では最も新しく、時刻では最も古い
    await store.insertMany([
      insertRow({
        id: "z-oldest",
        recipientUserId: "u1",
        createdAt: "2026-11-29T00:00:00.000Z",
      }),
    ]);
    await store.trimRecipientsToLimit("m1", ["u1"]);
    await expect(store.countUnread("m1", "u1")).resolves.toBe(rows.length);
    const left = await store.listForRecipient("m1", "u1");
    expect(left.map((n) => n.id)).toEqual(rows.map((r) => r.id).reverse());
  });

  it("trimRecipientsToLimit は同じ時刻なら id の小さい方から消す", async () => {
    const store = createStore();
    await store.insertMany(
      ["n2", "n1", "n3"].map((id) => insertRow({ id, recipientUserId: "u1" })),
    );
    await store.trimRecipientsToLimit("m1", ["u1"], 2);
    expect((await store.listForRecipient("m1", "u1")).map((n) => n.id)).toEqual([
      "n3",
      "n2",
    ]);
  });

  it("trimRecipientsToLimit は超過した人だけをそれぞれ上限まで減らし、ほかのマップ・渡していない受信者は残す", async () => {
    const store = createStore();
    const rowsFor = (sharedMapId: string, userId: string, count: number) =>
      Array.from({ length: count }, (_, i) =>
        insertRow({
          id: `${sharedMapId}-${userId}-${i}`,
          sharedMapId,
          recipientUserId: userId,
          createdAt: `2026-11-30T00:00:0${i}.000Z`,
        }),
      );
    await store.insertMany([
      ...rowsFor("m1", "u1", 4),
      ...rowsFor("m1", "u2", 5),
      ...rowsFor("m1", "u3", 2),
      ...rowsFor("m1", "u4", 5),
      ...rowsFor("m2", "u1", 5),
    ]);

    await store.trimRecipientsToLimit("m1", ["u1", "u2", "u3"], 3);

    const idsOf = async (mapId: string, userId: string) =>
      (await store.listForRecipient(mapId, userId)).map((n) => n.id);
    expect(await idsOf("m1", "u1")).toEqual(["m1-u1-3", "m1-u1-2", "m1-u1-1"]);
    expect(await idsOf("m1", "u2")).toEqual(["m1-u2-4", "m1-u2-3", "m1-u2-2"]);
    expect(await idsOf("m1", "u3")).toEqual(["m1-u3-1", "m1-u3-0"]);
    expect(await idsOf("m1", "u4")).toHaveLength(5);
    expect(await idsOf("m2", "u1")).toHaveLength(5);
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
    const store = createMemoryShareNotificationStore({ failOnce: ["insertMany"] });
    await expect(
      store.insertMany([insertRow({ id: "n1", recipientUserId: "u1" })]),
    ).rejects.toMatchObject({ kind: "failed" });
    await expect(
      store.insertMany([insertRow({ id: "n1", recipientUserId: "u1" })]),
    ).resolves.toBeUndefined();
  });

  it("missingTables なら insertMany / trimRecipientsToLimit は no-such-table を投げる", async () => {
    const store = createMemoryShareNotificationStore({ missingTables: true });
    await expect(
      store.insertMany([insertRow({ id: "n1", recipientUserId: "u1" })]),
    ).rejects.toMatchObject({ kind: "no-such-table" });
    await expect(
      store.trimRecipientsToLimit("m1", ["u1"]),
    ).rejects.toMatchObject({ kind: "no-such-table" });
  });

  it("rows をテストから直接確認できる", async () => {
    const store: MemoryShareNotificationStore =
      createMemoryShareNotificationStore();
    await store.insertMany([insertRow({ id: "n1", recipientUserId: "u1" })]);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0].recipientUserId).toBe("u1");
    expect(store.rows[0].readAt).toBeNull();
  });
});

describe("createCloudflareShareNotificationStore", () => {
  it("insertMany・trimRecipientsToLimit・deleteByIds は 101 件でも D1 を 1 回だけ呼ぶ", async () => {
    const { d1, db, calls } = createSqliteShareD1(["share_notifications"]);
    const store = createCloudflareShareNotificationStore(d1);
    const rows = Array.from({ length: 101 }, (_, i) =>
      insertRow({ id: `n${i}`, recipientUserId: `u${i}` }),
    );
    const countRows = () =>
      db.prepare("SELECT COUNT(*) AS c FROM share_notifications").get()?.c;

    await store.insertMany(rows);
    expect(calls).toHaveLength(1);
    expect(countRows()).toBe(101);

    // 全員を 2 件にして、1 件ずつ超過させる
    await store.insertMany(
      rows.map((row) => ({
        ...row,
        id: `${row.id}-new`,
        createdAt: "2026-11-30T00:00:01.000Z",
      })),
    );
    await store.trimRecipientsToLimit(
      "m1",
      rows.map((row) => row.recipientUserId),
      1,
    );
    expect(calls).toHaveLength(3);
    expect(countRows()).toBe(101);

    await store.deleteByIds(rows.map((row) => `${row.id}-new`));
    expect(calls).toHaveLength(4);
    expect(countRows()).toBe(0);
  });

  it("insertMany は各値を対応する列に入れ、read_at は NULL にする", async () => {
    const { d1, db } = createSqliteShareD1(["share_notifications"]);
    await createCloudflareShareNotificationStore(d1).insertMany([
      {
        id: "n1",
        sharedMapId: "m1",
        recipientUserId: "recipient-1",
        actorUserId: "actor-1",
        actorName: "行為者",
        kind: "mention",
        threadId: "t1",
        commentId: "c1",
        summary: "要約",
        createdAt: "2026-11-30T00:00:00.000Z",
      },
    ]);
    const rows = db.prepare("SELECT * FROM share_notifications").all();
    expect(rows.map((row) => ({ ...row }))).toEqual([
      {
        id: "n1",
        shared_map_id: "m1",
        recipient_user_id: "recipient-1",
        actor_user_id: "actor-1",
        actor_name: "行為者",
        kind: "mention",
        thread_id: "t1",
        comment_id: "c1",
        summary: "要約",
        created_at: "2026-11-30T00:00:00.000Z",
        read_at: null,
      },
    ]);
  });

  it("空の配列では D1 を呼ばない", async () => {
    const { d1, calls } = createMockD1();
    const store = createCloudflareShareNotificationStore(d1);
    await store.insertMany([]);
    await store.trimRecipientsToLimit("m1", []);
    await store.deleteByIds([]);
    expect(calls).toHaveLength(0);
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

  it("countUnread が発行する SQL の全文と引数（空白も同じ）", async () => {
    const { d1, calls } = createMockD1([{ results: [{ c: 0 }], meta: {} }]);
    await createCloudflareShareNotificationStore(d1).countUnread("m1", "u1");
    expect(calls).toEqual([
      {
        sql: "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? AND read_at IS NULL",
        params: ["m1", "u1"],
      },
    ]);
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

  it("markRead は既読にした後、同じ受信者とマップの未読数を数える SQL を発行する", async () => {
    const { d1, calls } = createMockD1([
      { results: [{ id: "n1" }], meta: { changes: 1 } },
      { results: [{ c: 4 }], meta: {} },
    ]);
    const store = createCloudflareShareNotificationStore(d1);

    await expect(
      store.markRead({
        sharedMapId: "m1",
        recipientUserId: "u1",
        readAt: FIXED_READ_AT,
        ids: ["n1"],
      }),
    ).resolves.toEqual({ readIds: ["n1"], unreadCount: 4 });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({
      sql: "SELECT COUNT(*) AS c FROM share_notifications WHERE shared_map_id = ? AND recipient_user_id = ? AND read_at IS NULL",
      params: ["m1", "u1"],
    });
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
    await expect(
      store.insertMany([insertRow({ id: "n1", recipientUserId: "u1" })]),
    ).rejects.toMatchObject({ kind: "no-such-table" });
    await expect(
      store.trimRecipientsToLimit("m1", ["u1"]),
    ).rejects.toMatchObject({ kind: "no-such-table" });
    await expect(store.deleteByIds(["n1"])).rejects.toMatchObject({
      kind: "no-such-table",
    });
  });
});
