import { handleListShareNotifications } from "@/server/share/handleShareNotificationsApi";
import { shareReadWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleListShareNotifications(request, { kind: "owner", sharedMapId: id }, deps),
);
