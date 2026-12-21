import { handleResolveCommentThread } from "@/server/share/handleShareCommentsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const POST = shareMutationWithParams<{ token: string; threadId: string }>(
  (request, deps, { token, threadId }) =>
    handleResolveCommentThread(request, { kind: "token", token }, threadId, deps),
);
