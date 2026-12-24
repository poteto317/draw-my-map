/** @jest-environment node */

import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import {
  D1QueryError,
  type D1Client,
  type D1ExecResult,
} from "@/server/common/d1Client";
import {
  createCloudflareShareNotificationPrefsStore,
  type ShareNotificationPrefsStore,
} from "@/server/share/shareNotificationPrefsStore";
import {
  createMemoryShareNotificationPrefsStore,
  type MemoryShareNotificationPrefsStore,
} from "@/server/share/testing/memoryShareNotificationPrefsStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

/*
 * D1 モックの応答形の根拠（L-059）:
 * 既存 shareUserEmailStore.test.ts / shareNotificationStore.test.ts と同様。
 * exec は `{ results, meta }` を返す。
 */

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

const T0 = "2026-12-01T00:00:00.000Z";
const T1 = "2026-12-01T01:00:00.000Z";

describe.each([
  [
    "memory",
    () => createMemoryShareNotificationPrefsStore() as ShareNotificationPrefsStore,
  ],
] as const)("ShareNotificationPrefsStore 契約 (%s)", (_label, createStore) => {
  it("getPrefs: 行無し → null", async () => {
    const store = createStore();
    await expect(store.getPrefs("missing")).resolves.toBeNull();
  });

  it("upsert 新規 → 全 DEFAULT＋patch 反映", async () => {
    const store = createStore();
    const result = await store.upsertPrefs(
      "u1",
      { mutedAll: true, emailEnabled: false },
      T0,
    );

    expect(result).toEqual<ShareNotificationPrefs>({
      ...DEFAULT_SHARE_NOTIFICATION_PREFS,
      mutedAll: true,
      emailEnabled: false,
    });
    await expect(store.getPrefs("u1")).resolves.toEqual(result);
  });

  it("部分更新: 送ったキーだけ変わり、省略キーは既存維持", async () => {
    const store = createStore();
    await store.upsertPrefs(
      "u1",
      { mutedAll: true, emailEnabled: false, replyEnabled: false },
      T0,
    );

    const result = await store.upsertPrefs(
      "u1",
      { resolveEnabled: false },
      T1,
    );

    expect(result).toEqual<ShareNotificationPrefs>({
      mutedAll: true,
      emailEnabled: false,
      replyEnabled: false,
      resolveEnabled: false,
      reopenEnabled: true,
      mentionEnabled: true,
    });
  });

  it("同一 user の上書き（2 回 upsert）", async () => {
    const store = createStore() as MemoryShareNotificationPrefsStore;
    await store.upsertPrefs("u1", { mutedAll: true }, T0);
    const second = await store.upsertPrefs(
      "u1",
      { mutedAll: false, mentionEnabled: false },
      T1,
    );

    expect(second).toEqual<ShareNotificationPrefs>({
      ...DEFAULT_SHARE_NOTIFICATION_PREFS,
      mutedAll: false,
      mentionEnabled: false,
    });
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]?.updatedAt).toBe(T1);
  });
});

describe.each([
  [
    "memory",
    () => createMemoryShareNotificationPrefsStore() as ShareNotificationPrefsStore,
  ],
  [
    "sqlite",
    () =>
      createCloudflareShareNotificationPrefsStore(
        createSqliteShareD1(["share_notification_prefs"]).d1,
      ),
  ],
] as const)("getPrefsForUsers 契約 (%s)", (_label, createStore) => {
  it("渡した利用者の設定だけを返し、行の無い人は含めない", async () => {
    const store = createStore();
    await store.upsertPrefs("u1", { mutedAll: true }, T0);
    await store.upsertPrefs("u2", { emailEnabled: false }, T0);
    await store.upsertPrefs("other", { mutedAll: true }, T0);

    await expect(
      store.getPrefsForUsers(["u1", "missing", "u2"]),
    ).resolves.toEqual(
      new Map([
        ["u1", { ...DEFAULT_SHARE_NOTIFICATION_PREFS, mutedAll: true }],
        ["u2", { ...DEFAULT_SHARE_NOTIFICATION_PREFS, emailEnabled: false }],
      ]),
    );
  });

  it("空の配列なら空の Map を返す", async () => {
    await expect(createStore().getPrefsForUsers([])).resolves.toEqual(new Map());
  });
});

describe("createMemoryShareNotificationPrefsStore", () => {
  it("failOnce は指定メソッドの次の 1 回だけ failed を投げる", async () => {
    const store = createMemoryShareNotificationPrefsStore({
      failOnce: ["upsertPrefs"],
    });
    await expect(
      store.upsertPrefs("u1", { mutedAll: true }, T0),
    ).rejects.toMatchObject({ kind: "failed" });
    await expect(
      store.upsertPrefs("u1", { mutedAll: true }, T0),
    ).resolves.toMatchObject({ mutedAll: true });
  });

  it("rows をテストから直接確認できる", async () => {
    const store = createMemoryShareNotificationPrefsStore();
    await store.upsertPrefs("u1", { emailEnabled: false }, T0);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toEqual({
      userId: "u1",
      prefs: {
        ...DEFAULT_SHARE_NOTIFICATION_PREFS,
        emailEnabled: false,
      },
      updatedAt: T0,
    });
  });

  it("missingTables なら getPrefs / getPrefsForUsers / upsertPrefs は D1QueryError(no-such-table) を投げる", async () => {
    const store = createMemoryShareNotificationPrefsStore({
      missingTables: true,
    });
    await expect(store.getPrefs("u1")).rejects.toMatchObject({
      kind: "no-such-table",
    });
    await expect(store.getPrefsForUsers(["u1"])).rejects.toMatchObject({
      kind: "no-such-table",
    });
    await expect(
      store.upsertPrefs("u1", { mutedAll: true }, T0),
    ).rejects.toMatchObject({ kind: "no-such-table" });
  });
});

describe("createCloudflareShareNotificationPrefsStore", () => {
  it("getPrefs は行があれば boolean に変換し、無ければ null", async () => {
    const found = createMockD1([
      {
        results: [
          {
            muted_all: 1,
            email_enabled: 0,
            reply_enabled: 1,
            resolve_enabled: 1,
            reopen_enabled: 0,
            mention_enabled: 1,
          },
        ],
        meta: {},
      },
    ]);
    const foundStore = createCloudflareShareNotificationPrefsStore(found.d1);
    await expect(foundStore.getPrefs("u1")).resolves.toEqual({
      mutedAll: true,
      emailEnabled: false,
      replyEnabled: true,
      resolveEnabled: true,
      reopenEnabled: false,
      mentionEnabled: true,
    });
    expect(normalizeSql(found.calls[0].sql)).toBe(
      "SELECT muted_all, email_enabled, reply_enabled, resolve_enabled, reopen_enabled, mention_enabled FROM share_notification_prefs WHERE user_id = ?",
    );
    expect(found.calls[0].params).toEqual(["u1"]);

    const missing = createMockD1([{ results: [], meta: {} }]);
    const missingStore = createCloudflareShareNotificationPrefsStore(missing.d1);
    await expect(missingStore.getPrefs("u1")).resolves.toBeNull();
  });

  it("getPrefsForUsers は 101 人分を D1 の 1 回の呼び出しで返し、値の壊れた人だけを除く", async () => {
    const { d1, db, calls } = createSqliteShareD1(["share_notification_prefs"]);
    const store = createCloudflareShareNotificationPrefsStore(d1);
    const userIds = Array.from({ length: 101 }, (_, i) => `u${i}`);
    const insert = db.prepare(
      "INSERT INTO share_notification_prefs (user_id, muted_all, updated_at) VALUES (?, ?, ?)",
    );
    for (const userId of userIds) {
      insert.run(userId, userId === "u50" ? 2 : 1, T0);
    }

    const prefs = await store.getPrefsForUsers(userIds);

    expect(calls).toHaveLength(1);
    expect([...prefs.keys()].sort()).toEqual(
      userIds.filter((id) => id !== "u50").sort(),
    );
    expect([...prefs.values()].every((p) => p.mutedAll)).toBe(true);
    // 設定の API が使う単件の取得は、壊れた値を今までどおり例外にする
    await expect(store.getPrefs("u50")).rejects.toMatchObject({ kind: "failed" });
  });

  it("getPrefsForUsers は空の配列では D1 を呼ばない", async () => {
    const { d1, calls } = createMockD1();
    await createCloudflareShareNotificationPrefsStore(d1).getPrefsForUsers([]);
    expect(calls).toHaveLength(0);
  });

  it("upsertPrefs は送られた列だけ更新する ON CONFLICT SQL を発行し、SELECT で返す", async () => {
    const { d1, calls } = createMockD1([
      { results: [], meta: { changes: 1 } },
      {
        results: [
          {
            muted_all: 1,
            email_enabled: 1,
            reply_enabled: 1,
            resolve_enabled: 1,
            reopen_enabled: 1,
            mention_enabled: 1,
          },
        ],
        meta: {},
      },
    ]);
    const store = createCloudflareShareNotificationPrefsStore(d1);

    const result = await store.upsertPrefs("u1", { mutedAll: true }, T0);

    expect(normalizeSql(calls[0].sql)).toBe(
      "INSERT INTO share_notification_prefs (user_id, muted_all, email_enabled, reply_enabled, resolve_enabled, reopen_enabled, mention_enabled, updated_at) VALUES (?, COALESCE(?, 0), COALESCE(?, 1), COALESCE(?, 1), COALESCE(?, 1), COALESCE(?, 1), COALESCE(?, 1), ?) ON CONFLICT(user_id) DO UPDATE SET muted_all = COALESCE(?, share_notification_prefs.muted_all), email_enabled = COALESCE(?, share_notification_prefs.email_enabled), reply_enabled = COALESCE(?, share_notification_prefs.reply_enabled), resolve_enabled = COALESCE(?, share_notification_prefs.resolve_enabled), reopen_enabled = COALESCE(?, share_notification_prefs.reopen_enabled), mention_enabled = COALESCE(?, share_notification_prefs.mention_enabled), updated_at = excluded.updated_at",
    );
    expect(calls[0].params).toEqual([
      "u1",
      1,
      null,
      null,
      null,
      null,
      null,
      T0,
      1,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(normalizeSql(calls[1].sql)).toContain(
      "SELECT muted_all, email_enabled",
    );
    expect(result).toEqual({
      mutedAll: true,
      emailEnabled: true,
      replyEnabled: true,
      resolveEnabled: true,
      reopenEnabled: true,
      mentionEnabled: true,
    });
  });

  it("D1 の例外はそのまま伝える", async () => {
    const d1: D1Client = {
      exec: jest.fn().mockRejectedValue(new D1QueryError("no-such-table")),
    };
    const store = createCloudflareShareNotificationPrefsStore(d1);
    await expect(store.getPrefs("u1")).rejects.toMatchObject({
      kind: "no-such-table",
    });
    await expect(store.getPrefsForUsers(["u1"])).rejects.toMatchObject({
      kind: "no-such-table",
    });
    await expect(
      store.upsertPrefs("u1", { mutedAll: true }, T0),
    ).rejects.toMatchObject({ kind: "no-such-table" });
  });
});
