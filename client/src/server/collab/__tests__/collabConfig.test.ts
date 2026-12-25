/** @jest-environment node */

import { readCollabEnvConfig } from "@/server/collab/collabConfig";
import { resetCollabSecretWarnings } from "@/server/collab/collabSecret";

// 偽の値（繰り返し）。本物の秘密は使わない
const TICKET_SECRET = "t".repeat(32);
const SERVICE_SECRET = "s".repeat(32);
const AUTH_SECRET_VALUE = "u".repeat(32);

const baseShareEnv = {
  AUTH_SECRET: AUTH_SECRET_VALUE,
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
  let warn: jest.SpyInstance;

  beforeEach(() => {
    resetCollabSecretWarnings();
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it("CF_COLLAB_WS_ORIGIN を origin 正本にする", () => {
    const config = readCollabEnvConfig({
      ...baseShareEnv,
      CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test/path",
    });
    expect(config?.wsOrigin).toBe("wss://collab.example.test");
    expect(config?.serviceSecret).toBeNull();
    expect(
      readCollabEnvConfig({
        ...baseShareEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
      })?.wsOrigin ?? null,
    ).toBe("wss://collab.example.test");
  });

  it("CF_COLLAB_SERVICE_SECRET を読む", () => {
    const config = readCollabEnvConfig({
      ...baseShareEnv,
      CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
      CF_COLLAB_SERVICE_SECRET: SERVICE_SECRET,
    });
    expect(config?.serviceSecret).toBe(SERVICE_SECRET);
  });

  it("WS origin 欠落時は null（request host にフォールバックしない）", () => {
    expect(
      readCollabEnvConfig({
        ...baseShareEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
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
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
      })?.ticketSecret,
    ).toBe(TICKET_SECRET);
  });

  it("本番で CF_COLLAB_TICKET_SECRET があっても CF_SHARE_TOKEN_SECRET が無ければ null（共有の設定に依存する）", () => {
    expect(
      readCollabEnvConfig({
        ...productionEnv,
        CF_SHARE_TOKEN_SECRET: undefined,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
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
    ).toBe(AUTH_SECRET_VALUE);
  });
});

describe("collabConfig の最小長", () => {
  // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
  const SHORT = "a".repeat(31);
  const ENOUGH = "a".repeat(32);
  let warn: jest.SpyInstance;

  beforeEach(() => {
    resetCollabSecretWarnings();
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  const productionEnv = {
    ...baseShareEnv,
    NODE_ENV: "production",
    CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
  };

  /** 警告のすべての引数を JSON にした文字列 */
  function warnedText(): string {
    return JSON.stringify(warn.mock.calls);
  }

  it("CF_COLLAB_TICKET_SECRET が 31 文字なら null、32 文字なら使える（AUTH_SECRET が長くても短い値の後に倒れない）", () => {
    expect(
      readCollabEnvConfig({
        ...productionEnv,
        NODE_ENV: "test",
        CF_COLLAB_TICKET_SECRET: SHORT,
      }),
    ).toBeNull();
    expect(
      readCollabEnvConfig({
        ...productionEnv,
        NODE_ENV: "test",
        CF_COLLAB_TICKET_SECRET: ENOUGH,
      })?.ticketSecret,
    ).toBe(ENOUGH);
  });

  it("CF_COLLAB_TICKET_SECRET が 31 文字のとき、警告の名前は CF_COLLAB_TICKET_SECRET（AUTH_SECRET ではない）で、値も長さも出さない", () => {
    readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", CF_COLLAB_TICKET_SECRET: SHORT });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_TICKET_SECRET");
    expect(warnedText()).not.toContain(SHORT);
    expect(warnedText()).not.toContain("31");
  });

  it("NODE_ENV=test の AUTH_SECRET フォールバックが 31 文字なら null、32 文字なら使える", () => {
    expect(
      readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: SHORT }),
    ).toBeNull();
    expect(
      readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: ENOUGH })?.ticketSecret,
    ).toBe(ENOUGH);
  });

  it("NODE_ENV=development の AUTH_SECRET フォールバックにも同じ検査をする", () => {
    expect(
      readCollabEnvConfig({ ...productionEnv, NODE_ENV: "development", AUTH_SECRET: SHORT }),
    ).toBeNull();
    expect(
      readCollabEnvConfig({ ...productionEnv, NODE_ENV: "development", AUTH_SECRET: ENOUGH })?.ticketSecret,
    ).toBe(ENOUGH);
  });

  it("AUTH_SECRET フォールバックが 31 文字のとき、警告の名前は AUTH_SECRET で、値も長さも出さない", () => {
    readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: SHORT });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short AUTH_SECRET");
    expect(warnedText()).not.toContain(SHORT);
    expect(warnedText()).not.toContain("31");
  });

  it("CF_COLLAB_TICKET_SECRET が空白だけ・未設定なら未設定扱いで、警告の名前は AUTH_SECRET", () => {
    readCollabEnvConfig({
      ...productionEnv,
      NODE_ENV: "test",
      CF_COLLAB_TICKET_SECRET: "   ",
      AUTH_SECRET: SHORT,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short AUTH_SECRET");
    resetCollabSecretWarnings();
    warn.mockClear();
    readCollabEnvConfig({ ...productionEnv, NODE_ENV: "test", AUTH_SECRET: SHORT });
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short AUTH_SECRET");
  });

  it("CF_COLLAB_TICKET_SECRET と AUTH_SECRET が同じ短い値でも、警告の名前は CF_COLLAB_TICKET_SECRET", () => {
    readCollabEnvConfig({
      ...productionEnv,
      NODE_ENV: "test",
      CF_COLLAB_TICKET_SECRET: SHORT,
      AUTH_SECRET: SHORT,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_TICKET_SECRET");
  });

  it("本番でも CF_COLLAB_TICKET_SECRET が 31 文字なら null", () => {
    expect(readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: SHORT })).toBeNull();
    expect(readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: ENOUGH })?.ticketSecret).toBe(ENOUGH);
  });

  it("trim 後に 31 文字になる CF_COLLAB_TICKET_SECRET は拒否し、32 文字に空白が付いた値は trim せずに返す", () => {
    expect(readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: `${SHORT} ` })).toBeNull();
    expect(
      readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: `${ENOUGH} ` })?.ticketSecret,
    ).toBe(`${ENOUGH} `);
  });

  it("CF_COLLAB_SERVICE_SECRET が 31 文字なら serviceSecret は null、32 文字なら使える", () => {
    const withService = (value: string) =>
      readCollabEnvConfig({
        ...productionEnv,
        CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
        CF_COLLAB_SERVICE_SECRET: value,
      });
    expect(withService(SHORT)?.serviceSecret).toBeNull();
    expect(withService(ENOUGH)?.serviceSecret).toBe(ENOUGH);
    expect(withService(`${SHORT} `)?.serviceSecret).toBeNull();
    expect(withService(`${ENOUGH} `)?.serviceSecret).toBe(`${ENOUGH} `);
  });

  it("CF_COLLAB_SERVICE_SECRET が 31 文字でも、設定全体は null にならない（ticketSecret は使える）", () => {
    const config = readCollabEnvConfig({
      ...productionEnv,
      CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
      CF_COLLAB_SERVICE_SECRET: SHORT,
    });
    expect(config).not.toBeNull();
    expect(config?.ticketSecret).toBe(TICKET_SECRET);
  });

  it("CF_COLLAB_SERVICE_SECRET が 31 文字のとき、警告の名前は CF_COLLAB_SERVICE_SECRET で、値も長さも出さない", () => {
    readCollabEnvConfig({
      ...productionEnv,
      CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
      CF_COLLAB_SERVICE_SECRET: SHORT,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_SERVICE_SECRET");
    expect(warnedText()).not.toContain(SHORT);
    expect(warnedText()).not.toContain("31");
  });

  it("同じ設定を何度読んでも、警告は名前ごとに 1 回", () => {
    const env = { ...productionEnv, CF_COLLAB_TICKET_SECRET: SHORT, NODE_ENV: "test" };
    readCollabEnvConfig(env);
    readCollabEnvConfig(env);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("CF_COLLAB_SERVICE_SECRET が空白だけなら serviceSecret は null（挙動の変更。今までは受け入れていた）で、警告は出さない", () => {
    const config = readCollabEnvConfig({
      ...productionEnv,
      CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
      CF_COLLAB_SERVICE_SECRET: "   ",
    });
    expect(config).not.toBeNull();
    expect(config?.serviceSecret).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("未設定・空の秘密では警告を出さない", () => {
    readCollabEnvConfig({ ...productionEnv, CF_COLLAB_TICKET_SECRET: "", CF_COLLAB_SERVICE_SECRET: "" });
    readCollabEnvConfig({ ...productionEnv });
    expect(warn).not.toHaveBeenCalled();
  });
});

it.each([
  ["production", "ws://localhost:8787", "ws://localhost:8787"],
  ["production", "http://localhost", "http://localhost"],
  ["production", "ws://localhost.example", null],
  ["production", "http://127.0.0.1", null],
  ["production", " WSS://ROOM.test/path\n", "wss://room.test"],
  ["development", "ws://room.test", "ws://room.test"],
  ["test", "http://room.test", "http://room.test"],
  [undefined, "ws://room.test", null],
  ["test", "https://user:pass@room.test", null],
  ["test", "ftp://room.test", null],
  ["test", "invalid", null],
  ["test", "  ", null],
])("%s で %s の許可を判定する", (NODE_ENV, CF_COLLAB_WS_ORIGIN, expected) => {
  expect(readCollabEnvConfig({
    ...baseShareEnv, NODE_ENV, CF_COLLAB_WS_ORIGIN, CF_COLLAB_TICKET_SECRET: TICKET_SECRET,
  })?.wsOrigin ?? null).toBe(expected);
});
