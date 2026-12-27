/** @jest-environment node */

import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import { tokenHash } from "@/domain/share/tokenHash";
import {
  canDeleteComment,
  canResolveThread,
  resolveCommentAccess,
  type CommentAccess,
} from "@/server/share/shareCommentAccess";
import type {
  ShareCommentRecord,
  ShareCommentThreadRecord,
} from "@/server/share/shareCommentStore";
import type { SharedMapRecord } from "@/server/share/shareRecords";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";

const SECRET = "test-token-secret";
const NOW = "2026-11-26T00:00:00.000Z";
const OWNER_SESSION: ShareSession = {
  userId: "owner",
  email: "owner@example.com",
  displayName: null,
};
const OWNER: ShareCommenter = { userId: "owner", displayName: "  所有者  " };
const ALICE: ShareCommenter = { userId: "alice", displayName: "Alice" };

const MAP: SharedMapRecord = {
  id: "map-1",
  ownerUserId: "owner",
  localMapId: "local-1",
  title: "地図",
  currentRevisionId: "revision-1",
  createdAt: NOW,
  updatedAt: NOW,
};

const OWNER_SCOPE = { kind: "owner", sharedMapId: MAP.id } as const;
const COMMENT_SCOPE = { kind: "token", token: "comment-token" } as const;
const VIEW_SCOPE = { kind: "token", token: "view-token" } as const;

async function setup(
  session: ShareSession,
  commenter: ShareCommenter | null,
) {
  const store = createMemoryShareStore();
  await store.insertMap(MAP);
  for (const permission of ["view", "comment"]) {
    await store.insertLink({
      id: `link-${permission}`,
      sharedMapId: MAP.id,
      tokenHash: tokenHash(`${permission}-token`, SECRET),
      permission,
      createdAt: NOW,
      revokedAt: null,
      expiresAt: null,
    });
  }
  return {
    deps: {
      store,
      tokenSecret: SECRET,
      getSession: jest.fn(async () => session),
      getCommenter: jest.fn(async () => commenter),
    },
    getMap: jest.spyOn(store, "getMap"),
    findLinkAndMap: jest.spyOn(store, "findLinkAndMapByTokenHash"),
  };
}

const failure = (reason: string) => ({ ok: false, reason });

describe("resolveCommentAccess（トークン経路）", () => {
  it("投稿者を主体にし、ストアは 1 回だけ読み、セッションは取得しない", async () => {
    const fx = await setup(OWNER_SESSION, ALICE);

    expect(
      await resolveCommentAccess(fx.deps, COMMENT_SCOPE, { requireActor: true }),
    ).toStrictEqual({
      ok: true,
      value: {
        map: MAP,
        actor: { userId: "alice", displayName: "Alice" },
        isOwner: false,
        via: "token",
      },
    });
    expect(fx.findLinkAndMap).toHaveBeenCalledTimes(1);
    expect(fx.getMap).not.toHaveBeenCalled();
    expect(fx.deps.getSession).not.toHaveBeenCalled();
    expect(fx.deps.getCommenter).toHaveBeenCalledTimes(1);
  });

  it("投稿者がマップの所有者なら isOwner", async () => {
    const fx = await setup(null, OWNER);

    expect(
      await resolveCommentAccess(fx.deps, COMMENT_SCOPE, { requireActor: true }),
    ).toMatchObject({ ok: true, value: { isOwner: true, via: "token" } });
  });

  it("未ログインは、必須なら unauthenticated、必須でなければ actor が null", async () => {
    const fx = await setup(null, null);

    expect(
      await resolveCommentAccess(fx.deps, COMMENT_SCOPE, { requireActor: true }),
    ).toEqual(failure("unauthenticated"));
    expect(
      await resolveCommentAccess(fx.deps, COMMENT_SCOPE, { requireActor: false }),
    ).toStrictEqual({
      ok: true,
      value: { map: MAP, actor: null, isOwner: false, via: "token" },
    });
  });

  it("閲覧用のリンクは未ログインでも not-found で、投稿者を取得しない", async () => {
    const fx = await setup(null, null);

    expect(
      await resolveCommentAccess(fx.deps, VIEW_SCOPE, { requireActor: true }),
    ).toEqual(failure("not-found"));
    expect(fx.deps.getCommenter).not.toHaveBeenCalled();
  });

  it("リンクの検索の例外は storage-error で、投稿者を取得しない", async () => {
    const fx = await setup(null, null);
    fx.findLinkAndMap.mockRejectedValue(new Error("boom"));

    expect(
      await resolveCommentAccess(fx.deps, COMMENT_SCOPE, { requireActor: true }),
    ).toEqual(failure("storage-error"));
    expect(fx.deps.getCommenter).not.toHaveBeenCalled();
  });

  it("投稿者の取得の例外は storage-error", async () => {
    const fx = await setup(null, ALICE);
    fx.deps.getCommenter.mockRejectedValue(new Error("boom"));

    expect(
      await resolveCommentAccess(fx.deps, COMMENT_SCOPE, { requireActor: false }),
    ).toEqual(failure("storage-error"));
  });
});

describe("resolveCommentAccess（所有者経路）", () => {
  it("表示名を正規化した所有者を主体にし、ストアは 1 回だけ読む", async () => {
    const fx = await setup(OWNER_SESSION, OWNER);

    expect(
      await resolveCommentAccess(fx.deps, OWNER_SCOPE, { requireActor: true }),
    ).toStrictEqual({
      ok: true,
      value: {
        map: MAP,
        actor: { userId: "owner", displayName: "所有者" },
        isOwner: true,
        via: "owner",
      },
    });
    expect(fx.getMap).toHaveBeenCalledTimes(1);
    expect(fx.findLinkAndMap).not.toHaveBeenCalled();
    expect(fx.deps.getSession).toHaveBeenCalledTimes(1);
    expect(fx.deps.getCommenter).toHaveBeenCalledTimes(1);
  });

  it("未ログインは unauthenticated で、ストアも投稿者も読まない", async () => {
    const fx = await setup(null, OWNER);

    expect(
      await resolveCommentAccess(fx.deps, OWNER_SCOPE, { requireActor: false }),
    ).toEqual(failure("unauthenticated"));
    expect(fx.getMap).not.toHaveBeenCalled();
    expect(fx.deps.getCommenter).not.toHaveBeenCalled();
  });

  it("他人のマップは、投稿者が無くても not-found で、投稿者を取得しない", async () => {
    const fx = await setup(
      { userId: "bob", email: "bob@example.com", displayName: null },
      null,
    );

    expect(
      await resolveCommentAccess(fx.deps, OWNER_SCOPE, { requireActor: true }),
    ).toEqual(failure("not-found"));
    expect(fx.deps.getCommenter).not.toHaveBeenCalled();
  });

  it.each([
    ["無い", null],
    ["セッションと食い違う", ALICE],
  ])("投稿者が%sなら、必須でなくても unauthenticated", async (_name, commenter) => {
    const fx = await setup(OWNER_SESSION, commenter);

    expect(
      await resolveCommentAccess(fx.deps, OWNER_SCOPE, { requireActor: false }),
    ).toEqual(failure("unauthenticated"));
  });

  it.each(["getSession", "getCommenter"] as const)(
    "%s の例外は storage-error",
    async (name) => {
      const fx = await setup(OWNER_SESSION, OWNER);
      fx.deps[name].mockRejectedValue(new Error("boom"));

      expect(
        await resolveCommentAccess(fx.deps, OWNER_SCOPE, { requireActor: true }),
      ).toEqual(failure("storage-error"));
    },
  );
});

describe("コメントの能力の判定", () => {
  const thread: ShareCommentThreadRecord = {
    id: "thread-1",
    sharedMapId: MAP.id,
    nodeId: 1,
    nodeLabelSnapshot: "根",
    status: "open",
    createdByUserId: "creator",
    createdAt: NOW,
    updatedAt: NOW,
    resolvedByUserId: null,
    resolvedByName: null,
    resolvedAt: null,
  };
  const comment: ShareCommentRecord = {
    id: "comment-1",
    threadId: thread.id,
    sharedMapId: MAP.id,
    authorUserId: "author",
    authorName: "投稿者",
    body: "本文",
    createdAt: NOW,
  };

  it.each([
    ["所有者", "owner", true, true, true],
    ["スレッドの作成者", "creator", false, true, false],
    ["コメントの投稿者", "author", false, false, true],
    ["どれでもない人", "other", false, false, false],
    ["未ログイン", null, false, false, false],
  ])("%s", (_name, userId, isOwner, canResolve, canDelete) => {
    const access: CommentAccess = {
      map: MAP,
      actor: userId === null ? null : { userId, displayName: "名前" },
      isOwner,
      via: "token",
    };

    expect(canResolveThread(access, thread)).toBe(canResolve);
    expect(canDeleteComment(access, thread, comment)).toBe(canDelete);
  });
});
