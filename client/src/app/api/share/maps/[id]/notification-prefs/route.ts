import {
  handleGetShareNotificationPrefs,
  handlePatchShareNotificationPrefs,
} from "@/server/share/handleShareNotificationPrefsApi";
import { shareReadWithParams, shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handleGetShareNotificationPrefs(request, { kind: "owner", sharedMapId: id }, deps),
);

export const PATCH = shareMutationWithParams<{ id: string }>(
  (request, deps, { id }) =>
    handlePatchShareNotificationPrefs(request, { kind: "owner", sharedMapId: id }, deps),
);
