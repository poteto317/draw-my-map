/** @jest-environment node */

import {
  MIN_COLLAB_SECRET_LENGTH,
  readCollabSecret,
  resetCollabSecretWarnings,
} from "@/server/collab/collabSecret";

describe("collabSecret", () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    resetCollabSecretWarnings();
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  // collab-worker/src/secret.ts の MIN_SECRET_LENGTH と同じ値にする（別パッケージで import できないため、両方のテストで固定する）
  it("最小長は 32 文字", () => {
    expect(MIN_COLLAB_SECRET_LENGTH).toBe(32);
  });

  // 境界はリテラルで書く（定数から作らない）。対の 2 つは長さだけが違う
  it("31 文字は null、32 文字はそのまま返す", () => {
    expect(readCollabSecret("a".repeat(31), "CF_COLLAB_TICKET_SECRET")).toBeNull();
    expect(readCollabSecret("a".repeat(32), "CF_COLLAB_TICKET_SECRET")).toBe("a".repeat(32));
  });

  it("trim 後に 31 文字になる水増しは null、32 文字は trim しない値を返す", () => {
    expect(readCollabSecret(`${"a".repeat(31)} `, "CF_COLLAB_SERVICE_SECRET")).toBeNull();
    expect(readCollabSecret(` ${"a".repeat(31)}\n`, "CF_COLLAB_SERVICE_SECRET")).toBeNull();
    expect(readCollabSecret(`${"a".repeat(32)} `, "CF_COLLAB_SERVICE_SECRET")).toBe(`${"a".repeat(32)} `);
    expect(readCollabSecret(` ${"a".repeat(32)}\n`, "CF_COLLAB_SERVICE_SECRET")).toBe(` ${"a".repeat(32)}\n`);
  });

  it.each([undefined, "", "   ", "\t\n"])("%p は null で、警告を出さない（未設定扱い）", (value) => {
    expect(readCollabSecret(value, "CF_COLLAB_TICKET_SECRET")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("短いときは環境変数の名前だけの警告を 1 回出す", () => {
    expect(readCollabSecret("a".repeat(31), "CF_COLLAB_TICKET_SECRET")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("collab-secret-too-short CF_COLLAB_TICKET_SECRET");
  });

  it("32 文字では警告を出さない", () => {
    readCollabSecret("a".repeat(32), "CF_COLLAB_TICKET_SECRET");
    expect(warn).not.toHaveBeenCalled();
  });

  it("同じ名前は 2 回呼んでも 1 回、別の名前は別に 1 回、reset で戻る", () => {
    readCollabSecret("a".repeat(31), "CF_COLLAB_SERVICE_SECRET");
    readCollabSecret("a".repeat(31), "CF_COLLAB_SERVICE_SECRET");
    expect(warn).toHaveBeenCalledTimes(1);
    readCollabSecret("a".repeat(31), "AUTH_SECRET");
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenLastCalledWith("collab-secret-too-short AUTH_SECRET");
    resetCollabSecretWarnings();
    readCollabSecret("a".repeat(31), "CF_COLLAB_SERVICE_SECRET");
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("警告に値も実際の長さも含めない", () => {
    const secret = "z".repeat(31);
    readCollabSecret(secret, "CF_COLLAB_TICKET_SECRET");
    readCollabSecret(`${secret} `, "CF_COLLAB_SERVICE_SECRET");
    readCollabSecret(secret, "AUTH_SECRET");
    expect(warn).toHaveBeenCalledTimes(3);
    const text = JSON.stringify(warn.mock.calls);
    expect(text).not.toContain(secret);
    expect(text).not.toContain("31");
    expect(text).not.toContain("32");
  });
});
