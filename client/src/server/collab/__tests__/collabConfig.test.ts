/** @jest-environment node */

import {
  readCollabEnvConfig,
  resolveCollabWsOrigin,
} from "@/server/collab/collabConfig";

const baseShareEnv = {
  AUTH_SECRET: "auth-secret",
  CF_SHARE_TOKEN_SECRET: "share-secret",
  CF_SHARE_ACCOUNT_ID: "acct",
  CF_SHARE_API_TOKEN: "token",
  CF_SHARE_D1_DATABASE_ID: "db",
  CF_SHARE_R2_ACCESS_KEY_ID: "ak",
  CF_SHARE_R2_SECRET_ACCESS_KEY: "sk",
  CF_SHARE_R2_BUCKET: "bucket",
  CF_SHARE_R2_ENDPOINT: "https://r2.example",
};

describe("collabConfig", () => {
  it("CF_COLLAB_WS_ORIGIN を origin 正本にする", () => {
    const config = readCollabEnvConfig({
      ...baseShareEnv,
      CF_COLLAB_TICKET_SECRET: "ticket",
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test/path",
    });
    expect(config?.wsOrigin).toBe("wss://collab.example.test");
    expect(config?.serviceSecret).toBeNull();
    expect(
      resolveCollabWsOrigin({
        ...baseShareEnv,
        CF_COLLAB_TICKET_SECRET: "ticket",
        CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
      }),
    ).toBe("wss://collab.example.test");
  });

  it("CF_COLLAB_SERVICE_SECRET を読む", () => {
    const config = readCollabEnvConfig({
      ...baseShareEnv,
      CF_COLLAB_TICKET_SECRET: "ticket",
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
      CF_COLLAB_SERVICE_SECRET: "svc",
    });
    expect(config?.serviceSecret).toBe("svc");
  });

  it("WS origin 欠落時は null（request host にフォールバックしない）", () => {
    expect(
      readCollabEnvConfig({
        ...baseShareEnv,
        CF_COLLAB_TICKET_SECRET: "ticket",
      }),
    ).toBeNull();
  });

  const productionEnv = {
    ...baseShareEnv,
    NODE_ENV: "production",
    CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
  };

  it("本番で CF_COLLAB_TICKET_SECRET が無ければ AUTH_SECRET があっても null（共同編集は無効）", () => {
    expect(readCollabEnvConfig(productionEnv)).toBeNull();
  });

  it("本番で CF_COLLAB_TICKET_SECRET があればそれを ticketSecret にする", () => {
    expect(
      readCollabEnvConfig({
        ...productionEnv,
        CF_COLLAB_TICKET_SECRET: "ticket",
      })?.ticketSecret,
    ).toBe("ticket");
  });

  it("本番で CF_COLLAB_TICKET_SECRET があっても CF_SHARE_TOKEN_SECRET が無ければ null（共有の設定に依存する）", () => {
    expect(
      readCollabEnvConfig({
        ...productionEnv,
        CF_SHARE_TOKEN_SECRET: undefined,
        CF_COLLAB_TICKET_SECRET: "ticket",
      }),
    ).toBeNull();
  });

  it("NODE_ENV=test で CF_COLLAB_TICKET_SECRET が無ければ AUTH_SECRET を使う", () => {
    expect(
      readCollabEnvConfig({
        ...baseShareEnv,
        NODE_ENV: "test",
        CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
      })?.ticketSecret,
    ).toBe("auth-secret");
  });
});
