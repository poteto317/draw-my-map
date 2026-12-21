/** @jest-environment node */

import { readShareEnvConfig } from "@/server/common/shareConfig";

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
