import { handlePublishShareMap } from "@/server/share/handleShareApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const POST = shareMutationWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handlePublishShareMap(request, id, deps),
);
