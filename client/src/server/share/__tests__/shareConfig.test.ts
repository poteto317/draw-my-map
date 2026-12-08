/** @jest-environment node */

import {
  isShareEmailDeliveryEnabled,
  readShareEmailEnvConfig,
  readShareEnvConfig,
  readSharePublicOriginFromEnv,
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

describe("readSharePublicOriginFromEnv", () => {
  it.each([
    ["CF_SHARE_PUBLIC_ORIGIN", "https://share.example/"],
    ["AUTH_URL", "https://auth.example/api/auth"],
    ["NEXT_PUBLIC_APP_URL", "http://app.example:3000/path"],
  ])("%s だけがあればその origin を返す（パスと末尾の / を落とす）", (name, value) => {
    expect(readSharePublicOriginFromEnv({ [name]: value })).toBe(
      new URL(value).origin,
    );
  });

  it.each([
    ["https://user:pass@share.example:443/x", "https://share.example"],
    ["HTTPS://SHARE.EXAMPLE", "https://share.example"],
  ])(
    "資格情報・パス・既定ポートを返す origin に含めない（第三者宛てメールに出さない）: %s",
    (value, expected) => {
      expect(
        readSharePublicOriginFromEnv({ CF_SHARE_PUBLIC_ORIGIN: value }),
      ).toBe(expected);
    },
  );

  it("3 つともあれば CF_SHARE_PUBLIC_ORIGIN を使う", () => {
    expect(
      readSharePublicOriginFromEnv({
        CF_SHARE_PUBLIC_ORIGIN: "https://share.example",
        AUTH_URL: "https://auth.example",
        NEXT_PUBLIC_APP_URL: "https://app.example",
      }),
    ).toBe("https://share.example");
  });

  it("上位が空文字なら次の env を使う", () => {
    expect(
      readSharePublicOriginFromEnv({
        CF_SHARE_PUBLIC_ORIGIN: "",
        AUTH_URL: "",
        NEXT_PUBLIC_APP_URL: "https://app.example",
      }),
    ).toBe("https://app.example");
  });

  it.each([
    ["どれも無い", {}],
    [
      "すべて空文字",
      { CF_SHARE_PUBLIC_ORIGIN: "", AUTH_URL: "", NEXT_PUBLIC_APP_URL: "" },
    ],
  ])("%s なら null", (_label, env) => {
    expect(readSharePublicOriginFromEnv(env)).toBeNull();
  });

  it.each(["not a url", "foo:bar", "ftp://app.example"])(
    "最初に見つかった値 %s が使えなければ、後ろに正しい値があっても null",
    (bad) => {
      expect(
        readSharePublicOriginFromEnv({
          CF_SHARE_PUBLIC_ORIGIN: bad,
          AUTH_URL: "https://auth.example",
          NEXT_PUBLIC_APP_URL: "https://app.example",
        }),
      ).toBeNull();
    },
  );
});

describe("readShareEnvConfig の tokenSecret", () => {
  const requiredShareEnv = {
    CF_SHARE_ACCOUNT_ID: "acct",
    CF_SHARE_API_TOKEN: "token",
    CF_SHARE_D1_DATABASE_ID: "db",
    CF_SHARE_R2_ACCESS_KEY_ID: "ak",
    CF_SHARE_R2_SECRET_ACCESS_KEY: "sk",
    CF_SHARE_R2_BUCKET: "bucket",
    CF_SHARE_R2_ENDPOINT: "https://r2.example",
  };

  const productionEnv = {
    ...requiredShareEnv,
    NODE_ENV: "production",
    AUTH_SECRET: "auth-secret",
  };

  it("本番で CF_SHARE_TOKEN_SECRET が無ければ AUTH_SECRET があっても null", () => {
    expect(readShareEnvConfig(productionEnv)).toBeNull();
  });

  it("本番で CF_SHARE_TOKEN_SECRET があればそれを tokenSecret にする", () => {
    expect(
      readShareEnvConfig({
        ...productionEnv,
        CF_SHARE_TOKEN_SECRET: "share-secret",
      })?.tokenSecret,
    ).toBe("share-secret");
  });

  it("NODE_ENV=test で CF_SHARE_TOKEN_SECRET が無ければ AUTH_SECRET を使う", () => {
    expect(
      readShareEnvConfig({
        ...requiredShareEnv,
        NODE_ENV: "test",
        AUTH_SECRET: "auth-secret",
      })?.tokenSecret,
    ).toBe("auth-secret");
  });
});
