/** @jest-environment node */

import {
  createCloudflareShareCommentStore,
  type ShareCommentRecord,
  type ShareCommentStore,
} from "@/server/share/shareCommentStore";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import {
  createSqliteShareD1,
  type SqliteShareD1,
} from "@/server/share/testing/sqliteShareD1";

function comment(
  id: string,
  second: number,
  threadId: string,
  authorUserId: string,
  authorName: string,
  sharedMapId = "m1",
): ShareCommentRecord {
  return {
    id,
    threadId,
    sharedMapId,
    authorUserId,
    authorName,
    body: "本文",
    createdAt: `2026-12-30T00:00:0${second}.000Z`,
  };
}

// 挿入順、表示名順、マップ内とスレッド内での初回発言順をそれぞれ変える。
const comments = [
  comment("f", 1, "t1", "u-b", "Zed"),
  comment("b", 3, "t2", "u-z", "New"),
  comment("a", 3, "t2", "u-z", "Interim"),
  comment("g", 2, "t1", "u-z", "Old"),
  comment("e", 1, "t1", "u-z", "Old"),
  comment("d", 0, "t2", "u-b", "Early"),
  comment("c", 2, "t1", "u-a", "Amy"),
  comment("h", 1, "t2", "u-m", "Amy"),
  comment("i", 4, "t1", "u-z", "WrongMap", "m2"),
  comment("j", 0, "t1", "u-x", "Foreign", "m2"),
];

describe.each(["memory", "sqlite"])("listReplyParticipants (%s)", (backend) => {
  let store: ShareCommentStore;
  let sqlite: SqliteShareD1 | undefined;

  beforeEach(() => {
    if (backend === "memory") {
      const memory = createMemoryShareCommentStore();
      memory.comments.push(...comments);
      store = memory;
      return;
    }
    sqlite = createSqliteShareD1(["share_comments"]);
    const insert = sqlite.db.prepare(
      `INSERT INTO share_comments
       (id, thread_id, shared_map_id, author_user_id, author_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const c of comments) {
      insert.run(
        c.id,
        c.threadId,
        c.sharedMapId,
        c.authorUserId,
        c.authorName,
        c.body,
        c.createdAt,
      );
    }
    store = createCloudflareShareCommentStore(sqlite.d1);
  });

  afterEach(() => sqlite?.db.close());

  it.each([
    { threadId: "t1", expectedIds: ["u-z", "u-b", "u-a"] },
    { threadId: "empty", expectedIds: [] },
  ])(
    "マップの最新名と $threadId の初回発言順を 1 文で取得する",
    async ({ threadId, expectedIds }) => {
      const result = await store.listReplyParticipants("m1", threadId);
      if (sqlite) {
        expect(sqlite.calls).toHaveLength(1);
        expect(sqlite.calls[0].sql).not.toMatch(/\bbody\b|;\s*\S/i);
      }

      const participants = await store.listParticipants("m1");
      expect(participants).toEqual([
        { userId: "u-a", displayName: "Amy" },
        { userId: "u-m", displayName: "Amy" },
        { userId: "u-z", displayName: "New" },
        { userId: "u-b", displayName: "Zed" },
      ]);
      expect(result.participants).toHaveLength(participants.length);
      expect(result.participants).toEqual(expect.arrayContaining(participants));

      const thread = await store.listCommentsByThread("m1", threadId);
      const authorIds = [...new Set(thread.map((c) => c.authorUserId))];
      expect(authorIds).toEqual(expectedIds);
      expect(result.threadAuthorIds).toEqual(authorIds);
    },
  );
});
