import { act, renderHook, waitFor } from "@testing-library/react";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import type { ShareResult } from "@/domain/share/shareResult";
import {
  useMapEditorNotifications,
  type UseMapEditorNotificationsOptions,
} from "@/hooks/useMapEditorNotifications";
jest.mock("@/services/share/shareNotificationsApiClient", () => {
  const list = jest.fn();
  const markRead = jest.fn();
  const listParticipants = jest.fn();
  const getNotificationPrefs = jest.fn();
  const patchNotificationPrefs = jest.fn();
  return {
    createShareNotificationsApiClient: () => ({
      list,
      markRead,
      listParticipants,
      getNotificationPrefs,
      patchNotificationPrefs,
    }),
    __mock: { list, markRead, listParticipants, getNotificationPrefs, patchNotificationPrefs },
  };
});

const apiMock = jest.requireMock<{
  __mock: {
    list: jest.Mock;
    markRead: jest.Mock;
    listParticipants: jest.Mock;
    getNotificationPrefs: jest.Mock;
    patchNotificationPrefs: jest.Mock;
  };
}>("@/services/share/shareNotificationsApiClient").__mock;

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

function setup(overrides: Partial<UseMapEditorNotificationsOptions> = {}) {
  const openCommentsDialog = jest.fn();
  const hook = renderHook(
    (props: UseMapEditorNotificationsOptions) => useMapEditorNotifications(props),
    {
      initialProps: {
        mapId: "map-1",
        sharedMapId: "sm-1",
        userId: "u1",
        commentsEntryBlocked: false,
        openCommentsDialog,
        ...overrides,
      },
    },
  );
  return { ...hook, openCommentsDialog };
}

beforeEach(() => {
  apiMock.list.mockReset();
  apiMock.markRead.mockReset();
  apiMock.listParticipants.mockReset();
  apiMock.getNotificationPrefs.mockReset();
  apiMock.patchNotificationPrefs.mockReset();
  apiMock.list.mockResolvedValue({
    ok: true,
    value: { notifications: [notification()], unreadCount: 1 },
  } satisfies ShareResult<{ notifications: ShareNotificationView[]; unreadCount: number }>);
  apiMock.getNotificationPrefs.mockResolvedValue({
    ok: true,
    value: {
      mutedAll: false,
      emailEnabled: true,
      replyEnabled: true,
      resolveEnabled: true,
      reopenEnabled: true,
      mentionEnabled: true,
    },
  });
  apiMock.patchNotificationPrefs.mockImplementation(
    async (_scope: unknown, patch: Record<string, boolean>) => ({
      ok: true,
      value: {
        mutedAll: false,
        emailEnabled: true,
        replyEnabled: true,
        resolveEnabled: true,
        reopenEnabled: true,
        mentionEnabled: true,
        ...patch,
      },
    }),
  );
});

describe("useMapEditorNotifications", () => {
  it("sharedMapId と userId が揃うと owner scope で一覧を取り、inbox を開ける", async () => {
    const { result } = setup();
    expect(result.current.scope).toEqual({ kind: "owner", sharedMapId: "sm-1" });
    await waitFor(() => {
      expect(result.current.controller.listState).toBe("ready");
    });
    expect(result.current.controller.unreadCount).toBe(1);

    act(() => {
      result.current.openInbox();
    });
    expect(result.current.inboxOpen).toBe(true);
    expect(apiMock.list).toHaveBeenCalled();
  });

  it("userId が無いときは scope が null で UI 用の操作も no-op", () => {
    const { result } = setup({ userId: null });
    expect(result.current.scope).toBeNull();
    act(() => {
      result.current.openInbox();
    });
    expect(result.current.inboxOpen).toBe(false);
  });

  it("selectThread でフォーカスを残しコメントを all で開き、入口塞ぎ時は false を返し何もしない", () => {
    const { result, openCommentsDialog, rerender } = setup();
    let opened = false;
    act(() => {
      opened = result.current.selectThread("th-9");
    });
    expect(opened).toBe(true);
    expect(result.current.focusThreadId).toBe("th-9");
    expect(result.current.inboxOpen).toBe(false);
    expect(openCommentsDialog).toHaveBeenCalledWith("all");

    openCommentsDialog.mockClear();
    rerender({
      mapId: "map-1",
      sharedMapId: "sm-1",
      userId: "u1",
      commentsEntryBlocked: true,
      openCommentsDialog,
    });
    act(() => {
      opened = result.current.selectThread("th-10");
    });
    expect(opened).toBe(false);
    expect(result.current.focusThreadId).toBe("th-9");
    expect(openCommentsDialog).not.toHaveBeenCalled();
  });

  it("clearFocusThread でフォーカスを消す", () => {
    const { result } = setup();
    act(() => {
      result.current.selectThread("th-1");
    });
    act(() => {
      result.current.clearFocusThread();
    });
    expect(result.current.focusThreadId).toBeNull();
  });
});
