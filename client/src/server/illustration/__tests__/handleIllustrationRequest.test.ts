/** @jest-environment node */
import { ImageGenerationError } from "@/server/illustration/cloudflareImageGenerator";
import { handleIllustrationRequest } from "@/server/illustration/handleIllustrationRequest";

const env = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "token" };

function post(body: unknown, raw = false): Request {
  return new Request("http://localhost/api/illustrations", {
    method: "POST",
    headers: { host: "localhost:3000", "Content-Type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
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

    await handleIllustrationRequest(post({ label: "  企画の背景 " }), d);

    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledWith("企画の背景");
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

    it("生成を3回試しても、翻訳は1回だけ", async () => {
      const { deps: d, translate } = deps(jest.fn().mockRejectedValue(rejected()));

      await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(translate).toHaveBeenCalledTimes(1);
    });

    it("1回目に成功すれば、生成は1回だけ", async () => {
      const { deps: d, generate } = deps();

      await handleIllustrationRequest(post({ label: "目標" }), d);

      expect(generate).toHaveBeenCalledTimes(1);
    });
  });
});
