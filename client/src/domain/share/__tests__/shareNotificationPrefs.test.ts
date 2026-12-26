import type { ShareNotificationKind } from "@/domain/share/shareNotification";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  isShareNotificationPrefs,
  kindEnabled,
  mergeShareNotificationPrefs,
  parseShareNotificationPrefsPatch,
  shouldDeliverEmail,
  shouldDeliverInApp,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";

function prefs(overrides: Partial<ShareNotificationPrefs> = {}): ShareNotificationPrefs {
  return { ...DEFAULT_SHARE_NOTIFICATION_PREFS, ...overrides };
}

describe("DEFAULT_SHARE_NOTIFICATION_PREFS", () => {
  it("行無し相当: mutedAll=false、種類・メールはすべて true", () => {
    expect(DEFAULT_SHARE_NOTIFICATION_PREFS).toEqual({
      mutedAll: false,
      emailEnabled: true,
      replyEnabled: true,
      resolveEnabled: true,
      reopenEnabled: true,
      mentionEnabled: true,
    });
  });
});

describe("kindEnabled", () => {
  it.each<[ShareNotificationKind, keyof ShareNotificationPrefs]>([
    ["reply", "replyEnabled"],
    ["resolve", "resolveEnabled"],
    ["reopen", "reopenEnabled"],
    ["mention", "mentionEnabled"],
  ])("%s は %s を見る", (kind, key) => {
    expect(kindEnabled(prefs({ [key]: true }), kind)).toBe(true);
    expect(kindEnabled(prefs({ [key]: false }), kind)).toBe(false);
  });

  it("他 kind のフラグは影響しない", () => {
    expect(kindEnabled(prefs({ replyEnabled: false, resolveEnabled: true }), "resolve")).toBe(
      true,
    );
    expect(kindEnabled(prefs({ replyEnabled: false, resolveEnabled: true }), "reply")).toBe(
      false,
    );
  });
});

describe("shouldDeliverInApp / shouldDeliverEmail", () => {
  it("default では in-app も email も配信する", () => {
    const p = prefs();
    expect(shouldDeliverInApp(p, "reply")).toBe(true);
    expect(shouldDeliverEmail(p, "reply")).toBe(true);
  });

  it("mutedAll が優先: kind が on でも in-app / email ともに false", () => {
    const p = prefs({ mutedAll: true, replyEnabled: true, emailEnabled: true });
    expect(kindEnabled(p, "reply")).toBe(true);
    expect(shouldDeliverInApp(p, "reply")).toBe(false);
    expect(shouldDeliverEmail(p, "reply")).toBe(false);
  });

  it("kind off なら in-app / email ともに false（emailEnabled が true でも）", () => {
    const p = prefs({ replyEnabled: false, emailEnabled: true });
    expect(shouldDeliverInApp(p, "reply")).toBe(false);
    expect(shouldDeliverEmail(p, "reply")).toBe(false);
  });

  it("email のみ off: in-app true / email false", () => {
    const p = prefs({ emailEnabled: false });
    expect(shouldDeliverInApp(p, "mention")).toBe(true);
    expect(shouldDeliverEmail(p, "mention")).toBe(false);
  });
});

describe("isShareNotificationPrefs", () => {
  it("DEFAULT 形は true", () => {
    expect(isShareNotificationPrefs(DEFAULT_SHARE_NOTIFICATION_PREFS)).toBe(true);
  });

  it("欠け・余分・非 boolean は false", () => {
    expect(isShareNotificationPrefs({ ...DEFAULT_SHARE_NOTIFICATION_PREFS, mutedAll: 1 })).toBe(
      false,
    );
    const missing: Partial<ShareNotificationPrefs> = prefs();
    delete missing.mutedAll;
    expect(isShareNotificationPrefs(missing)).toBe(false);
    expect(
      isShareNotificationPrefs({ ...DEFAULT_SHARE_NOTIFICATION_PREFS, email: "a@b.c" }),
    ).toBe(false);
    expect(isShareNotificationPrefs(null)).toBe(false);
  });
});

describe("mergeShareNotificationPrefs", () => {
  it("existing が null なら DEFAULT に patch を重ねる", () => {
    expect(mergeShareNotificationPrefs(null, { mutedAll: true })).toEqual({
      ...DEFAULT_SHARE_NOTIFICATION_PREFS,
      mutedAll: true,
    });
  });

  it("送ったキーだけ上書きし、省略キーは既存を残す", () => {
    const existing = prefs({ mutedAll: true, replyEnabled: false, emailEnabled: false });
    expect(mergeShareNotificationPrefs(existing, { emailEnabled: true })).toEqual({
      ...existing,
      emailEnabled: true,
    });
  });
});

describe("parseShareNotificationPrefsPatch", () => {
  it("空オブジェクトは空の Partial として成功", () => {
    expect(parseShareNotificationPrefsPatch({})).toEqual({ ok: true, value: {} });
  });

  it("許可キーの boolean 部分更新を返す", () => {
    expect(
      parseShareNotificationPrefsPatch({
        mutedAll: true,
        emailEnabled: false,
        replyEnabled: false,
      }),
    ).toEqual({
      ok: true,
      value: { mutedAll: true, emailEnabled: false, replyEnabled: false },
    });
  });

  it("未知キーは invalid-request", () => {
    expect(parseShareNotificationPrefsPatch({ mutedAll: true, digest: true })).toEqual({
      ok: false,
      reason: "invalid-request",
    });
  });

  it("email / sub は invalid-request（無視しない）", () => {
    expect(parseShareNotificationPrefsPatch({ email: "a@b.c" })).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(parseShareNotificationPrefsPatch({ sub: "google-sub" })).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(parseShareNotificationPrefsPatch({ mutedAll: false, sub: "x" })).toEqual({
      ok: false,
      reason: "invalid-request",
    });
  });

  it("非 boolean・非オブジェクトは invalid-request", () => {
    expect(parseShareNotificationPrefsPatch({ mutedAll: 1 })).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(parseShareNotificationPrefsPatch({ replyEnabled: "true" })).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(parseShareNotificationPrefsPatch(null)).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(parseShareNotificationPrefsPatch([])).toEqual({
      ok: false,
      reason: "invalid-request",
    });
    expect(parseShareNotificationPrefsPatch("mutedAll")).toEqual({
      ok: false,
      reason: "invalid-request",
    });
  });
});
