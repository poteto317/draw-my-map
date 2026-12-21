import { handleDeleteComment } from "@/server/share/handleShareCommentsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const DELETE = shareMutationWithParams<{ id: string; commentId: string }>(
  (request, deps, { id, commentId }) =>
    handleDeleteComment(request, { kind: "owner", sharedMapId: id }, commentId, deps),
);
