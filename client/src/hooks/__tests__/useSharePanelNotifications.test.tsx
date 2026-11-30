import { act, renderHook, waitFor } from "@testing-library/react";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import { DEFAULT_SHARE_NOTIFICATION_PREFS } from "@/domain/share/shareNotificationPrefs";
import type { ShareResult } from "@/domain/share/shareResult";
import {
  useSharePanelNotifications,
  type UseSharePanelNotificationsOptions,
} from "@/hooks/useSharePanelNotifications";
import type { ShareNotificationsApiClient } from "@/services/share/shareNotificationsApiClient";

const TOKEN_SCOPE: ShareCommentsScope = { kind: "token", token: "tok-1" };

function notification(overrides: Partial<ShareNotificationView> = {}): ShareNotificationView {
  return {
    id: "n1",
    kind: "reply",
    actorName: "山田",
    summary: "山田さんが返信しました",
    threadId: "th-1",
    commentId: "c-1",
    createdAt: "2026-11-30T00:00:00.000Z",
    readAt: null,
    ...overrides,
  };
}

function createApi(
  overrides: Partial<ShareNotificationsApiClient> = {},
): jest.Mocked<ShareNotificationsApiClient> {
  return {
    list: jest.fn(
      async () =>
        ({
          ok: true,
          value: { notifications: [notification()], unreadCount: 1 },
        }) as ShareResult<{ notifications: ShareNotificationView[]; unreadCount: number }>,
    ),
    markRead: jest.fn(
      async () =>
        ({ ok: true, value: { readIds: ["n1"], unreadCount: 0 } }) as ShareResult<{
          readIds: string[];
          unreadCount: number;
        }>,
    ),
    listParticipants: jest.fn(async () => ({ ok: true, value: { participants: [] } })),
    getNotificationPrefs: jest.fn(
      async () =>
        ({ ok: true, value: DEFAULT_SHARE_NOTIFICATION_PREFS }) as ShareResult<
          typeof DEFAULT_SHARE_NOTIFICATION_PREFS
        >,
    ),
    patchNotificationPrefs: jest.fn(
      async (_scope, patch) =>
        ({
          ok: true,
          value: { ...DEFAULT_SHARE_NOTIFICATION_PREFS, ...patch },
        }) as ShareResult<typeof DEFAULT_SHARE_NOTIFICATION_PREFS>,
    ),
    ...overrides,
  } as jest.Mocked<ShareNotificationsApiClient>;
}

function setup(overrides: Partial<UseSharePanelNotificationsOptions> = {}) {
  const api = overrides.api ?? createApi();
  const hook = renderHook(
    (props: UseSharePanelNotificationsOptions) => useSharePanelNotifications(props),
    {
      initialProps: {
        generationKey: "tok-1|u1",
        scope: TOKEN_SCOPE,
        enabled: true,
        api,
        ...overrides,
      },
    },
  );
  return { ...hook, api: api as jest.Mocked<ShareNotificationsApiClient> };
}

describe("useSharePanelNotifications", () => {
  it("enabled なら一覧を取り、openInbox で開き直す", async () => {
    const { result, api } = setup();
    await waitFor(() => {
      expect(result.current.controller.listState).toBe("ready");
    });
    expect(result.current.controller.unreadCount).toBe(1);

    act(() => {
      result.current.openInbox();
    });
    expect(result.current.inboxOpen).toBe(true);
    expect(api.list.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("enabled=false のとき openInbox は no-op", () => {
    const { result } = setup({ enabled: false, scope: TOKEN_SCOPE });
    act(() => {
      result.current.openInbox();
    });
    expect(result.current.inboxOpen).toBe(false);
  });

  it("selectThread でフォーカスを残し inbox を閉じ、clear で消す", () => {
    const { result } = setup();
    act(() => {
      result.current.openInbox();
      result.current.selectThread("th-9");
    });
    expect(result.current.focusThreadId).toBe("th-9");
    expect(result.current.inboxOpen).toBe(false);

    act(() => {
      result.current.clearFocusThread();
    });
    expect(result.current.focusThreadId).toBeNull();
  });
});
