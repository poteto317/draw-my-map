import {
  handleGetShareNotificationPrefs,
  handlePatchShareNotificationPrefs,
} from "@/server/share/handleShareNotificationPrefsApi";
import { shareReadWithParams, shareMutationWithParams } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareReadWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handleGetShareNotificationPrefs(request, { kind: "token", token }, deps),
);

export const PATCH = shareMutationWithParams<{ token: string }>(
  (request, deps, { token }) =>
    handlePatchShareNotificationPrefs(request, { kind: "token", token }, deps),
);
