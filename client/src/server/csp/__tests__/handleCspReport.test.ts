/** @jest-environment node */
import { inspect } from "node:util";
import {
  CSP_REPORT_IP_RATE_LIMIT,
  CSP_REPORT_MAX_BODY_BYTES,
  CSP_REPORT_TOTAL_RATE_LIMIT,
  handleCspReport,
  type CspReportDeps,
} from "@/server/csp/handleCspReport";
import { createFixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";

const TOKEN = "SECRET_TOKEN";
const URL_PATH = "http://localhost/api/csp-report";

function reportBody(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    "csp-report": {
      "document-uri": `https://app.example.com/share/${TOKEN}?q=${TOKEN}#${TOKEN}`,
      referrer: `https://app.example.com/collab/${TOKEN}`,
      "effective-directive": "connect-src",
      "blocked-uri": `https://user:${TOKEN}@evil.example.com/x?token=${TOKEN}`,
      "source-file": `https://app.example.com/share/${TOKEN}`,
      "script-sample": TOKEN,
      "original-policy": TOKEN,
      "line-number": 3,
      disposition: "report",
      ...extra,
    },
  });
}

function request(body: string | null = reportBody(), headers: Record<string, string> = {}) {
  return new Request(URL_PATH, {
    method: "POST",
    headers: { "content-type": "application/csp-report", ...headers },
    body,
  });
}

function createDeps(env: Record<string, string | undefined> = {}): CspReportDeps {
  return {
    env,
    ipLimiter: createFixedWindowRateLimiter(CSP_REPORT_IP_RATE_LIMIT),
    totalLimiter: createFixedWindowRateLimiter(CSP_REPORT_TOTAL_RATE_LIMIT),
  };
}

let consoleSpies: jest.SpyInstance[];
let warn: jest.SpyInstance;

beforeEach(() => {
  consoleSpies = (["log", "info", "error", "debug", "warn"] as const).map((method) =>
    jest.spyOn(console, method).mockImplementation(() => {}),
  );
  warn = consoleSpies[consoleSpies.length - 1];
});

afterEach(() => {
  // どの経路でも、console のどの引数にもトークンが現れない
  const logged = consoleSpies
    .flatMap((spy) => spy.mock.calls.flat())
    .map((argument) =>
      inspect(argument, { depth: null, maxStringLength: Infinity, maxArrayLength: Infinity }),
    )
    .join("\n");
  // 検査が失敗しても spy を復元してから失敗させる
  jest.restoreAllMocks();
  expect(logged).not.toContain(TOKEN);
});

describe("handleCspReport の成功", () => {
  it("204 を本文なしで返し、許可した項目だけを 1 行で記録する", async () => {
    const response = await handleCspReport(request(), createDeps());

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(warn.mock.calls).toEqual([
      [
        '[csp-report] {"directive":"connect-src","document":"/share/[token]","blocked":"https://evil.example.com","line":3,"disposition":"report"}',
      ],
    ]);
  });

  it.each(["application/csp-report; charset=utf-8", "Application/CSP-Report"])(
    "Content-Type の %s を受け付ける",
    async (contentType) => {
      const response = await handleCspReport(
        request(reportBody(), { "content-type": contentType }),
        createDeps(),
      );
      expect(response.status).toBe(204);
    },
  );

  it("値に改行があっても 1 行のまま記録する", async () => {
    await handleCspReport(
      request(reportBody({ "effective-directive": "img-src\n[forged]" })),
      createDeps(),
    );

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).not.toContain("\n");
  });
});

describe("handleCspReport の拒否", () => {
  it.each(["application/reports+json", "application/json", "text/plain", ""])(
    "Content-Type が %j なら 415",
    async (contentType) => {
      const response = await handleCspReport(
        request(reportBody(), { "content-type": contentType }),
        createDeps(),
      );

      expect(response.status).toBe(415);
      expect(await response.text()).toBe("");
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it.each([
    null,
    "",
    TOKEN, // 引用符なし。解析の例外の文言にトークンが入る
    `{ "csp-report": "${TOKEN}`,
    `"${TOKEN}"`,
    `[{ "body": "${TOKEN}" }]`,
    `{ "other": "${TOKEN}" }`,
  ])("JSON として読めない・形が違う本文 %j は 400", async (body) => {
    const response = await handleCspReport(request(body), createDeps());

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("");
    expect(warn).not.toHaveBeenCalled();
  });

  it("本文の読み取りが失敗したら 400", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error(TOKEN);
      },
    });
    const failing = new Request(URL_PATH, {
      method: "POST",
      headers: { "content-type": "application/csp-report" },
      body,
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const response = await handleCspReport(failing, createDeps());

    expect(response.status).toBe(400);
  });

  it("Content-Length の申告が上限を超えたら 413", async () => {
    const response = await handleCspReport(
      request(reportBody(), { "content-length": String(CSP_REPORT_MAX_BODY_BYTES + 1) }),
      createDeps(),
    );

    expect(response.status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });

  it("申告より大きい本文は、実際の読み取りで 413", async () => {
    const big = reportBody({ extra: TOKEN.repeat(2000) });
    expect(big.length).toBeGreaterThan(CSP_REPORT_MAX_BODY_BYTES);

    const response = await handleCspReport(
      request(big, { "content-length": "10" }),
      createDeps(),
    );

    expect(response.status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });

  it("上限ちょうどの本文は受け付ける", async () => {
    const base = reportBody({ extra: "" });
    const body = reportBody({ extra: "a".repeat(CSP_REPORT_MAX_BODY_BYTES - base.length) });
    expect(new TextEncoder().encode(body)).toHaveLength(16 * 1024);

    const response = await handleCspReport(request(body), createDeps());

    expect(response.status).toBe(204);
  });
});

describe("handleCspReport のレート制限", () => {
  const env = { TRUSTED_IP_HEADER: "x-real-ip" };
  const from = (ip: string) => request(reportBody(), { "x-real-ip": ip });

  it("上限は IP ごと 1 分 60 回、全体 1 分 300 回、本文は 16 KiB", () => {
    expect(CSP_REPORT_IP_RATE_LIMIT).toEqual({ limit: 60, windowMs: 60_000 });
    expect(CSP_REPORT_TOTAL_RATE_LIMIT).toEqual({ limit: 300, windowMs: 60_000 });
    expect(CSP_REPORT_MAX_BODY_BYTES).toBe(16 * 1024);
  });

  it("IP ごとに 60 回を超えたら 429 で、別の IP は通る", async () => {
    const deps = createDeps(env);
    for (let i = 0; i < 60; i += 1) {
      expect((await handleCspReport(from("192.0.2.1"), deps)).status).toBe(204);
    }
    warn.mockClear();

    const limited = await handleCspReport(from("192.0.2.1"), deps);
    expect(limited.status).toBe(429);
    expect(await limited.text()).toBe("");
    expect(warn).not.toHaveBeenCalled();

    expect((await handleCspReport(from("192.0.2.2"), deps)).status).toBe(204);
  });

  it("全体で 300 回を超えたら、新しい IP でも 429", async () => {
    const deps = createDeps(env);
    for (let ip = 1; ip <= 5; ip += 1) {
      for (let i = 0; i < 60; i += 1) {
        expect((await handleCspReport(from(`192.0.2.${ip}`), deps)).status).toBe(204);
      }
    }

    expect((await handleCspReport(from("192.0.2.200"), deps)).status).toBe(429);
  });

  it("IP ごとの判定で拒否したリクエストは、全体の枠を消費しない", async () => {
    const deps = createDeps(env);
    const total = jest.spyOn(deps.totalLimiter, "take");
    for (let i = 0; i < 400; i += 1) {
      await handleCspReport(from("192.0.2.1"), deps);
    }

    expect(total).toHaveBeenCalledTimes(60);
    expect((await handleCspReport(from("192.0.2.2"), deps)).status).toBe(204);
  });

  it("TRUSTED_IP_HEADER が未設定なら、ヘッダーが違っても 1 つの枠を共有する", async () => {
    const deps = createDeps({});
    for (let i = 0; i < 60; i += 1) {
      await handleCspReport(from(`192.0.2.${i + 1}`), deps);
    }

    expect((await handleCspReport(from("198.51.100.1"), deps)).status).toBe(429);
  });

  it("拒否する内容のリクエストも枠を消費する（判定はレート制限が先）", async () => {
    const deps = createDeps(env);
    for (let i = 0; i < 60; i += 1) {
      await handleCspReport(
        request("x", { "x-real-ip": "192.0.2.1", "content-type": "text/plain" }),
        deps,
      );
    }

    expect((await handleCspReport(from("192.0.2.1"), deps)).status).toBe(429);
  });
});
