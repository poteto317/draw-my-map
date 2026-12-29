/** @jest-environment node */

import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import {
  createShareApiDepsFromEnv,
  createShareCommentServiceFromApiDeps,
  createShareNotificationServiceFromApiDeps,
} from "@/server/share/createShareApiDeps";
import type { ShareApiDeps } from "@/server/share/shareApiDeps";
import {
  handleCreateCommentThread,
  handleListCommentThreads,
} from "@/server/share/handleShareCommentsApi";
import {
  handleListCommentParticipants,
  handleListShareNotifications,
} from "@/server/share/handleShareNotificationsApi";
import { handleGetShareNotificationPrefs } from "@/server/share/handleShareNotificationPrefsApi";
import { handleDeleteShareMap, handleListShareMaps } from "@/server/share/handleShareApi";
import { wrapShareProvidersWithEmailUpsert } from "@/server/share/shareEmailUpsertProviders";
import { createFixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import { createShareClientsFromConfig } from "@/server/common/shareConfig";
import {
  SHARE_COMMENT_WRITE_RATE_LIMIT,
  SHARE_OWNER_RATE_LIMIT,
  SHARE_VIEW_RATE_LIMIT,
} from "@/server/share/shareRatePolicy";
import { createShareService } from "@/server/share/shareService";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";
import { createMemoryShareUserEmailStore } from "@/server/share/testing/memoryShareUserEmailStore";
import { createMemoryShareNotificationPrefsStore } from "@/server/share/testing/memoryShareNotificationPrefsStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";
import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import { createTestNode } from "@/testing/createTestNode";
import { deferred } from "@/testing/deferred";

const SECRET = "test-token-secret";
const OWNER_ID = "sub-owner-0001";
const ALICE_ID = "sub-alice-0002";
const OWNER_EMAIL = "owner@example.com";
const ALICE_EMAIL = "alice@example.com";
const OWNER_SESSION: ShareSession = {
  userId: OWNER_ID,
  email: OWNER_EMAIL,
  displayName: "所有者",
};
const ALICE_SESSION: ShareSession = {
  userId: ALICE_ID,
  email: ALICE_EMAIL,
  displayName: "Alice",
};
const OWNER_COMMENTER: ShareCommenter = {
  userId: OWNER_ID,
  displayName: "所有者",
};
const ALICE: ShareCommenter = { userId: ALICE_ID, displayName: "Alice" };

function documentJson(): string {
  return serializeMapDocument(
    createMapDocument(
      [createTestNode({ id: 1, parentId: null, label: "根" })],
      "manual",
    ),
  );
}

describe("createShareApiDeps wiring（email）", () => {
  async function setup() {
    const store = createMemoryShareStore();
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const emailStore = createMemoryShareUserEmailStore();
    const prefsStore = createMemoryShareNotificationPrefsStore();
    const clients = unusedClients();
    let shareSeq = 0;
    let idSeq = 0;
    const shareService = createShareService({
      store,
      commentStore,
      notificationStore,
      tokenSecret: SECRET,
      publicOrigin: "https://app.example",
      nowIso: () => "2026-12-01T00:00:00.000Z",
      createId: () => `id-${++shareSeq}`,
      createToken: () => `token-${++shareSeq}`,
    });
    const created = await shareService.createShare(OWNER_SESSION, {
      localMapId: "local-a",
      title: "A",
      documentJson: documentJson(),
    });
    if (!created.ok) throw new Error(created.reason);
    const comment = await shareService.createLink(
      OWNER_SESSION,
      created.value.sharedMapId,
      { permission: "comment" },
    );
    if (!comment.ok) throw new Error(comment.reason);

    const sends: Array<{ to: string; subject: string; text: string }> = [];
    const emailSender = {
      async send(input: { to: string; subject: string; text: string }) {
        sends.push(input);
        return { ok: true as const };
      },
    };

    function deps(
      session: ShareSession,
      commenter: ShareCommenter | null,
      overrides: Partial<ShareApiDeps> = {},
    ): ShareApiDeps {
      const providers = wrapShareProvidersWithEmailUpsert({
        getSession: async () => session,
        getCommenter: async () => commenter,
        emailStore: overrides.emailStore ?? emailStore,
        nowIso: () => "2026-12-01T12:00:00.000Z",
      });
      return {
        ...providers,
        d1: {
          async exec(sql, params) {
            if (!sql.includes("INSERT INTO share_email_limits")) return clients.d1.exec(sql, params);
            return { results: [{ reserved: 1 }], meta: {} };
          },
        },
        r2: clients.r2,
        tokenSecret: SECRET,
        publicOrigin: "https://app.example",
        trustedClientIp: { kind: "none" },
        store,
        commentStore,
        notificationStore,
        emailStore,
        prefsStore,
        emailSender,
        ownerRateLimiter: createFixedWindowRateLimiter(SHARE_OWNER_RATE_LIMIT),
        viewRateLimiter: createFixedWindowRateLimiter(SHARE_VIEW_RATE_LIMIT),
        commentWriteRateLimiter: createFixedWindowRateLimiter(
          SHARE_COMMENT_WRITE_RATE_LIMIT,
        ),
        createId: () => `c-${++idSeq}`,
        nowIso: () => "2026-12-01T12:00:00.000Z",
        ...overrides,
        // overrides で providers を潰さないよう再適用
        getSession: overrides.getSession ?? providers.getSession,
        getCommenter: overrides.getCommenter ?? providers.getCommenter,
      };
    }

    return {
      store,
      commentStore,
      notificationStore,
      emailStore,
      prefsStore,
      emailSender,
      sends,
      sharedMapId: created.value.sharedMapId,
      commentToken: comment.value.token,
      deps,
    };
  }

  /** 所有者をメンションの宛先にするため、所有者のメールとコメント（参加者）を入れる */
  async function seedOwnerParticipant(
    f: Awaited<ReturnType<typeof setup>>,
  ): Promise<void> {
    const response = await handleListShareMaps(
      new Request("http://localhost/api/share/maps"),
      f.deps(OWNER_SESSION, OWNER_COMMENTER),
    );
    expect(response.status).toBe(200);
    await f.commentStore.insertThreadWithinLimits({
      id: "t-owner",
      sharedMapId: f.sharedMapId,
      nodeId: 1,
      nodeLabelSnapshot: "根",
      status: "open",
      createdByUserId: OWNER_ID,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      resolvedByUserId: null,
      resolvedByName: null,
      resolvedAt: null,
    });
    await f.commentStore.insertCommentWithinLimits({
      id: "c-owner",
      threadId: "t-owner",
      sharedMapId: f.sharedMapId,
      authorUserId: OWNER_ID,
      authorName: "所有者",
      body: "先",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
  }

  describe.each([
    { kind: "owner", session: OWNER_SESSION, commenter: OWNER_COMMENTER },
    { kind: "token", session: ALICE_SESSION, commenter: ALICE },
  ] as const)("$kind 経路の通知先", ({ kind, session, commenter }) => {
    function scope(f: Awaited<ReturnType<typeof setup>>) {
      return kind === "owner"
        ? { kind, sharedMapId: f.sharedMapId }
        : { kind, token: f.commentToken };
    }

    it.each([
      ["コメント", handleListCommentThreads],
      ["通知", handleListShareNotifications],
      ["通知設定", handleGetShareNotificationPrefs],
    ] as const)("%sの読み取りで許可時だけ保存する", async (_, handle) => {
      const f = await setup();
      const upsert = jest.spyOn(f.emailStore, "upsert");
      const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 60_000 });
      const read = (ip: string) => handle(
        new Request("http://localhost/api/share", { headers: { "x-real-ip": ip } }),
        scope(f),
        f.deps(session, commenter, {
          ownerRateLimiter: limiter,
          viewRateLimiter: limiter,
          trustedClientIp: { kind: "single", header: "x-real-ip" },
        }),
      );
      expect((await read("192.0.2.1")).status).toBe(200);
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(f.emailStore.rows).toMatchObject([{ userId: session.userId, email: session.email }]);
      upsert.mockClear();
      expect((await read("192.0.2.1")).status).toBe(429);
      if (kind === "token") {
        // 別の IP なら最初の枠を通り、同じトークンの枠で拒否される。
        expect((await read("192.0.2.2")).status).toBe(429);
      }
      expect(upsert).not.toHaveBeenCalled();
    });

    const userKey = `comment-write:user:${session.userId}`;
    const ipKey = "comment-write:ip:unknown";
    it.each([
      { denied: userKey, keys: [userKey], status: 429 },
      { denied: ipKey, keys: [userKey, ipKey], status: 429 },
      { denied: null, keys: [userKey, ipKey], status: 200 },
    ])("コメント作成は両枠通過時だけ保存する（拒否 $denied）", async ({ denied, keys, status }) => {
      const f = await setup();
      const upsert = jest.spyOn(f.emailStore, "upsert");
      const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 60_000 });
      if (denied !== null) limiter.take(denied);
      const take = jest.spyOn(limiter, "take");
      const response = await handleCreateCommentThread(
        new Request("http://localhost/api/share/comments", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ nodeId: 1, body: "こんにちは" }),
        }),
        scope(f),
        f.deps(session, commenter, { commentWriteRateLimiter: limiter }),
      );
      expect(response.status).toBe(status);
      expect(take.mock.calls.flat()).toEqual(keys);
      expect(upsert).toHaveBeenCalledTimes(denied === null ? 1 : 0);
    });
  });

  it.each([
    ["コメント", handleListCommentThreads],
    ["通知", handleListShareNotifications],
  ] as const)("%sのアクセス確認で拒否したら保存しない", async (_, handle) => {
    const f = await setup();
    const upsert = jest.spyOn(f.emailStore, "upsert");
    const response = await handle(
      new Request("http://localhost/api/share"),
      { kind: "owner", sharedMapId: f.sharedMapId },
      f.deps(ALICE_SESSION, ALICE),
    );
    expect(response.status).toBe(404);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("通知先の保存を待ってから一覧を取得し、保存失敗でも一覧を返す", async () => {
    const f = await setup();
    const started = deferred<void>();
    const save = deferred<void>();
    const upsert = jest.spyOn(f.emailStore, "upsert").mockImplementation(() => {
      started.resolve();
      return save.promise;
    });
    const list = jest.spyOn(f.store, "listMapsByOwner");
    const pending = handleListShareMaps(
      new Request("http://localhost/api/share/maps"),
      f.deps(OWNER_SESSION, OWNER_COMMENTER),
    );
    await Promise.race([started.promise, pending]);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
    save.reject(new Error("保存失敗"));
    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("リクエスト本文の email は受理せず upsert にも使わない", async () => {
    const f = await setup();
    const response = await handleCreateCommentThread(
      new Request("http://localhost/api/share/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nodeId: 1,
          body: "hello",
          email: "injected@evil.com",
        }),
      }),
      { kind: "token", token: f.commentToken },
      f.deps(ALICE_SESSION, ALICE),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(f.emailStore.rows).toMatchObject([{ userId: ALICE_ID, email: ALICE_EMAIL }]);
  });

  it("一覧・participants・コメント・通知応答に email / sub が無い", async () => {
    const f = await setup();
    // トークン経路で upsert（セッション email）を起こす
    const create = await handleCreateCommentThread(
      new Request("http://localhost/api/share/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nodeId: 1, body: "こんにちは" }),
      }),
      { kind: "token", token: f.commentToken },
      f.deps(ALICE_SESSION, ALICE),
    );
    expect(create.status).toBe(200);

    const bodies: string[] = [];
    bodies.push(
      await (
        await handleListCommentThreads(
          new Request("http://localhost/api/share/comments"),
          { kind: "token", token: f.commentToken },
          f.deps(ALICE_SESSION, ALICE),
        )
      ).text(),
    );
    bodies.push(
      await (
        await handleListCommentParticipants(
          new Request("http://localhost/api/share/participants"),
          { kind: "token", token: f.commentToken },
          f.deps(ALICE_SESSION, ALICE),
        )
      ).text(),
    );
    bodies.push(
      await (
        await handleListShareNotifications(
          new Request("http://localhost/api/share/notifications"),
          { kind: "token", token: f.commentToken },
          f.deps(ALICE_SESSION, ALICE),
        )
      ).text(),
    );
    bodies.push(await create.text());

    for (const text of bodies) {
      for (const secret of [
        OWNER_ID,
        ALICE_ID,
        OWNER_EMAIL,
        ALICE_EMAIL,
        "injected@evil.com",
      ]) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it("publicOrigin がリクエスト由来の別ホストでも、メール本文にそのホストもリンクも入らない（#106）", async () => {
    const f = await setup();
    await seedOwnerParticipant(f);
    const service = createShareCommentServiceFromApiDeps(
      f.deps(ALICE_SESSION, ALICE, {
        publicOrigin: "https://evil.example",
      }),
    );
    const access = await service.resolveAccess(
      { kind: "token", token: f.commentToken },
      { requireActor: true },
    );
    if (!access.ok) throw new Error(access.reason);
    await service.createThread(access.value, {
      nodeId: 1,
      body: "@所有者 見て",
    });
    expect(f.sends.length).toBeGreaterThanOrEqual(1);
    for (const send of f.sends) {
      expect(send.text).not.toContain("evil.example");
      expect(send.text).not.toContain(`/share/${f.commentToken}`);
    }
  });

  it("メンション通知は所有者 API で初回登録・変更した宛先に届く", async () => {
    const f = await setup();
    await seedOwnerParticipant(f);
    const service = createShareNotificationServiceFromApiDeps(f.deps(ALICE_SESSION, ALICE));
    const mention = (commentId: string) => service.notifyForMentions({
      sharedMapId: f.sharedMapId,
      threadId: "t-owner",
      commentId,
      actorUserId: ALICE_ID,
      actorName: "Alice",
      body: "@所有者 見て",
    });
    expect((await mention("c2")).ok).toBe(true);
    expect(f.sends[0]?.text).toBe("メンション\nアプリで確認");
    const changed = { ...OWNER_SESSION, email: "changed@example.com" };
    const response = await handleListShareMaps(
      new Request("http://localhost/api/share/maps"),
      f.deps(changed, OWNER_COMMENTER),
    );
    expect(response.status).toBe(200);
    expect((await mention("c3")).ok).toBe(true);
    expect(f.sends.map((send) => send.to)).toEqual([OWNER_EMAIL, changed.email]);
  });

  it("共有解除は share_notifications を消すが share_user_emails と share_notification_prefs は消さない", async () => {
    const f = await setup();
    await f.emailStore.upsert({
      userId: OWNER_ID,
      email: OWNER_EMAIL,
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    await f.emailStore.upsert({
      userId: ALICE_ID,
      email: ALICE_EMAIL,
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    await f.prefsStore.upsertPrefs(
      ALICE_ID,
      { mutedAll: true, emailEnabled: false },
      "2026-12-01T00:00:00.000Z",
    );
    await f.notificationStore.insertMany([
      {
        id: "n1",
        sharedMapId: f.sharedMapId,
        recipientUserId: ALICE_ID,
        actorUserId: OWNER_ID,
        actorName: "所有者",
        kind: "reply",
        threadId: "t1",
        commentId: "c1",
        summary: "要約",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ]);

    const response = await handleDeleteShareMap(
      new Request(`http://localhost/api/share/maps/${f.sharedMapId}`, {
        method: "DELETE",
      }),
      f.sharedMapId,
      f.deps(OWNER_SESSION, OWNER_COMMENTER),
    );
    expect(response.status).toBe(200);
    expect(f.notificationStore.rows).toEqual([]);
    // 解除で notifications は消えるが emails / prefs は残り、DELETE も走らない
    expect(
      f.emailStore.rows.map((r) => ({ userId: r.userId, email: r.email })),
    ).toEqual([
      { userId: OWNER_ID, email: OWNER_EMAIL },
      { userId: ALICE_ID, email: ALICE_EMAIL },
    ]);
    expect(
      f.prefsStore.rows.map((r) => ({
        userId: r.userId,
        mutedAll: r.prefs.mutedAll,
        emailEnabled: r.prefs.emailEnabled,
      })),
    ).toEqual([
      { userId: ALICE_ID, mutedAll: true, emailEnabled: false },
    ]);
  });
});

// client/src/app/api/share/__tests__/routes.test.ts の configuredEnv と同じ値
const configuredEnv: Record<string, string | undefined> = {
  NODE_ENV: "test",
  CF_SHARE_TOKEN_SECRET: "test-token-secret",
  CF_SHARE_ACCOUNT_ID: "account",
  CF_SHARE_API_TOKEN: "test-api-token",
  CF_SHARE_D1_DATABASE_ID: "database",
  CF_SHARE_R2_ACCESS_KEY_ID: "test-access-key",
  CF_SHARE_R2_SECRET_ACCESS_KEY: "test-secret-key",
  CF_SHARE_R2_BUCKET: "bucket",
  CF_SHARE_R2_ENDPOINT: "https://r2.example.test",
};

describe("createShareApiDepsFromEnv の trustedClientIp（#104・L-060）", () => {
  it("TRUSTED_IP_HEADER: cf-connecting-ip なら trustedClientIp は single の cf-connecting-ip", () => {
    const deps = createShareApiDepsFromEnv({
      ...configuredEnv,
      TRUSTED_IP_HEADER: "cf-connecting-ip",
    });
    expect(deps).not.toBeNull();
    expect(deps?.trustedClientIp).toEqual({
      kind: "single",
      header: "cf-connecting-ip",
    });
  });

  it("TRUSTED_IP_HEADER: x-forwarded-for と TRUSTED_PROXY_HOPS: 2 なら forwarded-for の hops 2", () => {
    const deps = createShareApiDepsFromEnv({
      ...configuredEnv,
      TRUSTED_IP_HEADER: "x-forwarded-for",
      TRUSTED_PROXY_HOPS: "2",
    });
    expect(deps?.trustedClientIp).toEqual({ kind: "forwarded-for", hops: 2 });
  });

  it("TRUSTED_IP_HEADER が無ければ trustedClientIp は none", () => {
    const deps = createShareApiDepsFromEnv(configuredEnv);
    expect(deps).not.toBeNull();
    expect(deps?.trustedClientIp).toEqual({ kind: "none" });
  });
});

describe("createShareApiDepsFromEnv の publicOrigin（#106・L-060）", () => {
  const evilRequest = () =>
    new Request("https://evil.example/api/share/maps/x/comments");

  it("env の origin が無ければ publicOrigin はリクエストの origin のまま", () => {
    const deps = createShareApiDepsFromEnv(configuredEnv, evilRequest());
    expect(deps).not.toBeNull();
    expect(deps?.publicOrigin).toBe("https://evil.example");
  });

  it("CF_SHARE_PUBLIC_ORIGIN があれば publicOrigin はその origin", () => {
    const deps = createShareApiDepsFromEnv(
      { ...configuredEnv, CF_SHARE_PUBLIC_ORIGIN: "https://share.example/" },
      evilRequest(),
    );
    expect(deps?.publicOrigin).toBe("https://share.example");
  });
});

it("共有 API の本番依存に共同編集管理を接続し、Worker 設定不足なら切断成功を返さない", async () => {
  const deps = createShareApiDepsFromEnv(configuredEnv);
  expect(deps?.collab?.store.blockStarts).toEqual(expect.any(Function));
  await expect(deps?.collab?.room.revokeLink("session", "link"))
    .resolves.toEqual({ ok: false, reason: "revoke-failed" });
});

const mockSessionFromAuth = jest.fn();
jest.mock("@/server/common/sessionFromAuth", () => ({
  sessionFromAuth: () => mockSessionFromAuth(),
}));
jest.mock("@/server/common/shareConfig", () => ({
  ...jest.requireActual("@/server/common/shareConfig"),
  createShareClientsFromConfig: jest.fn(() => unusedClients()),
}));

it("getSession は sessionFromAuth を 1 回だけ経由する", async () => {
  mockSessionFromAuth.mockClear().mockResolvedValueOnce(null);
  const deps = createShareApiDepsFromEnv(configuredEnv);
  await expect(deps?.getSession()).resolves.toBeNull();
  expect(mockSessionFromAuth).toHaveBeenCalledTimes(1);
});

it("本番の所有者 API は許可時に初回・変更後の宛先を保存し、429 では SQL を発行しない", async () => {
  // プロセス共有の枠を使い切るため、このテスト専用の利用者にする。
  const userId = "sub-owner-email-rate-limit";
  const { d1, db, calls } = createSqliteShareD1(["shared_maps", "share_user_emails"]);
  const clients = jest.mocked(createShareClientsFromConfig);
  mockSessionFromAuth.mockClear();
  async function listMaps(email: string) {
    mockSessionFromAuth.mockResolvedValueOnce({ ...OWNER_SESSION, userId, email });
    clients.mockReturnValueOnce({ d1, r2: unusedClients().r2 });
    const deps = createShareApiDepsFromEnv(configuredEnv);
    if (!deps) throw new Error("共有 API の設定不足");
    return handleListShareMaps(new Request("http://localhost/api/share/maps"), deps);
  }
  try {
    const saved = db.prepare("SELECT email FROM share_user_emails WHERE user_id = ?");
    expect((await listMaps(OWNER_EMAIL)).status).toBe(200);
    expect(saved.get(userId)).toEqual({ email: OWNER_EMAIL });
    const changed = "changed@example.com";
    for (let i = 1; i < SHARE_OWNER_RATE_LIMIT.limit; i++) {
      expect((await listMaps(changed)).status).toBe(200);
    }
    expect(saved.get(userId)).toEqual({ email: changed });
    expect(calls.filter(({ sql }) => sql.includes("share_user_emails")))
      .toHaveLength(SHARE_OWNER_RATE_LIMIT.limit);
    calls.length = 0;
    expect((await listMaps("blocked@example.com")).status).toBe(429);
    expect(calls).toEqual([]);
    expect(mockSessionFromAuth).toHaveBeenCalledTimes(SHARE_OWNER_RATE_LIMIT.limit + 1);
  } finally {
    db.close();
  }
});
