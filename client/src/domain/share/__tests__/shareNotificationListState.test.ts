import type { ShareNotificationView } from "@/domain/share/shareNotification";
import {
  applyReadToNotifications,
  isShareNotificationsListValue,
  isShareNotificationsReadValue,
} from "@/domain/share/shareNotificationListState";

function row(overrides: Partial<ShareNotificationView> = {}): ShareNotificationView {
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

describe("isShareNotificationsListValue", () => {
  it("空配列と unreadCount 数値なら true", () => {
    expect(
      isShareNotificationsListValue({ notifications: [], unreadCount: 0 }),
    ).toBe(true);
  });

  it("要素が View 形なら true", () => {
    expect(
      isShareNotificationsListValue({
        notifications: [row()],
        unreadCount: 1,
      }),
    ).toBe(true);
  });

  it("形が欠けている・null・配列以外は false", () => {
    expect(isShareNotificationsListValue(null)).toBe(false);
    expect(isShareNotificationsListValue({ notifications: [], unreadCount: "0" })).toBe(
      false,
    );
    expect(isShareNotificationsListValue({ unreadCount: 0 })).toBe(false);
    expect(isShareNotificationsListValue({ ok: true })).toBe(false);
  });

  it("要素の必須フィールド欠落・kind 不正は false", () => {
    expect(
      isShareNotificationsListValue({
        notifications: [{ ...row(), id: undefined }],
        unreadCount: 1,
      }),
    ).toBe(false);
    expect(
      isShareNotificationsListValue({
        notifications: [{ id: "n1", kind: "reply" }],
        unreadCount: 0,
      }),
    ).toBe(false);
    expect(
      isShareNotificationsListValue({
        notifications: [{ ...row(), kind: "unknown" }],
        unreadCount: 1,
      }),
    ).toBe(false);
    expect(
      isShareNotificationsListValue({
        notifications: [{ ...row(), threadId: 1 }],
        unreadCount: 1,
      }),
    ).toBe(false);
  });
});

describe("isShareNotificationsReadValue", () => {
  it("readIds が文字列配列で unreadCount が数値なら true", () => {
    expect(
      isShareNotificationsReadValue({ readIds: ["a"], unreadCount: 1 }),
    ).toBe(true);
  });

  it("readIds に非文字列が混ざると false", () => {
    expect(
      isShareNotificationsReadValue({ readIds: ["a", 1], unreadCount: 0 }),
    ).toBe(false);
  });
});

describe("applyReadToNotifications", () => {
  it("空の readIds は同じ参照を返す", () => {
    const list = [row()];
    expect(applyReadToNotifications(list, [], "t")).toBe(list);
  });

  it("未読だけ readAt を埋め、既読と対象外は触らない", () => {
    const list = [
      row({ id: "a", readAt: null }),
      row({ id: "b", readAt: "2026-11-01T00:00:00.000Z" }),
      row({ id: "c", readAt: null }),
    ];
    const next = applyReadToNotifications(list, ["a", "b"], "2026-11-30T12:00:00.000Z");
    expect(next[0]?.readAt).toBe("2026-11-30T12:00:00.000Z");
    expect(next[1]?.readAt).toBe("2026-11-01T00:00:00.000Z");
    expect(next[2]?.readAt).toBeNull();
  });
});

it.each([null, [], "x", 1])("一覧・既読の応答と一覧の要素が %j なら false", (value) => {
  expect(isShareNotificationsListValue(value)).toBe(false);
  expect(isShareNotificationsReadValue(value)).toBe(false);
  expect(isShareNotificationsListValue({ notifications: [value], unreadCount: 0 })).toBe(false);
});
