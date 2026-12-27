/** @jest-environment node */

import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import { SHARE_COMMENT_MAX_BODY_BYTES } from "@/domain/share/shareCommentLimits";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import type { ShareApiDeps } from "@/server/share/shareApiDeps";
import {
  handleListCommentParticipants,
  handleListShareNotifications,
  handleMarkShareNotificationsRead,
} from "@/server/share/handleShareNotificationsApi";
import { createFixedWindowRateLimiter, type FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import {
  SHARE_COMMENT_WRITE_RATE_LIMIT,
  SHARE_OWNER_RATE_LIMIT,
  SHARE_VIEW_RATE_LIMIT,
} from "@/server/share/shareRatePolicy";
import { createShareService } from "@/server/share/shareService";
import type { ShareCommentService } from "@/server/share/shareCommentService";
import { createCloudflareShareCommentStore } from "@/server/share/shareCommentStore";
import {
  createCloudflareShareNotificationStore,
  type ShareNotificationStore,
} from "@/server/share/shareNotificationStore";
import {
  createCloudflareShareStore,
  type ShareStore,
} from "@/server/share/shareStore";
import {
  createMemoryShareCommentStore,
  type MemoryShareCommentStore,
} from "@/server/share/testing/memoryShareCommentStore";
import {
  createMemoryShareNotificationStore,
  type MemoryShareNotificationStore,
} from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";
import { createTestNode } from "@/testing/createTestNode";

const SECRET = "test-token-secret";
const OWNER_ID = "sub-owner-0001";
const ALICE_ID = "sub-alice-0002";
const BOB_ID = "sub-bob-0003";
const OWNER_EMAIL = "owner@example.com";
const OWNER_SESSION: ShareSession = {
  userId: OWNER_ID,
  email: OWNER_EMAIL,
  displayName: null,
};
const ALICE_SESSION: ShareSession = {
  userId: ALICE_ID,
  email: "alice@example.com",
  displayName: null,
};
const BOB_SESSION: ShareSession = {
  userId: BOB_ID,
  email: "bob@example.com",
  displayName: null,
};
const OWNER_COMMENTER: ShareCommenter = {
  userId: OWNER_ID,
  displayName: "所有者",
};
const ALICE: ShareCommenter = { userId: ALICE_ID, displayName: "Alice" };
const BOB: ShareCommenter = { userId: BOB_ID, displayName: "Bob" };

function documentJson(): string {
  return serializeMapDocument(
    createMapDocument(
      [
        createTestNode({ id: 1, parentId: null, label: "根" }),
        createTestNode({ id: 2, parentId: 1, label: "子" }),
      ],
      "manual",
    ),
  );
}

type SharedFixture = {
  sharedMapId: string;
  viewToken: string;
  commentLinkId: string;
  commentToken: string;
};

type Actor = { session: ShareSession; commenter: ShareCommenter | null };

type Fixture = {
  store: ShareStore;
  commentStore: MemoryShareCommentStore;
  notificationStore: MemoryShareNotificationStore;
  shareService: ReturnType<typeof createShareService>;
  mapA: SharedFixture;
  mapB: SharedFixture;
  deps(actor: Actor, overrides?: Partial<ShareApiDeps>): ShareApiDeps;
};

async function shareMap(
  shareService: ReturnType<typeof createShareService>,
  localMapId: string,
): Promise<SharedFixture> {
  const created = await shareService.createShare(OWNER_SESSION, {
    localMapId,
    title: localMapId,
    documentJson: documentJson(),
  });
  if (!created.ok) throw new Error(`createShare failed: ${created.reason}`);
  const comment = await shareService.createLink(
    OWNER_SESSION,
    created.value.sharedMapId,
    { permission: "comment" },
  );
  if (!comment.ok) throw new Error(`createLink failed: ${comment.reason}`);
  return {
    sharedMapId: created.value.sharedMapId,
    viewToken: created.value.link.token,
    commentLinkId: comment.value.linkId,
    commentToken: comment.value.token,
  };
}

async function setup(): Promise<Fixture> {
  const store = createMemoryShareStore();
  const commentStore = createMemoryShareCommentStore();
  const notificationStore = createMemoryShareNotificationStore();
  let shareSeq = 0;
  const shareService = createShareService({
    store,
    commentStore,
    notificationStore,
    tokenSecret: SECRET,
    publicOrigin: "http://localhost:3000",
    nowIso: () => "2026-11-26T00:00:00.000Z",
    createId: () => `share-id-${++shareSeq}`,
    createToken: () => `plain-secret-token-${++shareSeq}`,
  });
  const mapA = await shareMap(shareService, "local-a");
  const mapB = await shareMap(shareService, "local-b");
  let idSeq = 0;
  let clockSeq = 0;
  const clients = unusedClients();
  return {
    store,
    commentStore,
    notificationStore,
    shareService,
    mapA,
    mapB,
    deps: (actor, overrides = {}) => ({
      getSession: async () => actor.session,
      getCommenter: async () => actor.commenter,
      d1: clients.d1,
      r2: clients.r2,
      tokenSecret: SECRET,
      publicOrigin: "http://localhost:3000",
      trustedClientIp: { kind: "none" },
      store,
      commentStore,
      notificationStore,
      ownerRateLimiter: createFixedWindowRateLimiter(SHARE_OWNER_RATE_LIMIT),
      viewRateLimiter: createFixedWindowRateLimiter(SHARE_VIEW_RATE_LIMIT),
      commentWriteRateLimiter: createFixedWindowRateLimiter(
        SHARE_COMMENT_WRITE_RATE_LIMIT,
      ),
      createId: () => `c-${++idSeq}`,
      nowIso: () =>
        `2026-11-27T00:00:${String(++clockSeq).padStart(2, "0")}.000Z`,
      ...overrides,
    }),
  };
}

const ANON: Actor = { session: null, commenter: null };
const AS_OWNER: Actor = { session: OWNER_SESSION, commenter: OWNER_COMMENTER };
const AS_ALICE: Actor = { session: ALICE_SESSION, commenter: ALICE };
const AS_BOB: Actor = { session: BOB_SESSION, commenter: BOB };

function tokenScope(token: string): ShareCommentsScope {
  return { kind: "token", token };
}

function ownerScope(f: SharedFixture): ShareCommentsScope {
  return { kind: "owner", sharedMapId: f.sharedMapId };
}

const URL_BASE = "http://localhost/api/share/notifications-test";

function jsonRequest(
  method: string,
  body?: unknown,
  contentType = "application/json",
): Request {
  return new Request(URL_BASE, {
    method,
    headers: body === undefined ? undefined : { "content-type": contentType },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function rawRequest(
  method: string,
  body: string,
  contentType: string,
): Request {
  return new Request(URL_BASE, {
    method,
    headers: { "content-type": contentType },
    body,
  });
}

function recordingLimiter(
  deny: (key: string) => boolean = () => false,
): FixedWindowRateLimiter & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    take(key) {
      keys.push(key);
      return !deny(key);
    },
    size: () => 0,
  };
}

async function seedComment(
  f: Fixture,
  map: SharedFixture,
  actor: Actor,
  body: string,
): Promise<void> {
  const now = "2026-11-27T01:00:00.000Z";
  const threadId = `thread-${f.commentStore.threads.length + 1}`;
  const commentId = `comment-${f.commentStore.comments.length + 1}`;
  const commenter = actor.commenter;
  if (!commenter) throw new Error("seedComment requires commenter");
  await f.commentStore.insertThreadWithinLimits({
    id: threadId,
    sharedMapId: map.sharedMapId,
    nodeId: 1,
    nodeLabelSnapshot: "根",
    status: "open",
    createdByUserId: commenter.userId,
    createdAt: now,
    updatedAt: now,
    resolvedByUserId: null,
    resolvedByName: null,
    resolvedAt: null,
  });
  await f.commentStore.insertCommentWithinLimits({
    id: commentId,
    threadId,
    sharedMapId: map.sharedMapId,
    authorUserId: commenter.userId,
    authorName: commenter.displayName ?? "匿名",
    body,
    createdAt: now,
  });
}

async function seedNotification(
  f: { notificationStore: ShareNotificationStore },
  args: {
    id: string;
    sharedMapId: string;
    recipientUserId: string;
    actorUserId?: string;
    actorName?: string;
    kind?: ShareNotificationView["kind"];
    threadId?: string;
    commentId?: string | null;
    summary?: string;
    createdAt?: string;
  },
): Promise<void> {
  await f.notificationStore.insertMany([
    {
      id: args.id,
      sharedMapId: args.sharedMapId,
      recipientUserId: args.recipientUserId,
      actorUserId: args.actorUserId ?? BOB_ID,
      actorName: args.actorName ?? "Bob",
      kind: args.kind ?? "reply",
      threadId: args.threadId ?? "thread-1",
      commentId: args.commentId ?? "comment-1",
      summary: args.summary ?? "Bob が返信しました",
      createdAt: args.createdAt ?? "2026-11-28T00:00:00.000Z",
    },
  ]);
}

describe("通知 API: comment-participants", () => {
  it("トークン経路・未ログインは 200 で participants: []（401 にしない）", async () => {
    const f = await setup();
    await seedComment(f, f.mapA, AS_ALICE, "hello");
    const response = await handleListCommentParticipants(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(ANON),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      value: { participants: [] },
    });
  });

  it("ログイン時は表示名昇順・同一名の重複を保持し userId を出さない", async () => {
    const f = await setup();
    const now = "2026-11-27T02:00:00.000Z";
    await f.commentStore.insertThreadWithinLimits({
      id: "t1",
      sharedMapId: f.mapA.sharedMapId,
      nodeId: 1,
      nodeLabelSnapshot: "根",
      status: "open",
      createdByUserId: ALICE_ID,
      createdAt: now,
      updatedAt: now,
      resolvedByUserId: null,
      resolvedByName: null,
      resolvedAt: null,
    });
    // 同一表示名の別 user（曖昧メンション用に重複を返す）
    await f.commentStore.insertCommentWithinLimits({
      id: "c-z",
      threadId: "t1",
      sharedMapId: f.mapA.sharedMapId,
      authorUserId: "sub-zebra",
      authorName: "山田",
      body: "z",
      createdAt: "2026-11-27T02:00:02.000Z",
    });
    await f.commentStore.insertCommentWithinLimits({
      id: "c-a",
      threadId: "t1",
      sharedMapId: f.mapA.sharedMapId,
      authorUserId: ALICE_ID,
      authorName: "Alice",
      body: "a",
      createdAt: "2026-11-27T02:00:01.000Z",
    });
    await f.commentStore.insertCommentWithinLimits({
      id: "c-y",
      threadId: "t1",
      sharedMapId: f.mapA.sharedMapId,
      authorUserId: "sub-yuki",
      authorName: "山田",
      body: "y",
      createdAt: "2026-11-27T02:00:03.000Z",
    });

    const response = await handleListCommentParticipants(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_BOB),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      ok: true;
      value: { participants: { displayName: string }[] };
    };
    expect(json.value.participants).toEqual([
      { displayName: "Alice" },
      { displayName: "山田" },
      { displayName: "山田" },
    ]);
    const text = JSON.stringify(json);
    for (const secret of [
      ALICE_ID,
      BOB_ID,
      "sub-zebra",
      "sub-yuki",
      "alice@example.com",
      "bob@example.com",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("view トークンは 404", async () => {
    const f = await setup();
    const response = await handleListCommentParticipants(
      jsonRequest("GET"),
      tokenScope(f.mapA.viewToken),
      f.deps(AS_ALICE),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, reason: "not-found" });
  });

  it("所有者経路・未ログインは 401（一覧閲覧と同じ）", async () => {
    const f = await setup();
    const response = await handleListCommentParticipants(
      jsonRequest("GET"),
      ownerScope(f.mapA),
      f.deps(ANON),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
  });
});

describe("通知 API: 所有者経路の IDOR（他ユーザーの sharedMapId）", () => {
  it("Alice セッション × 所有者マップは GET notifications / POST read / comment-participants が 404", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n-owner",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: OWNER_ID,
    });
    const scope = ownerScope(f.mapA);
    const deps = f.deps(AS_ALICE);

    const list = await handleListShareNotifications(jsonRequest("GET"), scope, deps);
    expect(list.status).toBe(404);
    expect(await list.json()).toEqual({ ok: false, reason: "not-found" });

    const read = await handleMarkShareNotificationsRead(
      jsonRequest("POST", {}),
      scope,
      deps,
    );
    expect(read.status).toBe(404);
    expect(await read.json()).toEqual({ ok: false, reason: "not-found" });

    const participants = await handleListCommentParticipants(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(participants.status).toBe(404);
    expect(await participants.json()).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("通知 API: GET notifications", () => {
  it("未ログインは 401（トークン経路でも）", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n1",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
    });
    const response = await handleListShareNotifications(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(ANON),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
  });

  it("view トークンは 404", async () => {
    const f = await setup();
    const response = await handleListShareNotifications(
      jsonRequest("GET"),
      tokenScope(f.mapA.viewToken),
      f.deps(AS_ALICE),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, reason: "not-found" });
  });

  it("自分宛のみ返し、応答に userId / メールが無い", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n-alice",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
      summary: "Bob が返信しました",
      createdAt: "2026-11-28T00:00:02.000Z",
    });
    await seedNotification(f, {
      id: "n-bob",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: BOB_ID,
      summary: "他人宛",
    });
    await seedNotification(f, {
      id: "n-other-map",
      sharedMapId: f.mapB.sharedMapId,
      recipientUserId: ALICE_ID,
      summary: "別マップ",
    });

    const response = await handleListShareNotifications(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      ok: true;
      value: {
        notifications: ShareNotificationView[];
        unreadCount: number;
      };
    };
    expect(json.value.unreadCount).toBe(1);
    expect(json.value.notifications).toEqual([
      {
        id: "n-alice",
        kind: "reply",
        actorName: "Bob",
        summary: "Bob が返信しました",
        threadId: "thread-1",
        commentId: "comment-1",
        createdAt: "2026-11-28T00:00:02.000Z",
        readAt: null,
      },
    ]);
    const text = JSON.stringify(json);
    for (const secret of [
      ALICE_ID,
      BOB_ID,
      OWNER_ID,
      OWNER_EMAIL,
      "alice@example.com",
      "bob@example.com",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("通知 API: 権限の解決", () => {
  /** 主体の取得とストアの読み取りを数えながら、通知の一覧を呼ぶ */
  async function listWithCounts(
    f: Fixture,
    scope: ShareCommentsScope,
    actor: Actor,
  ) {
    const getSession = jest.fn(async () => actor.session);
    const getCommenter = jest.fn(async () => actor.commenter);
    const getMap = jest.spyOn(f.store, "getMap");
    const findLinkAndMap = jest.spyOn(f.store, "findLinkAndMapByTokenHash");
    const response = await handleListShareNotifications(
      jsonRequest("GET"),
      scope,
      f.deps(actor, { getSession, getCommenter }),
    );
    return { response, getSession, getCommenter, getMap, findLinkAndMap };
  }

  it("トークン経路はリンクを 1 回だけ読み、セッションを取得しない", async () => {
    const f = await setup();
    const r = await listWithCounts(f, tokenScope(f.mapA.commentToken), AS_ALICE);
    expect(r.response.status).toBe(200);
    expect(r.findLinkAndMap).toHaveBeenCalledTimes(1);
    expect(r.getMap).not.toHaveBeenCalled();
    expect(r.getSession).not.toHaveBeenCalled();
    expect(r.getCommenter).toHaveBeenCalledTimes(1);
  });

  it("所有者経路はマップを 1 回だけ読み、セッションを枠と権限で 1 回ずつ取得する", async () => {
    const f = await setup();
    const r = await listWithCounts(f, ownerScope(f.mapA), AS_OWNER);
    expect(r.response.status).toBe(200);
    expect(r.getMap).toHaveBeenCalledTimes(1);
    expect(r.findLinkAndMap).not.toHaveBeenCalled();
    expect(r.getSession).toHaveBeenCalledTimes(2);
    expect(r.getCommenter).toHaveBeenCalledTimes(1);
  });

  it("閲覧用のリンクと未ログインが重なれば 404 で、投稿者を取得しない", async () => {
    const f = await setup();
    const r = await listWithCounts(f, tokenScope(f.mapA.viewToken), ANON);
    expect(r.response.status).toBe(404);
    expect(await r.response.json()).toEqual({ ok: false, reason: "not-found" });
    expect(r.getCommenter).not.toHaveBeenCalled();
  });

  it("他人のマップと投稿者なしが重なれば 404 で、投稿者を取得しない", async () => {
    const f = await setup();
    const r = await listWithCounts(f, ownerScope(f.mapA), {
      session: ALICE_SESSION,
      commenter: null,
    });
    expect(r.response.status).toBe(404);
    expect(await r.response.json()).toEqual({ ok: false, reason: "not-found" });
    expect(r.getCommenter).not.toHaveBeenCalled();
  });

  it("所有者経路でセッションと投稿者の userId が違えば 401", async () => {
    const f = await setup();
    const r = await listWithCounts(f, ownerScope(f.mapA), {
      session: OWNER_SESSION,
      commenter: ALICE,
    });
    expect(r.response.status).toBe(401);
    expect(await r.response.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
  });

  it("トークン経路で投稿者の取得が失敗したら 502 storage-error", async () => {
    const f = await setup();
    const response = await handleListShareNotifications(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE, {
        getCommenter: async () => {
          throw new Error("boom");
        },
      }),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, reason: "storage-error" });
  });

  it("権限の解決に、差し込まれたコメントのサービスを使わない", async () => {
    const f = await setup();
    const resolveAccess = jest.fn();
    const response = await handleListShareNotifications(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE, {
        commentService: { resolveAccess } as unknown as ShareCommentService,
      }),
    );
    expect(response.status).toBe(200);
    expect(resolveAccess).not.toHaveBeenCalled();
  });

  it("ストアの差し込みが無ければ、共有・コメント・通知を d1 から読む", async () => {
    const f = await setup();
    const { d1, db } = createSqliteShareD1([
      "shared_maps",
      "share_links",
      // 手順書の SQL は 1 つのブロックで share_comments も作る
      "share_comment_threads",
      "share_notifications",
    ]);
    try {
      const map = await f.store.getMap(f.mapA.sharedMapId);
      const link = await f.store.getLink(f.mapA.commentLinkId);
      if (!map || !link) throw new Error("fixture missing");
      const shareStore = createCloudflareShareStore(d1, unusedClients().r2);
      await shareStore.insertMap(map);
      await shareStore.insertLink(link);
      await seedComment(f, f.mapA, AS_BOB, "hello");
      const commentStore = createCloudflareShareCommentStore(d1);
      await commentStore.insertThreadWithinLimits(f.commentStore.threads[0]);
      await commentStore.insertCommentWithinLimits(f.commentStore.comments[0]);
      await seedNotification(
        { notificationStore: createCloudflareShareNotificationStore(d1) },
        {
          id: "n-d1",
          sharedMapId: f.mapA.sharedMapId,
          recipientUserId: ALICE_ID,
        },
      );
      const deps = f.deps(AS_ALICE, {
        d1,
        store: undefined,
        commentStore: undefined,
        notificationStore: undefined,
      });
      const scope = tokenScope(f.mapA.commentToken);

      const list = await handleListShareNotifications(jsonRequest("GET"), scope, deps);
      expect(await list.json()).toMatchObject({
        ok: true,
        value: { notifications: [{ id: "n-d1" }], unreadCount: 1 },
      });
      const participants = await handleListCommentParticipants(
        jsonRequest("GET"),
        scope,
        deps,
      );
      expect(await participants.json()).toEqual({
        ok: true,
        value: { participants: [{ displayName: "Bob" }] },
      });
    } finally {
      db.close();
    }
  });
});

describe("通知 API: POST notifications/read", () => {
  it("未ログインは 401", async () => {
    const f = await setup();
    const response = await handleMarkShareNotificationsRead(
      jsonRequest("POST", {}),
      tokenScope(f.mapA.commentToken),
      f.deps(ANON),
    );
    expect(response.status).toBe(401);
  });

  it("ids 省略または空配列で当該マップの自分宛をすべて既読にする", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n1",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
      createdAt: "2026-11-28T00:00:01.000Z",
    });
    await seedNotification(f, {
      id: "n2",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
      createdAt: "2026-11-28T00:00:02.000Z",
    });
    await seedNotification(f, {
      id: "n-bob",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: BOB_ID,
    });
    await seedNotification(f, {
      id: "n-mapb",
      sharedMapId: f.mapB.sharedMapId,
      recipientUserId: ALICE_ID,
    });

    const omitted = await handleMarkShareNotificationsRead(
      jsonRequest("POST", {}),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE),
    );
    expect(omitted.status).toBe(200);
    expect(await omitted.json()).toEqual({
      ok: true,
      value: { readIds: ["n1", "n2"], unreadCount: 0 },
    });

    // 再シードして空配列でも同様
    const f2 = await setup();
    await seedNotification(f2, {
      id: "e1",
      sharedMapId: f2.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
    });
    await seedNotification(f2, {
      id: "e2",
      sharedMapId: f2.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
      createdAt: "2026-11-28T00:00:03.000Z",
    });
    const empty = await handleMarkShareNotificationsRead(
      jsonRequest("POST", { ids: [] }),
      tokenScope(f2.mapA.commentToken),
      f2.deps(AS_ALICE),
    );
    expect(empty.status).toBe(200);
    const emptyJson = (await empty.json()) as {
      value: { readIds: string[]; unreadCount: number };
    };
    expect(emptyJson.value.readIds.sort()).toEqual(["e1", "e2"]);
    expect(emptyJson.value.unreadCount).toBe(0);
  });

  it("重複を含む ids は51件なら更新せず400、50件なら既読にする", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "mine",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
    });
    const mark = (count: number) => handleMarkShareNotificationsRead(
      jsonRequest("POST", { ids: Array(count).fill("mine") }),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE),
    );
    expect((await mark(51)).status).toBe(400);
    await expect(f.notificationStore.countUnread(f.mapA.sharedMapId, ALICE_ID)).resolves.toBe(1);
    expect((await mark(50)).status).toBe(200);
    await expect(f.notificationStore.countUnread(f.mapA.sharedMapId, ALICE_ID)).resolves.toBe(0);
  });

  it("範囲外・他受信者・他マップの ids は無視する", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "mine",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
    });
    await seedNotification(f, {
      id: "bobs",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: BOB_ID,
    });
    await seedNotification(f, {
      id: "other-map",
      sharedMapId: f.mapB.sharedMapId,
      recipientUserId: ALICE_ID,
    });

    const response = await handleMarkShareNotificationsRead(
      jsonRequest("POST", {
        ids: ["mine", "bobs", "other-map", "missing"],
      }),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      value: { readIds: ["mine"], unreadCount: 0 },
    });
    await expect(
      f.notificationStore.countUnread(f.mapA.sharedMapId, BOB_ID),
    ).resolves.toBe(1);
    await expect(
      f.notificationStore.countUnread(f.mapB.sharedMapId, ALICE_ID),
    ).resolves.toBe(1);
  });

  it("書込み枠は消費せず、読み取り枠（list 系）と同じキーを取る", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n1",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
    });
    const viewLimiter = recordingLimiter();
    const writeLimiter = recordingLimiter();
    const d = f.deps(AS_ALICE, {
      viewRateLimiter: viewLimiter,
      commentWriteRateLimiter: writeLimiter,
    });

    const list = await handleListShareNotifications(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      d,
    );
    expect(list.status).toBe(200);
    const listKeys = [...viewLimiter.keys];
    expect(listKeys.length).toBeGreaterThan(0);
    expect(writeLimiter.keys).toEqual([]);

    viewLimiter.keys.length = 0;
    const participants = await handleListCommentParticipants(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      d,
    );
    expect(participants.status).toBe(200);
    expect(viewLimiter.keys).toEqual(listKeys);
    expect(writeLimiter.keys).toEqual([]);

    viewLimiter.keys.length = 0;
    const read = await handleMarkShareNotificationsRead(
      jsonRequest("POST", { ids: ["n1"] }),
      tokenScope(f.mapA.commentToken),
      d,
    );
    expect(read.status).toBe(200);
    expect(viewLimiter.keys).toEqual(listKeys);
    expect(writeLimiter.keys).toEqual([]);
    for (const key of viewLimiter.keys) {
      expect(key).not.toContain(f.mapA.commentToken);
      expect(key).not.toContain("plain-secret-token");
    }
  });

  it("所有者経路の既読も owner 読み取り枠のみ（書込み枠なし）", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n-owner",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: OWNER_ID,
    });
    const ownerLimiter = recordingLimiter();
    const writeLimiter = recordingLimiter();
    const d = f.deps(AS_OWNER, {
      ownerRateLimiter: ownerLimiter,
      commentWriteRateLimiter: writeLimiter,
    });
    const response = await handleMarkShareNotificationsRead(
      jsonRequest("POST", {}),
      ownerScope(f.mapA),
      d,
    );
    expect(response.status).toBe(200);
    expect(ownerLimiter.keys).toEqual([`owner:${OWNER_ID}`]);
    expect(writeLimiter.keys).toEqual([]);
  });

  it("Content-Type が text/plain・余分なキー・ids の型違いは 400", async () => {
    const f = await setup();
    const scope = tokenScope(f.mapA.commentToken);
    const d = f.deps(AS_ALICE);
    const cases = [
      jsonRequest("POST", {}, "text/plain"),
      jsonRequest("POST", { ids: ["n1"], displayName: "偽名" }),
      jsonRequest("POST", { ids: "n1" }),
      jsonRequest("POST", { ids: [1] }),
    ];
    for (const request of cases) {
      const response = await handleMarkShareNotificationsRead(
        request,
        scope,
        d,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        ok: false,
        reason: "invalid-request",
      });
    }
  });

  it("ストア例外は 502 storage-error（生メッセージを出さない）", async () => {
    const f = await setup();
    await seedNotification(f, {
      id: "n1",
      sharedMapId: f.mapA.sharedMapId,
      recipientUserId: ALICE_ID,
    });
    const leaky = new Error("db down: secret-token-xyz");
    const throwingNotification = {
      ...f.notificationStore,
      listForRecipient: async () => {
        throw leaky;
      },
      markRead: async () => {
        throw leaky;
      },
    };
    const throwingComment = {
      ...f.commentStore,
      listParticipants: async () => {
        throw leaky;
      },
    };
    const d = f.deps(AS_ALICE, {
      notificationStore: throwingNotification,
      commentStore: throwingComment,
    });
    const scope = tokenScope(f.mapA.commentToken);

    const list = await handleListShareNotifications(
      jsonRequest("GET"),
      scope,
      d,
    );
    expect(list.status).toBe(502);
    const listJson = await list.json();
    expect(listJson).toEqual({ ok: false, reason: "storage-error" });
    expect(JSON.stringify(listJson)).not.toContain("secret-token-xyz");

    const read = await handleMarkShareNotificationsRead(
      jsonRequest("POST", { ids: ["n1"] }),
      scope,
      d,
    );
    expect(read.status).toBe(502);
    expect(await read.json()).toEqual({
      ok: false,
      reason: "storage-error",
    });

    const participants = await handleListCommentParticipants(
      jsonRequest("GET"),
      scope,
      d,
    );
    expect(participants.status).toBe(502);
    expect(await participants.json()).toEqual({
      ok: false,
      reason: "storage-error",
    });
  });
});

describe("通知 API: 失敗の応答のヘッダーと確認の順序", () => {
  const oversized = "a".repeat(SHARE_COMMENT_MAX_BODY_BYTES + 1);

  it.each<{
    name: string;
    actor: "signed-in" | "anonymous";
    denyRead?: boolean;
    request: () => Request;
    status: number;
    reason: string;
  }>([
    {
      name: "Content-Type の不正は 400",
      actor: "signed-in",
      request: () => rawRequest("POST", "{}", "text/plain"),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "上限を超える本文は 413",
      actor: "signed-in",
      request: () => rawRequest("POST", oversized, "application/json"),
      status: 413,
      reason: "too-large",
    },
    {
      name: "JSON でない本文は 400",
      actor: "signed-in",
      request: () => rawRequest("POST", "{{not json", "application/json"),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "許さないキーは 400",
      actor: "signed-in",
      request: () => jsonRequest("POST", { ids: [], displayName: "偽名" }),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "読み取り枠の超過は 429",
      actor: "signed-in",
      denyRead: true,
      request: () => rawRequest("POST", "{}", "application/json"),
      status: 429,
      reason: "rate-limited",
    },
    {
      name: "Content-Type の不正と上限超過が重なれば 400",
      actor: "signed-in",
      request: () => rawRequest("POST", oversized, "text/plain"),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "未ログインと上限超過が重なれば 401",
      actor: "anonymous",
      request: () => rawRequest("POST", oversized, "application/json"),
      status: 401,
      reason: "unauthenticated",
    },
    {
      name: "読み取り枠の超過と未ログインが重なれば 429",
      actor: "anonymous",
      denyRead: true,
      request: () => rawRequest("POST", "{}", "application/json"),
      status: 429,
      reason: "rate-limited",
    },
  ])("$name（トークン・所有者の両経路）", async (row) => {
    const f = await setup();
    const limits = row.denyRead
      ? {
          viewRateLimiter: recordingLimiter(() => true),
          ownerRateLimiter: recordingLimiter(() => true),
        }
      : {};
    const routes = [
      { scope: tokenScope(f.mapA.commentToken), referrerPolicy: "no-referrer" },
      { scope: ownerScope(f.mapA), referrerPolicy: null },
    ];
    for (const { scope, referrerPolicy } of routes) {
      const actor = row.actor === "signed-in" ? AS_OWNER : ANON;
      const response = await handleMarkShareNotificationsRead(
        row.request(),
        scope,
        f.deps(actor, limits),
      );
      expect(response.status).toBe(row.status);
      expect(await response.json()).toEqual({ ok: false, reason: row.reason });
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(response.headers.get("Referrer-Policy")).toBe(referrerPolicy);
    }
  });
});
