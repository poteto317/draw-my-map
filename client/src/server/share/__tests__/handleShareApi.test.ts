/** @jest-environment node */
import { createHash } from "node:crypto";
import * as Y from "yjs";

import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";
import { createMemoryCollabRoomClient } from "@/server/collab/testing/memoryCollabRoomClient";
import { encodeDocumentJson } from "@/server/collab/collabDocumentCodec";
import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import type { ShareSession } from "@/domain/share/shareSession";
import { tokenHash } from "@/domain/share/tokenHash";
import type { TrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
import {
  handleCreateShareLink,
  handleCreateShareMap,
  handleDeleteShareMap,
  handleListShareMaps,
  handlePublishShareMap,
  handleReissueShareLink,
  handleRevokeShareLink,
  handleViewShare,
} from "@/server/share/handleShareApi";
import type { ShareApiDeps } from "@/server/share/shareApiDeps";
import { DEFAULT_MAX_JSON_BODY_BYTES } from "@/server/common/jsonBody";
import {
  createCloudflareShareCommentStore,
  type ShareCommentStore,
} from "@/server/share/shareCommentStore";
import { createCloudflareShareNotificationStore } from "@/server/share/shareNotificationStore";
import { createCloudflareShareStore } from "@/server/share/shareStore";
import { createFixedWindowRateLimiter, type FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import { SHARE_OWNER_RATE_LIMIT, SHARE_VIEW_RATE_LIMIT } from "@/server/share/shareRatePolicy";
import { createShareService } from "@/server/share/shareService";
import { shareResultResponse, SHARE_VIEW_CACHE_CONTROL } from "@/server/share/shareResponses";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";
import { D1QueryError } from "@/server/common/d1Client";
import { createTestNode } from "@/testing/createTestNode";

const OWNER: ShareSession = { userId: "user-1", email: "a@example.com", displayName: null };
const OTHER: ShareSession = { userId: "user-2", email: "b@example.com", displayName: null };
const SECRET = "test-token-secret";
// env の読み取り（readTrustedClientIpConfig）はハンドラーのテストに持ち込まず、設定の値を直接渡す
const TRUST_CF: TrustedClientIpConfig = { kind: "single", header: "cf-connecting-ip" };

/** take に渡ったキーを記録し、判定は元の制限器（1 分 limit 回）へ委ねる */
function recordingViewLimiter(limit: number): FixedWindowRateLimiter & { keys: string[] } {
  const inner = createFixedWindowRateLimiter({ limit, windowMs: 60_000 });
  const keys: string[] = [];
  return {
    keys,
    take(key) {
      keys.push(key);
      return inner.take(key);
    },
    size: () => inner.size(),
  };
}

function ipKeys(limiter: { keys: string[] }): string[] {
  return limiter.keys.filter((key) => key.startsWith("view:ip:"));
}

function viewRequest(token: string, headers: Record<string, string>): Request {
  return new Request(`http://localhost/api/share/view/${token}`, {
    method: "GET",
    headers,
  });
}

function validDocumentJson(): string {
  return serializeMapDocument(
    createMapDocument(
      [
        createTestNode({
          id: 1,
          parentId: null,
          x: 0,
          y: 0,
          width: 160,
          height: 64,
          label: "根",
          importance: "high",
        }),
      ],
      "manual",
    ),
  );
}

function deps(overrides: Partial<ShareApiDeps> & { session?: ShareSession } = {}): ShareApiDeps {
  const clients = unusedClients();
  const { session = OWNER, ...rest } = overrides;
  return {
    getSession: async () => session,
    getCommenter: async () =>
      session ? { userId: session.userId, displayName: null } : null,
    d1: clients.d1,
    r2: clients.r2,
    tokenSecret: SECRET,
    publicOrigin: "http://localhost:3000",
    trustedClientIp: { kind: "none" },
    store: createMemoryShareStore(),
    commentStore: createMemoryShareCommentStore(),
    notificationStore: createMemoryShareNotificationStore(),
    // テストごとに新しい窓にする（プロセス共有の limiter をテスト間で使い切らない）
    ownerRateLimiter: createFixedWindowRateLimiter(SHARE_OWNER_RATE_LIMIT),
    viewRateLimiter: createFixedWindowRateLimiter(SHARE_VIEW_RATE_LIMIT),
    createId: (() => {
      let n = 0;
      return () => `id-${++n}`;
    })(),
    createToken: (() => {
      let n = 0;
      return () => `token-${++n}`;
    })(),
    nowIso: () => "2026-11-26T00:00:00.000Z",
    ...rest,
  };
}

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createShare(d: ShareApiDeps = deps()) {
  const response = await handleCreateShareMap(
    jsonRequest("http://localhost/api/share/maps", "POST", {
      localMapId: "local-1",
      title: "地図",
      documentJson: validDocumentJson(),
    }),
    d,
  );
  expect(response.status).toBe(200);
  return response.json() as Promise<{
    ok: true;
    value: {
      sharedMapId: string;
      link: { linkId: string; url: string; token: string; permission: string };
    };
  }>;
}

describe("Share API 契約", () => {
  it("未ログインの所有者 API は 401 ShareResult", async () => {
    const d = deps({ session: null });
    const list = await handleListShareMaps(jsonRequest("http://localhost/api/share/maps", "GET"), d);
    expect(list.status).toBe(401);
    expect(await list.json()).toEqual({ ok: false, reason: "unauthenticated" });

    const create = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "x",
        title: "t",
        documentJson: validDocumentJson(),
      }),
      d,
    );
    expect(create.status).toBe(401);
  });

  it("GET/POST /api/share/maps で一覧と初回共有（CreateShareValue）を返す", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);
    expect(created).toEqual({
      ok: true,
      value: {
        sharedMapId: "id-1",
        link: {
          linkId: "id-3",
          url: "http://localhost:3000/share/token-1",
          token: "token-1",
          permission: "view",
        },
      },
    });

    const list = await handleListShareMaps(jsonRequest("http://localhost/api/share/maps", "GET"), d);
    expect(list.status).toBe(200);
    const listed = await list.json();
    expect(listed.ok).toBe(true);
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0].id).toBe("id-1");
    expect(listed.value[0].links[0].expiresAt).toBeNull();
  });

  it("同一 owner+localMapId の再 create は 409 already-exists（孤児二重作成を防ぐ）", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const first = await createShare(d);
    expect(first.ok).toBe(true);

    const second = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "local-1",
        title: "地図（再）",
        documentJson: validDocumentJson(),
      }),
      d,
    );
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ ok: false, reason: "already-exists" });

    const maps = await store.listMapsByOwner(OWNER!.userId);
    expect(maps).toHaveLength(1);
    expect(maps[0].id).toBe(first.value.sharedMapId);
  });

  it("他者の shared_maps / share_links 操作は 404", async () => {
    const store = createMemoryShareStore();
    const ownerDeps = deps({ store, session: OWNER });
    const created = await createShare(ownerDeps);

    const otherDeps = deps({ store, session: OTHER });
    const publish = await handlePublishShareMap(
      jsonRequest("http://localhost/api/share/maps/x/publish", "POST", {
        documentJson: validDocumentJson(),
      }),
      created.value.sharedMapId,
      otherDeps,
    );
    expect(publish.status).toBe(404);
    expect(await publish.json()).toEqual({ ok: false, reason: "not-found" });

    const revoke = await handleRevokeShareLink(
      jsonRequest("http://localhost/api/share/links/x/revoke", "POST"),
      created.value.link.linkId,
      otherDeps,
    );
    expect(revoke.status).toBe(404);

    const reissue = await handleReissueShareLink(
      jsonRequest("http://localhost/api/share/links/x/reissue", "POST"),
      created.value.link.linkId,
      otherDeps,
    );
    expect(reissue.status).toBe(404);

    const del = await handleDeleteShareMap(
      jsonRequest("http://localhost/api/share/maps/x", "DELETE"),
      created.value.sharedMapId,
      otherDeps,
    );
    expect(del.status).toBe(404);
  });

  describe.each([
    [
      "publish",
      (d: ShareApiDeps, mapId: string) =>
        handlePublishShareMap(
          jsonRequest("http://localhost/api/share/maps/x/publish", "POST", {
            documentJson: validDocumentJson(),
          }),
          mapId,
          d,
        ),
    ],
    [
      "createLink",
      (d: ShareApiDeps, mapId: string) =>
        handleCreateShareLink(
          jsonRequest("http://localhost/api/share/maps/x/links", "POST", { permission: "view" }),
          mapId,
          d,
        ),
    ],
    [
      "revokeLink",
      (d: ShareApiDeps, _mapId: string, linkId: string) =>
        handleRevokeShareLink(
          jsonRequest("http://localhost/api/share/links/x/revoke", "POST"),
          linkId,
          d,
        ),
    ],
    [
      "reissueLink",
      (d: ShareApiDeps, _mapId: string, linkId: string) =>
        handleReissueShareLink(
          jsonRequest("http://localhost/api/share/links/x/reissue", "POST"),
          linkId,
          d,
        ),
    ],
    [
      "deleteShare",
      (d: ShareApiDeps, mapId: string) =>
        handleDeleteShareMap(jsonRequest("http://localhost/api/share/maps/x", "DELETE"), mapId, d),
    ],
  ])("所有者の確認: %s", (_name, call) => {
    it.each([
      ["未ログインは 401 でストアを読まない", null, 401, "unauthenticated", 0],
      ["他人のものは 404", OTHER, 404, "not-found", 1],
    ] as const)("%s", async (_case, session, status, reason, mapReads) => {
      const store = createMemoryShareStore();
      const created = await createShare(deps({ store }));
      const { sharedMapId, link } = created.value;
      const getMap = jest.spyOn(store, "getMap");
      const getLink = jest.spyOn(store, "getLink");

      const response = await call(deps({ store, session }), sharedMapId, link.linkId);

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ ok: false, reason });
      expect(getMap).toHaveBeenCalledTimes(mapReads);
      if (session === null) expect(getLink).not.toHaveBeenCalled();
    });
  });

  it("壊れた documentJson / expires_at 指定は 400", async () => {
    const d = deps();
    const badDoc = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "l",
        title: "t",
        documentJson: "{not-json",
      }),
      d,
    );
    expect(badDoc.status).toBe(400);
    expect(await badDoc.json()).toEqual({ ok: false, reason: "invalid-document" });

    const withExpiry = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "l",
        title: "t",
        documentJson: validDocumentJson(),
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
      d,
    );
    expect(withExpiry.status).toBe(400);
    expect(await withExpiry.json()).toEqual({ ok: false, reason: "invalid-request" });
  });

  it("publish / links / revoke / reissue / view の成功契約", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);

    const published = await handlePublishShareMap(
      jsonRequest("http://localhost/api/share/maps/id/publish", "POST", {
        documentJson: validDocumentJson(),
      }),
      created.value.sharedMapId,
      d,
    );
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({
      ok: true,
      value: { revisionId: expect.any(String) },
    });

    const linked = await handleCreateShareLink(
      jsonRequest("http://localhost/api/share/maps/id/links", "POST", {}),
      created.value.sharedMapId,
      d,
    );
    expect(linked.status).toBe(200);
    const linkBody = await linked.json();
    expect(linkBody.ok).toBe(true);
    expect(linkBody.value.url).toContain("/share/");
    expect(linkBody.value.token).toBeTruthy();

    const viewOk = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${created.value.link.token}`, "GET"),
      created.value.link.token,
      d,
    );
    expect(viewOk.status).toBe(200);
    const viewed = await viewOk.json();
    expect(viewed.ok).toBe(true);
    expect(typeof viewed.value.documentJson).toBe("string");

    const reissued = await handleReissueShareLink(
      jsonRequest("http://localhost/api/share/links/id/reissue", "POST"),
      created.value.link.linkId,
      d,
    );
    expect(reissued.status).toBe(200);
    const newLink = await reissued.json();
    expect(newLink.ok).toBe(true);
    expect(newLink.value.token).not.toBe(created.value.link.token);

    const oldView = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${created.value.link.token}`, "GET"),
      created.value.link.token,
      d,
    );
    expect(oldView.status).toBe(404);

    const newView = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${newLink.value.token}`, "GET"),
      newLink.value.token,
      d,
    );
    expect(newView.status).toBe(200);

    await handleRevokeShareLink(
      jsonRequest("http://localhost/api/share/links/id/revoke", "POST"),
      newLink.value.linkId,
      d,
    );
    const revokedView = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${newLink.value.token}`, "GET"),
      newLink.value.token,
      d,
    );
    expect(revokedView.status).toBe(404);
    expect(await revokedView.json()).toEqual({ ok: false, reason: "not-found" });
  });

  it("不明トークンと失効は HTTP 404", async () => {
    const d = deps();
    const miss = await handleViewShare(
      jsonRequest("http://localhost/api/share/view/nope", "GET"),
      "nope",
      d,
    );
    expect(miss.status).toBe(404);
  });

  it("GET view は成功・404 とも Cache-Control: private, no-store と Referrer-Policy: no-referrer", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);

    const ok = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${created.value.link.token}`, "GET"),
      created.value.link.token,
      d,
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe(SHARE_VIEW_CACHE_CONTROL);
    expect(ok.headers.get("Referrer-Policy")).toBe("no-referrer");

    const miss = await handleViewShare(
      jsonRequest("http://localhost/api/share/view/missing-token", "GET"),
      "missing-token",
      d,
    );
    expect(miss.status).toBe(404);
    expect(miss.headers.get("Cache-Control")).toBe(SHARE_VIEW_CACHE_CONTROL);
    expect(miss.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("viewByToken で contentSha256 不一致は storage-error（文書を返さない）", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);
    const map = await store.getMap(created.value.sharedMapId);
    expect(map?.currentRevisionId).toBeTruthy();
    const revision = await store.getRevision(map!.currentRevisionId!);
    expect(revision).not.toBeNull();

    await store.putDocument(revision!.r2Key, new TextEncoder().encode('{"tampered":true}'));

    const view = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${created.value.link.token}`, "GET"),
      created.value.link.token,
      d,
    );
    expect(view.status).toBe(502);
    expect(await view.json()).toEqual({ ok: false, reason: "storage-error" });
  });

  it("未共有（revision 無し）への追加リンクは拒否", async () => {
    const store = createMemoryShareStore();
    await store.insertMap({
      id: "map-unpub",
      ownerUserId: OWNER!.userId,
      localMapId: "l",
      title: "t",
      currentRevisionId: null,
      createdAt: "2026-11-26T00:00:00.000Z",
      updatedAt: "2026-11-26T00:00:00.000Z",
    });
    const d = deps({ store });
    const response = await handleCreateShareLink(
      jsonRequest("http://localhost/api/share/maps/map-unpub/links", "POST", {}),
      "map-unpub",
      d,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, reason: "not-published" });
  });

  it("DELETE は失効→current null→R2削除→DB削除の順で成功する", async () => {
    const store = createMemoryShareStore();
    const order: string[] = [];
    let recording = false;
    const wrapped: typeof store = {
      ...store,
      async revokeAllLinksByMap(id, at) {
        if (recording) order.push("revoke");
        return store.revokeAllLinksByMap(id, at);
      },
      async setCurrentRevision(id, rev, at) {
        if (recording) order.push(`current:${rev}`);
        return store.setCurrentRevision(id, rev, at);
      },
      async deleteDocument(key) {
        if (recording) order.push(`r2:${key}`);
        return store.deleteDocument(key);
      },
      async deleteLinksByMap(id) {
        if (recording) order.push("db-links");
        return store.deleteLinksByMap(id);
      },
      async deleteRevisionsByMap(id) {
        if (recording) order.push("db-revisions");
        return store.deleteRevisionsByMap(id);
      },
      async deleteMap(id) {
        if (recording) order.push("db-map");
        return store.deleteMap(id);
      },
    };
    const d = deps({ store: wrapped });
    const created = await createShare(d);
    recording = true;
    const response = await handleDeleteShareMap(
      jsonRequest("http://localhost/api/share/maps/id", "DELETE"),
      created.value.sharedMapId,
      d,
    );
    expect(response.status).toBe(200);
    expect(order[0]).toBe("revoke");
    expect(order[1]).toBe("current:null");
    expect(order.some((s) => s.startsWith("r2:"))).toBe(true);
    expect(order.indexOf("db-map")).toBeGreaterThan(order.indexOf("db-revisions"));
    expect(await store.getMap(created.value.sharedMapId)).toBeNull();
  });

  it("本文サイズ上限超過は 413 too-large", async () => {
    const d = deps({ maxBodyBytes: 64 });
    const response = await handleCreateShareMap(
      new Request("http://localhost/api/share/maps", {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": String(DEFAULT_MAX_JSON_BODY_BYTES + 1) },
        body: "x".repeat(100),
      }),
      d,
    );
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, reason: "too-large" });
  });

  it("所有者 API のレート制限超過は 429", async () => {
    const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 60_000 });
    const d = deps({ ownerRateLimiter: limiter });
    const first = await handleListShareMaps(jsonRequest("http://localhost/api/share/maps", "GET"), d);
    expect(first.status).toBe(200);
    const second = await handleListShareMaps(jsonRequest("http://localhost/api/share/maps", "GET"), d);
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ ok: false, reason: "rate-limited" });
  });

  it("view API のレート制限超過は 429（viewRateLimiter）", async () => {
    const viewRateLimiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 60_000 });
    const d = deps({ viewRateLimiter });
    const first = await handleViewShare(
      jsonRequest("http://localhost/api/share/view/tok", "GET"),
      "tok",
      d,
    );
    // 不明トークンでもレート判定は先に走る（1 回目は 404、2 回目は 429）
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      jsonRequest("http://localhost/api/share/view/tok", "GET"),
      "tok",
      d,
    );
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ ok: false, reason: "rate-limited" });
  });

  it("view API は IP の枠で拒んだら 429 で、トークンの枠は取らない", async () => {
    const keys: string[] = [];
    const viewRateLimiter: FixedWindowRateLimiter = {
      take(key) {
        keys.push(key);
        return !key.startsWith("view:ip:");
      },
      size: () => 0,
    };
    const response = await handleViewShare(
      viewRequest("tok", {}),
      "tok",
      deps({ viewRateLimiter }),
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ ok: false, reason: "rate-limited" });
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(keys).toEqual(["view:ip:unknown"]);
  });

  it("view API は異なるトークンでも同一 IP ならレート制限する", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter, trustedClientIp: TRUST_CF });
    const first = await handleViewShare(
      viewRequest("tok-a", { "cf-connecting-ip": "203.0.113.10" }),
      "tok-a",
      d,
    );
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      viewRequest("tok-b", { "cf-connecting-ip": "203.0.113.10" }),
      "tok-b",
      d,
    );
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ ok: false, reason: "rate-limited" });
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:203.0.113.10",
      "view:ip:203.0.113.10",
    ]);
  });

  it("view API は IP が違えば別バケット（token 単位制限は維持）", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter, trustedClientIp: TRUST_CF });
    const a = await handleViewShare(
      viewRequest("tok-a", { "cf-connecting-ip": "203.0.113.1" }),
      "tok-a",
      d,
    );
    expect(a.status).toBe(404);
    // トークンも変え、IP の枠だけで許可／429 が決まるようにする
    const b = await handleViewShare(
      viewRequest("tok-b", { "cf-connecting-ip": "203.0.113.2" }),
      "tok-b",
      d,
    );
    expect(b.status).toBe(404);
    // 新しい IP でも、同じトークン（tok-a）は token 側の枠で 429
    const c = await handleViewShare(
      viewRequest("tok-a", { "cf-connecting-ip": "203.0.113.3" }),
      "tok-a",
      d,
    );
    expect(c.status).toBe(429);
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:203.0.113.1",
      "view:ip:203.0.113.2",
      "view:ip:203.0.113.3",
    ]);
  });

  it("view API は既定（none）では cf-connecting-ip・x-forwarded-for を毎回変えても同じ IP の枠に当たり 429", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter });
    const first = await handleViewShare(
      viewRequest("tok-a", {
        "cf-connecting-ip": "203.0.113.21",
        "x-forwarded-for": "198.51.100.31",
      }),
      "tok-a",
      d,
    );
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      viewRequest("tok-b", {
        "cf-connecting-ip": "203.0.113.22",
        "x-forwarded-for": "198.51.100.32",
      }),
      "tok-b",
      d,
    );
    expect(second.status).toBe(429);
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:unknown",
      "view:ip:unknown",
    ]);
  });

  it("view API は設定 cf-connecting-ip なら x-forwarded-for だけを変えても同じ IP の枠に当たり 429", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter, trustedClientIp: TRUST_CF });
    const first = await handleViewShare(
      viewRequest("tok-a", {
        "cf-connecting-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.41",
      }),
      "tok-a",
      d,
    );
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      viewRequest("tok-b", {
        "cf-connecting-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.42",
      }),
      "tok-b",
      d,
    );
    expect(second.status).toBe(429);
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:203.0.113.10",
      "view:ip:203.0.113.10",
    ]);
  });

  it("d1/r2 は deps 経由で注入され、store 未指定時に createCloudflareShareStore 経路を使う", async () => {
    const clients = unusedClients();
    clients.d1.exec.mockResolvedValue({ results: [], meta: undefined });
    const d: ShareApiDeps = {
      getSession: async () => OWNER,
      getCommenter: async () => ({ userId: OWNER.userId, displayName: null }),
      d1: clients.d1,
      r2: clients.r2,
      tokenSecret: SECRET,
      publicOrigin: "http://localhost:3000",
      trustedClientIp: { kind: "none" },
      // store なし → d1 が呼ばれる
    };
    const response = await handleListShareMaps(
      jsonRequest("http://localhost/api/share/maps", "GET"),
      d,
    );
    expect(response.status).toBe(200);
    expect(clients.d1.exec).toHaveBeenCalled();
  });
});

describe("Share API 部分失敗", () => {
  it("初回共有で R2 失敗時は成功応答も行も残さない", async () => {
    const store = createMemoryShareStore();
    const flaky: typeof store = {
      ...store,
      async putDocument() {
        throw new Error("r2-down");
      },
    };
    const response = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "l",
        title: "t",
        documentJson: validDocumentJson(),
      }),
      deps({ store: flaky }),
    );
    expect(response.status).toBe(502);
    expect(await store.getMap("id-1")).toBeNull();
  });

  it.each([true,false])("初回共有の確定応答が失われてもR2を保護する（確定=%s）", async committed => {
    const store = createMemoryShareStore();
    const flaky: typeof store = {
      ...store,
      async commitShare(change) {
        if (committed) await store.commitShare(change);
        throw new D1QueryError("failed");
      },
    };
    const response = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", {
        localMapId: "l", title: "t", documentJson: validDocumentJson(),
      }),
      deps({ store: flaky }),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ ok: false, reason: "storage-error" });
    expect(await store.getDocument("shares/id-1/id-2.json")).toBeTruthy();
    expect(Boolean(await store.getMap("id-1"))).toBe(committed);
  });

  it("publish 途中失敗でも旧 current_revision_id を維持する", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);
    const before = await store.getMap(created.value.sharedMapId);
    expect(before?.currentRevisionId).toBe("id-2");

    const flaky: typeof store = {
      ...store,
      async putDocument() {
        throw new Error("r2-down");
      },
    };
    const response = await handlePublishShareMap(
      jsonRequest("http://localhost/api/share/maps/id/publish", "POST", {
        documentJson: validDocumentJson(),
      }),
      created.value.sharedMapId,
      deps({ store: flaky }),
    );
    expect(response.status).toBe(502);
    const after = await store.getMap(created.value.sharedMapId);
    expect(after?.currentRevisionId).toBe("id-2");
  });
});

describe("Share API 再発行の失敗隔離", () => {
  it("新リンク insert が失敗したら旧トークンで view できる", async () => {
    const base = createMemoryShareStore();
    const d0 = deps({ store: base });
    const created = await createShare(d0);
    const oldToken = created.value.link.token;

    const flaky: ReturnType<typeof createMemoryShareStore> = {
      ...base,
      async commitShare() {
        throw new Error("boom");
      },
    };
    const fail = await handleReissueShareLink(
      jsonRequest("http://localhost/api/share/links/id/reissue", "POST"),
      created.value.link.linkId,
      deps({ store: flaky }),
    );
    expect(fail.status).toBe(502);

    const view = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${oldToken}`, "GET"),
      oldToken,
      deps({ store: base }),
    );
    expect(view.status).toBe(200);
  });

  it("差し替え拒否時は旧リンクだけを残す", async () => {
    const base = createMemoryShareStore();
    const createId = (() => {
      let n = 0;
      return () => `id-${++n}`;
    })();
    const createToken = (() => {
      let n = 0;
      return () => `token-${++n}`;
    })();
    const created = await createShare(deps({ store: base, createId, createToken }));
    const oldToken = created.value.link.token;
    const deletedIds: string[] = [];

    const flaky: ReturnType<typeof createMemoryShareStore> = {
      ...base,
      async commitShare() {
        return "storage-error";
      },
      async deleteLink(id) {
        deletedIds.push(id);
        return base.deleteLink(id);
      },
    };

    const fail = await handleReissueShareLink(
      jsonRequest("http://localhost/api/share/links/id/reissue", "POST"),
      created.value.link.linkId,
      deps({ store: flaky, createId, createToken }),
    );
    expect(fail.status).toBe(502);
    expect(deletedIds).toEqual([]);

    const oldView = await handleViewShare(
      jsonRequest(`http://localhost/api/share/view/${oldToken}`, "GET"),
      oldToken,
      deps({ store: base }),
    );
    expect(oldView.status).toBe(200);
    expect(await base.listLinksByOwner(OWNER.userId)).toHaveLength(1);
  });
});

async function createLink(d: ShareApiDeps, sharedMapId: string, body: unknown) {
  return handleCreateShareLink(
    jsonRequest(
      `http://localhost/api/share/maps/${sharedMapId}/links`,
      "POST",
      body,
    ),
    sharedMapId,
    d,
  );
}

async function viewShare(d: ShareApiDeps, token: string) {
  return handleViewShare(
    jsonRequest(`http://localhost/api/share/view/${token}`, "GET"),
    token,
    d,
  );
}

async function reissueLink(d: ShareApiDeps, linkId: string) {
  return handleReissueShareLink(
    jsonRequest(`http://localhost/api/share/links/${linkId}/reissue`, "POST"),
    linkId,
    d,
  );
}

async function listedLinks(d: ShareApiDeps) {
    const list = await handleListShareMaps(jsonRequest("http://localhost/api/share/maps", "GET"), d);
  const body = (await list.json()) as {
    ok: true;
    value: Array<{
      links: Array<{
        id: string;
        permission: string;
        revokedAt: string | null;
      }>;
    }>;
  };
  return body.value[0].links;
}

describe("Share API の comment リンク", () => {
  it("permission: comment のリンクを発行できる", async () => {
    const d = deps();
    const created = await createShare(d);
    const response = await createLink(d, created.value.sharedMapId, {
      permission: "comment",
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.value.permission).toBe("comment");
  });

  it("permission: edit のリンクを発行でき、URL は /collab/", async () => {
    const d = deps();
    const created = await createShare(d);
    const response = await createLink(d, created.value.sharedMapId, {
      permission: "edit",
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.value.permission).toBe("edit");
    expect(body.value.url).toContain("/collab/");
    expect(body.value.url).not.toContain("/share/");
  });

  it("未ログインでは permission: edit の発行も 401（成功扱いにしない）", async () => {
    const store = createMemoryShareStore();
    const ownerDeps = deps({ store });
    const created = await createShare(ownerDeps);
    const response = await createLink(
      deps({ store, session: null }),
      created.value.sharedMapId,
      { permission: "edit" },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, reason: "unauthenticated" });
    expect(await store.listLinksByOwner(OWNER.userId)).toHaveLength(1);
  });

  it("permission 省略時は view で発行する", async () => {
    const d = deps();
    const created = await createShare(d);
    const response = await createLink(d, created.value.sharedMapId, {});
    expect(response.status).toBe(200);
    expect((await response.json()).value.permission).toBe("view");
  });

  it.each<unknown>(["View", " view", "", ["comment"], 123, null, {}])(
    "permission: %p のリンク発行は 400 invalid-permission",
    async (permission) => {
      const store = createMemoryShareStore();
      const d = deps({ store });
      const created = await createShare(d);
      const response = await createLink(d, created.value.sharedMapId, {
        permission,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        ok: false,
        reason: "invalid-permission",
      });
      expect(
        await store.listLinksByOwner(OWNER.userId),
      ).toHaveLength(1);
    },
  );

  it("comment リンクを再発行すると新リンクも comment（成功値と一覧）", async () => {
    const d = deps();
    const created = await createShare(d);
    const linked = await (
      await createLink(d, created.value.sharedMapId, { permission: "comment" })
    ).json();

    const reissued = await reissueLink(d, linked.value.linkId);
    expect(reissued.status).toBe(200);
    const body = await reissued.json();
    expect(body.value.permission).toBe("comment");

    const links = await listedLinks(d);
    const fresh = links.find((link) => link.id === body.value.linkId);
    expect(fresh).toMatchObject({ permission: "comment", revokedAt: null });
  });

  it("view リンクを再発行すると新リンクも view", async () => {
    const d = deps();
    const created = await createShare(d);
    const reissued = await reissueLink(d, created.value.link.linkId);
    expect(reissued.status).toBe(200);
    const body = await reissued.json();
    expect(body.value.permission).toBe("view");
    const links = await listedLinks(d);
    expect(
      links.find((link) => link.id === body.value.linkId)?.permission,
    ).toBe("view");
  });

  it("view 応答に permission を含め、comment リンクでも文書を返す", async () => {
    const d = deps();
    const created = await createShare(d);
    const viewRes = await viewShare(d, created.value.link.token);
    expect(viewRes.status).toBe(200);
    const viewed = await viewRes.json();
    expect(viewed.value.permission).toBe("view");
    expect(typeof viewed.value.documentJson).toBe("string");

    const linked = await (
      await createLink(d, created.value.sharedMapId, { permission: "comment" })
    ).json();
    const commentRes = await viewShare(d, linked.value.token);
    expect(commentRes.status).toBe(200);
    const commentViewed = await commentRes.json();
    expect(commentViewed.value.permission).toBe("comment");
    expect(commentViewed.value.documentJson).toBe(viewed.value.documentJson);
  });

  it("edit リンクは view API で 404、再発行は edit を引き継ぎ /collab/ URL", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);
    await store.insertLink({
      id: "link-edit",
      sharedMapId: created.value.sharedMapId,
      tokenHash: tokenHash("edit-token", SECRET),
      permission: "edit",
      createdAt: "2026-11-26T00:00:00.000Z",
      revokedAt: null,
      expiresAt: null,
    });

    const viewRes = await viewShare(d, "edit-token");
    expect(viewRes.status).toBe(404);
    expect(await viewRes.json()).toEqual({ ok: false, reason: "not-found" });

    const reissued = await reissueLink(d, "link-edit");
    expect(reissued.status).toBe(200);
    const body = await reissued.json();
    expect(body.value.permission).toBe("edit");
    expect(body.value.url).toContain("/collab/");
    const links = await listedLinks(d);
    expect(links.find((link) => link.id === "link-edit")?.revokedAt).not.toBeNull();
    expect(links.find((link) => link.id === body.value.linkId)).toMatchObject({
      permission: "edit",
      revokedAt: null,
    });
  });

  it("未知の permission の行のトークンは view 404、再発行も 404 で行が変わらない", async () => {
    const store = createMemoryShareStore();
    const d = deps({ store });
    const created = await createShare(d);
    await store.insertLink({
      id: "link-admin",
      sharedMapId: created.value.sharedMapId,
      tokenHash: tokenHash("admin-token", SECRET),
      permission: "admin",
      createdAt: "2026-11-26T00:00:00.000Z",
      revokedAt: null,
      expiresAt: null,
    });

    const viewRes = await viewShare(d, "admin-token");
    expect(viewRes.status).toBe(404);
    expect(await viewRes.json()).toEqual({ ok: false, reason: "not-found" });

    const before = await store.listLinksByOwner(OWNER.userId);
    const reissued = await reissueLink(d, "link-admin");
    expect(reissued.status).toBe(404);
    expect(await reissued.json()).toEqual({ ok: false, reason: "not-found" });
    const after = await store.listLinksByOwner(OWNER.userId);
    expect(after).toEqual(before);
    expect(after.find((link) => link.id === "link-admin")?.revokedAt).toBeNull();
  });
});

async function publishShare(d: ShareApiDeps, sharedMapId: string, documentJson: string) {
  return handlePublishShareMap(
    jsonRequest(`http://localhost/api/share/maps/${sharedMapId}/publish`, "POST", { documentJson }),
    sharedMapId,
    d,
  );
}

describe("Share API が ID・トークン・時刻を作る順", () => {
  /** 作った値を順に記録する。時刻も毎回変え、取り直しを見分けられるようにする */
  function setupRecording() {
    const store = createMemoryShareStore();
    const made: string[] = [];
    const recorder = (kind: string) => {
      let n = 0;
      return () => {
        const value = `${kind}-${++n}`;
        made.push(value);
        return value;
      };
    };
    const d = deps({
      store,
      createId: recorder("id"),
      createToken: recorder("token"),
      nowIso: recorder("time"),
    });
    return { store, made, d };
  }

  /** 共有を 1 つ作り、その準備の分は記録から除く。次の値は id-4・token-2・time-2 */
  async function setupShared() {
    const { store, made, d } = setupRecording();
    const { sharedMapId, link } = (await createShare(d)).value;
    made.length = 0;
    return { store, made, d, sharedMapId, linkId: link.linkId };
  }

  function expectedRevision(id: string, sharedMapId: string, publishedAt: string) {
    const body = Buffer.from(validDocumentJson(), "utf8");
    return {
      id,
      sharedMapId,
      r2Key: `shares/${sharedMapId}/${id}.json`,
      byteSize: body.byteLength,
      contentSha256: createHash("sha256").update(body).digest("hex"),
      publishedAt,
    };
  }

  it("共有の作成は マップ・リビジョン・リンクの ID、トークン、時刻の順で、日時は 1 つの値にそろう", async () => {
    const { store, made, d } = setupRecording();
    const commit = jest.spyOn(store, "commitShare");
    const created = await createShare(d);

    expect(made).toEqual(["id-1", "id-2", "id-3", "token-1", "time-1"]);
    expect(commit.mock.calls).toEqual([
      [
        {
          owner: OWNER.userId,
          mapId: "id-1",
          initial: {
            id: "id-1",
            ownerUserId: OWNER.userId,
            localMapId: "local-1",
            title: "地図",
            currentRevisionId: null,
            createdAt: "time-1",
            updatedAt: "time-1",
          },
          revision: expectedRevision("id-2", "id-1", "time-1"),
          link: {
            id: "id-3",
            sharedMapId: "id-1",
            tokenHash: tokenHash("token-1", SECRET),
            permission: "view",
            createdAt: "time-1",
            revokedAt: null,
            expiresAt: null,
          },
        },
      ],
    ]);
    expect(created.value.link).toEqual({
      linkId: "id-3",
      url: "http://localhost:3000/share/token-1",
      token: "token-1",
      permission: "view",
    });
    expect(await store.getDocument("shares/id-1/id-2.json")).toEqual(
      new TextEncoder().encode(validDocumentJson()),
    );
  });

  it("リンクの作成は ID、トークン、時刻の順", async () => {
    const { store, made, d, sharedMapId } = await setupShared();
    const commit = jest.spyOn(store, "commitShare");
    const response = await createLink(d, sharedMapId, { permission: "edit" });

    expect(made).toEqual(["id-4", "token-2", "time-2"]);
    expect(commit.mock.calls).toEqual([
      [
        {
          owner: OWNER.userId,
          mapId: sharedMapId,
          link: {
            id: "id-4",
            sharedMapId,
            tokenHash: tokenHash("token-2", SECRET),
            permission: "edit",
            createdAt: "time-2",
            revokedAt: null,
            expiresAt: null,
          },
        },
      ],
    ]);
    expect(await response.json()).toEqual({
      ok: true,
      value: {
        linkId: "id-4",
        url: "http://localhost:3000/collab/token-2",
        token: "token-2",
        permission: "edit",
      },
    });
  });

  it("再発行は ID、トークン、時刻の順", async () => {
    const { store, made, d, sharedMapId, linkId } = await setupShared();
    const commit = jest.spyOn(store, "commitShare");
    const response = await reissueLink(d, linkId);

    expect(made).toEqual(["id-4", "token-2", "time-2"]);
    expect(commit.mock.calls).toEqual([
      [
        {
          owner: OWNER.userId,
          mapId: sharedMapId,
          replaces: linkId,
          link: {
            id: "id-4",
            sharedMapId,
            tokenHash: tokenHash("token-2", SECRET),
            permission: "view",
            createdAt: "time-2",
            revokedAt: null,
            expiresAt: null,
          },
        },
      ],
    ]);
    expect(await response.json()).toEqual({
      ok: true,
      value: {
        linkId: "id-4",
        url: "http://localhost:3000/share/token-2",
        token: "token-2",
        permission: "view",
      },
    });
  });

  it("公開は ID、時刻の順", async () => {
    const { store, made, d, sharedMapId } = await setupShared();
    const commit = jest.spyOn(store, "commitShare");
    const response = await publishShare(d, sharedMapId, validDocumentJson());

    expect(made).toEqual(["id-4", "time-2"]);
    expect(commit.mock.calls).toEqual([
      [
        {
          owner: OWNER.userId,
          mapId: sharedMapId,
          revision: expectedRevision("id-4", sharedMapId, "time-2"),
        },
      ],
    ]);
    expect(await response.json()).toEqual({ ok: true, value: { revisionId: "id-4" } });
    expect(await store.getDocument(`shares/${sharedMapId}/id-4.json`)).toEqual(
      new TextEncoder().encode(validDocumentJson()),
    );
  });

  it("確定に渡すリビジョンとリンクは、D1 に送る JSON の項目の並びも同じ", async () => {
    const { store, d } = setupRecording();
    const commit = jest.spyOn(store, "commitShare");
    const { sharedMapId, link } = (await createShare(d)).value;
    await publishShare(d, sharedMapId, validDocumentJson());
    await createLink(d, sharedMapId, {});
    await reissueLink(d, link.linkId);

    const revisionKeys = ["id", "sharedMapId", "r2Key", "byteSize", "contentSha256", "publishedAt"];
    const linkKeys = [
      "id",
      "sharedMapId",
      "tokenHash",
      "permission",
      "createdAt",
      "revokedAt",
      "expiresAt",
    ];
    const keysOf = (value: object | undefined) => value && Object.keys(value);
    expect(commit.mock.calls.map(([c]) => [keysOf(c.revision), keysOf(c.link)])).toEqual([
      [revisionKeys, linkKeys],
      [revisionKeys, undefined],
      [undefined, linkKeys],
      [undefined, linkKeys],
    ]);
  });

  type SharedSetup = Awaited<ReturnType<typeof setupShared>>;

  it.each<[string, (s: SharedSetup) => Promise<Response>, number, string]>([
    [
      "未知の権限のリンクの作成",
      (s) => createLink(s.d, s.sharedMapId, { permission: "admin" }),
      400,
      "invalid-permission",
    ],
    [
      "失効したリンクの再発行",
      async (s) => {
        await s.store.revokeLink(s.linkId, "2026-11-26T01:00:00.000Z");
        return reissueLink(s.d, s.linkId);
      },
      404,
      "not-found",
    ],
    [
      "壊れた文書の公開",
      (s) => publishShare(s.d, s.sharedMapId, "{not-json"),
      400,
      "invalid-document",
    ],
  ])("%sは、ID もトークンも時刻も作らずに拒む", async (_case, run, status, reason) => {
    const shared = await setupShared();
    const response = await run(shared);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ ok: false, reason });
    expect(shared.made).toEqual([]);
  });

  it.each<
    [string, "createId" | "createToken", (d: ShareApiDeps, s: SharedSetup) => Promise<unknown>]
  >([
    ["共有の作成", "createId", (d) => createShare(d)],
    ["共有の作成", "createToken", (d) => createShare(d)],
    ["公開", "createId", (d, s) => publishShare(d, s.sharedMapId, validDocumentJson())],
    ["リンクの作成", "createId", (d, s) => createLink(d, s.sharedMapId, {})],
    ["リンクの作成", "createToken", (d, s) => createLink(d, s.sharedMapId, {})],
    ["再発行", "createId", (d, s) => reissueLink(d, s.linkId)],
    ["再発行", "createToken", (d, s) => reissueLink(d, s.linkId)],
  ])("%sで %s が投げた例外は、storage-error にせずそのまま外へ出す", async (_case, name, run) => {
    const shared = await setupShared();
    const failure = new Error("factory-down");
    const failing: ShareApiDeps = {
      ...shared.d,
      [name]: () => {
        throw failure;
      },
    };

    await expect(run(failing, shared)).rejects.toBe(failure);
  });
});

describe("Share API 共有解除とコメント", () => {
  function seedComments(
    commentStore: ReturnType<typeof createMemoryShareCommentStore>,
    sharedMapId: string,
  ) {
    commentStore.threads.push({
      id: `thread-${sharedMapId}`,
      sharedMapId,
      nodeId: 1,
      nodeLabelSnapshot: "根",
      status: "open",
      createdByUserId: "user-9",
      createdAt: "2026-11-26T00:00:00.000Z",
      updatedAt: "2026-11-26T00:00:00.000Z",
      resolvedByUserId: null,
      resolvedByName: null,
      resolvedAt: null,
    });
    commentStore.comments.push({
      id: `comment-${sharedMapId}`,
      threadId: `thread-${sharedMapId}`,
      sharedMapId,
      authorUserId: "user-9",
      authorName: "閲覧者",
      body: "本文",
      createdAt: "2026-11-26T00:00:00.000Z",
    });
  }

  async function deleteShare(d: ShareApiDeps, sharedMapId: string) {
    return handleDeleteShareMap(
      jsonRequest(`http://localhost/api/share/maps/${sharedMapId}`, "DELETE"),
      sharedMapId,
      d,
    );
  }

  it("共有解除でそのマップのコメント・スレッド・通知を消し、別マップの行は残す", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const store = createMemoryShareStore();
    const d = deps({ store, commentStore, notificationStore });
    const created = await createShare(d);
    seedComments(commentStore, created.value.sharedMapId);
    seedComments(commentStore, "other-map");
    await notificationStore.insertMany([
      {
        id: "n-target",
        sharedMapId: created.value.sharedMapId,
        recipientUserId: "u1",
        actorUserId: "u2",
        actorName: "行為者",
        kind: "reply",
        threadId: "t1",
        commentId: "c1",
        summary: "要約",
        createdAt: "2026-11-30T00:00:00.000Z",
      },
    ]);
    await notificationStore.insertMany([
      {
        id: "n-other",
        sharedMapId: "other-map",
        recipientUserId: "u1",
        actorUserId: "u2",
        actorName: "行為者",
        kind: "reply",
        threadId: "t1",
        commentId: "c1",
        summary: "要約",
        createdAt: "2026-11-30T00:00:00.000Z",
      },
    ]);

    const response = await deleteShare(d, created.value.sharedMapId);
    expect(response.status).toBe(200);
    expect(commentStore.threads.map((t) => t.sharedMapId)).toEqual([
      "other-map",
    ]);
    expect(commentStore.comments.map((c) => c.sharedMapId)).toEqual([
      "other-map",
    ]);
    expect(notificationStore.rows.map((r) => r.sharedMapId)).toEqual([
      "other-map",
    ]);
    expect(await store.getMap(created.value.sharedMapId)).toBeNull();
  });

  it("コメント削除はリビジョン削除の後・マップ削除の前に、コメント→スレッド→通知の順で行う", async () => {
    const store = createMemoryShareStore();
    const base = createMemoryShareCommentStore();
    const notificationBase = createMemoryShareNotificationStore();
    const order: string[] = [];
    let recording = false;
    const commentStore: ShareCommentStore = {
      ...base,
      async deleteCommentsByMap(id) {
        if (recording) order.push("comments");
        return base.deleteCommentsByMap(id);
      },
      async deleteThreadsByMap(id) {
        if (recording) order.push("threads");
        return base.deleteThreadsByMap(id);
      },
    };
    const notificationStore = {
      ...notificationBase,
      async deleteBySharedMapId(id: string) {
        if (recording) order.push("notifications");
        return notificationBase.deleteBySharedMapId(id);
      },
    };
    const wrapped: typeof store = {
      ...store,
      async deleteRevisionsByMap(id) {
        if (recording) order.push("db-revisions");
        return store.deleteRevisionsByMap(id);
      },
      async deleteMap(id) {
        if (recording) order.push("db-map");
        return store.deleteMap(id);
      },
    };
    const d = deps({ store: wrapped, commentStore, notificationStore });
    const created = await createShare(d);
    recording = true;
    const response = await deleteShare(d, created.value.sharedMapId);
    expect(response.status).toBe(200);
    expect(order).toEqual([
      "db-revisions",
      "comments",
      "threads",
      "notifications",
      "db-map",
    ]);
  });

  it("ストアの差し込みが無ければ、共有解除は d1 のマップ・コメント・スレッド・通知を消す", async () => {
    const { d1, db } = createSqliteShareD1([
      "shared_maps",
      "share_links",
      "share_revisions",
      // 手順書の SQL は 1 つのブロックで share_comments も作る
      "share_comment_threads",
      "share_notifications",
    ]);
    try {
      const now = "2026-11-26T00:00:00.000Z";
      await createCloudflareShareStore(d1, unusedClients().r2).insertMap({
        id: "map-1",
        ownerUserId: "user-1",
        localMapId: "local-1",
        title: "地図",
        currentRevisionId: null,
        createdAt: now,
        updatedAt: now,
      });
      const seeded = createMemoryShareCommentStore();
      seedComments(seeded, "map-1");
      const commentStore = createCloudflareShareCommentStore(d1);
      await commentStore.insertThreadWithinLimits(seeded.threads[0]);
      await commentStore.insertCommentWithinLimits(seeded.comments[0]);
      await createCloudflareShareNotificationStore(d1).insertMany([
        {
          id: "notification-1",
          sharedMapId: "map-1",
          recipientUserId: "user-1",
          actorUserId: "user-9",
          actorName: "閲覧者",
          kind: "reply",
          threadId: "thread-map-1",
          commentId: "comment-map-1",
          summary: "閲覧者 が返信しました",
          createdAt: now,
        },
      ]);
      const tables = [
        "shared_maps",
        "share_comment_threads",
        "share_comments",
        "share_notifications",
      ];
      const counts = () =>
        tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all().length);
      expect(counts()).toEqual([1, 1, 1, 1]);

      const response = await deleteShare(
        deps({
          d1,
          store: undefined,
          commentStore: undefined,
          notificationStore: undefined,
        }),
        "map-1",
      );

      expect(response.status).toBe(200);
      expect(counts()).toEqual([0, 0, 0, 0]);
    } finally {
      db.close();
    }
  });

  it("コメント／通知の表が無い（DDL 未実行）ときも共有解除は 200", async () => {
    const store = createMemoryShareStore();
    const d = deps({
      store,
      commentStore: createMemoryShareCommentStore({ missingTables: true }),
      notificationStore: createMemoryShareNotificationStore({
        missingTables: true,
      }),
    });
    const created = await createShare(d);
    const response = await deleteShare(d, created.value.sharedMapId);
    expect(response.status).toBe(200);
    expect(await store.getMap(created.value.sharedMapId)).toBeNull();
  });

  it.each(["deleteCommentsByMap", "deleteThreadsByMap"] as const)(
    "%s が失敗したら共有解除は 502 storage-error でマップ行を残す",
    async (method) => {
      const store = createMemoryShareStore();
      const d = deps({
        store,
        commentStore: createMemoryShareCommentStore({ failOnce: [method] }),
      });
      const created = await createShare(d);
      const response = await deleteShare(d, created.value.sharedMapId);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        ok: false,
        reason: "storage-error",
      });
      expect(await store.getMap(created.value.sharedMapId)).not.toBeNull();
    },
  );

  it("deleteBySharedMapId が失敗したら共有解除は 502 storage-error でマップ行を残す", async () => {
    const store = createMemoryShareStore();
    const d = deps({
      store,
      notificationStore: createMemoryShareNotificationStore({
        failOnce: ["deleteBySharedMapId"],
      }),
    });
    const created = await createShare(d);
    const response = await deleteShare(d, created.value.sharedMapId);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      ok: false,
      reason: "storage-error",
    });
    expect(await store.getMap(created.value.sharedMapId)).not.toBeNull();
  });

  it("コメント削除の失敗で 502 になった後、同じ共有解除を再実行すると 200 で完了する", async () => {
    const store = createMemoryShareStore();
    const commentStore = createMemoryShareCommentStore({
      failOnce: ["deleteCommentsByMap"],
    });
    const d = deps({ store, commentStore });
    const created = await createShare(d);
    const sharedMapId = created.value.sharedMapId;
    seedComments(commentStore, sharedMapId);

    const failed = await deleteShare(d, sharedMapId);
    expect(failed.status).toBe(502);
    expect(await store.getMap(sharedMapId)).not.toBeNull();

    const retried = await deleteShare(d, sharedMapId);
    expect(retried.status).toBe(200);
    expect(await store.getMap(sharedMapId)).toBeNull();
    expect(commentStore.comments).toEqual([]);
    expect(commentStore.threads).toEqual([]);
  });
});

async function sharedRooms() {
  const store = createMemoryCollabStore();
  const room = createMemoryCollabRoomClient({ ticketSecret: SECRET });
  const d = deps({ collab: { store, room } });
  const { value: { sharedMapId } } = await createShare(d);
  const update = encodeDocumentJson(validDocumentJson());
  if (!update.ok) throw new Error("encode");
  for (const id of ["a", "b", "other"]) {
    await store.insertSession({
      id, ownerUserId: "user-1", localMapId: "local-1",
      sharedMapId: id === "other" ? "other" : sharedMapId,
      status: "active", artifactR2Key: null, createdAt: "now", endedAt: null,
    });
    await room.seed(id, update.value);
  }
  const remove = () => handleDeleteShareMap(jsonRequest("http://localhost/", "DELETE"), sharedMapId, d);
  return { store, room, d, sharedMapId, remove };
}

it("edit 再発行の切断失敗で新リンクを補償し、所有者だけが旧リンクの切断を再試行できる", async () => {
  const { room, d, sharedMapId } = await sharedRooms();
  await d.store!.insertLink({ id: "old", sharedMapId, tokenHash: "hash", permission: "edit",
    createdAt: "now", revokedAt: null, expiresAt: null });
  const revoke = jest.spyOn(room, "revokeLink").mockResolvedValueOnce({ ok: false, reason: "revoke-failed" });
  const request = () => jsonRequest("http://localhost/", "POST");
  expect((await handleRevokeShareLink(request(), "old", { ...d, getSession: async () => OTHER })).status).toBe(404);
  expect(revoke).not.toHaveBeenCalled();
  expect((await handleReissueShareLink(request(), "old", d)).status).toBe(502);
  expect(await d.store!.listLinksByOwner(OWNER.userId)).toHaveLength(2);
  expect((await d.store!.getLink("old"))?.revokedAt).not.toBeNull();
  revoke.mockClear();
  expect((await handleRevokeShareLink(request(), "old", d)).status).toBe(200);
  expect(revoke.mock.calls).toEqual([["a", "old"], ["b", "old"]]);
});

it("作成中・保存失敗・切断応答消失では共有を残し、保存済みの成果物で再確認する", async () => {
  const { store, room, d, sharedMapId, remove } = await sharedRooms();
  await store.updateStatus("b", "creating");
  expect((await remove()).ok).toBe(false);
  await store.updateStatus("b", "active");
  jest.spyOn(store, "putArtifact").mockRejectedValueOnce(new Error());
  expect((await remove()).ok).toBe(false);
  const destroy = room.destroyIfUnchanged;
  jest.spyOn(room, "destroyIfUnchanged").mockImplementationOnce(async (...args) => {
    await destroy(...args);
    throw new Error();
  });
  expect((await remove()).ok).toBe(false);
  expect((await d.store!.getMap(sharedMapId))?.currentRevisionId).toBeTruthy();
  const saved = await store.getSession("a");
  expect(saved?.disconnectPending).toBe(true);
  expect((await remove()).ok).toBe(true);
  expect((await store.getSession("a"))?.artifactR2Key).toBe(saved?.artifactR2Key);
  expect((await store.getSession("b"))?.status).toBe("ended");
  expect((await store.getSession("other"))?.status).toBe("active");
});

describe("共有作成の上限", () => {
  it.each([
    [200, 128, 200],
    [201, 128, 400],
    [200, 129, 400],
  ])("title %i文字、localMapId %i文字ならHTTP %i", async (titleLength, idLength, status) => {
    const input = {
      title: "🌍".repeat(titleLength),
      localMapId: "😀".repeat(idLength),
      documentJson: validDocumentJson(),
    };
    const store = createMemoryShareStore();
    const writes = (["commitShare", "putDocument"] as const)
      .map((method) => jest.spyOn(store, method));
    const response = await handleCreateShareMap(
      jsonRequest("http://localhost/api/share/maps", "POST", input),
      deps({ store }),
    );
    expect(response.status).toBe(status);
    const service = createShareService({
      store: status === 400 ? store : createMemoryShareStore(),
      commentStore: createMemoryShareCommentStore(),
      notificationStore: createMemoryShareNotificationStore(),
      tokenSecret: SECRET,
      publicOrigin: "http://localhost:3000",
    });
    const result = await service.createShare(OWNER, input);
    if (status === 400) {
      expect(result).toEqual({ ok: false, reason: "invalid-request" });
      for (const write of writes) expect(write).not.toHaveBeenCalled();
    } else {
      expect(result.ok).toBe(true);
    }
  });

  it("件数超過は専用の理由で409を返す", async () => {
    const failure = { ok: false, reason: "quota-exceeded" } as const;
    const response = shareResultResponse(failure);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual(failure);
  });
});


it("共有100件で新規共有APIが409を返す", async () => {
  const store = createMemoryShareStore();
  for (let i = 0; i < 100; i++) {
    await store.insertMap({
      id: String(i), ownerUserId: "user-1", localMapId: String(i), title: "x",
      currentRevisionId: null, createdAt: "now", updatedAt: "now",
    });
  }
  const response = await handleCreateShareMap(
    jsonRequest("http://localhost/api/share/maps", "POST", {
      localMapId: "new", title: "t", documentJson: validDocumentJson(),
    }),
    deps({ store }),
  );
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ ok: false, reason: "quota-exceeded" });
});

it.each([true, false])("共有解除時に除外件数を返し、全件不正なら保留する (全件不正=%s)", async (all) => {
  const { room, remove, d, sharedMapId } = await sharedRooms();
  const snapshot = await room.exportYjsUpdate("a");
  if (!snapshot.ok) throw new Error("export");
  const doc = new Y.Doc();
  Y.applyUpdate(doc, snapshot.value);
  if (all) doc.getMap("nodes").clear();
  doc.getMap("nodes").set("bad", false);
  await room.seed("a", Y.encodeStateAsUpdate(doc));
  const response = await remove();
  expect(await response.json()).toMatchObject(all
    ? { ok: false, reason: "invalid-document", omittedNodeCount: 1 }
    : { ok: true, value: { omittedNodeCount: 1 } });
  if (all) expect(await d.store!.getMap(sharedMapId)).not.toBeNull();
});
