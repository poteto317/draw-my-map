/** @jest-environment node */
import { createCloudflareImageGenerator } from "@/server/illustration/cloudflareImageGenerator";
import { runCloudflareModel } from "@/server/illustration/cloudflareRunModel";
import { createCloudflareTranslator } from "@/server/illustration/cloudflareTranslator";
import { stalledFetch } from "@/testing/stalledFetch";

const config = { accountId: "acct-123", apiToken: "secret-token-xyz" };

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function run(response: Response) {
  const fetchImpl = jest.fn().mockResolvedValue(response);
  return runCloudflareModel(config, "@cf/test/model", { input: 1 }, { fetchImpl });
}

const upstreamError = {
  name: "ImageGenerationError",
  kind: "upstream-error",
  message: "AIの呼び出しに失敗しました",
};

describe.each([
  { model: "翻訳", create: createCloudflareTranslator, timeoutMs: 30_000 },
  { model: "画像生成", create: createCloudflareImageGenerator, timeoutMs: 60_000 },
])("$model の中断処理", ({ create, timeoutMs }) => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("テスト中の外部通信は禁止"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("切断済みなら理由を伏せ、送信しない", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({ success: true, result: { translated_text: "budget", image: "B" } }),
    );
    const signal = AbortSignal.abort(new Error("private-reason"));

    const result = create(config, fetchImpl)("予算", signal);
    await expect(result).rejects.toMatchObject(upstreamError);
    await expect(result).rejects.not.toHaveProperty("cause");

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  describe.each([
    { phase: "ヘッダー待ち", status: undefined, expected: upstreamError },
    { phase: "HTTP 200 の本文読み取り", status: 200, expected: upstreamError },
    {
      phase: "HTTP 429 の本文読み取り",
      status: 429,
      expected: { name: "ImageGenerationError", kind: "quota-exceeded", message: "AIの無料枠を使い切りました" },
    },
  ])("$phase", ({ status, expected }) => {
    it.each(["切断", "時間切れ"])("%sで直ちに上流を中断し、理由を伏せる", async (trigger) => {
      const { fetchImpl, started, release } = stalledFetch(status);
      const request = new AbortController();
      const result = create(config, fetchImpl)("予算", request.signal);
      try {
        const upstream = await Promise.race([
          started,
          result.then(() => {
            throw new Error("待機前に完了しました");
          }),
        ]);
        expect(upstream.aborted).toBe(false);
        if (trigger === "切断") {
          request.abort(new Error("private-reason"));
        } else {
          jest.advanceTimersByTime(timeoutMs - 1);
          expect(upstream.aborted).toBe(false);
          jest.advanceTimersByTime(1);
          expect(request.signal.aborted).toBe(false);
        }
        expect(upstream.aborted).toBe(true);
        await expect(result).rejects.toMatchObject(expected);
        await expect(result).rejects.not.toHaveProperty("cause");
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        release();
        await Promise.allSettled([result]);
      }
    });
  });
});

describe("runCloudflareModel", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("成功した応答の result をそのまま返す（中身は検証しない）", async () => {
    await expect(run(jsonResponse({ success: true, result: { anything: [1, 2] } }))).resolves.toEqual({
      anything: [1, 2],
    });
    await expect(run(jsonResponse({ success: true, result: null }))).resolves.toBeNull();
    await expect(run(jsonResponse({ success: true }))).resolves.toBeUndefined();
  });

  it("fetchImpl を渡さないときはグローバルの fetch を使う", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ success: true, result: "R" }));

    await expect(runCloudflareModel(config, "@cf/test/model", { input: 1 })).resolves.toBe("R");
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/accounts/acct-123/ai/run/@cf/test/model",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ input: 1 }) }),
    );
  });

  describe("応答本文の形が想定と違う", () => {
    it.each([
      ["null", null],
      ["配列", [{ success: true, result: "R" }]],
      ["文字列", "success"],
      ["数値", 1],
    ])("HTTP 200 の本文が%sなら upstream-error", async (_name, body) => {
      await expect(run(jsonResponse(body))).rejects.toMatchObject({ kind: "upstream-error" });
    });

    it.each([
      ["文字列の \"true\"", "true"],
      ["数値の 1", 1],
    ])("success が%sなら成功とみなさず upstream-error", async (_name, success) => {
      await expect(run(jsonResponse({ success, result: "R" }))).rejects.toMatchObject({
        kind: "upstream-error",
      });
    });

    it.each([
      ["errors が文字列", { success: false, errors: "NSFW" }],
      ["errors の先頭が null", { success: false, errors: [null] }],
      ["errors が空の配列", { success: false, errors: [] }],
      ["code が文字列の \"8007\"", { success: false, errors: [{ code: "8007", message: "bad input" }] }],
      ["message が文字列でない", { success: false, errors: [{ code: 1, message: ["NSFW"] }] }],
    ])("400 で%sなら content-rejected と判定せず upstream-error", async (_name, body) => {
      await expect(run(jsonResponse(body, { status: 400 }))).rejects.toMatchObject({
        kind: "upstream-error",
      });
    });

    it("message が文字列でなければ、無料枠の超過のパターンを照合しない", async () => {
      await expect(
        run(jsonResponse({ success: false, errors: [{ code: 4006, message: ["quota"] }] }, { status: 403 })),
      ).rejects.toMatchObject({ kind: "upstream-error" });
    });

    it("errors の2件目以降は判定に使わない", async () => {
      await expect(
        run(jsonResponse(
          { success: false, errors: [{ code: 1, message: "bad" }, { code: 8007, message: "NSFW" }] },
          { status: 400 },
        )),
      ).rejects.toMatchObject({ kind: "upstream-error" });
    });
  });
});
