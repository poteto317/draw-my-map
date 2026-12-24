/** @jest-environment node */

import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import { SHARE_COMMENT_MAX_BODY_BYTES } from "@/domain/share/shareCommentLimits";
import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import {
  handleGetShareNotificationPrefs,
  handlePatchShareNotificationPrefs,
} from "@/server/share/handleShareNotificationPrefsApi";
import { createFixedWindowRateLimiter, type FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import {
  SHARE_COMMENT_WRITE_RATE_LIMIT,
  SHARE_OWNER_RATE_LIMIT,
  SHARE_VIEW_RATE_LIMIT,
} from "@/server/share/shareRatePolicy";
import { createShareService } from "@/server/share/shareService";
import type { ShareStore } from "@/server/share/shareStore";
import {
  createMemoryShareCommentStore,
  type MemoryShareCommentStore,
} from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareNotificationPrefsStore,
  type MemoryShareNotificationPrefsStore,
} from "@/server/share/testing/memoryShareNotificationPrefsStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";
import { createTestNode } from "@/testing/createTestNode";

const SECRET = "test-token-secret";
const OWNER_ID = "sub-owner-0001";
const ALICE_ID = "sub-alice-0002";
const OWNER_EMAIL = "owner@example.com";
const ALICE_EMAIL = "alice@example.com";
const OWNER_SESSION: ShareSession = {
  userId: OWNER_ID,
  email: OWNER_EMAIL,
  displayName: null,
};
const ALICE_SESSION: ShareSession = {
  userId: ALICE_ID,
  email: ALICE_EMAIL,
  displayName: null,
};
const OWNER_COMMENTER: ShareCommenter = {
  userId: OWNER_ID,
  displayName: "所有者",
};
const ALICE: ShareCommenter = { userId: ALICE_ID, displayName: "Alice" };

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
  prefsStore: MemoryShareNotificationPrefsStore;
  shareService: ReturnType<typeof createShareService>;
  mapA: SharedFixture;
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
  const prefsStore = createMemoryShareNotificationPrefsStore();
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
  let idSeq = 0;
  let clockSeq = 0;
  const clients = unusedClients();
  return {
    store,
    commentStore,
    prefsStore,
    shareService,
    mapA,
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
      prefsStore,
      ownerRateLimiter: createFixedWindowRateLimiter(SHARE_OWNER_RATE_LIMIT),
      viewRateLimiter: createFixedWindowRateLimiter(SHARE_VIEW_RATE_LIMIT),
      commentWriteRateLimiter: createFixedWindowRateLimiter(
        SHARE_COMMENT_WRITE_RATE_LIMIT,
      ),
      createId: () => `c-${++idSeq}`,
      nowIso: () =>
        `2026-12-01T00:00:${String(++clockSeq).padStart(2, "0")}.000Z`,
      ...overrides,
    }),
  };
}

const ANON: Actor = { session: null, commenter: null };
const AS_OWNER: Actor = { session: OWNER_SESSION, commenter: OWNER_COMMENTER };
const AS_ALICE: Actor = { session: ALICE_SESSION, commenter: ALICE };

function tokenScope(token: string): ShareCommentsScope {
  return { kind: "token", token };
}

function ownerScope(f: SharedFixture): ShareCommentsScope {
  return { kind: "owner", sharedMapId: f.sharedMapId };
}

const URL_BASE = "http://localhost/api/share/notification-prefs-test";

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

function expectNoSecrets(json: unknown): void {
  const text = JSON.stringify(json);
  for (const secret of [OWNER_ID, ALICE_ID, OWNER_EMAIL, ALICE_EMAIL]) {
    expect(text).not.toContain(secret);
  }
  expect(json).toEqual(
    expect.objectContaining({
      value: expect.not.objectContaining({
        email: expect.anything(),
        sub: expect.anything(),
        userId: expect.anything(),
      }),
    }),
  );
}

describe("通知 prefs API: 未認証", () => {
  it("トークン comment 経路・未ログインは GET / PATCH とも 401", async () => {
    const f = await setup();
    const scope = tokenScope(f.mapA.commentToken);
    const deps = f.deps(ANON);

    const get = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(get.status).toBe(401);
    expect(await get.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });

    const patch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }),
      scope,
      deps,
    );
    expect(patch.status).toBe(401);
    expect(await patch.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
  });

  it("所有者経路・未ログインは GET / PATCH とも 401", async () => {
    const f = await setup();
    const scope = ownerScope(f.mapA);
    const deps = f.deps(ANON);

    const get = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(get.status).toBe(401);
    expect(await get.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });

    const patch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }),
      scope,
      deps,
    );
    expect(patch.status).toBe(401);
    expect(await patch.json()).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
  });
});

describe("通知 prefs API: 不正 PATCH 本文", () => {
  it.each([
    ["未知キー", { mutedAll: true, digest: false }],
    ["非 boolean", { mutedAll: "yes" }],
    ["email キー", { email: "alice@example.com" }],
    ["sub キー", { sub: ALICE_ID }],
    ["userId キー（他人指定不可）", { userId: OWNER_ID, mutedAll: true }],
  ])(
    "トークン経路: %s → invalid-request",
    async (_label, body) => {
      const f = await setup();
      const response = await handlePatchShareNotificationPrefs(
        jsonRequest("PATCH", body),
        tokenScope(f.mapA.commentToken),
        f.deps(AS_ALICE),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        ok: false,
        reason: "invalid-request",
      });
    },
  );

  it.each([
    ["未知キー", { mutedAll: true, foo: 1 }],
    ["email キー", { email: OWNER_EMAIL }],
    ["sub キー", { sub: OWNER_ID }],
    ["userId キー", { userId: ALICE_ID }],
  ])("所有者経路: %s → invalid-request", async (_label, body) => {
    const f = await setup();
    const response = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", body),
      ownerScope(f.mapA),
      f.deps(AS_OWNER),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      ok: false,
      reason: "invalid-request",
    });
  });

  it("Content-Type が text/plain は 400", async () => {
    const f = await setup();
    const response = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }, "text/plain"),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      ok: false,
      reason: "invalid-request",
    });
  });
});

describe("通知 prefs API: GET / PATCH 成功", () => {
  it("トークン経路: 行無し GET は DEFAULT。応答に email / sub / userId が無い", async () => {
    const f = await setup();
    const response = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      tokenScope(f.mapA.commentToken),
      f.deps(AS_ALICE),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      ok: true;
      value: ShareNotificationPrefs;
    };
    expect(json).toEqual({
      ok: true,
      value: DEFAULT_SHARE_NOTIFICATION_PREFS,
    });
    expectNoSecrets(json);
  });

  it("所有者経路: PATCH はフル prefs を返し、省略キーは DEFAULT／既存を維持", async () => {
    const f = await setup();
    const scope = ownerScope(f.mapA);
    const deps = f.deps(AS_OWNER);

    const patched = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true, emailEnabled: false }),
      scope,
      deps,
    );
    expect(patched.status).toBe(200);
    const patchedJson = (await patched.json()) as {
      ok: true;
      value: ShareNotificationPrefs;
    };
    expect(patchedJson.value).toEqual({
      ...DEFAULT_SHARE_NOTIFICATION_PREFS,
      mutedAll: true,
      emailEnabled: false,
    });
    expectNoSecrets(patchedJson);

    const got = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual(patchedJson);
  });

  it("トークン経路: PATCH はセッション user のみ更新（body に userId 無し）", async () => {
    const f = await setup();
    const scope = tokenScope(f.mapA.commentToken);

    const alicePatch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { replyEnabled: false }),
      scope,
      f.deps(AS_ALICE),
    );
    expect(alicePatch.status).toBe(200);
    expect(
      ((await alicePatch.json()) as { value: ShareNotificationPrefs }).value
        .replyEnabled,
    ).toBe(false);

    // Owner の prefs は触っていない
    const ownerGet = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      ownerScope(f.mapA),
      f.deps(AS_OWNER),
    );
    expect(ownerGet.status).toBe(200);
    expect(await ownerGet.json()).toEqual({
      ok: true,
      value: DEFAULT_SHARE_NOTIFICATION_PREFS,
    });
  });
});

describe("通知 prefs API: view 権限・IDOR・ストア失敗", () => {
  it("view トークンは GET / PATCH とも 404", async () => {
    const f = await setup();
    const scope = tokenScope(f.mapA.viewToken);
    const deps = f.deps(AS_ALICE);

    const get = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ ok: false, reason: "not-found" });

    const patch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }),
      scope,
      deps,
    );
    expect(patch.status).toBe(404);
    expect(await patch.json()).toEqual({ ok: false, reason: "not-found" });
  });

  it("Alice セッション × 所有者マップは 404（IDOR）", async () => {
    const f = await setup();
    const scope = ownerScope(f.mapA);
    const deps = f.deps(AS_ALICE);

    const get = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ ok: false, reason: "not-found" });

    const patch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }),
      scope,
      deps,
    );
    expect(patch.status).toBe(404);
    expect(await patch.json()).toEqual({ ok: false, reason: "not-found" });
  });

  it("ストア例外は 502 storage-error（生メッセージを出さない）", async () => {
    const f = await setup();
    const leaky = new Error("db down: secret-token-xyz");
    const throwingPrefs = {
      getPrefs: async () => {
        throw leaky;
      },
      getPrefsForUsers: async () => {
        throw leaky;
      },
      upsertPrefs: async () => {
        throw leaky;
      },
    };
    const scope = tokenScope(f.mapA.commentToken);
    const deps = f.deps(AS_ALICE, { prefsStore: throwingPrefs });

    const get = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      deps,
    );
    expect(get.status).toBe(502);
    const getJson = await get.json();
    expect(getJson).toEqual({ ok: false, reason: "storage-error" });
    expect(JSON.stringify(getJson)).not.toContain("secret-token-xyz");

    const patch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }),
      scope,
      deps,
    );
    expect(patch.status).toBe(502);
    const patchJson = await patch.json();
    expect(patchJson).toEqual({ ok: false, reason: "storage-error" });
    expect(JSON.stringify(patchJson)).not.toContain("secret-token-xyz");
  });

  it("読み取り枠のみ消費し、書込み枠は取らない", async () => {
    const f = await setup();
    const viewLimiter = recordingLimiter();
    const writeLimiter = recordingLimiter();
    const d = f.deps(AS_ALICE, {
      viewRateLimiter: viewLimiter,
      commentWriteRateLimiter: writeLimiter,
    });
    const scope = tokenScope(f.mapA.commentToken);

    const get = await handleGetShareNotificationPrefs(
      jsonRequest("GET"),
      scope,
      d,
    );
    expect(get.status).toBe(200);
    const listKeys = [...viewLimiter.keys];
    expect(listKeys.length).toBeGreaterThan(0);
    expect(writeLimiter.keys).toEqual([]);

    viewLimiter.keys.length = 0;
    const patch = await handlePatchShareNotificationPrefs(
      jsonRequest("PATCH", { mutedAll: true }),
      scope,
      d,
    );
    expect(patch.status).toBe(200);
    expect(viewLimiter.keys).toEqual(listKeys);
    expect(writeLimiter.keys).toEqual([]);
    for (const key of viewLimiter.keys) {
      expect(key).not.toContain(f.mapA.commentToken);
      expect(key).not.toContain("plain-secret-token");
    }
  });
});

describe("通知 prefs API: 失敗の応答のヘッダーと確認の順序", () => {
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
      request: () => rawRequest("PATCH", "{}", "text/plain"),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "上限を超える本文は 413",
      actor: "signed-in",
      request: () => rawRequest("PATCH", oversized, "application/json"),
      status: 413,
      reason: "too-large",
    },
    {
      name: "JSON でない本文は 400",
      actor: "signed-in",
      request: () => rawRequest("PATCH", "{{not json", "application/json"),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "許さないキーは 400",
      actor: "signed-in",
      request: () => jsonRequest("PATCH", { mutedAll: true, digest: false }),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "読み取り枠の超過は 429",
      actor: "signed-in",
      denyRead: true,
      request: () => rawRequest("PATCH", "{}", "application/json"),
      status: 429,
      reason: "rate-limited",
    },
    {
      name: "Content-Type の不正と上限超過が重なれば 400",
      actor: "signed-in",
      request: () => rawRequest("PATCH", oversized, "text/plain"),
      status: 400,
      reason: "invalid-request",
    },
    {
      name: "未ログインと上限超過が重なれば 401",
      actor: "anonymous",
      request: () => rawRequest("PATCH", oversized, "application/json"),
      status: 401,
      reason: "unauthenticated",
    },
    {
      name: "読み取り枠の超過と未ログインが重なれば 429",
      actor: "anonymous",
      denyRead: true,
      request: () => rawRequest("PATCH", "{}", "application/json"),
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
      const response = await handlePatchShareNotificationPrefs(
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
