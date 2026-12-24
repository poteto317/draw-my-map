import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type {
  ShareCommentParticipantsValue,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
import {
  INVALID_REQUEST,
  UNAUTHENTICATED,
  handleNotificationScopeRequest,
  readScopeJsonRecord,
} from "@/server/share/shareScopeHttp";

/** 既読 body で許すキー（ids のみ。表示名系は受け取らない） */
const MARK_READ_KEYS: ReadonlySet<string> = new Set(["ids"]);

export type { ShareNotificationsListValue, ShareNotificationsReadValue };

function isMarkReadIds(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.length <= 50 && value.every((item) => typeof item === "string")
  );
}

/** GET comment-participants — 未ログイン（actor null）は空配列。表示名のみ */
export function handleListCommentParticipants(
  request: Request,
  scope: ShareCommentsScope,
  deps: ShareApiDeps,
): Promise<Response> {
  return handleNotificationScopeRequest(
    request,
    scope,
    deps,
    { requireActor: false },
    async (notificationService, access) => {
      if (access.actor === null) {
        return {
          ok: true,
          value: { participants: [] } satisfies ShareCommentParticipantsValue,
        };
      }
      return notificationService.listParticipants(access.map.id);
    },
  );
}

/** GET notifications — ログイン必須 */
export function handleListShareNotifications(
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
      return notificationService.listNotifications(
        access.map.id,
        actor.userId,
      );
    },
  );
}

/** POST notifications/read — ログイン必須。読み取り枠のみ。ids 省略/空 = 全既読 */
export function handleMarkShareNotificationsRead(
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
      const body = await readScopeJsonRecord(request, MARK_READ_KEYS);
      if (!body.ok) return body.response;
      let ids: readonly string[] | undefined;
      if ("ids" in body.value) {
        if (!isMarkReadIds(body.value.ids)) {
          return INVALID_REQUEST;
        }
        ids = body.value.ids;
      }
      return notificationService.markRead({
        sharedMapId: access.map.id,
        recipientUserId: actor.userId,
        ids,
      });
    },
  );
}
