/** @jest-environment node */
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "@/proxy";

const REPORT_ONLY = "content-security-policy-report-only";
const original = { ...process.env };

function reportOnlyFor(): string | null {
  return proxy().headers.get(REPORT_ONLY);
}

beforeEach(() => {
  delete process.env.CF_COLLAB_WS_ORIGIN;
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...original };
});

describe("proxy", () => {
  it("応答に Report-Only の CSP を付け、リクエストは書き換えない", () => {
    const response = proxy();

    const policy = response.headers.get(REPORT_ONLY);
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("report-uri /api/csp-report");
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("x-middleware-override-headers")).toBeNull();
  });

  it("強制の Content-Security-Policy は付けない", () => {
    const response = proxy();

    expect(response.headers.get("content-security-policy")).toBeNull();
  });

  it("CF_COLLAB_WS_ORIGIN を呼び出しのたびに読む", () => {
    expect(reportOnlyFor()).toContain("connect-src 'self';");

    process.env.CF_COLLAB_WS_ORIGIN = "https://a.example.com";
    expect(reportOnlyFor()).toContain("connect-src 'self' wss://a.example.com;");

    process.env.CF_COLLAB_WS_ORIGIN = "http://127.0.0.1:8787";
    expect(reportOnlyFor()).toContain("connect-src 'self' ws://127.0.0.1:8787;");
  });

  it("開発時だけ 'unsafe-eval' を足す", () => {
    expect(reportOnlyFor()).not.toContain("'unsafe-eval'");

    jest.replaceProperty(process.env, "NODE_ENV", "development");
    expect(reportOnlyFor()).toContain("'unsafe-eval'");
  });
});

describe("proxy の matcher（Next の照合）", () => {
  it.each([
    "/",
    "/help",
    "/auth/error",
    "/share/x",
    "/collab/x",
    "/unknown-page",
    "/apifoo",
    "/api-docs",
    "/favicon.icox",
    "/faviconxico",
    "/_next/staticfoo",
    "/_next/imagefoo",
  ])(
    "%s に当たる",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
    },
  );

  it.each([
    "/api",
    "/api/csp-report",
    "/api/share/view/x",
    "/_next/static/chunks/a.js",
    "/_next/image?url=%2Fa.png&w=64&q=75",
    "/favicon.ico",
  ])("%s には当たらない", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });
});
