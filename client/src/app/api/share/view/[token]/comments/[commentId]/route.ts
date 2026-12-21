import { handleDeleteComment } from "@/server/share/handleShareCommentsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const DELETE = shareMutationWithParams<{ token: string; commentId: string }>(
  (request, deps, { token, commentId }) =>
    handleDeleteComment(request, { kind: "token", token }, commentId, deps),
);
