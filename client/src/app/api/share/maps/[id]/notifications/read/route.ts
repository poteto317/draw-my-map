import { handleMarkShareNotificationsRead } from "@/server/share/handleShareNotificationsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const POST = shareMutationWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleMarkShareNotificationsRead(request, { kind: "owner", sharedMapId: id }, deps),
);
