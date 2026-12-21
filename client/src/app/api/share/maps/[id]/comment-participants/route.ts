import { handleListCommentParticipants } from "@/server/share/handleShareNotificationsApi";
import { shareReadWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleListCommentParticipants(request, { kind: "owner", sharedMapId: id }, deps),
);
