import {
  handleCreateCommentThread,
  handleListCommentThreads,
} from "@/server/share/handleShareCommentsApi";
import { shareReadWithParams, shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handleListCommentThreads(request, { kind: "token", token }, deps),
);

export const POST = shareMutationWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handleCreateCommentThread(request, { kind: "token", token }, deps),
);
