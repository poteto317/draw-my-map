import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ShareNotificationsPanel,
  type ShareNotificationsPanelProps,
} from "@/components/share/ShareNotificationsPanel";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";
import type { OperationNotice } from "@/types/operationNotice";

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

function stubProps(
  overrides: Partial<ShareNotificationsPanelProps> = {},
): ShareNotificationsPanelProps {
  return {
    listState: "ready",
    notifications: [notification()],
    unreadCount: 1,
    notice: null,
    noticeSequence: 0,
    onMarkRead: jest.fn(async () => undefined),
    onMarkAllRead: jest.fn(async () => undefined),
    onSelectThread: jest.fn(),
    ...overrides,
  };
}

describe("ShareNotificationsPanel", () => {
  it("一覧と未読件数を出し、項目クリックで threadId を渡し未読なら既読にする", async () => {
    const user = userEvent.setup();
    const onSelectThread = jest.fn();
    const onMarkRead = jest.fn(async () => undefined);
    render(
      <ShareNotificationsPanel
        {...stubProps({
          notifications: [
            notification({ id: "n1", threadId: "th-1", summary: "返信あり" }),
            notification({
              id: "n2",
              threadId: "th-2",
              summary: "解決しました",
              readAt: "2026-11-30T01:00:00.000Z",
            }),
          ],
          unreadCount: 1,
          onSelectThread,
          onMarkRead,
        })}
      />,
    );
    const panel = screen.getByTestId("share-notifications-panel");
    expect(within(panel).getByText("返信あり")).toBeInTheDocument();
    expect(within(panel).getByText("解決しました")).toBeInTheDocument();
    expect(within(panel).getByText(`${SHARE_NOTIFICATION_MESSAGES.unreadBadge} 1`)).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: /返信あり/ }));
    expect(onSelectThread).toHaveBeenCalledWith("th-1");
    expect(onMarkRead).toHaveBeenCalledWith(["n1"]);
  });

  it("onSelectThread が false のときは markRead しない", async () => {
    const user = userEvent.setup();
    const onSelectThread = jest.fn(() => false);
    const onMarkRead = jest.fn(async () => undefined);
    render(
      <ShareNotificationsPanel
        {...stubProps({
          notifications: [notification({ id: "n1", summary: "返信あり" })],
          unreadCount: 1,
          onSelectThread,
          onMarkRead,
        })}
      />,
    );
    await user.click(screen.getByRole("button", { name: /返信あり/ }));
    expect(onSelectThread).toHaveBeenCalledWith("th-1");
    expect(onMarkRead).not.toHaveBeenCalled();
  });

  it("既読済みの項目クリックでは markRead せず threadId だけ渡す", async () => {
    const user = userEvent.setup();
    const onSelectThread = jest.fn();
    const onMarkRead = jest.fn(async () => undefined);
    render(
      <ShareNotificationsPanel
        {...stubProps({
          notifications: [
            notification({
              id: "n2",
              threadId: "th-2",
              summary: "解決しました",
              readAt: "2026-11-30T01:00:00.000Z",
            }),
          ],
          unreadCount: 0,
          onSelectThread,
          onMarkRead,
        })}
      />,
    );
    await user.click(screen.getByRole("button", { name: /解決しました/ }));
    expect(onSelectThread).toHaveBeenCalledWith("th-2");
    expect(onMarkRead).not.toHaveBeenCalled();
  });

  it("1 件既読とすべて既読を呼べる", async () => {
    const user = userEvent.setup();
    const onMarkRead = jest.fn(async () => undefined);
    const onMarkAllRead = jest.fn(async () => undefined);
    render(
      <ShareNotificationsPanel
        {...stubProps({
          notifications: [
            notification({ id: "n1", summary: "未読A" }),
            notification({ id: "n2", summary: "未読B", threadId: "th-2" }),
          ],
          unreadCount: 2,
          onMarkRead,
          onMarkAllRead,
        })}
      />,
    );
    const panel = screen.getByTestId("share-notifications-panel");
    await user.click(
      within(panel).getAllByRole("button", { name: SHARE_NOTIFICATION_MESSAGES.markRead })[0]!,
    );
    expect(onMarkRead).toHaveBeenCalledWith(["n1"]);

    await user.click(within(panel).getByRole("button", { name: SHARE_NOTIFICATION_MESSAGES.markAllRead }));
    expect(onMarkAllRead).toHaveBeenCalled();
  });

  it("読込中・空・操作 notice を表示する", async () => {
    const { rerender } = render(
      <ShareNotificationsPanel {...stubProps({ listState: "loading", notifications: [], unreadCount: 0 })} />,
    );
    expect(screen.getByText(SHARE_NOTIFICATION_MESSAGES.loading)).toBeInTheDocument();

    rerender(
      <ShareNotificationsPanel {...stubProps({ listState: "ready", notifications: [], unreadCount: 0 })} />,
    );
    expect(screen.getByText(SHARE_NOTIFICATION_MESSAGES.empty)).toBeInTheDocument();

    const notice: OperationNotice = { kind: "error", message: SHARE_NOTIFICATION_MESSAGES.markReadFailed };
    rerender(
      <ShareNotificationsPanel
        {...stubProps({
          listState: "ready",
          notifications: [notification()],
          unreadCount: 1,
          notice,
          noticeSequence: 3,
        })}
      />,
    );
    expect(await screen.findByTestId("share-notifications-notice")).toHaveTextContent(
      SHARE_NOTIFICATION_MESSAGES.markReadFailed,
    );
  });
});

