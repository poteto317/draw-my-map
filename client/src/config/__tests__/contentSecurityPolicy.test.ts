import { buildContentSecurityPolicy } from "@/config/contentSecurityPolicy";

const BASE_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "report-uri /api/csp-report",
];

function directive(policy: string, name: string): string | undefined {
  return policy.split("; ").find((entry) => entry.startsWith(`${name} `));
}

describe("buildContentSecurityPolicy", () => {
  it("本番の全ディレクティブを順に返す", () => {
    expect(buildContentSecurityPolicy({ wsOrigin: undefined, isDev: false })).toBe(
      BASE_DIRECTIVES.join("; "),
    );
  });

  it("開発時は script-src にだけ 'unsafe-eval' を足す", () => {
    expect(buildContentSecurityPolicy({ wsOrigin: undefined, isDev: true })).toBe(
      BASE_DIRECTIVES.join("; ").replace(
        "script-src 'self' 'unsafe-inline'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      ),
    );
  });

  it("Report-Only で無視される frame-ancestors と upgrade-insecure-requests を入れない", () => {
    const policy = buildContentSecurityPolicy({ wsOrigin: undefined, isDev: false });
    expect(policy).not.toContain("frame-ancestors");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it.each([
    ["ws://127.0.0.1:8787", "ws://127.0.0.1:8787"],
    ["wss://collab.example.com", "wss://collab.example.com"],
    ["http://127.0.0.1:8787", "ws://127.0.0.1:8787"],
    ["https://collab.example.com", "wss://collab.example.com"],
    ["https://collab.example.com/ws/room?x=1#y", "wss://collab.example.com"],
    ["  wss://collab.example.com/  \n", "wss://collab.example.com"],
    ["https://user:pass@collab.example.com", "wss://collab.example.com"],
    ["ws://localhost:8787", "ws://localhost:8787"],
    ["HTTPS://Collab.Example.com:443", "wss://collab.example.com"],
  ])("WebSocket の origin %j を connect-src に %s として足す", (input, expected) => {
    const policy = buildContentSecurityPolicy({ wsOrigin: input, isDev: false });
    expect(directive(policy, "connect-src")).toBe(`connect-src 'self' ${expected}`);
  });

  it.each([
    undefined,
    "",
    "   ",
    "collab.example.com",
    "not a url",
    "ftp://collab.example.com",
    "data:text/plain,x",
    "localhost:8787",
    "wss://collab.example.com;script-src",
    "wss://collab.example.com; script-src *",
    "wss://*.example.com",
    "wss://a.example.com,b.example.com",
    "wss://'unsafe-eval'",
    "http://[::1]:8787",
    "wss://[2001:db8::1]",
    "wss://collab_dev.example.com",
    "wss://a..example.com",
    "wss://.example.com",
  ])("使えない値 %j は何も足さない", (input) => {
    expect(buildContentSecurityPolicy({ wsOrigin: input, isDev: false })).toBe(
      BASE_DIRECTIVES.join("; "),
    );
  });
});
