import { handleReplyCommentThread } from "@/server/share/handleShareCommentsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const POST = shareMutationWithParams<{ id: string; threadId: string }>(
  (request, deps, { id, threadId }) =>
    handleReplyCommentThread(request, { kind: "owner", sharedMapId: id }, threadId, deps),
);
