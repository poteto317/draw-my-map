import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type {
  ShareCommentParticipantsValue,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import type { ShareResult } from "@/domain/share/shareResult";
import { createShareRequest, jsonRequest } from "@/services/http/shareRequest";
import { shareCommentsBasePath } from "@/services/share/shareCommentsApiClient";

export type ShareNotificationsApiClient = {
  list(scope: ShareCommentsScope): Promise<ShareResult<ShareNotificationsListValue>>;
  markRead(
    scope: ShareCommentsScope,
    input?: { ids?: readonly string[] },
  ): Promise<ShareResult<ShareNotificationsReadValue>>;
  listParticipants(
    scope: ShareCommentsScope,
  ): Promise<ShareResult<ShareCommentParticipantsValue>>;
  getNotificationPrefs(
    scope: ShareCommentsScope,
  ): Promise<ShareResult<ShareNotificationPrefs>>;
  patchNotificationPrefs(
    scope: ShareCommentsScope,
    patch: Partial<ShareNotificationPrefs>,
  ): Promise<ShareResult<ShareNotificationPrefs>>;
};

export function createShareNotificationsApiClient(
  fetchImpl?: typeof fetch,
): ShareNotificationsApiClient {
  const request = createShareRequest(fetchImpl);

  return {
    list(scope) {
      return request(`${shareCommentsBasePath(scope)}/notifications`, { method: "GET" });
    },
    markRead(scope, input = {}) {
      const body =
        input.ids === undefined ? {} : { ids: [...input.ids] };
      return request(
        `${shareCommentsBasePath(scope)}/notifications/read`,
        jsonRequest("POST", body),
      );
    },
    listParticipants(scope) {
      return request(`${shareCommentsBasePath(scope)}/comment-participants`, {
        method: "GET",
      });
    },
    getNotificationPrefs(scope) {
      return request(`${shareCommentsBasePath(scope)}/notification-prefs`, {
        method: "GET",
      });
    },
    patchNotificationPrefs(scope, patch) {
      return request(
        `${shareCommentsBasePath(scope)}/notification-prefs`,
        jsonRequest("PATCH", patch),
      );
    },
  };
}
