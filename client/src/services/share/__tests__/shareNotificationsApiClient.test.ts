/** @jest-environment node */

import type {
  ShareCommentParticipantsValue,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import { createShareNotificationsApiClient } from "@/services/share/shareNotificationsApiClient";
import { shareCommentsBasePath } from "@/services/share/shareCommentsApiClient";

const PREFS: ShareNotificationPrefs = {
  ...DEFAULT_SHARE_NOTIFICATION_PREFS,
  mutedAll: true,
  emailEnabled: false,
};

const TOKEN_SCOPE: ShareCommentsScope = { kind: "token", token: "a/b?c" };
const OWNER_SCOPE: ShareCommentsScope = { kind: "owner", sharedMapId: "sm/1?x" };

const LIST: ShareNotificationsListValue = {
  notifications: [
    {
      id: "n1",
      kind: "reply",
      actorName: "山田",
      summary: "山田さんが返信しました",
      threadId: "th-1",
      commentId: "c-1",
      createdAt: "2026-11-30T00:00:00.000Z",
      readAt: null,
    },
  ],
  unreadCount: 1,
};

const READ: ShareNotificationsReadValue = {
  readIds: ["n1"],
  unreadCount: 0,
};

const PARTICIPANTS: ShareCommentParticipantsValue = {
  participants: [{ displayName: "山田" }, { displayName: "佐藤" }],
};

type Call = { url: string; init: RequestInit | undefined };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function recordingFetch(response: () => Response) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return response();
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function headerOf(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name);
}

describe("createShareNotificationsApiClient", () => {
  it.each([
    ["token", TOKEN_SCOPE],
    ["owner", OWNER_SCOPE],
  ] as const)("list（%s）は GET {base}/notifications で本文なし", async (_label, scope) => {
    const base = shareCommentsBasePath(scope);
    const { calls, fetchImpl } = recordingFetch(() => jsonResponse({ ok: true, value: LIST }));
    const client = createShareNotificationsApiClient(fetchImpl);
    await expect(client.list(scope)).resolves.toEqual({ ok: true, value: LIST });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${base}/notifications`);
    expect(calls[0].init?.method).toBe("GET");
    expect(calls[0].init?.body).toBeUndefined();
  });

  it.each([
    ["token", TOKEN_SCOPE],
    ["owner", OWNER_SCOPE],
  ] as const)(
    "markRead（%s）は POST {base}/notifications/read に JSON 本文",
    async (_label, scope) => {
      const base = shareCommentsBasePath(scope);
      const { calls, fetchImpl } = recordingFetch(() => jsonResponse({ ok: true, value: READ }));
      const client = createShareNotificationsApiClient(fetchImpl);
      await expect(client.markRead(scope, { ids: ["n1", "n2"] })).resolves.toEqual({
        ok: true,
        value: READ,
      });
      expect(calls[0].url).toBe(`${base}/notifications/read`);
      expect(calls[0].init?.method).toBe("POST");
      expect(headerOf(calls[0].init, "Content-Type")).toBe("application/json");
      expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ids: ["n1", "n2"] });
    },
  );

  it("markRead は ids 省略時に空オブジェクトを送る（全既読）", async () => {
    const { calls, fetchImpl } = recordingFetch(() => jsonResponse({ ok: true, value: READ }));
    const client = createShareNotificationsApiClient(fetchImpl);
    await expect(client.markRead(OWNER_SCOPE, {})).resolves.toEqual({ ok: true, value: READ });
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({});
  });

  it.each([
    ["token", TOKEN_SCOPE],
    ["owner", OWNER_SCOPE],
  ] as const)(
    "listParticipants（%s）は GET {base}/comment-participants で本文なし",
    async (_label, scope) => {
      const base = shareCommentsBasePath(scope);
      const { calls, fetchImpl } = recordingFetch(() =>
        jsonResponse({ ok: true, value: PARTICIPANTS }),
      );
      const client = createShareNotificationsApiClient(fetchImpl);
      await expect(client.listParticipants(scope)).resolves.toEqual({
        ok: true,
        value: PARTICIPANTS,
      });
      expect(calls[0].url).toBe(`${base}/comment-participants`);
      expect(calls[0].init?.method).toBe("GET");
      expect(calls[0].init?.body).toBeUndefined();
    },
  );

  it("失敗応答の reason をそのまま返す", async () => {
    const { fetchImpl } = recordingFetch(() =>
      jsonResponse({ ok: false, reason: "unauthenticated" }, 401),
    );
    const client = createShareNotificationsApiClient(fetchImpl);
    await expect(client.list(TOKEN_SCOPE)).resolves.toEqual({
      ok: false,
      reason: "unauthenticated",
    });
  });

  it.each([
    ["token", TOKEN_SCOPE],
    ["owner", OWNER_SCOPE],
  ] as const)(
    "getNotificationPrefs（%s）は GET {base}/notification-prefs で本文なし",
    async (_label, scope) => {
      const base = shareCommentsBasePath(scope);
      const { calls, fetchImpl } = recordingFetch(() =>
        jsonResponse({ ok: true, value: PREFS }),
      );
      const client = createShareNotificationsApiClient(fetchImpl);
      await expect(client.getNotificationPrefs(scope)).resolves.toEqual({
        ok: true,
        value: PREFS,
      });
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe(`${base}/notification-prefs`);
      expect(calls[0].init?.method).toBe("GET");
      expect(calls[0].init?.body).toBeUndefined();
    },
  );

  it.each([
    ["token", TOKEN_SCOPE],
    ["owner", OWNER_SCOPE],
  ] as const)(
    "patchNotificationPrefs（%s）は PATCH {base}/notification-prefs に JSON 本文",
    async (_label, scope) => {
      const base = shareCommentsBasePath(scope);
      const { calls, fetchImpl } = recordingFetch(() =>
        jsonResponse({ ok: true, value: PREFS }),
      );
      const client = createShareNotificationsApiClient(fetchImpl);
      const patch = { mutedAll: true, replyEnabled: false };
      await expect(client.patchNotificationPrefs(scope, patch)).resolves.toEqual({
        ok: true,
        value: PREFS,
      });
      expect(calls[0].url).toBe(`${base}/notification-prefs`);
      expect(calls[0].init?.method).toBe("PATCH");
      expect(headerOf(calls[0].init, "Content-Type")).toBe("application/json");
      expect(JSON.parse(String(calls[0].init?.body))).toEqual(patch);
    },
  );

  it("fetch の例外はすべての操作で network-error", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const client = createShareNotificationsApiClient(fetchImpl);
    const networkError = { ok: false, reason: "network-error" };
    await expect(client.list(TOKEN_SCOPE)).resolves.toEqual(networkError);
    await expect(client.markRead(TOKEN_SCOPE, { ids: ["n1"] })).resolves.toEqual(networkError);
    await expect(client.listParticipants(TOKEN_SCOPE)).resolves.toEqual(networkError);
    await expect(client.getNotificationPrefs(TOKEN_SCOPE)).resolves.toEqual(networkError);
    await expect(
      client.patchNotificationPrefs(TOKEN_SCOPE, { mutedAll: true }),
    ).resolves.toEqual(networkError);
  });

  it("JSON でない応答や ok の無い応答は invalid-response", async () => {
    const notJson = createShareNotificationsApiClient(
      (async () => new Response("<html>", { status: 502 })) as typeof fetch,
    );
    await expect(notJson.list(OWNER_SCOPE)).resolves.toEqual({
      ok: false,
      reason: "invalid-response",
    });
    const noOk = createShareNotificationsApiClient(
      (async () => jsonResponse({ value: LIST })) as typeof fetch,
    );
    await expect(noOk.list(OWNER_SCOPE)).resolves.toEqual({
      ok: false,
      reason: "invalid-response",
    });
  });
});
