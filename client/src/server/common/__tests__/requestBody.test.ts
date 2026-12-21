/** @jest-environment node */

import { readJsonBody } from "@/server/common/jsonBody";
import { readBodyWithinLimit } from "@/server/common/requestBody";

describe("readBodyWithinLimit", () => {
  it("Content-Length が上限超なら本文を読まず too-large", async () => {
    const request = new Request("http://localhost/api/share/maps", {
      method: "POST",
      headers: { "content-length": String(16 + 1) },
      body: "tiny",
    });
    expect(await readBodyWithinLimit(request, 16)).toEqual({ kind: "too-large" });
  });

  it("実バイトが上限超なら途中で打ち切って too-large", async () => {
    const request = new Request("http://localhost/api/share/maps", {
      method: "POST",
      body: "x".repeat(32),
    });
    expect(await readBodyWithinLimit(request, 16)).toEqual({ kind: "too-large" });
  });
});

describe("readJsonBody", () => {
  it.each([
    ["{", 400, "invalid-request"],
    ["123", 413, "too-large"],
  ] as const)("本文 %s のエラーを返しキャッシュ制御は呼び出し側に委ねる", async (body, status, reason) => {
    const request = new Request("http://localhost/", { method: "POST", body });
    const result = await readJsonBody(request, 2);
    if (result.ok) throw new Error("エラー応答を期待");
    expect(result.response.status).toBe(status);
    expect(result.response.headers.get("Cache-Control")).toBeNull();
    expect(result.response.headers.get("Content-Type")).toBe("application/json");
    expect(await result.response.json()).toEqual({ ok: false, reason });
  });
});
