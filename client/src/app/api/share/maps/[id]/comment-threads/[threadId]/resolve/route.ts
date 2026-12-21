import { handleResolveCommentThread } from "@/server/share/handleShareCommentsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const POST = shareMutationWithParams<{ id: string; threadId: string }>(
  (request, deps, { id, threadId }) =>
    handleResolveCommentThread(request, { kind: "owner", sharedMapId: id }, threadId, deps),
);
