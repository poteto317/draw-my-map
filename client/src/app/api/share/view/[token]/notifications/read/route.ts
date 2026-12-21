import { handleMarkShareNotificationsRead } from "@/server/share/handleShareNotificationsApi";
import { shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const POST = shareMutationWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handleMarkShareNotificationsRead(request, { kind: "token", token }, deps),
);
