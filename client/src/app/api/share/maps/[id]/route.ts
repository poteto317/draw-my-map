import { handleDeleteShareMap } from "@/server/share/handleShareApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const DELETE = shareMutationWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleDeleteShareMap(request, id, deps),
);
