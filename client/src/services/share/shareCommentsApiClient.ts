import type {
  ShareCommentDeleteValue,
  ShareCommentListValue,
  ShareCommentThreadView,
  ShareCommentsScope,
} from "@/domain/share/shareComment";
import type { ShareResult } from "@/domain/share/shareResult";
import { createShareRequest, jsonRequest } from "@/services/http/shareRequest";

/** コメント API の経路の基底パス（token: 閲覧リンク、owner: 所有者セッション＋sharedMapId） */
export function shareCommentsBasePath(scope: ShareCommentsScope): string {
  return scope.kind === "token"
    ? `/api/share/view/${encodeURIComponent(scope.token)}`
    : `/api/share/maps/${encodeURIComponent(scope.sharedMapId)}`;
}

export type ShareCommentsApiClient = {
  list(scope: ShareCommentsScope): Promise<ShareResult<ShareCommentListValue>>;
  createThread(
    scope: ShareCommentsScope,
    input: { nodeId: number; body: string },
  ): Promise<ShareResult<ShareCommentThreadView>>;
  reply(
    scope: ShareCommentsScope,
    threadId: string,
    input: { body: string },
  ): Promise<ShareResult<ShareCommentThreadView>>;
  resolve(scope: ShareCommentsScope, threadId: string): Promise<ShareResult<ShareCommentThreadView>>;
  reopen(scope: ShareCommentsScope, threadId: string): Promise<ShareResult<ShareCommentThreadView>>;
  deleteComment(
    scope: ShareCommentsScope,
    commentId: string,
  ): Promise<ShareResult<ShareCommentDeleteValue>>;
};

function threadPath(scope: ShareCommentsScope, threadId: string, action: string): string {
  return `${shareCommentsBasePath(scope)}/comment-threads/${encodeURIComponent(threadId)}/${action}`;
}

export function createShareCommentsApiClient(fetchImpl?: typeof fetch): ShareCommentsApiClient {
  const request = createShareRequest(fetchImpl);

  return {
    list(scope) {
      return request(`${shareCommentsBasePath(scope)}/comment-threads`, { method: "GET" });
    },
    createThread(scope, input) {
      return request(
        `${shareCommentsBasePath(scope)}/comment-threads`,
        jsonRequest("POST", { nodeId: input.nodeId, body: input.body }),
      );
    },
    reply(scope, threadId, input) {
      return request(threadPath(scope, threadId, "replies"), jsonRequest("POST", { body: input.body }));
    },
    resolve(scope, threadId) {
      return request(threadPath(scope, threadId, "resolve"), { method: "POST" });
    },
    reopen(scope, threadId) {
      return request(threadPath(scope, threadId, "reopen"), { method: "POST" });
    },
    deleteComment(scope, commentId) {
      return request(
        `${shareCommentsBasePath(scope)}/comments/${encodeURIComponent(commentId)}`,
        { method: "DELETE" },
      );
    },
  };
}
