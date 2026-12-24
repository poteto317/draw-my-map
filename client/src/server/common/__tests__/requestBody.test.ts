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

  function streamRequest(source: UnderlyingDefaultSource<Uint8Array>): Request {
    return new Request("http://localhost/", {
      method: "POST",
      body: new ReadableStream<Uint8Array>(source, { highWaterMark: 0 }),
      duplex: "half",
    } as RequestInit & { duplex: "half" });
  }

  it("Content-Length が無くても、上限を超えた時点で読むのをやめて too-large", async () => {
    const record = { pulled: 0, cancelled: false };
    const request = streamRequest({
      pull(controller) {
        record.pulled += 1;
        if (record.pulled > 100) controller.close();
        else controller.enqueue(new Uint8Array(8));
      },
      cancel() {
        record.cancelled = true;
      },
    });
    expect(request.headers.get("content-length")).toBeNull();
    expect(await readBodyWithinLimit(request, 16)).toEqual({ kind: "too-large" });
    expect(record).toEqual({ pulled: 3, cancelled: true });
  });

  it("上限ちょうどの本文は読み取る", async () => {
    const text = "x".repeat(16);
    const request = new Request("http://localhost/", { method: "POST", body: text });
    expect(await readBodyWithinLimit(request, 16)).toEqual({ kind: "ok", text });
  });

  it("読み取りの途中で失敗したら error", async () => {
    let pulled = 0;
    const request = streamRequest({
      pull(controller) {
        pulled += 1;
        if (pulled === 1) controller.enqueue(new Uint8Array(4));
        else controller.error(new Error("接続が切れた"));
      },
    });
    expect(await readBodyWithinLimit(request, 16)).toEqual({ kind: "error" });
  });

  it("本文が無ければ空の文字列を返す", async () => {
    const request = new Request("http://localhost/", { method: "POST" });
    expect(await readBodyWithinLimit(request, 16)).toEqual({ kind: "ok", text: "" });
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
