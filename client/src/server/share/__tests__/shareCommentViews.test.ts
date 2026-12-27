/** @jest-environment node */

import type { CommentAccess } from "@/server/share/shareCommentAccess";
import type {
  ShareCommentRecord,
  ShareCommentThreadRecord,
} from "@/server/share/shareCommentStore";
import { toThreadView } from "@/server/share/shareCommentViews";

const MAP_ID = "map-1";

const thread: ShareCommentThreadRecord = {
  id: "thread-1",
  sharedMapId: MAP_ID,
  nodeId: 7,
  nodeLabelSnapshot: "根",
  status: "resolved",
  createdByUserId: "user-creator",
  createdAt: "2026-11-20T00:00:00.000Z",
  updatedAt: "2026-11-20T00:00:03.000Z",
  resolvedByUserId: "user-resolver",
  resolvedByName: "解決した人",
  resolvedAt: "2026-11-20T00:00:02.000Z",
};

function comment(id: string, authorUserId: string): ShareCommentRecord {
  return {
    id,
    threadId: thread.id,
    sharedMapId: MAP_ID,
    authorUserId,
    authorName: `${id} の投稿者`,
    body: `${id} の本文`,
    createdAt: "2026-11-20T00:00:01.000Z",
  };
}

const comments = [comment("c-1", "user-creator"), comment("c-2", "user-author")];

function accessOf(userId: string, isOwner = false): CommentAccess {
  return {
    map: {
      id: MAP_ID,
      ownerUserId: "user-owner",
      localMapId: "local-1",
      title: "地図",
      currentRevisionId: "revision-1",
      createdAt: "2026-11-20T00:00:00.000Z",
      updatedAt: "2026-11-20T00:00:00.000Z",
    },
    actor: { userId, displayName: "名前" },
    isOwner,
    via: "token",
  };
}

describe("toThreadView", () => {
  it("応答に出す項目だけを、コメントの順のまま写す（userId は含めない）", () => {
    const view = toThreadView(accessOf("user-creator"), thread, comments);

    expect(view).toStrictEqual({
      id: "thread-1",
      nodeId: 7,
      nodeLabelSnapshot: "根",
      status: "resolved",
      resolvedByName: "解決した人",
      resolvedAt: "2026-11-20T00:00:02.000Z",
      createdAt: "2026-11-20T00:00:00.000Z",
      updatedAt: "2026-11-20T00:00:03.000Z",
      canResolve: true,
      comments: [
        {
          id: "c-1",
          authorName: "c-1 の投稿者",
          body: "c-1 の本文",
          createdAt: "2026-11-20T00:00:01.000Z",
          canDelete: true,
        },
        {
          id: "c-2",
          authorName: "c-2 の投稿者",
          body: "c-2 の本文",
          createdAt: "2026-11-20T00:00:01.000Z",
          canDelete: false,
        },
      ],
    });
    expect(JSON.stringify(view)).not.toContain("user-");
  });

  it.each([
    ["所有者", accessOf("user-owner", true), true, [true, true]],
    ["コメントの投稿者", accessOf("user-author"), false, [false, true]],
  ])("%sの能力を付ける", (_name, access, canResolve, canDelete) => {
    const view = toThreadView(access, thread, comments);

    expect(view.canResolve).toBe(canResolve);
    expect(view.comments.map((item) => item.canDelete)).toEqual(canDelete);
  });
});
