import {
  handleCreateCommentThread,
  handleListCommentThreads,
} from "@/server/share/handleShareCommentsApi";
import { shareReadWithParams, shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleListCommentThreads(request, { kind: "owner", sharedMapId: id }, deps),
);

export const POST = shareMutationWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleCreateCommentThread(request, { kind: "owner", sharedMapId: id }, deps),
);
