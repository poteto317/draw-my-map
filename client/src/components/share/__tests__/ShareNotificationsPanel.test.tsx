import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ShareNotificationsPanel,
  type ShareNotificationsPanelProps,
} from "@/components/share/ShareNotificationsPanel";
import type { ShareNotificationView } from "@/domain/share/shareNotification";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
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
    prefs: DEFAULT_SHARE_NOTIFICATION_PREFS,
    prefsLoading: false,
    onChangePrefs: jest.fn(async () => undefined),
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

  describe("通知設定（設計 §7 トグル極性）", () => {
    it("ON/OFF が prefs の boolean と一致し、切替で onChangePrefs に対応 patch を渡す", async () => {
      const user = userEvent.setup();
      const onChangePrefs = jest.fn(async () => undefined);
      const prefs: ShareNotificationPrefs = {
        mutedAll: false,
        emailEnabled: true,
        replyEnabled: true,
        resolveEnabled: false,
        reopenEnabled: true,
        mentionEnabled: false,
      };
      render(<ShareNotificationsPanel {...stubProps({ prefs, onChangePrefs })} />);

      const mute = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsMuteAll,
      });
      const reply = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsReply,
      });
      const resolve = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsResolve,
      });
      const reopen = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsReopen,
      });
      const mention = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsMention,
      });
      const email = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsEmail,
      });

      expect(mute).not.toBeChecked();
      expect(reply).toBeChecked();
      expect(resolve).not.toBeChecked();
      expect(reopen).toBeChecked();
      expect(mention).not.toBeChecked();
      expect(email).toBeChecked();

      await user.click(mute);
      expect(onChangePrefs).toHaveBeenCalledWith({ mutedAll: true });
      await user.click(reply);
      expect(onChangePrefs).toHaveBeenCalledWith({ replyEnabled: false });
      await user.click(resolve);
      expect(onChangePrefs).toHaveBeenCalledWith({ resolveEnabled: true });
      await user.click(email);
      expect(onChangePrefs).toHaveBeenCalledWith({ emailEnabled: false });
    });

    it("初回 prefsLoading 中（prefs null）は読み込み表示しトグルを出さない", () => {
      render(
        <ShareNotificationsPanel
          {...stubProps({ prefs: null, prefsLoading: true })}
        />,
      );
      expect(screen.getByTestId("share-notifications-prefs")).toBeInTheDocument();
      expect(screen.getByText(SHARE_NOTIFICATION_MESSAGES.prefsLoading)).toBeInTheDocument();
      expect(
        screen.queryByRole("checkbox", { name: SHARE_NOTIFICATION_MESSAGES.prefsMuteAll }),
      ).not.toBeInTheDocument();
    });

    it("prefs がある再読込中はトグルを残し disabled にする", () => {
      render(
        <ShareNotificationsPanel
          {...stubProps({
            prefs: DEFAULT_SHARE_NOTIFICATION_PREFS,
            prefsLoading: true,
          })}
        />,
      );
      expect(
        screen.queryByText(SHARE_NOTIFICATION_MESSAGES.prefsLoading),
      ).not.toBeInTheDocument();
      const mute = screen.getByRole("checkbox", {
        name: SHARE_NOTIFICATION_MESSAGES.prefsMuteAll,
      });
      expect(mute).toBeInTheDocument();
      expect(mute).toBeDisabled();
    });

    it("prefs が null で読込完了後は節ごと出さない（失敗は notice）", () => {
      render(
        <ShareNotificationsPanel
          {...stubProps({ prefs: null, prefsLoading: false })}
        />,
      );
      expect(screen.queryByTestId("share-notifications-prefs")).not.toBeInTheDocument();
      expect(
        screen.queryByText(SHARE_NOTIFICATION_MESSAGES.prefsSectionTitle),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(SHARE_NOTIFICATION_MESSAGES.prefsLoading),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("checkbox", { name: SHARE_NOTIFICATION_MESSAGES.prefsMuteAll }),
      ).not.toBeInTheDocument();
    });

    it("prefs 保存失敗 notice は通知パネル枠（share-notifications-notice）に出す（L-166）", async () => {
      const notice: OperationNotice = {
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.prefsSaveFailed,
      };
      render(
        <ShareNotificationsPanel
          {...stubProps({ notice, noticeSequence: 4 })}
        />,
      );
      expect(await screen.findByTestId("share-notifications-notice")).toHaveTextContent(
        SHARE_NOTIFICATION_MESSAGES.prefsSaveFailed,
      );
      expect(screen.queryByTestId("share-comments-notice")).not.toBeInTheDocument();
    });
  });
});

