/** @jest-environment node */

import { tokenHash } from "@/domain/share/tokenHash";
import { createShareCommentService } from "@/server/share/shareCommentService";
import {
  createCloudflareShareCommentStore,
  type ShareCommentStore,
} from "@/server/share/shareCommentStore";
import { createShareNotificationService } from "@/server/share/shareNotificationService";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";
import { createCloudflareShareStore, type ShareStore } from "@/server/share/shareStore";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";
import type { D1Client, D1ExecResult } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

const SECRET = "token-secret";
const TOKEN = "plain-token";
const MAP_ID = "map-id";
const MISSING_REVISION_ID = "revision-missing";
/**
 * 直列の list は、片方の d1.exec が settle するまでもう片方を始めない。
 * この待ちの間にもう片方が始まらなければ並列ではない。
 */
const SIBLING_START_WAIT_MS = 50;

const link: ShareLinkRecord = {
  id: "link-id",
  sharedMapId: MAP_ID,
  tokenHash: tokenHash(TOKEN, SECRET),
  permission: "comment",
  createdAt: "2026-12-03T01:00:00.000Z",
  revokedAt: null,
  expiresAt: null,
};

const map: SharedMapRecord = {
  id: MAP_ID,
  ownerUserId: "owner",
  localMapId: "local",
  title: "地図",
  currentRevisionId: MISSING_REVISION_ID,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-12-03T02:00:00.000Z",
};

const threadRow = {
  id: "t1",
  shared_map_id: MAP_ID,
  node_id: 1,
  node_label_snapshot: "根",
  status: "open",
  created_by_user_id: "sub-alice",
  created_at: "2026-12-11T00:00:00.000Z",
  updated_at: "2026-12-11T00:00:00.000Z",
  resolved_by_user_id: null,
  resolved_by_name: null,
  resolved_at: null,
};

const commentRow = {
  id: "c1",
  thread_id: "t1",
  shared_map_id: MAP_ID,
  author_user_id: "sub-alice",
  author_name: "Alice",
  body: "本文",
  created_at: "2026-12-11T00:00:01.000Z",
};

const expectedList = {
  ok: true as const,
  value: {
    viewer: { signedIn: false, canPost: false, isOwner: false },
    threads: [
      {
        id: "t1",
        nodeId: 1,
        nodeLabelSnapshot: "根",
        status: "open" as const,
        resolvedByName: null,
        resolvedAt: null,
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:00:00.000Z",
        canResolve: false,
        comments: [
          {
            id: "c1",
            authorName: "Alice",
            body: "本文",
            createdAt: "2026-12-11T00:00:01.000Z",
            canDelete: false,
          },
        ],
      },
    ],
  },
};

type QueryKind = "resolve" | "threads" | "comments" | "revision" | "other";

function queryKind(sql: string): QueryKind {
  const normalized = sql.replace(/\s+/g, " ");
  if (normalized.includes("share_revisions")) return "revision";
  if (normalized.includes("FROM share_comment_threads")) return "threads";
  if (normalized.includes("FROM share_comments")) return "comments";
  if (normalized.includes("share_links") && normalized.includes("shared_maps")) {
    return "resolve";
  }
  return "other";
}

function joinedRow() {
  return {
    link_id: link.id,
    link_shared_map_id: link.sharedMapId,
    link_token_hash: link.tokenHash,
    map_permission: link.permission,
    link_created_at: link.createdAt,
    link_revoked_at: link.revokedAt,
    link_expires_at: null,
    map_id: map.id,
    map_owner_user_id: map.ownerUserId,
    map_local_map_id: map.localMapId,
    map_title: map.title,
    map_current_revision_id: map.currentRevisionId,
    map_created_at: map.createdAt,
    map_updated_at: map.updatedAt,
  };
}

function d1Result(results: unknown[]): D1ExecResult {
  return { results, meta: {} };
}

function rowsFor(kind: QueryKind): D1ExecResult {
  if (kind === "resolve") return d1Result([joinedRow()]);
  if (kind === "threads") return d1Result([threadRow]);
  if (kind === "comments") return d1Result([commentRow]);
  if (kind === "revision") return d1Result([]);
  throw new Error(`unexpected sql kind: ${kind}`);
}

function setupD1(execImpl?: D1Client["exec"]) {
  const exec = jest
    .fn<ReturnType<D1Client["exec"]>, Parameters<D1Client["exec"]>>()
    .mockImplementation(
      execImpl ??
        (async (sql) => {
          return rowsFor(queryKind(sql));
        }),
    );
  const r2: R2Client = {
    putObject: jest.fn(),
    getObject: jest.fn(),
    deleteObject: jest.fn(),
  };
  const store = createCloudflareShareStore({ exec }, r2);
  const commentStore = createCloudflareShareCommentStore({ exec });
  return { exec, r2, store, commentStore };
}

function createService(store: ShareStore, commentStore: ShareCommentStore) {
  return createShareCommentService({
    store,
    commentStore,
    notificationService: createShareNotificationService({
      commentStore,
      notificationStore: createMemoryShareNotificationStore(),
    }),
    tokenSecret: SECRET,
    getSession: async () => null,
    getCommenter: async () => null,
  });
}

async function listByToken(store: ShareStore, commentStore: ShareCommentStore) {
  const service = createService(store, commentStore);
  const access = await service.resolveAccess(
    { kind: "token", token: TOKEN },
    { requireActor: false },
  );
  if (!access.ok) return { access, listed: null };
  const listed = await service.list(access.value);
  return { access, listed };
}

function defer() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** もう片方の list が始まっていれば true。直列のままなら待ち切って false */
function siblingStarted(other: Promise<void>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), SIBLING_START_WAIT_MS);
  });
  return Promise.race([other.then(() => true), timedOut]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

describe("コメント一覧（token・共有 d1）", () => {
  it("revision 行が無くても token 解決のあと一覧が成功し、d1.exec は 3 回", async () => {
    const { exec, r2, store, commentStore } = setupD1();

    const service = createService(store, commentStore);
    const access = await service.resolveAccess(
      { kind: "token", token: TOKEN },
      { requireActor: false },
    );

    expect(access).toEqual({
      ok: true,
      value: expect.objectContaining({
        via: "token",
        map: expect.objectContaining({
          id: MAP_ID,
          currentRevisionId: MISSING_REVISION_ID,
        }),
      }),
    });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0]?.[1]).toEqual([link.tokenHash]);

    if (!access.ok) return;
    await expect(service.list(access.value)).resolves.toEqual(expectedList);

    expect(exec).toHaveBeenCalledTimes(3);
    expect(exec.mock.calls.map((call) => queryKind(String(call[0])))).toEqual([
      "resolve",
      "threads",
      "comments",
    ]);
    for (const call of exec.mock.calls) {
      expect(String(call[0])).not.toContain("share_revisions");
      const kind = queryKind(String(call[0]));
      if (kind === "threads" || kind === "comments") {
        expect(call[1]).toEqual([MAP_ID]);
      }
    }
    expect(r2.getObject).not.toHaveBeenCalled();
  });

  it("listThreads と listComments は片方の settle 前にもう片方が d1.exec を始める", async () => {
    const entered = { threads: defer(), comments: defer() };
    const siblingStartedBeforeSettle = { threads: false, comments: false };
    const { exec, store, commentStore } = setupD1(async (sql) => {
      const kind = queryKind(sql);
      if (kind !== "threads" && kind !== "comments") return rowsFor(kind);
      entered[kind].resolve();
      const other = kind === "threads" ? entered.comments : entered.threads;
      siblingStartedBeforeSettle[kind] = await siblingStarted(other.promise);
      return rowsFor(kind);
    });

    const { access, listed } = await listByToken(store, commentStore);

    expect(access.ok).toBe(true);
    expect(listed).toEqual(expectedList);
    expect(exec).toHaveBeenCalledTimes(3);
    expect(siblingStartedBeforeSettle).toEqual({ threads: true, comments: true });
  });

  it.each(["threads", "comments"] as const)(
    "%s の d1.exec が失敗すると一覧全体が storage-error",
    async (failing) => {
      const { exec, store, commentStore } = setupD1(async (sql) => {
        const kind = queryKind(sql);
        if (kind === failing) throw new Error(`d1 list failed: ${failing}`);
        return rowsFor(kind);
      });

      const { access, listed } = await listByToken(store, commentStore);

      expect(access.ok).toBe(true);
      expect(listed).toEqual({ ok: false, reason: "storage-error" });
      expect(JSON.stringify(listed)).not.toContain("d1 list failed");
      expect(
        exec.mock.calls.some((call) => queryKind(String(call[0])) === failing),
      ).toBe(true);
    },
  );
});

describe("コメント一覧（memory・revision 行欠落）", () => {
  it("revision 行が無いマップでも token 解決を通して一覧が成功する", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    await store.insertLink(link);
    expect(await store.getRevision(MISSING_REVISION_ID)).toBeNull();

    const commentStore = createMemoryShareCommentStore();
    commentStore.threads.push({
      id: "t1",
      sharedMapId: MAP_ID,
      nodeId: 1,
      nodeLabelSnapshot: "根",
      status: "open",
      createdByUserId: "sub-alice",
      createdAt: "2026-12-11T00:00:00.000Z",
      updatedAt: "2026-12-11T00:00:00.000Z",
      resolvedByUserId: null,
      resolvedByName: null,
      resolvedAt: null,
    });
    commentStore.comments.push({
      id: "c1",
      threadId: "t1",
      sharedMapId: MAP_ID,
      authorUserId: "sub-alice",
      authorName: "Alice",
      body: "本文",
      createdAt: "2026-12-11T00:00:01.000Z",
    });

    const { access, listed } = await listByToken(store, commentStore);

    expect(access.ok).toBe(true);
    if (access.ok) {
      expect(access.value.map.currentRevisionId).toBe(MISSING_REVISION_ID);
      expect(access.value.via).toBe("token");
    }
    expect(listed).toEqual(expectedList);
  });
});
