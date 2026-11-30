import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type {
  ShareCommentParticipantsValue,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import type { ShareNotificationPrefs } from "@/domain/share/shareNotificationPrefs";
import type { ShareResult } from "@/domain/share/shareResult";
import { parseShareResult, resolveFetch } from "@/services/share/shareApiClient";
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

function jsonPost(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

function jsonPatch(body: unknown): RequestInit {
  return {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function createShareNotificationsApiClient(
  fetchImpl?: typeof fetch,
): ShareNotificationsApiClient {
  const doFetch = resolveFetch(fetchImpl);

  async function request<T>(url: string, init: RequestInit): Promise<ShareResult<T>> {
    try {
      const response = await doFetch(url, init);
      return await parseShareResult<T>(response);
    } catch {
      return { ok: false, reason: "network-error" };
    }
  }

  return {
    list(scope) {
      return request(`${shareCommentsBasePath(scope)}/notifications`, { method: "GET" });
    },
    markRead(scope, input = {}) {
      const body =
        input.ids === undefined ? {} : { ids: [...input.ids] };
      return request(
        `${shareCommentsBasePath(scope)}/notifications/read`,
        jsonPost(body),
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
        jsonPatch(patch),
      );
    },
  };
}
