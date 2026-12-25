import type { ShareCommentThreadView, ShareCommentView } from "@/domain/share/shareComment";
import type { ShareNotificationView } from "@/domain/share/shareNotification";

/** API が返すコメント 1 件の見本 */
export function createTestShareComment(overrides: Partial<ShareCommentView> = {}): ShareCommentView {
  return {
    id: "c1",
    authorName: "山田",
    body: "本文",
    createdAt: "2026-11-27T01:00:00.000Z",
    canDelete: true,
    ...overrides,
  };
}

/** API が返すスレッド 1 件の見本（未解決・コメント 1 件） */
export function createTestShareCommentThread(
  overrides: Partial<ShareCommentThreadView> = {},
): ShareCommentThreadView {
  return {
    id: "t1",
    nodeId: 1,
    nodeLabelSnapshot: "根ノード",
    status: "open",
    resolvedByName: null,
    resolvedAt: null,
    createdAt: "2026-11-27T01:00:00.000Z",
    updatedAt: "2026-11-27T01:00:00.000Z",
    canResolve: true,
    comments: [createTestShareComment()],
    ...overrides,
  };
}

/** API が返す通知 1 件の見本（未読の返信） */
export function createTestShareNotification(
  overrides: Partial<ShareNotificationView> = {},
): ShareNotificationView {
  return {
    id: "n1",
    kind: "reply",
    actorName: "山田",
    summary: "山田さんが返信しました",
    threadId: "th-1",
    commentId: "c-1",
    createdAt: "2026-11-30T00:00:00.000Z",
    readAt: null,
    ...overrides,
  };
}
