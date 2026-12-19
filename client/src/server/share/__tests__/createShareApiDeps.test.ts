/** @jest-environment node */

import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import {
  createShareApiDepsFromEnv,
  createShareCommentServiceFromApiDeps,
  createShareNotificationServiceFromApiDeps,
} from "@/server/share/createShareApiDeps";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import {
  handleCreateCommentThread,
  handleListCommentThreads,
} from "@/server/share/handleShareCommentsApi";
import {
  handleListCommentParticipants,
  handleListShareNotifications,
} from "@/server/share/handleShareNotificationsApi";
import { handleDeleteShareMap, handleListShareMaps } from "@/server/share/handleShareApi";
import { wrapShareProvidersWithEmailUpsert } from "@/server/share/shareEmailUpsertProviders";
import { createShareNotificationService } from "@/server/share/shareNotificationService";
import { createShareRateLimiter, SHARE_COMMENT_WRITE_RATE_LIMIT, SHARE_OWNER_RATE_LIMIT, SHARE_VIEW_RATE_LIMIT } from "@/server/share/shareRateLimit";
import { createShareService } from "@/server/share/shareService";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";
import { createMemoryShareUserEmailStore } from "@/server/share/testing/memoryShareUserEmailStore";
import { createMemoryShareNotificationPrefsStore } from "@/server/share/testing/memoryShareNotificationPrefsStore";
import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import { createTestNode } from "@/testing/createTestNode";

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

describe("createShareApiDeps wiring（email・shareUrl）", () => {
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
        d1: clients.d1,
        r2: clients.r2,
        tokenSecret: SECRET,
        publicOrigin: "https://app.example",
        emailLinkOrigin: "https://app.example",
        trustedClientIp: { kind: "none" },
        store,
        commentStore,
        notificationStore,
        emailStore,
        prefsStore,
        emailSender,
        ownerRateLimiter: createShareRateLimiter(SHARE_OWNER_RATE_LIMIT),
        viewRateLimiter: createShareRateLimiter(SHARE_VIEW_RATE_LIMIT),
        commentWriteRateLimiter: createShareRateLimiter(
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
    await f.emailStore.upsert({
      userId: OWNER_ID,
      email: OWNER_EMAIL,
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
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

  it("upsert 失敗でも API Result は ok のまま", async () => {
    const f = await setup();
    const failing = createMemoryShareUserEmailStore({ failOnce: ["upsert"] });
    const response = await handleListShareMaps(
      new Request("http://localhost/api/share/maps"),
      f.deps(OWNER_SESSION, OWNER_COMMENTER, { emailStore: failing }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    expect(failing.rows).toEqual([]);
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
    expect(
      f.emailStore.rows.map((r) => r.email),
    ).not.toContain("injected@evil.com");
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

  it("トークン経路のコメント書込みは notify に shareUrl を渡し、所有者経路は渡さない", async () => {
    const f = await setup();
    const notifyCalls: Array<{ shareUrl?: string | null }> = [];
    const baseNotification = createShareNotificationService({
      commentStore: f.commentStore,
      notificationStore: f.notificationStore,
      emailDirectory: f.emailStore,
      emailSender: f.emailSender,
      createId: () => `n-${f.sends.length + 1}`,
      nowIso: () => "2026-12-01T12:00:00.000Z",
    });
    const spyNotification = {
      ...baseNotification,
      async notifyForMentions(args: {
        shareUrl?: string | null;
        body: string;
        sharedMapId: string;
        threadId: string;
        commentId: string;
        actorUserId: string;
        actorName: string;
      }) {
        notifyCalls.push({ shareUrl: args.shareUrl });
        return baseNotification.notifyForMentions(args);
      },
    };

    // トークン経路
    const tokenDeps = f.deps(ALICE_SESSION, ALICE, {
      notificationService: spyNotification,
    });
    // createShareCommentServiceFromApiDeps 経由で emailLinkOrigin が渡ることを確認
    const tokenService = createShareCommentServiceFromApiDeps(tokenDeps);
    const tokenAccess = await tokenService.resolveAccess(
      { kind: "token", token: f.commentToken },
      { requireActor: true },
    );
    if (!tokenAccess.ok) throw new Error(tokenAccess.reason);
    expect(tokenAccess.value.shareUrl).toBe(
      `https://app.example/share/${f.commentToken}`,
    );
    await tokenService.createThread(tokenAccess.value, {
      nodeId: 1,
      body: "token path",
    });
    expect(notifyCalls.at(-1)?.shareUrl).toBe(
      `https://app.example/share/${f.commentToken}`,
    );

    // 所有者経路
    notifyCalls.length = 0;
    const ownerDeps = f.deps(OWNER_SESSION, OWNER_COMMENTER, {
      notificationService: spyNotification,
    });
    const ownerService = createShareCommentServiceFromApiDeps(ownerDeps);
    const ownerAccess = await ownerService.resolveAccess(
      { kind: "owner", sharedMapId: f.sharedMapId },
      { requireActor: true },
    );
    if (!ownerAccess.ok) throw new Error(ownerAccess.reason);
    expect(ownerAccess.value.shareUrl).toBeNull();
    await ownerService.createThread(ownerAccess.value, {
      nodeId: 1,
      body: "owner path",
    });
    expect(notifyCalls.at(-1)?.shareUrl ?? null).toBeNull();
  });

  it("emailLinkOrigin が null なら publicOrigin がリクエスト由来の別ホストでも、メール本文にそのホストもリンクも入らない（#106）", async () => {
    const f = await setup();
    await seedOwnerParticipant(f);
    const service = createShareCommentServiceFromApiDeps(
      f.deps(ALICE_SESSION, ALICE, {
        publicOrigin: "https://evil.example",
        emailLinkOrigin: null,
      }),
    );
    const access = await service.resolveAccess(
      { kind: "token", token: f.commentToken },
      { requireActor: true },
    );
    if (!access.ok) throw new Error(access.reason);
    expect(access.value.shareUrl).toBeNull();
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

  it("emailLinkOrigin があれば、メール本文のリンクはその origin（#106）", async () => {
    const f = await setup();
    await seedOwnerParticipant(f);
    const service = createShareCommentServiceFromApiDeps(
      f.deps(ALICE_SESSION, ALICE, {
        publicOrigin: "https://evil.example",
        emailLinkOrigin: "https://share.example",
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
    expect(f.sends[0]?.text).toContain(
      `https://share.example/share/${f.commentToken}`,
    );
    expect(f.sends[0]?.text).not.toContain("evil.example");
  });

  it("notification service に directory・sender が注入される", async () => {
    const f = await setup();
    await f.emailStore.upsert({
      userId: OWNER_ID,
      email: OWNER_EMAIL,
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    // Alice がメンションで所有者へ通知 → send が呼ばれる
    const deps = f.deps(ALICE_SESSION, ALICE);
    const service = createShareNotificationServiceFromApiDeps(deps);
    // スレッド＋コメントを用意
    await f.commentStore.insertThreadWithinLimits({
      id: "t1",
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
      id: "c1",
      threadId: "t1",
      sharedMapId: f.sharedMapId,
      authorUserId: OWNER_ID,
      authorName: "所有者",
      body: "先",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    const result = await service.notifyForMentions({
      sharedMapId: f.sharedMapId,
      threadId: "t1",
      commentId: "c2",
      actorUserId: ALICE_ID,
      actorName: "Alice",
      body: "@所有者 見て",
      shareUrl: `https://app.example/share/${f.commentToken}`,
    });
    expect(result.ok).toBe(true);
    expect(f.sends.length).toBeGreaterThanOrEqual(1);
    expect(f.sends[0]?.to).toBe(OWNER_EMAIL);
    expect(f.sends[0]?.text).toContain(
      `https://app.example/share/${f.commentToken}`,
    );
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
    await f.notificationStore.insert({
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
    });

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

describe("createShareApiDepsFromEnv の emailLinkOrigin（#106・L-060）", () => {
  const evilRequest = () =>
    new Request("https://evil.example/api/share/maps/x/comments");

  it("env の origin が無ければ emailLinkOrigin は null で、publicOrigin はリクエストの origin のまま", () => {
    const deps = createShareApiDepsFromEnv(configuredEnv, evilRequest());
    expect(deps).not.toBeNull();
    expect(deps?.emailLinkOrigin).toBeNull();
    expect(deps?.publicOrigin).toBe("https://evil.example");
  });

  it("CF_SHARE_PUBLIC_ORIGIN があれば emailLinkOrigin はその origin", () => {
    const deps = createShareApiDepsFromEnv(
      { ...configuredEnv, CF_SHARE_PUBLIC_ORIGIN: "https://share.example/" },
      evilRequest(),
    );
    expect(deps?.emailLinkOrigin).toBe("https://share.example");
  });
});

it("共有 API の本番依存に共同編集管理を接続し、Worker 設定不足なら切断成功を返さない", async () => {
  const deps = createShareApiDepsFromEnv(configuredEnv);
  expect(deps?.collab?.store.blockStarts).toEqual(expect.any(Function));
  await expect(deps?.collab?.room.revokeLink("session", "link"))
    .resolves.toEqual({ ok: false, reason: "revoke-failed" });
});
