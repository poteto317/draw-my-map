/** @jest-environment node */

import {
  D1QueryError,
  type D1Client,
  type D1ExecResult,
} from "@/server/common/d1Client";
import {
  createCloudflareShareUserEmailStore,
  type ShareUserEmailStore,
} from "@/server/share/shareUserEmailStore";
import {
  createMemoryShareUserEmailStore,
  type MemoryShareUserEmailStore,
} from "@/server/share/testing/memoryShareUserEmailStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

/*
 * D1 モックの応答形の根拠（L-059）:
 * 既存 shareNotificationStore.test.ts と同様。exec は `{ results, meta }` を返す。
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

describe.each([
  [
    "memory",
    () => createMemoryShareUserEmailStore() as ShareUserEmailStore,
  ],
  [
    "sqlite",
    () =>
      createCloudflareShareUserEmailStore(
        createSqliteShareD1(["share_user_emails"]).d1,
      ),
  ],
] as const)("ShareUserEmailStore 契約 (%s)", (_label, createStore) => {
  it("upsert 後 getEmails は保存した email を返す", async () => {
    const store = createStore();
    await store.upsert({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });

    await expect(store.getEmails(["u1"])).resolves.toEqual(
      new Map([["u1", "u1@example.com"]]),
    );
  });

  it("未登録の userId は getEmails の結果に含めない", async () => {
    const store = createStore();
    await expect(store.getEmails(["missing"])).resolves.toEqual(new Map());
  });

  it("空の配列なら getEmails は空の Map を返す", async () => {
    await expect(createStore().getEmails([])).resolves.toEqual(new Map());
  });

  it("同じ userId の upsert は email を上書きする", async () => {
    const store = createStore();
    await store.upsert({
      userId: "u1",
      email: "old@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    await store.upsert({
      userId: "u1",
      email: "new@example.com",
      updatedAt: "2026-12-01T01:00:00.000Z",
    });

    await expect(store.getEmails(["u1"])).resolves.toEqual(
      new Map([["u1", "new@example.com"]]),
    );
  });

  it("別 userId の行は互いに独立する", async () => {
    const store = createStore();
    await store.upsert({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    await store.upsert({
      userId: "u2",
      email: "u2@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });

    await expect(store.getEmails(["u1", "u2"])).resolves.toEqual(
      new Map([
        ["u1", "u1@example.com"],
        ["u2", "u2@example.com"],
      ]),
    );
    await expect(store.getEmails(["u2"])).resolves.toEqual(
      new Map([["u2", "u2@example.com"]]),
    );
  });
});

describe("createMemoryShareUserEmailStore", () => {
  it("同じ利用者の email が完全一致するときだけ updatedAt を維持する", async () => {
    const store = createMemoryShareUserEmailStore();
    const initial = {
      userId: "u1",
      email: "user@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    await store.upsert(initial);
    await store.upsert({ ...initial, updatedAt: "2026-12-01T01:00:00.000Z" });
    expect(store.rows).toEqual([initial]);

    const changed = {
      userId: "u1",
      email: "User@example.com",
      updatedAt: "2026-12-01T02:00:00.000Z",
    };
    await store.upsert(changed);
    expect(store.rows).toEqual([changed]);
  });

  it("failOnce は指定メソッドの次の 1 回だけ failed を投げる", async () => {
    const store = createMemoryShareUserEmailStore({ failOnce: ["upsert"] });
    await expect(
      store.upsert({
        userId: "u1",
        email: "u1@example.com",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ kind: "failed" });
    await expect(
      store.upsert({
        userId: "u1",
        email: "u1@example.com",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).resolves.toBeUndefined();
  });

  it("rows をテストから直接確認できる", async () => {
    const store: MemoryShareUserEmailStore = createMemoryShareUserEmailStore();
    await store.upsert({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toEqual({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
  });

  it("missingTables なら upsert / getEmails は D1QueryError(no-such-table) を投げる", async () => {
    const store = createMemoryShareUserEmailStore({ missingTables: true });
    await expect(
      store.upsert({
        userId: "u1",
        email: "u1@example.com",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ kind: "no-such-table" });
    await expect(store.getEmails(["u1"])).rejects.toMatchObject({
      kind: "no-such-table",
    });
  });
});

describe("createCloudflareShareUserEmailStore", () => {
  it("upsert は email が異なるときだけ更新する SQL を 1 文発行する", async () => {
    const { d1, calls } = createMockD1([{ results: [], meta: { changes: 1 } }]);
    const store = createCloudflareShareUserEmailStore(d1);

    await store.upsert({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });

    expect(calls).toHaveLength(1);
    expect(normalizeSql(calls[0].sql)).toBe(
      "INSERT INTO share_user_emails (user_id, email, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at WHERE share_user_emails.email <> excluded.email",
    );
    expect(calls[0].params).toEqual([
      "u1",
      "u1@example.com",
      "2026-12-01T00:00:00.000Z",
    ]);
  });

  it("SQLite で初回と email 変更時だけ行を書き込み、同値なら更新日時を維持する", async () => {
    const { d1, db } = createSqliteShareD1(["share_user_emails"]);
    const store = createCloudflareShareUserEmailStore(d1);
    try {
      const saved = db.prepare(
        "SELECT changes() AS changes, email, updated_at FROM share_user_emails WHERE user_id = ?",
      );
      const initial = {
        userId: "u1",
        email: "user@example.com",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };
      await store.upsert(initial);
      expect(saved.get("u1")).toEqual({
        changes: 1,
        email: initial.email,
        updated_at: initial.updatedAt,
      });

      await store.upsert({ ...initial, updatedAt: "2026-12-01T01:00:00.000Z" });
      expect(saved.get("u1")).toEqual({
        changes: 0,
        email: initial.email,
        updated_at: initial.updatedAt,
      });

      const changed = {
        userId: "u1",
        email: "User@example.com",
        updatedAt: "2026-12-01T02:00:00.000Z",
      };
      await store.upsert(changed);
      expect(saved.get("u1")).toEqual({
        changes: 1,
        email: changed.email,
        updated_at: changed.updatedAt,
      });
      await expect(store.getEmails(["u1"])).resolves.toEqual(
        new Map([["u1", "User@example.com"]]),
      );
    } finally {
      db.close();
    }
  });

  it("getEmails は 101 人分を D1 の 1 回の呼び出しで返し、文字列でない宛先だけを除く", async () => {
    const { d1, db, calls } = createSqliteShareD1(["share_user_emails"]);
    const store = createCloudflareShareUserEmailStore(d1);
    const userIds = Array.from({ length: 101 }, (_, i) => `u${i}`);
    const insert = db.prepare(
      "INSERT INTO share_user_emails (user_id, email, updated_at) VALUES (?, ?, ?)",
    );
    for (const userId of userIds) {
      insert.run(
        userId,
        // TEXT 列でも BLOB はそのまま入る
        userId === "u50" ? new Uint8Array([1]) : `${userId}@example.com`,
        "2026-12-01T00:00:00.000Z",
      );
    }

    const emails = await store.getEmails(userIds);

    expect(calls).toHaveLength(1);
    expect(emails).toEqual(
      new Map(
        userIds
          .filter((id) => id !== "u50")
          .map((id) => [id, `${id}@example.com`]),
      ),
    );
  });

  it("getEmails は空の配列では D1 を呼ばない", async () => {
    const { d1, calls } = createMockD1();
    await createCloudflareShareUserEmailStore(d1).getEmails([]);
    expect(calls).toHaveLength(0);
  });

  it("D1 の例外はそのまま伝える", async () => {
    const d1: D1Client = {
      exec: jest.fn().mockRejectedValue(new D1QueryError("no-such-table")),
    };
    const store = createCloudflareShareUserEmailStore(d1);
    await expect(
      store.upsert({
        userId: "u1",
        email: "u1@example.com",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ kind: "no-such-table" });
    await expect(store.getEmails(["u1"])).rejects.toMatchObject({
      kind: "no-such-table",
    });
  });
});
