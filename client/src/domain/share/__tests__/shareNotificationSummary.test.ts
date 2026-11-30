import type { ShareNotificationKind } from "@/domain/share/shareNotification";
import {
  SHARE_NOTIFICATION_SUMMARY_MAX_LENGTH,
  buildNotificationSummary,
} from "@/domain/share/shareNotificationSummary";

describe("buildNotificationSummary", () => {
  it("上限は UTF-16 で 120", () => {
    expect(SHARE_NOTIFICATION_SUMMARY_MAX_LENGTH).toBe(120);
  });

  it.each<[ShareNotificationKind, string | undefined, string]>([
    ["reply", "こんにちは", "太郎さんが返信しました: こんにちは"],
    ["reply", undefined, "太郎さんが返信しました"],
    ["reply", "", "太郎さんが返信しました"],
    ["resolve", undefined, "太郎さんが解決しました"],
    ["reopen", undefined, "太郎さんが再開しました"],
    ["mention", "見てください", "太郎さんがあなたをメンションしました: 見てください"],
    ["mention", undefined, "太郎さんがあなたをメンションしました"],
  ])("kind=%s の日本語テンプレ", (kind, excerpt, expected) => {
    expect(buildNotificationSummary(kind, "太郎", excerpt)).toBe(expected);
  });

  it("全体を UTF-16 コード単位で 120 に切り詰める", () => {
    const longExcerpt = "あ".repeat(200);
    const summary = buildNotificationSummary("reply", "太郎", longExcerpt);
    expect(summary.length).toBe(120);
    expect(summary.startsWith("太郎さんが返信しました: ")).toBe(true);
  });

  it("ちょうど 120 はそのまま、121 は切り詰め", () => {
    const prefix = "太郎さんが返信しました: ";
    const exactly = "x".repeat(120 - prefix.length);
    expect(buildNotificationSummary("reply", "太郎", exactly).length).toBe(120);
    expect(buildNotificationSummary("reply", "太郎", exactly + "y").length).toBe(120);
  });

  it("絵文字は UTF-16 で 2 コード単位として数える", () => {
    const prefix = "太郎さんが返信しました: ";
    const emoji = "😀";
    const count = Math.floor((120 - prefix.length) / 2);
    const exact = emoji.repeat(count);
    expect(buildNotificationSummary("reply", "太郎", exact).length).toBe(
      prefix.length + count * 2,
    );
    const over = emoji.repeat(count + 1);
    const truncated = buildNotificationSummary("reply", "太郎", over);
    expect(truncated.length).toBe(120);
  });

  it("長い actorName だけでも 120 に収める", () => {
    const longName = "名".repeat(200);
    const summary = buildNotificationSummary("resolve", longName);
    expect(summary.length).toBe(120);
  });
});
