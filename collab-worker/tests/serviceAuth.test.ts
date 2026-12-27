import { jest } from "@jest/globals";
import { requireServiceAuth } from "../src/serviceAuth";

const SERVICE_SECRET = "s".repeat(32);

function requestWith(authorization?: string): Request {
  return new Request("https://worker.example.test/rooms/map/export", {
    headers: authorization === undefined ? {} : { Authorization: authorization },
  });
}

describe("requireServiceAuth", () => {
  let log: jest.SpiedFunction<typeof console.log>;

  beforeEach(() => {
    log = jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    [undefined, "service-secret-missing"],
    ["", "service-secret-missing"],
    ["s".repeat(31), "service-secret-too-short"],
  ])("秘密が %p なら、同じ Bearer でも理由をログに 1 回出して false", (secret, reason) => {
    expect(requireServiceAuth(requestWith(`Bearer ${secret ?? ""}`), secret)).toBe(false);
    expect(log.mock.calls).toEqual([[reason]]);
  });

  it.each([
    ["最後の 1 文字が違う", `Bearer ${"s".repeat(31)}x`],
    ["長さが違う", `Bearer ${"s".repeat(33)}`],
    ["Bearer が無い", SERVICE_SECRET],
    ["ヘッダーが無い", undefined],
  ])("%s なら、ログを出さずに false", (_name, authorization) => {
    expect(requireServiceAuth(requestWith(authorization), SERVICE_SECRET)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it("Bearer が一致すれば、ログを出さずに true", () => {
    expect(requireServiceAuth(requestWith(`Bearer ${SERVICE_SECRET}`), SERVICE_SECRET)).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });
});
