/** @jest-environment node */

import {
  D1QueryError,
  type D1Client,
  type D1ExecResult,
} from "@/services/share/d1Client";
import {
  createCloudflareShareUserEmailStore,
  type ShareUserEmailStore,
} from "@/server/share/shareUserEmailStore";
import {
  createMemoryShareUserEmailStore,
  type MemoryShareUserEmailStore,
} from "@/server/share/testing/memoryShareUserEmailStore";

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
] as const)("ShareUserEmailStore 契約 (%s)", (_label, createStore) => {
  it("upsert 後 getEmail は保存した email を返す", async () => {
    const store = createStore();
    await store.upsert({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });

    await expect(store.getEmail("u1")).resolves.toBe("u1@example.com");
  });

  it("未登録の userId は getEmail が null を返す", async () => {
    const store = createStore();
    await expect(store.getEmail("missing")).resolves.toBeNull();
  });

  it("同じ userId の upsert は email と updatedAt を上書きする", async () => {
    const store = createStore() as MemoryShareUserEmailStore;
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

    await expect(store.getEmail("u1")).resolves.toBe("new@example.com");
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]?.updatedAt).toBe("2026-12-01T01:00:00.000Z");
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

    await expect(store.getEmail("u1")).resolves.toBe("u1@example.com");
    await expect(store.getEmail("u2")).resolves.toBe("u2@example.com");
  });
});

describe("createMemoryShareUserEmailStore", () => {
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

  it("missingTables なら upsert / getEmail は D1QueryError(no-such-table) を投げる", async () => {
    const store = createMemoryShareUserEmailStore({ missingTables: true });
    await expect(
      store.upsert({
        userId: "u1",
        email: "u1@example.com",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ kind: "no-such-table" });
    await expect(store.getEmail("u1")).rejects.toMatchObject({
      kind: "no-such-table",
    });
  });
});

describe("createCloudflareShareUserEmailStore", () => {
  it("upsert は ON CONFLICT で email / updated_at を更新する SQL を発行する", async () => {
    const { d1, calls } = createMockD1([{ results: [], meta: { changes: 1 } }]);
    const store = createCloudflareShareUserEmailStore(d1);

    await store.upsert({
      userId: "u1",
      email: "u1@example.com",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });

    expect(normalizeSql(calls[0].sql)).toBe(
      "INSERT INTO share_user_emails (user_id, email, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, updated_at = excluded.updated_at",
    );
    expect(calls[0].params).toEqual([
      "u1",
      "u1@example.com",
      "2026-12-01T00:00:00.000Z",
    ]);
  });

  it("getEmail は行があれば email を返し、無ければ null", async () => {
    const found = createMockD1([
      { results: [{ email: "u1@example.com" }], meta: {} },
    ]);
    const foundStore = createCloudflareShareUserEmailStore(found.d1);
    await expect(foundStore.getEmail("u1")).resolves.toBe("u1@example.com");
    expect(normalizeSql(found.calls[0].sql)).toBe(
      "SELECT email FROM share_user_emails WHERE user_id = ?",
    );
    expect(found.calls[0].params).toEqual(["u1"]);

    const missing = createMockD1([{ results: [], meta: {} }]);
    const missingStore = createCloudflareShareUserEmailStore(missing.d1);
    await expect(missingStore.getEmail("u1")).resolves.toBeNull();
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
  });
});
