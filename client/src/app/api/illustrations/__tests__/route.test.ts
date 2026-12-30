/** @jest-environment node */
import { POST } from "@/app/api/illustrations/route";
import { stalledFetch } from "@/testing/stalledFetch";

describe("POST /api/illustrations", () => {
  const original = { ...process.env };
  let fetchSpy: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    // 想定外の追加試行や、検証をすり抜けた要求も外部には送信しない。
    fetchSpy = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("予期しない外部通信"));
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct-123";
    process.env.CLOUDFLARE_API_TOKEN = "secret-token-xyz";
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...original };
  });

  it("認証情報が未設定なら 503 not-configured を返す（環境変数から設定を読む配線）", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;

    const response = await POST(new Request("http://localhost/api/illustrations", {
      method: "POST",
      headers: { host: "localhost", "content-type": "application/json" },
      body: JSON.stringify({ label: "目標" }),
    }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "not-configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("不正なラベルは 400 を返す", async () => {
    const response = await POST(new Request("http://localhost/api/illustrations", {
      method: "POST",
      headers: { host: "localhost", "content-type": "application/json" },
      body: JSON.stringify({ label: "" }),
    }));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  describe("認証情報が設定済みのとき（Cloudflare の実装への配線）", () => {
    const translationUrl = "https://api.cloudflare.com/client/v4/accounts/acct-123/ai/run/@cf/meta/m2m100-1.2b";
    const imageUrl = "https://api.cloudflare.com/client/v4/accounts/acct-123/ai/run/@cf/black-forest-labs/flux-1-schnell";

    function illustrationRequest(label: string, signal?: AbortSignal): Request {
      return new Request("http://localhost/api/illustrations", {
        method: "POST",
        headers: { host: "localhost", "content-type": "application/json" },
        body: JSON.stringify({ label }),
        signal,
      });
    }

    function cloudflareSuccess(result: unknown): Response {
      return new Response(JSON.stringify({ success: true, result }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    function requestedBody(call: Parameters<typeof fetch>): unknown {
      return JSON.parse(String(call[1]?.body));
    }

    it("別の Origin からの要求は外部に送らず拒否する", async () => {
      const request = illustrationRequest("目標");
      request.headers.set("origin", "https://other.test");
      const response = await POST(request);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "forbidden" });
      expect(request.bodyUsed).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("英語のラベルは翻訳せず、画像生成モデルだけを呼んで画像を返す", async () => {
      fetchSpy.mockResolvedValueOnce(cloudflareSuccess({ image: "BASE64IMAGE" }));

      const response = await POST(illustrationRequest("Goal"));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ image: "BASE64IMAGE", mimeType: "image/jpeg" });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String(fetchSpy.mock.calls[0][0])).toBe(imageUrl);
      expect(fetchSpy.mock.calls[0][1]?.headers).toMatchObject({
        Authorization: "Bearer secret-token-xyz",
      });
      expect(requestedBody(fetchSpy.mock.calls[0])).toMatchObject({
        prompt: expect.stringContaining("Goal"),
      });
    });

    it("日本語のラベルは翻訳モデルで英語にしてから、画像生成モデルを呼ぶ", async () => {
      fetchSpy
        .mockResolvedValueOnce(cloudflareSuccess({ translated_text: " Project background " }))
        .mockResolvedValueOnce(cloudflareSuccess({ image: "BASE64IMAGE" }));

      const response = await POST(illustrationRequest("企画の背景"));

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(String(fetchSpy.mock.calls[0][0])).toBe(translationUrl);
      expect(String(fetchSpy.mock.calls[1][0])).toBe(imageUrl);
      expect(requestedBody(fetchSpy.mock.calls[0])).toEqual({
        text: "企画の背景",
        source_lang: "japanese",
        target_lang: "english",
      });
      const { prompt } = requestedBody(fetchSpy.mock.calls[1]) as { prompt: string };
      expect(prompt).toContain("Project background");
      expect(prompt).not.toContain("企画");
    });

    it("上流が 429 を返したら 429 quota-exceeded を返す", async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errors: [] }), { status: 429 }),
      );

      const response = await POST(illustrationRequest("Goal"));

      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({ error: "quota-exceeded" });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    describe.each([
      { step: "翻訳", label: "目標", urls: [translationUrl] },
      { step: "画像生成", label: "Goal", urls: [imageUrl] },
      { step: "翻訳後の画像生成の再試行", label: "目標", urls: [translationUrl, imageUrl, imageUrl], retry: true },
    ])("$step 中の切断", ({ label, urls, retry }) => {
      beforeEach(() => {
        jest.useFakeTimers();
        if (retry) {
          fetchSpy
            .mockResolvedValueOnce(cloudflareSuccess({ translated_text: "Goal" }))
            .mockResolvedValueOnce(Response.json({ success: false, errors: [{ code: 8007 }] }, { status: 400 }));
        }
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it.each([
        { phase: "ヘッダー待ち", status: undefined, expected: 502, error: "upstream-error" },
        { phase: "HTTP 200 の本文読み取り", status: 200, expected: 502, error: "upstream-error" },
        { phase: "HTTP 429 の本文読み取り", status: 429, expected: 429, error: "quota-exceeded" },
      ])("$phase で上流を即座に中断し、$expected を返す", async ({ status, expected, error }) => {
        const { fetchImpl, started, release } = stalledFetch(status);
        fetchSpy.mockImplementationOnce(fetchImpl);

        const controller = new AbortController();
        const result = POST(illustrationRequest(label, controller.signal));
        try {
          const upstream = await Promise.race([
            started,
            result.then(() => {
              throw new Error("上流の待機前に応答しました");
            }),
          ]);
          expect(upstream.aborted).toBe(false);
          controller.abort(new Error("private-reason"));
          expect(upstream.aborted).toBe(true);

          const response = await result;
          expect(response.status).toBe(expected);
          expect(await response.json()).toEqual({ error });
          expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual(urls);
          expect(jest.getTimerCount()).toBe(0);
        } finally {
          release();
          await Promise.allSettled([result]);
        }
      });
    });
  });
});
