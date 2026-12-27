import type { ShareCommentThreadView, ShareCommentView } from "@/domain/share/shareComment";
import {
  canDeleteComment,
  canResolveThread,
  type CommentAccess,
} from "@/server/share/shareCommentAccess";
import type {
  ShareCommentRecord,
  ShareCommentThreadRecord,
} from "@/server/share/shareCommentStore";

function toCommentView(
  access: CommentAccess,
  thread: ShareCommentThreadRecord,
  comment: ShareCommentRecord,
): ShareCommentView {
  return {
    id: comment.id,
    authorName: comment.authorName,
    body: comment.body,
    createdAt: comment.createdAt,
    canDelete: canDeleteComment(access, thread, comment),
  };
}

/** 応答の View。userId 系の列は写さない（L-1032） */
export function toThreadView(
  access: CommentAccess,
  thread: ShareCommentThreadRecord,
  comments: readonly ShareCommentRecord[],
): ShareCommentThreadView {
  return {
    id: thread.id,
    nodeId: thread.nodeId,
    nodeLabelSnapshot: thread.nodeLabelSnapshot,
    status: thread.status,
    resolvedByName: thread.resolvedByName,
    resolvedAt: thread.resolvedAt,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    canResolve: canResolveThread(access, thread),
    comments: comments.map((comment) => toCommentView(access, thread, comment)),
  };
}
