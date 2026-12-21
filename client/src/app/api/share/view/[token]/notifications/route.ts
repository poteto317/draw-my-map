import { handleListShareNotifications } from "@/server/share/handleShareNotificationsApi";
import { shareReadWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handleListShareNotifications(request, { kind: "token", token }, deps),
);
