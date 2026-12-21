/** @jest-environment node */

import {
  isShareEmailDeliveryEnabled,
  readShareEmailEnvConfig,
} from "@/server/share/shareEmailConfig";

describe("readShareEmailEnvConfig", () => {
  it("EMAIL_RESEND_API_KEY / EMAIL_FROM / EMAIL_ENABLED を読む", () => {
    expect(
      readShareEmailEnvConfig({
        EMAIL_RESEND_API_KEY: "re_test",
        EMAIL_FROM: "notify@example.com",
        EMAIL_ENABLED: "true",
      }),
    ).toEqual({
      apiKey: "re_test",
      from: "notify@example.com",
      enabled: true,
    });
  });

  it("EMAIL_ENABLED=false を false に正規化し、欠落キーは空文字", () => {
    expect(
      readShareEmailEnvConfig({
        EMAIL_ENABLED: "false",
      }),
    ).toEqual({
      apiKey: "",
      from: "",
      enabled: false,
    });
  });

  it("EMAIL_ENABLED 未設定時は enabled を付けない（sender がキー有無で判定）", () => {
    expect(
      readShareEmailEnvConfig({
        EMAIL_RESEND_API_KEY: "re_test",
        EMAIL_FROM: "notify@example.com",
      }),
    ).toEqual({
      apiKey: "re_test",
      from: "notify@example.com",
    });
  });
});

describe("isShareEmailDeliveryEnabled", () => {
  it("apiKey と from があり enabled!==false なら true", () => {
    expect(
      isShareEmailDeliveryEnabled({
        apiKey: "re_test",
        from: "notify@example.com",
      }),
    ).toBe(true);
    expect(
      isShareEmailDeliveryEnabled({
        apiKey: "re_test",
        from: "notify@example.com",
        enabled: true,
      }),
    ).toBe(true);
  });

  it("キー欠落・空白・enabled=false なら false（配線で emailSender を未注入にする）", () => {
    expect(isShareEmailDeliveryEnabled({ apiKey: "", from: "" })).toBe(false);
    expect(
      isShareEmailDeliveryEnabled({ apiKey: "re_test", from: "" }),
    ).toBe(false);
    expect(
      isShareEmailDeliveryEnabled({
        apiKey: "re_test",
        from: "notify@example.com",
        enabled: false,
      }),
    ).toBe(false);
  });
});
