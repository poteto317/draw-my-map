import { handleViewShare } from "@/server/share/handleShareApi";
import { shareReadWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handleViewShare(request, token, deps),
);
