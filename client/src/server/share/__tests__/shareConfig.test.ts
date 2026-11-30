/** @jest-environment node */

import {
  isShareEmailDeliveryEnabled,
  readShareEmailEnvConfig,
  resolveSharePublicOrigin,
} from "@/server/share/shareConfig";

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

describe("resolveSharePublicOrigin", () => {
  it("CF_SHARE_PUBLIC_ORIGIN を最優先する", () => {
    expect(
      resolveSharePublicOrigin(
        {
          CF_SHARE_PUBLIC_ORIGIN: "https://share.example/",
          AUTH_URL: "https://auth.example",
          NEXT_PUBLIC_APP_URL: "https://app.example",
        },
        new Request("http://spoofed.example/api/share/maps", {
          headers: {
            "x-forwarded-host": "evil.example",
            "x-forwarded-proto": "https",
          },
        }),
      ),
    ).toBe("https://share.example");
  });

  it("env が無ければ request.url の origin を使い x-forwarded-* は見ない", () => {
    expect(
      resolveSharePublicOrigin(
        {},
        new Request("http://localhost:3000/api/share/maps", {
          headers: {
            "x-forwarded-host": "evil.example",
            "x-forwarded-proto": "https",
          },
        }),
      ),
    ).toBe("http://localhost:3000");
  });

  it("AUTH_URL は CF_SHARE_PUBLIC_ORIGIN の次に使う", () => {
    expect(
      resolveSharePublicOrigin({
        AUTH_URL: "https://auth.example/api/auth",
        NEXT_PUBLIC_APP_URL: "https://app.example",
      }),
    ).toBe("https://auth.example");
  });
});
