import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ShareNotificationsControl } from "@/components/share/ShareNotificationsControl";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import { DEFAULT_SHARE_NOTIFICATION_PREFS } from "@/domain/share/shareNotificationPrefs";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";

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

describe("ShareNotificationsControl", () => {
  it("未読バッジを出し、開くと一覧を見せ、項目選択は onSelectThread に委譲（閉じは呼び出し側）", async () => {
    const user = userEvent.setup();
    const onOpen = jest.fn();
    const onClose = jest.fn();
    const onSelectThread = jest.fn(() => true);
    const { rerender } = render(
      <ShareNotificationsControl
        expanded={false}
        unreadCount={2}
        onOpen={onOpen}
        onClose={onClose}
        listState="ready"
        notifications={[notification()]}
        notice={null}
        noticeSequence={0}
        onMarkRead={jest.fn()}
        onMarkAllRead={jest.fn()}
        onSelectThread={onSelectThread}
        prefs={DEFAULT_SHARE_NOTIFICATION_PREFS}
        prefsLoading={false}
        onChangePrefs={jest.fn()}
      />,
    );
    const control = screen.getByTestId("share-notifications-control");
    expect(within(control).getByTestId("share-notifications-unread-badge")).toHaveTextContent("2");
    await user.click(within(control).getByRole("button", { name: /通知/ }));
    expect(onOpen).toHaveBeenCalled();

    rerender(
      <ShareNotificationsControl
        expanded
        unreadCount={2}
        onOpen={onOpen}
        onClose={onClose}
        listState="ready"
        notifications={[notification({ summary: "返信あり" })]}
        notice={null}
        noticeSequence={0}
        onMarkRead={jest.fn()}
        onMarkAllRead={jest.fn()}
        onSelectThread={onSelectThread}
        prefs={DEFAULT_SHARE_NOTIFICATION_PREFS}
        prefsLoading={false}
        onChangePrefs={jest.fn()}
      />,
    );
    expect(screen.getByTestId("share-notifications-panel")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /返信あり/ }));
    expect(onSelectThread).toHaveBeenCalledWith("th-1");
    // 選択成功時の閉鎖は inbox UI hook の正本。Control は onClose しない
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(SHARE_NOTIFICATION_MESSAGES.markAllRead)).toBeInTheDocument();
  });

  it("onSelectThread が false（入口塞ぎ）のときは閉じず markRead もしない", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const onSelectThread = jest.fn(() => false);
    const onMarkRead = jest.fn();
    render(
      <ShareNotificationsControl
        expanded
        unreadCount={1}
        onOpen={jest.fn()}
        onClose={onClose}
        listState="ready"
        notifications={[notification({ summary: "返信あり" })]}
        notice={null}
        noticeSequence={0}
        onMarkRead={onMarkRead}
        onMarkAllRead={jest.fn()}
        onSelectThread={onSelectThread}
        prefs={DEFAULT_SHARE_NOTIFICATION_PREFS}
        prefsLoading={false}
        onChangePrefs={jest.fn()}
      />,
    );
    expect(screen.getByTestId("share-notifications-panel")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /返信あり/ }));
    expect(onSelectThread).toHaveBeenCalledWith("th-1");
    expect(onClose).not.toHaveBeenCalled();
    expect(onMarkRead).not.toHaveBeenCalled();
    expect(screen.getByTestId("share-notifications-panel")).toBeInTheDocument();
  });

  it("開閉の変化では onClose を呼ばず、外れると呼ぶ", () => {
    const onClose = jest.fn();
    const control = (expanded: boolean) => (
      <ShareNotificationsControl
        expanded={expanded}
        unreadCount={0}
        onOpen={jest.fn()}
        onClose={onClose}
        listState="ready"
        notifications={[]}
        notice={null}
        noticeSequence={0}
        onMarkRead={jest.fn()}
        onMarkAllRead={jest.fn()}
        onSelectThread={jest.fn()}
        prefs={DEFAULT_SHARE_NOTIFICATION_PREFS}
        prefsLoading={false}
        onChangePrefs={jest.fn()}
      />
    );
    const { rerender, unmount } = render(control(false));
    rerender(control(true));
    rerender(control(false));
    rerender(control(true));
    expect(onClose).not.toHaveBeenCalled();

    unmount();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
