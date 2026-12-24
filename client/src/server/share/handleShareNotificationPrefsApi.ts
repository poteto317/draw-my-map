import { parseShareNotificationPrefsPatch } from "@/domain/share/shareNotificationPrefs";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import {
  INVALID_REQUEST,
  UNAUTHENTICATED,
  handleNotificationScopeRequest,
  readScopeJson,
} from "@/server/share/shareScopeHttp";

/** GET notification-prefs — ログイン必須。行無しは DEFAULT */
export function handleGetShareNotificationPrefs(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handleNotificationScopeRequest(
    request,
    scope,
    deps,
    { requireActor: true },
    async (notificationService, access) => {
      const actor = access.actor;
      if (actor === null) return UNAUTHENTICATED;
      return notificationService.getPrefs(actor.userId);
    },
  );
}

/** PATCH notification-prefs — ログイン必須。セッション user のみ upsert */
export function handlePatchShareNotificationPrefs(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handleNotificationScopeRequest(
    request,
    scope,
    deps,
    { requireActor: true },
    async (notificationService, access) => {
      const actor = access.actor;
      if (actor === null) return UNAUTHENTICATED;
      const body = await readScopeJson(request);
      if (!body.ok) return body.response;
      const patch = parseShareNotificationPrefsPatch(body.value);
      if (!patch.ok) return INVALID_REQUEST;
      return notificationService.upsertPrefs(actor.userId, patch.value);
    },
  );
}
