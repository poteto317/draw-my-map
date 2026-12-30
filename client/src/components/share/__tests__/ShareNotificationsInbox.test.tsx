import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ShareNotificationsInbox,
  type ShareNotificationsInboxSource,
} from "@/components/share/ShareNotificationsInbox";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";
import { DEFAULT_SHARE_NOTIFICATION_PREFS } from "@/domain/share/shareNotificationPrefs";
import { createTestShareNotification as notification } from "@/testing/shareCommentFixtures";

function renderInbox(acceptSelection = true) {
  const user = userEvent.setup();
  const actions: [string, ...unknown[]][] = [];
  const record = (name: string) => (...args: unknown[]) => {
    actions.push([name, ...args]);
  };
  const source = {
    listState: "ready",
    notifications: [
      notification({ id: "n-1", threadId: "th-1", summary: "山田さんの返信" }),
      notification({
        id: "n-2", threadId: "th-7", commentId: "c-9", actorName: "佐藤", summary: "佐藤さんの返信",
      }),
      notification({
        id: "n-3", threadId: "th-3", commentId: "c-3", actorName: "鈴木", summary: "鈴木さんの返信",
      }),
    ],
    unreadCount: 3,
    notice: null,
    noticeSequence: 0,
    prefs: { ...DEFAULT_SHARE_NOTIFICATION_PREFS, mentionEnabled: false },
    prefsLoading: false,
    markRead: record("markRead"),
    markAllRead: record("markAllRead"),
    savePrefs: record("savePrefs"),
  } satisfies ShareNotificationsInboxSource;
  render(
    <ShareNotificationsInbox
      notifications={source}
      expanded
      onOpen={record("open")}
      onClose={record("close")}
      onSelectThread={(threadId) => {
        actions.push(["selectThread", threadId]);
        return acceptSelection;
      }}
    />,
  );
  expect(actions).toEqual([]);
  return { user, actions };
}

describe("ShareNotificationsInbox", () => {
  it("2 件目のスレッドを開けたら、その通知の ID だけを既読にする", async () => {
    const { user, actions } = renderInbox();
    await user.click(screen.getByRole("button", { name: "佐藤さんの返信" }));

    expect(actions).toStrictEqual([
      ["selectThread", "th-7"],
      ["markRead", ["n-2"]],
    ]);
  });

  it("スレッドの選択を拒否されたら通知を未読のまま残し、一覧も閉じない", async () => {
    const { user, actions } = renderInbox(false);
    await user.click(screen.getByRole("button", { name: "佐藤さんの返信" }));

    expect(actions).toStrictEqual([["selectThread", "th-7"]]);
    expect(screen.getByRole("button", { name: "佐藤さんの返信" }).closest("li"))
      .toHaveAttribute("data-unread", "true");
  });

  it("すべて既読ではスレッドを選ばず、全件の既読処理だけを呼ぶ", async () => {
    const { user, actions } = renderInbox();
    await user.click(screen.getByRole("button", { name: SHARE_NOTIFICATION_MESSAGES.markAllRead }));

    expect(actions).toStrictEqual([["markAllRead"]]);
  });

  it("メンション通知を有効にしたら、既読にせず変更した項目だけを保存する", async () => {
    const { user, actions } = renderInbox();
    const mention = screen.getByRole("checkbox", { name: SHARE_NOTIFICATION_MESSAGES.prefsMention });
    expect(mention).not.toBeChecked();
    await user.click(mention);

    expect(actions).toStrictEqual([["savePrefs", { mentionEnabled: true }]]);
  });
});
