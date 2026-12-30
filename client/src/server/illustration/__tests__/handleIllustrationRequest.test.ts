/** @jest-environment node */
import { ImageGenerationError } from "@/server/illustration/cloudflareErrors";
import { handleIllustrationRequest } from "@/server/illustration/handleIllustrationRequest";

const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "token" };

function post(body: unknown, raw = false, signal?: AbortSignal): Request {
  return new Request("http://localhost/api/illustrations", {
    method: "POST",
    headers: { host: "localhost:3000", "Content-Type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
    signal,
  });
}

function deps(
  generate = jest.fn().mockResolvedValue({ base64: "IMG", mimeType: "image/jpeg" }),
  translate = jest.fn().mockResolvedValue("The translated concept"),
) {
  return {
    deps: {
      env,
      createGenerator: jest.fn().mockReturnValue(generate),
      createTranslator: jest.fn().mockReturnValue(translate),
    },
    generate,
    translate,
  };
}

describe("handleIllustrationRequest", () => {
  it.each([
    ["host", null],
    ["origin", "http://localhost:4000"],
    ["origin", "http://other.test:3000"],
    ["content-type", "text/plain"],
    ["sec-fetch-site", "cross-site"],
    ["sec-fetch-site", "same-site"],
    ["host", "other.test"],
  ] as const)("%s が %s なら本文を読む前に拒否する", async (name, value) => {
    const request = post({ label: "目標" });
    if (value === null) request.headers.delete(name);
    else request.headers.set(name, value);
    if (name === "host" && value) request.headers.set("origin", "http://other.test");
    const { deps: d } = deps();
    const response = await handleIllustrationRequest(request, {
      ...d,
      env: { ...env, AI_ASSIST_ALLOWED_HOSTS: "other.test", STT_ALLOWED_HOSTS: "other.test" },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(request.bodyUsed).toBe(false);
    expect(d.createTranslator).not.toHaveBeenCalled();
    expect(d.createGenerator).not.toHaveBeenCalled();
  });

  it.each(["localhost", "127.0.0.1", "[::1]", "art.test"])(
    "許可した %s からの同一オリジンの charset 付き JSON を受け付ける",
    async (host) => {
      const request = post({ label: "Goal" });
      request.headers.set("host", host + ":3000");
      request.headers.set("origin", "http://" + host + ":3000");
      request.headers.set("sec-fetch-site", "same-origin");
      request.headers.set("content-type", "application/json; charset=utf-8");
      const response = await handleIllustrationRequest(request, {
        ...deps().deps,
        env: { ...env, ILLUSTRATION_ALLOWED_HOSTS: "example.test, ART.test" },
      });
      expect(response.status).toBe(200);
    },
  );

  it("正常なラベルで画像を返し、プロンプトにラベルを含める", async () => {
    const { deps: d, generate } = deps();

    const response = await handleIllustrationRequest(post({ label: "  企画の背景 " }), d);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ image: "IMG", mimeType: "image/jpeg" });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toContain("The translated concept");
  });

  it("日本語のラベルは、翻訳を1回だけ呼び、プロンプトには英語だけを入れる", async () => {
    const { deps: d, generate, translate } = deps();
    const request = post({ label: "  企画の背景 " });

    await handleIllustrationRequest(request, d);

    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledWith("企画の背景", request.signal);
    expect(generate.mock.calls[0][0]).toContain("The translated concept");
    expect(generate.mock.calls[0][0]).not.toContain("企画の背景");
  });

  it("ASCII だけのラベルは翻訳せず、そのままプロンプトに入れる", async () => {
    const { deps: d, generate, translate } = deps();

    await handleIllustrationRequest(post({ label: " Budget plan " }), d);

    expect(translate).not.toHaveBeenCalled();
    expect(generate.mock.calls[0][0]).toContain("concept: Budget plan.");
  });

  it("絵文字だけのラベルは翻訳せず、そのままプロンプトに入れる", async () => {
    const { deps: d, generate, translate } = deps();

    await handleIllustrationRequest(post({ label: "🚀" }), d);

    expect(translate).not.toHaveBeenCalled();
    expect(generate.mock.calls[0][0]).toContain("concept: 🚀.");
  });

  it("翻訳が無料枠超過なら 429 で、生成しない", async () => {
    const { deps: d, generate } = deps(undefined, jest.fn().mockRejectedValue(new ImageGenerationError("quota-exceeded", "q")));

    const response = await handleIllustrationRequest(post({ label: "目標" }), d);

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "quota-exceeded" });
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([
    ["upstream-error", new ImageGenerationError("upstream-error", "u")],
    // 再試行するのは画像生成の誤判定だけ。翻訳の content-rejected は一般の失敗として扱う
    ["content-rejected", new ImageGenerationError("content-rejected", "c")],
    ["想定外の例外", new Error("secret internal detail")],
  ])("翻訳が失敗（%s）したら 502 で、生成せず、日本語のラベルに戻さない", async (_name, error) => {
    const { deps: d, generate } = deps(undefined, jest.fn().mockRejectedValue(error));

    const response = await handleIllustrationRequest(post({ label: "目標" }), d);

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "upstream-error" });
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([
    ["JSONでない本文", "not json", true],
    ["配列の本文", [], false],
    ["JSONのnull", null, false],
    ["数値の本文", 1, false],
    ["文字列の本文", "目標", false],
    ["labelが文字列でない", { label: 1 }, false],
    ["labelが無い", {}, false],
  ])("%s は 400 invalid-request で、生成しない", async (_name, body, raw) => {
    const { deps: d, generate } = deps();

    const response = await handleIllustrationRequest(post(body, raw as boolean), d);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-request" });
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([[""], ["   "], ["あ".repeat(201)]])("不正なラベルは 400 invalid-label", async (label) => {
    const { deps: d, generate } = deps();

    const response = await handleIllustrationRequest(post({ label }), d);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-label" });
    expect(generate).not.toHaveBeenCalled();
  });

  it("設定が無ければ 503 not-configured で、生成しない（検証は設定の確認より先）", async () => {
    const createGenerator = jest.fn();
    const createTranslator = jest.fn();

    const response = await handleIllustrationRequest(post({ label: "目標" }), { env: {}, createGenerator, createTranslator });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "not-configured" });
    expect(createGenerator).not.toHaveBeenCalled();
  });

  it("設定が無くても、不正なラベルは 400（設定の有無を漏らさない順序）", async () => {
    const response = await handleIllustrationRequest(post({ label: "" }), {
      env: {},
      createGenerator: jest.fn(),
      createTranslator: jest.fn(),
    });

    expect(response.status).toBe(400);
  });

  describe("本文の上限（16 KiB）", () => {
    const LIMIT = 16 * 1024;
    const CHUNK = 4 * 1024;

    // 4 KiB の空白を最大 maxChunks 回流す。何個読まれたかと、打ち切られたかを記録する
    function chunkedPost(maxChunks: number, headers: Record<string, string> = {}) {
      const record = { pulled: 0, cancelled: false };
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (record.pulled >= maxChunks) {
            controller.close();
            return;
          }
          record.pulled += 1;
          controller.enqueue(new TextEncoder().encode(" ".repeat(CHUNK)));
        },
        cancel() {
          record.cancelled = true;
        },
      }, { highWaterMark: 0 });
      return { request: streamPost(stream, headers), record };
    }

    function streamPost(body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}): Request {
      return new Request("http://localhost/api/illustrations", {
        method: "POST",
        headers: { host: "localhost:3000", "Content-Type": "application/json", ...headers },
        body,
        duplex: "half",
      } as RequestInit & { duplex: "half" });
    }

    async function expectRejected(request: Request, status: number, error: string, routeEnv: Record<string, string> = env) {
      const { deps: d } = deps();
      const response = await handleIllustrationRequest(request, { ...d, env: routeEnv });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
      expect(d.createTranslator).not.toHaveBeenCalled();
      expect(d.createGenerator).not.toHaveBeenCalled();
    }

    it("Content-Length が上限を超えれば、本文を読まずに 413 too-large", async () => {
      const request = post({ label: "目標" });
      request.headers.set("content-length", String(LIMIT + 1));
      await expectRejected(request, 413, "too-large");
      expect(request.bodyUsed).toBe(false);
    });

    it.each<[string, Record<string, string>, string | null]>([
      ["Content-Length の無い分割転送", {}, null],
      ["小さく偽った Content-Length", { "content-length": "20" }, "20"],
    ])("%s でも、上限を超えた時点で読むのをやめて 413", async (_name, headers, declared) => {
      const { request, record } = chunkedPost(1000, headers);
      expect(request.headers.get("content-length")).toBe(declared);
      await expectRejected(request, 413, "too-large");
      expect(record.pulled).toBe(5); // 上限は 4 個ぶん。5 個目で超える
      expect(record.cancelled).toBe(true);
    });

    it("ちょうど 16 KiB は受け付け、1 バイト超えると 413", async () => {
      const json = JSON.stringify({ label: "Goal" });
      const accepted = await handleIllustrationRequest(post(json.padEnd(LIMIT), true), deps().deps);
      expect(accepted.status).toBe(200);
      await expectRejected(post(json.padEnd(LIMIT + 1), true), 413, "too-large");
    });

    it("上限は文字数ではなく UTF-8 のバイト数で数える", async () => {
      const text = JSON.stringify({ label: "あ".repeat(5_500) });
      expect(text.length).toBeLessThan(LIMIT);
      await expectRejected(post(text, true), 413, "too-large");
    });

    it("送信元が違えば、大きな本文でも読まずに 403", async () => {
      const { request, record } = chunkedPost(1000, { origin: "http://other.test:3000" });
      await expectRejected(request, 403, "forbidden");
      expect(record.pulled).toBe(0);
    });

    it("設定が無くても、大きな本文は 413（設定の有無を漏らさない順序）", async () => {
      await expectRejected(chunkedPost(1000).request, 413, "too-large", {});
    });

    it("読み取りの途中の失敗は 400 invalid-request", async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new Error("接続が切れた"));
        },
      }, { highWaterMark: 0 });
      await expectRejected(streamPost(stream), 400, "invalid-request");
    });

    it("空の本文は 400 invalid-request", async () => {
      await expectRejected(post("", true), 400, "invalid-request");
    });
  });

  it("無料枠の超過は 429、その他の生成失敗は 502", async () => {
    const quota = deps(jest.fn().mockRejectedValue(new ImageGenerationError("quota-exceeded", "q")));
    const upstream = deps(jest.fn().mockRejectedValue(new ImageGenerationError("upstream-error", "u")));

    const quotaResponse = await handleIllustrationRequest(post({ label: "目標" }), quota.deps);
    const upstreamResponse = await handleIllustrationRequest(post({ label: "目標" }), upstream.deps);

    expect(quotaResponse.status).toBe(429);
    expect(await quotaResponse.json()).toEqual({ error: "quota-exceeded" });
    expect(upstreamResponse.status).toBe(502);
    expect(await upstreamResponse.json()).toEqual({ error: "upstream-error" });
  });

  it("想定外の例外も 502 とし、内部のメッセージを返さない", async () => {
    const { deps: d } = deps(jest.fn().mockRejectedValue(new Error("secret internal detail")));

    const response = await handleIllustrationRequest(post({ label: "目標" }), d);

    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain("secret internal detail");
  });

  describe("リクエストの切断", () => {
    async function expectCancelled(response: Response) {
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "upstream-error" });
    }

    it.each([
      { body: " ".repeat(16 * 1024 + 1), origin: "https://other.test", status: 403, error: "forbidden" },
      { body: " ".repeat(16 * 1024 + 1), status: 413, error: "too-large" },
      { body: "not json", status: 400, error: "invalid-request" },
      { body: JSON.stringify({ label: "" }), status: 400, error: "invalid-label" },
      { body: JSON.stringify({ label: "目標" }), status: 503, error: "not-configured" },
    ])("切断済みでも検証を優先し $status $error を返す", async ({ body, origin, status, error }) => {
      const request = post(body, true, AbortSignal.abort(new Error("private-reason")));
      if (origin) request.headers.set("origin", origin);
      const { deps: d } = deps();

      const response = await handleIllustrationRequest(request, { ...d, env: {} });

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
      if (origin) expect(request.bodyUsed).toBe(false);
      expect(d.createTranslator).not.toHaveBeenCalled();
      expect(d.createGenerator).not.toHaveBeenCalled();
    });

    it.each(["目標", "Goal"])("切断済みの「%s」は翻訳も生成もせず、次の要求は処理する", async (label) => {
      const { deps: d, generate, translate } = deps();
      const request = post({ label }, false, AbortSignal.abort(new Error("private-reason")));

      await expectCancelled(await handleIllustrationRequest(request, d));
      expect(d.createTranslator).not.toHaveBeenCalled();
      expect(d.createGenerator).not.toHaveBeenCalled();

      const next = post({ label: "目標" });
      const response = await handleIllustrationRequest(next, d);
      expect(response.status).toBe(200);
      expect(translate.mock.calls[0][1]).toBe(next.signal);
      expect(generate.mock.calls[0][1]).toBe(next.signal);
    });

    it("翻訳成功と同時に切断されたら、画像生成に進まない", async () => {
      const controller = new AbortController();
      const { deps: d, translate, generate } = deps();
      translate.mockImplementationOnce(async () => {
        controller.abort(new Error("private-reason"));
        return "Goal";
      });

      const response = await handleIllustrationRequest(post({ label: "目標" }, false, controller.signal), d);

      await expectCancelled(response);
      expect(translate).toHaveBeenCalledTimes(1);
      expect(d.createGenerator).not.toHaveBeenCalled();
      expect(generate).not.toHaveBeenCalled();
    });

    it("生成の準備中に切断されたら、最初の試行を開始しない", async () => {
      const controller = new AbortController();
      const { deps: d, generate } = deps();
      d.createGenerator.mockImplementationOnce(() => {
        controller.abort();
        return generate;
      });

      const response = await handleIllustrationRequest(post({ label: "Goal" }, false, controller.signal), d);

      await expectCancelled(response);
      expect(generate).not.toHaveBeenCalled();
    });

    it.each([1, 3])("%i 回目の生成拒否と切断が重なったら、再試行も 422 応答もしない", async (attempt) => {
      const controller = new AbortController();
      const { deps: d, generate } = deps();
      generate.mockImplementation(async () => {
        if (generate.mock.calls.length === attempt) controller.abort(new Error("private-reason"));
        throw new ImageGenerationError("content-rejected", "r");
      });

      const response = await handleIllustrationRequest(post({ label: "Goal" }, false, controller.signal), d);

      await expectCancelled(response);
      expect(generate).toHaveBeenCalledTimes(attempt);
    });

    it("生成成功と同時に切断されたら、画像を返さない", async () => {
      const controller = new AbortController();
      const { deps: d, generate } = deps();
      generate.mockImplementationOnce(async () => {
        controller.abort(new Error("private-reason"));
        return { base64: "IMG", mimeType: "image/jpeg" };
      });

      const response = await handleIllustrationRequest(post({ label: "Goal" }, false, controller.signal), d);

      await expectCancelled(response);
      expect(generate).toHaveBeenCalledTimes(1);
    });
  });

  describe("NSFW の誤判定への再試行", () => {
    const rejected = () => new ImageGenerationError("content-rejected", "r");
    const ok = { base64: "IMG", mimeType: "image/jpeg" };

    it("content-rejected が2回続いても、3回目に成功すれば 200（生成は3回）", async () => {
      const generate = jest.fn().mockRejectedValueOnce(rejected()).mockRejectedValueOnce(rejected()).mockResolvedValueOnce(ok);
      const { deps: d } = deps(generate);

      const response = await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ image: "IMG", mimeType: "image/jpeg" });
      expect(generate).toHaveBeenCalledTimes(3);
    });

    it("3回とも content-rejected なら 422 で、生成はちょうど3回", async () => {
      const { deps: d, generate } = deps(jest.fn().mockRejectedValue(rejected()));

      const response = await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: "content-rejected" });
      expect(generate).toHaveBeenCalledTimes(3);
    });

    it("upstream-error は再試行せず 502", async () => {
      const { deps: d, generate } = deps(jest.fn().mockRejectedValue(new ImageGenerationError("upstream-error", "u")));

      const response = await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(response.status).toBe(502);
      expect(generate).toHaveBeenCalledTimes(1);
    });

    it("quota-exceeded は再試行せず 429", async () => {
      const { deps: d, generate } = deps(jest.fn().mockRejectedValue(new ImageGenerationError("quota-exceeded", "q")));

      const response = await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(response.status).toBe(429);
      expect(generate).toHaveBeenCalledTimes(1);
    });

    it("翻訳は1回だけ行い、翻訳と生成の全3回に同じ要求のシグナルを渡す", async () => {
      const { deps: d, translate, generate } = deps(jest.fn().mockRejectedValue(rejected()));
      const request = post({ label: "目標" });

      await handleIllustrationRequest(request, d);

      expect(translate).toHaveBeenCalledTimes(1);
      expect(translate.mock.calls[0][1]).toBe(request.signal);
      expect(generate).toHaveBeenCalledTimes(3);
      for (const [prompt, signal] of generate.mock.calls) {
        expect(prompt).toContain("The translated concept");
        expect(signal).toBe(request.signal);
      }
    });

    it("1回目に成功すれば、生成は1回だけ", async () => {
      const { deps: d, generate } = deps();

      await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(generate).toHaveBeenCalledTimes(1);
    });
  });
});
