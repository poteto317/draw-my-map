# CSP（Report-Only）の導入 実装プラン

> **For agentic workers:** AGENTS.md に従い `superpowers:subagent-driven-development` でタスクごとに進める。タスクは順番に 1 つずつ、前タスクのレビュー完了後に次へ進む。

**Goal:** 画面の応答に、script・style・接続先などを制限する `Content-Security-Policy-Report-Only` を付け、違反を `POST /api/csp-report` で受けて伏せ字にした 1 行のログに残す。何もブロックしない。強制の CSP へ切り替えるための土台として、Pixi は `pixi.js/unsafe-eval` で eval を使わない形にする。

**Architecture:** ポリシーの文字列は純粋な関数 `buildContentSecurityPolicy`（`config/contentSecurityPolicy.ts`）が組み立て、`src/proxy.ts`（Next 16 の Proxy。Node.js ランタイム）がリクエストのたびに env を読んで応答ヘッダーに付ける。nonce は使わず、リクエストは書き換えない。受信側は、伏せ字の純粋な関数 `redactCspReport`、レート制限・Content-Type・本文の上限を扱う `handleCspReport`、それを呼ぶ route の 3 層にする。`preloadPixi()` は `pixi.js` と `pixi.js/unsafe-eval` の両方の動的 import を待つ。

**設計書:** `docs/superpowers/specs/2026-12-12-content-security-policy-design.md`

**Tech Stack:** Next.js 16.4.6（App Router・Proxy）、TypeScript（strict）、pixi.js 8.23、Jest（`next/jest`。サーバーのテストは `@jest-environment node`）。

> 注: このプランのコード例と件数は作成時点のもので、レビュー後の修正を反映していない箇所がある（Task 3・4 の伏せ字の追加条件とテスト件数など）。現在の仕様は実装（`client/src`）とそのテストを正とし、再実装の元にしない。

## Global Constraints

- TDD。先にテストを書き、`cd client && npx jest <path>` で RED（各タスクに書いた理由で失敗すること）を確認してから実装し、GREEN を確認する。最後に `cd client && npm run verify`。
- **コミットはしない**（このリポジトリの開発フローが後でまとめてコミットする）。新依存禁止。一括フォーマット禁止。各タスクの Files に無いファイルは変更しない。
- **強制 CSP は変えない。** `Content-Security-Policy: frame-ancestors 'none'`、`X-Frame-Options`、ほかの既存のヘッダー（`config/securityHeaders.ts` の値と `next.config.ts`）を変えない。このカードでは強制へ切り替えない。
- **共有トークンや URL のクエリをログに出さない。** `/share/<token>`・`/collab/<token>` の URL が報告に入って届く。生の本文、`referrer`、`script-sample`、`original-policy`、クライアント IP、解析の例外の文言は、成功・拒否・解析の失敗のどの経路でも出さない。テストでも実際のトークンは使わず、`SECRET_TOKEN` のようなダミーを使う。
- **秘密を書かない。** `.env.local`・`.dev.vars` は読まない。コード・テスト・文書に鍵やトークンの実値を書かない。
- Next.js は学習時の知識と異なる点がある。迷ったら `client/node_modules/next/dist/docs/` を読む（Proxy は `01-app/03-api-reference/03-file-conventions/proxy.md`）。
- TypeScript strict と既存の ESLint ルールに従う（未使用の引数・import は消す。`any` と非 null アサーション `!` は使わない）。`npm run lint` の既存の警告（0 errors）を増やさない。
- コメントは日本語で、理由が分からない箇所だけに書く。

---

### Task 1: ポリシーの組み立て（純粋な関数）

**Files**

- 作成: `client/src/config/__tests__/contentSecurityPolicy.test.ts`
- 作成: `client/src/config/contentSecurityPolicy.ts`

**Interfaces（このタスクが作る。Task 2 が使う）**

```ts
export const CSP_REPORT_PATH = "/api/csp-report";
export type ContentSecurityPolicyOptions = { wsOrigin: string | undefined; isDev: boolean };
export function buildContentSecurityPolicy(options: ContentSecurityPolicyOptions): string; // ディレクティブを "; " でつなぐ
```

**手順**

- [ ] 1. テストを作る: `client/src/config/__tests__/contentSecurityPolicy.test.ts`

```ts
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
```

- [ ] 2. RED: `cd client && npx jest src/config/__tests__/contentSecurityPolicy.test.ts`。期待する失敗は `Cannot find module '../contentSecurityPolicy'`（実装が無い）。
- [ ] 3. 実装する: `client/src/config/contentSecurityPolicy.ts`

```ts
// Content-Security-Policy-Report-Only の組み立て（src/proxy.ts から使う）。
// 強制の CSP（frame-ancestors）は securityHeaders.ts にあり、ここでは扱わない。

/** 違反の報告の受信先（app/api/csp-report/route.ts） */
export const CSP_REPORT_PATH = "/api/csp-report";

export type ContentSecurityPolicyOptions = {
  /** env の CF_COLLAB_WS_ORIGIN の生の値（共同編集の WebSocket の接続先） */
  wsOrigin: string | undefined;
  /** 開発時は React の開発用機能が eval を使う */
  isDev: boolean;
};

const WEB_SOCKET_SCHEMES: ReadonlyMap<string, "ws" | "wss"> = new Map([
  ["ws:", "ws"],
  ["http:", "ws"],
  ["wss:", "wss"],
  ["https:", "wss"],
]);

// URL は host に ; , ' * などを残す。ヘッダーの区切りやワイルドカードになる文字は通さない
const SAFE_HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.?(?::[0-9]+)?$/;

/** 解釈し直した scheme://host[:port] だけを返す。使えない値は null（生の値へ戻さない） */
function toWebSocketOrigin(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const scheme = WEB_SOCKET_SCHEMES.get(url.protocol);
  if (scheme === undefined || !SAFE_HOST.test(url.host)) return null;
  return `${scheme}://${url.host}`;
}

export function buildContentSecurityPolicy({
  wsOrigin,
  isDev,
}: ContentSecurityPolicyOptions): string {
  const webSocketOrigin = toWebSocketOrigin(wsOrigin);
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${webSocketOrigin === null ? "" : ` ${webSocketOrigin}`}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join("; ");
}
```

`SAFE_HOST` は省けない。WHATWG の URL は host に `;`・`,`・`'`・`*` を残すので、`url.protocol` と `url.host` を見るだけだと `wss://a.example.com;script-src` がそのままヘッダーに入る。

- [ ] 4. GREEN: `cd client && npx jest src/config/__tests__/contentSecurityPolicy.test.ts`（30 件 PASS）。`cd client && npm run typecheck` が通ること。

---

### Task 2: Proxy で Report-Only ヘッダーを付ける

**Files**

- 作成: `client/src/__tests__/proxy.test.ts`
- 作成: `client/src/proxy.ts`（`app` と同じ階層。`client/` 直下ではない）

**Interfaces（使う: Task 1）**

```ts
// @/config/contentSecurityPolicy
export function buildContentSecurityPolicy(options: { wsOrigin: string | undefined; isDev: boolean }): string;
// 返す文字列は "default-src 'self'; ...; connect-src 'self'[ ws(s)://host]; ...; report-uri /api/csp-report"
```

このタスクが作る: `export function proxy(): NextResponse;` と `export const config: ProxyConfig;`

**手順**

- [ ] 1. テストを作る: `client/src/__tests__/proxy.test.ts`。matcher は正規表現を自作して確かめず、Next の `unstable_doesMiddlewareMatch` を使う。

```ts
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
```

- [ ] 2. RED: `cd client && npx jest src/__tests__/proxy.test.ts`。期待する失敗は `Cannot find module '../proxy'`（実装が無い）。
- [ ] 3. 実装する: `client/src/proxy.ts`。`config.matcher` はビルド時に静的解析されるので、定数の文字列を直接書く。

```ts
import { NextResponse, type ProxyConfig } from "next/server";
import { buildContentSecurityPolicy } from "@/config/contentSecurityPolicy";

// next.config の headers() はビルド時に固定されるため、実行時の env を使う CSP はここで付ける
export function proxy(): NextResponse {
  const response = NextResponse.next();
  response.headers.set(
    "Content-Security-Policy-Report-Only",
    buildContentSecurityPolicy({
      wsOrigin: process.env.CF_COLLAB_WS_ORIGIN,
      isDev: process.env.NODE_ENV === "development",
    }),
  );
  return response;
}

// /api を除くのは、Proxy が API のリクエスト本文の扱いに影響しないようにするため
export const config: ProxyConfig = {
  matcher: [
    "/((?!api(?:/|$)|_next/static(?:/|$)|_next/image(?:/|$)|favicon\\.ico$).*)",
  ],
};
```

- [ ] 4. GREEN: `cd client && npx jest src/__tests__/proxy.test.ts`（22 件 PASS）。`cd client && npm run typecheck && npx eslint src/proxy.ts src/__tests__/proxy.test.ts` が警告なしで通ること。

---

### Task 3: 違反の報告の伏せ字（純粋な関数）

**Files**

- 作成: `client/src/server/csp/__tests__/redactCspReport.test.ts`
- 作成: `client/src/server/csp/redactCspReport.ts`

**Interfaces（このタスクが作る。Task 4 が使う）**

```ts
export type RedactedCspReport = {
  directive: string;
  document: string;
  blocked: string;
  source?: string;
  line?: number;
  disposition?: "report" | "enforce";
};
/** value は JSON.parse した値。{ "csp-report": {...} } の形でなければ null */
export function redactCspReport(value: unknown): RedactedCspReport | null;
```

キーの順は `directive`・`document`・`blocked`・`source`・`line`・`disposition`（Task 4 のテストが `JSON.stringify` の結果を全文で比べる）。

**手順**

- [ ] 1. テストを作る: `client/src/server/csp/__tests__/redactCspReport.test.ts`

```ts
import { redactCspReport } from "@/server/csp/redactCspReport";

const ORIGIN = "https://app.example.com";

function redact(fields: Record<string, unknown>) {
  return redactCspReport({
    "csp-report": { "document-uri": `${ORIGIN}/`, ...fields },
  });
}

describe("redactCspReport の形の判定", () => {
  it.each([
    null,
    1,
    "text",
    [],
    {},
    { "csp-report": null },
    { "csp-report": "x" },
    { "csp-report": [] },
    [{ type: "csp-violation", body: {} }],
  ])("形が違う %j は null", (value) => {
    expect(redactCspReport(value)).toBeNull();
  });

  it("空の csp-report は、出せる項目を other にして返す", () => {
    expect(redactCspReport({ "csp-report": {} })).toEqual({
      directive: "other",
      document: "other",
      blocked: "other",
    });
  });
});

describe("directive", () => {
  it.each([
    "default-src",
    "script-src",
    "script-src-elem",
    "script-src-attr",
    "style-src",
    "style-src-elem",
    "style-src-attr",
    "img-src",
    "font-src",
    "connect-src",
    "worker-src",
    "child-src",
    "frame-src",
    "media-src",
    "manifest-src",
    "object-src",
    "base-uri",
    "form-action",
    "frame-ancestors",
    "report-uri",
    "require-trusted-types-for",
    "trusted-types",
  ])("許可した名前 %s はそのまま出す", (name) => {
    expect(redact({ "effective-directive": name })?.directive).toBe(name);
  });

  it.each(["evil-src", "script-src 'self'", "SCRIPT-SRC", "__proto__", "constructor"])(
    "許可リストに無い %s は other",
    (name) => {
      expect(redact({ "effective-directive": name })?.directive).toBe("other");
    },
  );

  it("effective-directive が無ければ violated-directive の最初の語を使う", () => {
    expect(redact({ "violated-directive": "img-src 'self' data:" })?.directive).toBe("img-src");
    expect(
      redact({ "effective-directive": "", "violated-directive": "font-src 'self'" })?.directive,
    ).toBe("font-src");
    expect(redact({ "effective-directive": 1, "violated-directive": "font-src" })?.directive).toBe(
      "font-src",
    );
  });

  it("effective-directive が有れば violated-directive は使わない", () => {
    expect(
      redact({ "effective-directive": "img-src", "violated-directive": "font-src" })?.directive,
    ).toBe("img-src");
  });
});

describe("document", () => {
  it.each([
    ["/", "/"],
    ["/help", "/help"],
    ["/auth/error?error=secret", "/auth/error"],
    ["/share/SECRET_TOKEN", "/share/[token]"],
    ["/share/SECRET_TOKEN?x=SECRET_TOKEN#SECRET_TOKEN", "/share/[token]"],
    ["/collab/SECRET_TOKEN", "/collab/[token]"],
    ["/share/SECRET_TOKEN/extra", "other"],
    ["/share", "other"],
    ["/SECRET_TOKEN", "other"],
  ])("%s は %s", (path, expected) => {
    expect(redact({ "document-uri": `${ORIGIN}${path}` })?.document).toBe(expected);
  });

  it.each([undefined, 1, "", "about:blank", "not a url SECRET_TOKEN"])(
    "解釈できない・対象外の %j は other",
    (value) => {
      expect(redact({ "document-uri": value })?.document).toBe("other");
    },
  );
});

describe("blocked", () => {
  it.each(["inline", "eval", "wasm-eval", "data", "blob"])("キーワード %s は出す", (keyword) => {
    expect(redact({ "blocked-uri": keyword })?.blocked).toBe(keyword);
  });

  it.each([
    ["https://cdn.example.com/a/b?token=SECRET_TOKEN#f", "https://cdn.example.com"],
    ["http://user:SECRET_TOKEN@cdn.example.com:8080/p", "http://cdn.example.com:8080"],
    ["ws://127.0.0.1:8787/room/SECRET_TOKEN", "ws://127.0.0.1:8787"],
    ["wss://collab.example.com/ws?ticket=SECRET_TOKEN", "wss://collab.example.com"],
  ])("%s は origin の %s だけを出す", (uri, expected) => {
    expect(redact({ "blocked-uri": uri })?.blocked).toBe(expected);
  });

  it.each([
    undefined,
    1,
    "",
    "data:text/plain,SECRET_TOKEN",
    "blob:https://app.example.com/SECRET_TOKEN",
    "chrome-extension://SECRET_TOKEN/x.js",
    "SECRET_TOKEN",
  ])("それ以外の %j は other", (value) => {
    expect(redact({ "blocked-uri": value })?.blocked).toBe("other");
  });

  it("長い origin は 200 文字で切る", () => {
    const uri = `https://${"a".repeat(300)}.example.com/`;
    expect(redact({ "blocked-uri": uri })?.blocked).toHaveLength(200);
  });
});

describe("source と line", () => {
  it("document-uri と同じ origin の /_next/static/ のパスだけを出し、クエリとフラグメントは捨てる", () => {
    expect(
      redact({ "source-file": `${ORIGIN}/_next/static/chunks/a.js?v=SECRET_TOKEN#SECRET_TOKEN` })
        ?.source,
    ).toBe("/_next/static/chunks/a.js");
  });

  it.each([
    "https://other.example.com/_next/static/chunks/a.js",
    "http://app.example.com/_next/static/chunks/a.js",
    "https://app.example.com/share/SECRET_TOKEN",
    "https://app.example.com/_next/static/../../share/SECRET_TOKEN",
    "/_next/static/chunks/a.js",
    "SECRET_TOKEN",
    "",
    1,
  ])("%j は出さない", (sourceFile) => {
    expect(redact({ "source-file": sourceFile })).not.toHaveProperty("source");
  });

  it("document-uri が解釈できなければ source を出さない", () => {
    expect(
      redact({ "document-uri": "x", "source-file": `${ORIGIN}/_next/static/a.js` }),
    ).not.toHaveProperty("source");
  });

  it("origin が不透明（null）同士は同じ origin とみなさない", () => {
    expect(
      redact({
        "document-uri": "about:blank",
        "source-file": "data:/_next/static/SECRET_TOKEN",
      }),
    ).not.toHaveProperty("source");
  });

  it("長いパスは 200 文字で切る", () => {
    const sourceFile = `${ORIGIN}/_next/static/${"a".repeat(300)}.js`;
    expect(redact({ "source-file": sourceFile })?.source).toHaveLength(200);
  });

  it.each([0, 12])("line-number の %d は line に出す", (line) => {
    expect(redact({ "line-number": line })?.line).toBe(line);
  });

  it.each([-1, 1.5, "12", null, Number.NaN])("line-number の %j は出さない", (line) => {
    expect(redact({ "line-number": line })).not.toHaveProperty("line");
  });
});

describe("disposition と転記しない項目", () => {
  it.each(["report", "enforce"])("%s は出す", (disposition) => {
    expect(redact({ disposition })?.disposition).toBe(disposition);
  });

  it.each(["SECRET_TOKEN", "REPORT", 1, undefined])("%j は出さない", (disposition) => {
    expect(redact({ disposition })).not.toHaveProperty("disposition");
  });

  it("referrer・script-sample・original-policy・未知の項目は結果に含めない", () => {
    const result = redact({
      referrer: "https://app.example.com/share/SECRET_TOKEN",
      "script-sample": "SECRET_TOKEN",
      "original-policy": "SECRET_TOKEN",
      "status-code": 200,
      extra: "SECRET_TOKEN",
    });

    expect(Object.keys(result ?? {}).sort()).toEqual(["blocked", "directive", "document"]);
    expect(JSON.stringify(result)).not.toContain("SECRET_TOKEN");
  });
});
```

- [ ] 2. RED: `cd client && npx jest src/server/csp/__tests__/redactCspReport.test.ts`。期待する失敗は `Cannot find module '../redactCspReport'`（実装が無い）。
- [ ] 3. 実装する: `client/src/server/csp/redactCspReport.ts`

```ts
// CSP 違反の報告（application/csp-report）を、ログに出してよい項目だけに直す。
// 共有トークンを含む URL が届くので、許可した値だけを組み立て、受け取った文字列は転記しない（L-1233）。

export type RedactedCspReport = {
  directive: string;
  document: string;
  blocked: string;
  source?: string;
  line?: number;
  disposition?: "report" | "enforce";
};

const MAX_VALUE_LENGTH = 200;

const DIRECTIVES: ReadonlySet<string> = new Set([
  "default-src",
  "script-src",
  "script-src-elem",
  "script-src-attr",
  "style-src",
  "style-src-elem",
  "style-src-attr",
  "img-src",
  "font-src",
  "connect-src",
  "worker-src",
  "child-src",
  "frame-src",
  "media-src",
  "manifest-src",
  "object-src",
  "base-uri",
  "form-action",
  "frame-ancestors",
  "report-uri",
  "require-trusted-types-for",
  "trusted-types",
]);

const BLOCKED_KEYWORDS: ReadonlySet<string> = new Set([
  "inline",
  "eval",
  "wasm-eval",
  "data",
  "blob",
]);
const BLOCKED_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:", "ws:", "wss:"]);
const PAGE_PATHS: ReadonlySet<string> = new Set(["/", "/help", "/auth/error"]);
const STATIC_PATH_PREFIX = "/_next/static/";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isHttp(url: URL): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}

function redactDirective(effective: unknown, violated: unknown): string {
  const name =
    typeof effective === "string" && effective !== ""
      ? effective
      : typeof violated === "string"
        ? violated.trim().split(/\s+/)[0]
        : "";
  return DIRECTIVES.has(name) ? name : "other";
}

/** パスのひな形。クエリとフラグメントは捨てる */
function redactDocument(url: URL | null): string {
  if (url === null || !isHttp(url)) return "other";
  if (PAGE_PATHS.has(url.pathname)) return url.pathname;
  const tokenPage = /^\/(share|collab)\/[^/]+$/.exec(url.pathname);
  return tokenPage ? `/${tokenPage[1]}/[token]` : "other";
}

function redactBlocked(value: unknown): string {
  if (typeof value === "string" && BLOCKED_KEYWORDS.has(value)) return value;
  const url = parseUrl(value);
  if (url === null || !BLOCKED_PROTOCOLS.has(url.protocol)) return "other";
  return url.origin.slice(0, MAX_VALUE_LENGTH);
}

/** 画面と同じ origin のビルド成果物のときだけパスを返す */
function redactSource(value: unknown, documentUrl: URL | null): string | undefined {
  const url = parseUrl(value);
  if (url === null || documentUrl === null) return undefined;
  if (!isHttp(url) || url.origin !== documentUrl.origin) return undefined;
  if (!url.pathname.startsWith(STATIC_PATH_PREFIX)) return undefined;
  return url.pathname.slice(0, MAX_VALUE_LENGTH);
}

/** 形が違う（csp-report がオブジェクトでない）ときは null */
export function redactCspReport(value: unknown): RedactedCspReport | null {
  if (!isRecord(value)) return null;
  const report = value["csp-report"];
  if (!isRecord(report)) return null;

  const documentUrl = parseUrl(report["document-uri"]);
  const redacted: RedactedCspReport = {
    directive: redactDirective(report["effective-directive"], report["violated-directive"]),
    document: redactDocument(documentUrl),
    blocked: redactBlocked(report["blocked-uri"]),
  };

  const source = redactSource(report["source-file"], documentUrl);
  if (source !== undefined) redacted.source = source;

  const line = report["line-number"];
  if (typeof line === "number" && Number.isInteger(line) && line >= 0) redacted.line = line;

  const disposition = report.disposition;
  if (disposition === "report" || disposition === "enforce") redacted.disposition = disposition;

  return redacted;
}
```

- [ ] 4. GREEN: `cd client && npx jest src/server/csp/__tests__/redactCspReport.test.ts`（96 件 PASS）。`cd client && npm run typecheck` が通ること。

---

### Task 4: 受信 API（`POST /api/csp-report`）

**Files**

- 作成: `client/src/server/csp/__tests__/handleCspReport.test.ts`
- 作成: `client/src/app/api/csp-report/__tests__/route.test.ts`
- 作成: `client/src/server/csp/handleCspReport.ts`
- 作成: `client/src/app/api/csp-report/route.ts`

**Interfaces**

使う（Task 3）:

```ts
// @/server/csp/redactCspReport
export function redactCspReport(value: unknown): RedactedCspReport | null;
// RedactedCspReport のキー順: directive, document, blocked, source?, line?, disposition?
```

使う（既存。変更しない）:

```ts
// @/server/share/shareRateLimit
export type ShareRateLimiter = { take(key: string): boolean; size(): number }; // take は true = 許可
export function createShareRateLimiter(options: { limit: number; windowMs: number; now?: () => number }): ShareRateLimiter;
// @/server/share/shareBody（Content-Length の申告と実読取の両方で打ち切る）
export function readShareBytesWithinLimit(request: Request, maxBytes?: number):
  Promise<{ kind: "ok"; bytes: Uint8Array } | { kind: "too-large" } | { kind: "error" }>;
// @/server/clientIp/trustedClientIp
export function readTrustedClientIpConfig(env: Record<string, string | undefined>): TrustedClientIpConfig;
export function clientIpFromRequest(request: Request, config: TrustedClientIpConfig): string;
```

処理の順は、レート制限（IP ごと → 全体）→ `Content-Type` → 本文の上限 → 解析 → ログ → 204。

**手順**

- [ ] 1. テストを 2 つ作る。

`client/src/server/csp/__tests__/handleCspReport.test.ts`

```ts
/** @jest-environment node */
import { inspect } from "node:util";
import {
  CSP_REPORT_IP_RATE_LIMIT,
  CSP_REPORT_MAX_BODY_BYTES,
  CSP_REPORT_TOTAL_RATE_LIMIT,
  handleCspReport,
  type CspReportDeps,
} from "@/server/csp/handleCspReport";
import { createShareRateLimiter } from "@/server/share/shareRateLimit";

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
    ipLimiter: createShareRateLimiter(CSP_REPORT_IP_RATE_LIMIT),
    totalLimiter: createShareRateLimiter(CSP_REPORT_TOTAL_RATE_LIMIT),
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
```

`client/src/app/api/csp-report/__tests__/route.test.ts`

```ts
/** @jest-environment node */
import { POST } from "@/app/api/csp-report/route";

const original = { ...process.env };

function post(ip: string): Promise<Response> {
  return POST(
    new Request("http://localhost/api/csp-report", {
      method: "POST",
      headers: { "content-type": "application/csp-report", "x-real-ip": ip },
      body: JSON.stringify({ "csp-report": { "effective-directive": "img-src" } }),
    }),
  );
}

beforeEach(() => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...original };
});

describe("POST /api/csp-report", () => {
  it("env の TRUSTED_IP_HEADER を読み、リミッタを呼び出しをまたいで共有する", async () => {
    process.env.TRUSTED_IP_HEADER = "x-real-ip";

    for (let i = 0; i < 60; i += 1) {
      expect((await post("192.0.2.1")).status).toBe(204);
    }

    expect((await post("192.0.2.1")).status).toBe(429);
    expect((await post("192.0.2.2")).status).toBe(204);
  });
});
```

- [ ] 2. RED: `cd client && npx jest src/server/csp/__tests__/handleCspReport.test.ts src/app/api/csp-report`。期待する失敗は `Cannot find module '../handleCspReport'` と `Cannot find module '../route'`（実装が無い）。
- [ ] 3. 実装する。

`client/src/server/csp/handleCspReport.ts`

```ts
import { clientIpFromRequest, readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
import { redactCspReport } from "@/server/csp/redactCspReport";
import { readShareBytesWithinLimit } from "@/server/share/shareBody";
import { createShareRateLimiter, type ShareRateLimiter } from "@/server/share/shareRateLimit";

export const CSP_REPORT_MAX_BODY_BYTES = 16 * 1024;
export const CSP_REPORT_IP_RATE_LIMIT = { limit: 60, windowMs: 60_000 } as const;
/** IP を変えた大量送信でログがあふれないようにする全体の枠 */
export const CSP_REPORT_TOTAL_RATE_LIMIT = { limit: 300, windowMs: 60_000 } as const;

/** プロセス共有の既定リミッタ（リクエストごとに作ると窓がリセットされる。L-1230） */
export const processCspReportIpLimiter = createShareRateLimiter(CSP_REPORT_IP_RATE_LIMIT);
export const processCspReportTotalLimiter = createShareRateLimiter(CSP_REPORT_TOTAL_RATE_LIMIT);

export type CspReportDeps = {
  env: Record<string, string | undefined>;
  ipLimiter: ShareRateLimiter;
  totalLimiter: ShareRateLimiter;
};

function emptyResponse(status: number): Response {
  return new Response(null, { status });
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    // 例外の文言には本文が混ざるので、記録しない
    return undefined;
  }
}

/** 認証なしの CSP 違反の受信。応答に本文は返さず、ログには伏せ字にした項目だけを出す */
export async function handleCspReport(request: Request, deps: CspReportDeps): Promise<Response> {
  const ip = clientIpFromRequest(request, readTrustedClientIpConfig(deps.env));
  // IP ごとの判定で拒否したら、全体の枠は消費しない
  if (!deps.ipLimiter.take(ip) || !deps.totalLimiter.take("total")) return emptyResponse(429);

  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/csp-report") return emptyResponse(415);

  const read = await readShareBytesWithinLimit(request, CSP_REPORT_MAX_BODY_BYTES);
  if (read.kind === "too-large") return emptyResponse(413);
  if (read.kind === "error") return emptyResponse(400);

  const report = redactCspReport(parseJson(read.bytes));
  if (report === null) return emptyResponse(400);

  console.warn(`[csp-report] ${JSON.stringify(report)}`);
  return emptyResponse(204);
}
```

`client/src/app/api/csp-report/route.ts`

```ts
import {
  handleCspReport,
  processCspReportIpLimiter,
  processCspReportTotalLimiter,
} from "@/server/csp/handleCspReport";

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleCspReport(request, {
    env: process.env,
    ipLimiter: processCspReportIpLimiter,
    totalLimiter: processCspReportTotalLimiter,
  });
}
```

- [ ] 4. GREEN: `cd client && npx jest src/server/csp src/app/api/csp-report`（122 件 PASS。Task 3 の 96 件を含む）。`cd client && npm run typecheck && npx eslint src/server/csp src/app/api/csp-report` が通ること。

---

### Task 5: Pixi に `pixi.js/unsafe-eval` を読み込ませる

**Files**

- 変更: `client/src/components/map/pixi/__tests__/preloadPixi.test.ts`
- 変更: `client/src/components/map/pixi/preloadPixi.ts`
- 作成: `client/src/types/pixi-unsafe-eval.d.ts`

**Interfaces**

`preloadPixi(): Promise<typeof import("pixi.js")>` のシグネチャは変えない（呼び出し側の `usePixiApplication.ts` は変更しない）。

**手順**

- [ ] 1. テストファイルを次の内容にする（ファイル全体。既存の 2 テストは変えず、`pixi.js/unsafe-eval` のモックと 2 テストを足す）。

```ts
import { preloadPixi } from "@/components/map/pixi/preloadPixi";

type PixiPreloadState = { fail: boolean; loads: number };

function pixiPreloadState(): PixiPreloadState {
  const g = globalThis as typeof globalThis & { __pixiPreloadState?: PixiPreloadState };
  if (!g.__pixiPreloadState) {
    g.__pixiPreloadState = { fail: false, loads: 0 };
  }
  return g.__pixiPreloadState;
}

jest.mock("pixi.js", () => {
  const g = globalThis as typeof globalThis & { __pixiPreloadState?: PixiPreloadState };
  const state = g.__pixiPreloadState ?? { fail: false, loads: 0 };
  g.__pixiPreloadState = state;
  state.loads += 1;
  if (state.fail) {
    throw new Error("chunk failed");
  }
  return { Application: jest.fn() };
});

type UnsafeEvalState = { fail: boolean; loads: number };

function unsafeEvalState(): UnsafeEvalState {
  const g = globalThis as typeof globalThis & { __unsafeEvalState?: UnsafeEvalState };
  if (!g.__unsafeEvalState) {
    g.__unsafeEvalState = { fail: false, loads: 0 };
  }
  return g.__unsafeEvalState;
}

jest.mock("pixi.js/unsafe-eval", () => {
  const g = globalThis as typeof globalThis & { __unsafeEvalState?: UnsafeEvalState };
  const state = g.__unsafeEvalState ?? { fail: false, loads: 0 };
  g.__unsafeEvalState = state;
  state.loads += 1;
  if (state.fail) {
    throw new Error("unsafe-eval chunk failed");
  }
  return {};
});

describe("preloadPixi", () => {
  afterEach(() => {
    pixiPreloadState().fail = false;
    unsafeEvalState().fail = false;
  });

  it("同じ Promise を返し、解決後もそれを返す", async () => {
    const first = preloadPixi();
    const second = preloadPixi();

    expect(second).toBe(first);

    const pixi = await first;
    expect(pixi.Application).toEqual(expect.any(Function));
    expect(preloadPixi()).toBe(first);
  });

  it("reject した Promise は捨て、次の呼び出しが別の Promise で import をやり直す", async () => {
    jest.resetModules();
    const state = pixiPreloadState();
    state.fail = true;
    state.loads = 0;
    const { preloadPixi: load } = await import("@/components/map/pixi/preloadPixi");
    const first = load();
    expect(load()).toBe(first);
    await expect(first).rejects.toThrow("chunk failed");
    const loadsAfterReject = state.loads;

    state.fail = false;
    const retried = load();
    expect(retried).not.toBe(first);
    await expect(retried).resolves.toEqual(
      expect.objectContaining({ Application: expect.any(Function) }),
    );
    expect(state.loads).toBeGreaterThan(loadsAfterReject);
    expect(load()).toBe(retried);
  });

  it("pixi.js と pixi.js/unsafe-eval の両方を読み込む", async () => {
    jest.resetModules();
    pixiPreloadState().loads = 0;
    unsafeEvalState().loads = 0;
    const { preloadPixi: load } = await import("@/components/map/pixi/preloadPixi");

    await load();

    expect(pixiPreloadState().loads).toBe(1);
    expect(unsafeEvalState().loads).toBe(1);
  });

  it("pixi.js/unsafe-eval の読み込みに失敗したら reject し、次の呼び出しでやり直す", async () => {
    jest.resetModules();
    const state = unsafeEvalState();
    state.fail = true;
    state.loads = 0;
    const { preloadPixi: load } = await import("@/components/map/pixi/preloadPixi");
    const first = load();
    await expect(first).rejects.toThrow("unsafe-eval chunk failed");
    const loadsAfterReject = state.loads;

    state.fail = false;
    const retried = load();
    expect(retried).not.toBe(first);
    await expect(retried).resolves.toEqual(
      expect.objectContaining({ Application: expect.any(Function) }),
    );
    expect(state.loads).toBeGreaterThan(loadsAfterReject);
    expect(load()).toBe(retried);
  });
});
```

- [ ] 2. RED: `cd client && npx jest src/components/map/pixi/__tests__/preloadPixi.test.ts`。2 件失敗、2 件成功になる。「両方を読み込む」は `unsafeEvalState().loads` が 1 でなく 0、「失敗したら reject」は reject せず resolve する（現在の実装は `pixi.js/unsafe-eval` を import していない）。
- [ ] 3. 実装する: `client/src/components/map/pixi/preloadPixi.ts`（ファイル全体）。静的 import にはしない（初期 JS を増やさない）。

```ts
let pixiImportPromise: Promise<typeof import("pixi.js")> | null = null;

// キャンバス init より前に始めた import を、init が同じ Promise で待つ。
// pixi.js/unsafe-eval は、eval を使う処理をポリフィルに置き換える（CSP で 'unsafe-eval' を許さないため）。
// 失敗した Promise は捨てる。成功したときだけ共有する。
export function preloadPixi(): Promise<typeof import("pixi.js")> {
  if (!pixiImportPromise) {
    const pending = Promise.all([import("pixi.js"), import("pixi.js/unsafe-eval")]).then(
      ([pixi]) => pixi,
      (error: unknown) => {
        if (pixiImportPromise === pending) pixiImportPromise = null;
        throw error;
      },
    );
    pixiImportPromise = pending;
  }
  return pixiImportPromise;
}
```

- [ ] 4. `cd client && npm run typecheck` を実行し、`TS7016: Could not find a declaration file for module 'pixi.js/unsafe-eval'` で失敗することを確認する。
- [ ] 5. 型宣言を作る: `client/src/types/pixi-unsafe-eval.d.ts`（`tsconfig.json` の `include` の `**/*.ts` に含まれる）

```ts
declare module "pixi.js/unsafe-eval";
```

- [ ] 6. GREEN: `cd client && npx jest src/components/map/pixi/__tests__/preloadPixi.test.ts src/components/map/pixi/__tests__/usePixiApplication.test.tsx`（全件 PASS）と `cd client && npm run typecheck`。

---

### Task 6: 文書の更新と全体の検証

**Files**

- 変更: `client/src/config/securityHeaders.ts`（コメントだけ）、`SECURITY.md`、`client/.env.example`、`docs/specifications/api.md`、`docs/architecture/overview.md`、`docs/testing/browser-test-cases.md`、`ROADMAP.md`

**Interfaces（前タスクで作られたもの。文書に書く事実）**

- `client/src/proxy.ts` が、`/api`・`/_next/static`・`/_next/image`・`/favicon.ico` 以外の応答に `Content-Security-Policy-Report-Only` を付ける。組み立ては `client/src/config/contentSecurityPolicy.ts` の `buildContentSecurityPolicy`。
- `POST /api/csp-report`（`client/src/app/api/csp-report/route.ts` → `client/src/server/csp/handleCspReport.ts` → `redactCspReport.ts`）。認証なし。IP ごと 1 分 60 回・全体 1 分 300 回、本文 16 KiB、`application/csp-report` だけ。204 / 400 / 413 / 415 / 429。ログは `[csp-report] {JSON}` の 1 行。
- `preloadPixi()` は `pixi.js` と `pixi.js/unsafe-eval` の両方を待つ。

**手順**

- [ ] 1. `client/src/config/securityHeaders.ts`: コメント `// CSP は frame-ancestors だけ。script/style を制限する完全な CSP はカード #119 で扱う` を次に置き換える（値は変えない）。

```ts
  // 強制する CSP は frame-ancestors だけ。script/style などを制限する CSP は src/proxy.ts が Report-Only で付ける（強制はしていない）
```

- [ ] 2. `SECURITY.md`: Response headers 節の末尾の `A full Content Security Policy (script/style restrictions) is not enforced yet.` を次に置き換える。

```markdown
A full Content Security Policy (script/style restrictions) is not enforced yet. Pages (everything except `/api`, `/_next/static`, `/_next/image`, and `/favicon.ico`) also send `Content-Security-Policy-Report-Only`, which `client/src/proxy.ts` sets on each request (`client/src/config/contentSecurityPolicy.ts`). It only reports violations and blocks nothing, and it allows inline scripts (`'unsafe-inline'`), so it does not detect injected inline scripts. Reports are received by `POST /api/csp-report` (no authentication), which logs only allow-listed fields on one line, never the request body, tokens, or query strings.
```

同じファイルのレート制限の段落で、文 `The rate limits of the share view and comment APIs and of the server STT API (`/api/stt/*`) are keyed by client IP.` を次に置き換える（以降の文は変えない）。

```markdown
The rate limits of the share view and comment APIs, of the server STT API (`/api/stt/*`), and of the CSP report API (`/api/csp-report`: 60 requests per minute per IP and 300 in total, counted per server process) are keyed by client IP.
```

- [ ] 3. `client/.env.example`（値の行は変えない）:
  - `# 発行する wsUrl の origin 正本（x-forwarded-host は使わない）。` の直後に次の行を足す。

    ```
    # CSP（Report-Only）の connect-src にも使う（src/proxy.ts がリクエストのたびに読む）。
    ```

  - `# レート制限のクライアント IP（かんばん #104）。共有の閲覧・コメントとサーバー STT のレート制限のキーに使う。` を次に置き換える。

    ```
    # レート制限のクライアント IP（かんばん #104）。共有の閲覧・コメント、サーバー STT、CSP 違反の受信 API（/api/csp-report）のレート制限のキーに使う。
    ```

- [ ] 4. `docs/specifications/api.md`:
  - 7.3 節の 1 つ目の箇条書きで、`サーバー STT（`stt:ip:<ip>`）です。キーと回数は 22.6 節・23.2 節を参照します。` を `サーバー STT（`stt:ip:<ip>`）、CSP 違反の受信（`<ip>`。専用のリミッタ）です。キーと回数は 22.6 節・23.2 節・24 章を参照します。` に置き換える。
  - ファイルの末尾に次の章を足す。

```markdown

## 24. CSP 違反の受信 API（`POST /api/csp-report`）

`Content-Security-Policy-Report-Only` の `report-uri` の受信先です（かんばん #119）。認証はありません。報告は保存せず、サーバーのログに 1 行だけ残します。

### 24.1 処理の順

1. レート制限: IP ごとに 1 分 60 回、続けて全体で 1 分 300 回（IP は 7.3 節の設定で取り出す。IP ごとの判定で拒否したリクエストは全体の枠を消費しない。リミッタはプロセス内なので、複数インスタンスでは上限が台数分になる）。超過は 429。
2. `Content-Type`（パラメータを除き、小文字で比較）が `application/csp-report` でなければ 415（`application/reports+json` も 415）。
3. 本文は 16 KiB まで（`Content-Length` の申告と実際の読み取りの両方で判定）。超過は 413、読み取りの失敗は 400。
4. JSON として読めない、または `{ "csp-report": { ... } }` の形でなければ 400。
5. 成功は 204。どの応答にも本文はありません。

### 24.2 ログ

`[csp-report] {"directive":"connect-src","document":"/share/[token]","blocked":"https://example.com","line":3,"disposition":"report"}` の形の `console.warn` 1 行です。出すのは次の項目だけで、受け取った本文、`referrer`、`script-sample`、`original-policy`、クライアント IP、例外の文言は出しません。

| 項目 | 内容 |
|---|---|
| `directive` | `effective-directive`（無ければ `violated-directive` の最初の語）。CSP のディレクティブ名の許可リストに無ければ `other` |
| `document` | `/`・`/help`・`/auth/error`・`/share/[token]`・`/collab/[token]`。それ以外は `other`。クエリとフラグメントは捨てる |
| `blocked` | `inline`・`eval`・`wasm-eval`・`data`・`blob`、または `http`・`https`・`ws`・`wss` の origin（200 文字まで）。それ以外は `other` |
| `source` | `source-file` が `document-uri` と同じ origin の `/_next/static/` のときだけ、そのパス（200 文字まで） |
| `line` | `line-number` が 0 以上の整数のときだけ |
| `disposition` | `report` か `enforce` のときだけ |

誰でも送れる API なので、ログは参考情報として扱います。ポリシーを緩める根拠にするときは、手元で再現します。

### 24.3 関連ソース

- `client/src/proxy.ts`・`client/src/config/contentSecurityPolicy.ts`
- `client/src/app/api/csp-report/route.ts`
- `client/src/server/csp/handleCspReport.ts`・`redactCspReport.ts`
```

- [ ] 5. `docs/architecture/overview.md`:
  - 3.2 節の冒頭の段落の末尾 `初期化の `useEffect` は同じ Promise を待つ（レンダー中には呼ばない）。` の直後に次の文を足す。

```markdown
`preloadPixi` は `pixi.js/unsafe-eval` の読み込みも待つ（Pixi の eval を使う処理をポリフィルに置き換え、CSP で `'unsafe-eval'` を許さずに済むようにする。#119）。
```

  - 見出し `## 学習と復習（Phase 35・候補088・089）` の直前に次の節を足す。

```markdown
## CSP（Report-Only）と違反の受信（かんばん #119）

強制する CSP は `frame-ancestors 'none'` だけです（`config/securityHeaders.ts`。`next.config.ts` の `headers()`）。script・style・接続先などの制限は `Content-Security-Policy-Report-Only` で、違反を報告するだけで何も止めません。

- **組み立て**（`config/contentSecurityPolicy.ts`）: `buildContentSecurityPolicy({ wsOrigin, isDev })`。`connect-src` には `CF_COLLAB_WS_ORIGIN` を解釈し直した `ws(s)://host[:port]` だけを足し、使えない値は足しません。開発時だけ `'unsafe-eval'` を足します。
- **付与**（`src/proxy.ts`）: `headers()` はビルド時に固定されるため、Proxy がリクエストのたびに env を読んで付けます。`/api`・`/_next/static`・`/_next/image`・`/favicon.ico` は対象外です。nonce は使いません（静的ページをすべて動的にする必要があるため）。そのため `script-src` は `'unsafe-inline'` を含み、インラインスクリプトの注入は検出しません。
- **受信**（`app/api/csp-report/route.ts` → `server/csp/handleCspReport.ts`）: レート制限と本文の上限を掛け、`server/csp/redactCspReport.ts` で伏せ字にした項目だけをログに出します（api.md の 24 章）。

```

- [ ] 6. `docs/testing/browser-test-cases.md`:
  - 見出し `## 結果の集計` の直前に次の節を足す。

```markdown
## AT. CSP（Report-Only）の画面確認（かんばん #119）

`client` で `npm run build && npm start` を実行し、DevTools のコンソールとサーバーの `[csp-report]` のログを見る。各ケースの期待は、画面が従来どおり動き、想定外の違反が出ないこと。違反が出たら、ポリシーを直すか、直さない理由を記録する。

### AT-01 違反の報告がログに届く【高】

- 手順: (1) `/` を開く。(2) コンソールで `fetch("https://example.com/")` を実行する。
- 期待: コンソールに Report-Only の違反が出て、サーバーに `[csp-report]` の行（`directive` は `connect-src`、`blocked` は `https://example.com`）が出る。
- 結果: -

### AT-02 編集画面【高】

- 手順: (1) `/` を開く。(2) ノードの追加・編集・ドラッグ、ズーム、メモの表示、PNG・SVG の書き出し、ファイルの保存を行う。(3) イラスト、グループ、関連線の描画を見る。
- 期待: `blocked` が `eval` の報告が出ない（キャンバスが描画されるだけでは確認にならない）。
- 結果: -

### AT-03 ヘルプと認証エラー【中】

- 手順: (1) `/help` と `/auth/error` を開き、操作する。
- 期待: 違反が出ない。
- 結果: -

### AT-04 印刷【高】

- 手順: (1) 印刷ダイアログを開く。
- 期待: プレビューに画像が出る。違反が出ない。
- 結果: -

### AT-05 イラスト表示【高】

- 手順: (1) イラストを持つマップを取り込む。
- 期待: キャンバスと詳細欄にイラストが出る。違反が出ない。
- 結果: -

### AT-06 音声入力【中】

- 手順: (1) 音声認識を開始して停止する。(2) 設定がある場合はサーバー STT も使う。
- 期待: 違反が出ない。
- 結果: -

### AT-07 共有閲覧【高】

- 前提: Google OAuth・D1・R2 の設定。
- 手順: ログイン、リンクの発行、閲覧、コメント。
- 期待: 違反が出ない。
- 結果: -

### AT-08 共同編集【高】

- 前提: AT-07 の設定と collab-worker。
- 手順: 2 つのブラウザで同じマップを編集する。応答ヘッダーの `connect-src` を見る。
- 期待: `connect-src` に WebSocket の origin が入り、違反が出ない。
- 結果: -

### AT-09 開発サーバー【中】

- 手順: (1) `npm run dev` で `/` を開く。(2) ソースを編集して HMR を起こす。
- 期待: HMR と開発用機能で違反が出ない。
- 結果: -

```

  - 「結果の集計」の表の最後の行の直後に次の行を足す。

```markdown
| Chrome |  |  | 0 | 0 | 0 | 9 | かんばん #119 AT-01〜AT-09（CSP の Report-Only）。未実施。Jest、`npm run verify`、`next start` と curl だけで確認しており、実ブラウザでは確かめていない |
```

- [ ] 7. `ROADMAP.md`: 「現在地」の `- #117（イラストのテクスチャ読み込み完了を束ねる）が完了` で始まる行の直後に次の行を足す。`最終更新:` は `2026-12-12` にする（すでにそうなら変えない）。完了の印やチェックボックスは付けない。

```markdown
- かんばん #119（CSP を Report-Only で導入する）は、Report-Only 導入済み、全画面の実ブラウザ確認（`docs/testing/browser-test-cases.md` の AT 節）は未確認で、完了にしていない（ロードマップ外）。画面の応答に `Content-Security-Policy-Report-Only` を `client/src/proxy.ts` で付け、違反は `POST /api/csp-report` で受けて許可した項目だけをログに出す。`pixi.js/unsafe-eval` を読み込む。強制の `frame-ancestors 'none'` は変えていない。強制の CSP への切り替えと `'unsafe-inline'` の除去は対象外で、別カードにする。
```

- [ ] 8. 全体の検証: `cd client && npm run verify` が成功すること（数分かかる）。失敗したら原因を調べて直し、再実行する。
- [ ] 9. 本番ビルドの応答を確認する。空いているポートを使い、**自分が起動したプロセスだけ**を止める。次をまとめて 1 つのシェルで実行する（`npm run build` は手順 8 で済んでいる。`CF_COLLAB_WS_ORIGIN` はビルドに無い値を起動時に渡して、実行時に読むことも確かめる）。

```bash
cd client
PORT=3119
if lsof -nP -iTCP:$PORT -sTCP:LISTEN; then echo "使用中: PORT を変える"; exit 1; fi
CF_COLLAB_WS_ORIGIN=http://127.0.0.1:8787 node node_modules/next/dist/bin/next start -p $PORT > "${TMPDIR:-/tmp}/csp-start.log" 2>&1 &
SERVER_PID=$!
curl --retry 30 --retry-delay 1 --retry-connrefused -s -o /dev/null "http://localhost:$PORT/help"
for p in / /help /auth/error /share/x /collab/x /api/csp-report; do
  echo "== $p"
  curl -sI "http://localhost:$PORT$p" | grep -i -E '^HTTP|^content-security|^referrer-policy'
done
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/csp-report' \
  --data '{"csp-report":{"document-uri":"http://localhost/share/x","effective-directive":"connect-src","blocked-uri":"https://example.com/a?b=c"}}' \
  "http://localhost:$PORT/api/csp-report"
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' --data '{}' "http://localhost:$PORT/api/csp-report"
grep 'csp-report' "${TMPDIR:-/tmp}/csp-start.log"
kill $SERVER_PID
```

ポートが使用中なら、`PORT` を変えてやり直す（使っているプロセスは止めない）。期待する結果:

  - `/`・`/help`・`/auth/error`・`/share/x`・`/collab/x` に `content-security-policy-report-only` が付き、`connect-src 'self' ws://127.0.0.1:8787` を含み、`'unsafe-eval'` を含まない。
  - `/api/csp-report`（`HEAD` なので 405）には `content-security-policy-report-only` が付かない。
  - 6 つすべてに `Content-Security-Policy: frame-ancestors 'none'` がある。
  - `/share/x` と `/collab/x` に `Referrer-Policy: no-referrer` がある。
  - POST は順に `204` と `415`。ログは `[csp-report] {"directive":"connect-src","document":"/share/[token]","blocked":"https://example.com"}` の 1 行。

- [ ] 10. `git status --short` で、変更がこのプランの Files（と設計書・このプラン）だけであることを確認する。`client/next-env.d.ts` などビルドが書き換えたファイルがあれば報告する。コミットはしない。

画面の実ブラウザ確認（AT 節）はこのプランに含めない。全タスクの後にメインセッションが行い、結果に合わせて AT 節と ROADMAP を更新する。

---

## Spec coverage

| 設計書の要件・決めたこと | 対応するタスク・手順 |
| --- | --- |
| 要件 1: ポリシーの全ディレクティブ、`frame-ancestors`・`upgrade-insecure-requests` を入れない | Task 1 |
| 要件 2: WebSocket の origin（trim、scheme の限定と変換、不正な値は足さない） | Task 1（host の許可パターンを追加） |
| 要件 3: Report-Only を 1 つ付ける、matcher の除外 | Task 2。実サーバーでの確認は Task 6 手順 9 |
| 要件 4: `pixi.js/unsafe-eval` の動的 import、再試行、型定義 | Task 5 |
| 要件 5: レート制限（IP 60・全体 300）、415・413・400・429・204、リミッタはモジュールで 1 回 | Task 4 |
| 要件 6: 伏せ字（許可リスト、ひな形、origin、`source`、`line`、`disposition`、1 行） | Task 3（項目ごと）、Task 4（全経路の `console` にトークンが無いこと） |
| 要件 7: 文書の更新 | Task 6 手順 1〜7 |
| 要件 8: 完了条件（未確認の画面があれば完了にしない） | Task 6 手順 7 の ROADMAP の記述。画面確認はプラン外 |
| 決めたこと 1・2・3・5・6・7 | Task 1・2・4。強制ヘッダーは Global Constraints で変更禁止 |
| 決めたこと 4: 本番のポリシーに `'unsafe-eval'` を入れない | Task 1、Task 5 |
| 自動テストの方針（matcher は `unstable_doesMiddlewareMatch`、route の実 `POST`、失敗経路の漏れの確認） | Task 2・4 |
| `curl -sI` の確認 | Task 6 手順 9 |
| 本番ビルドのブラウザ確認の表・`next dev` の HMR | プラン外（メインセッション）。手順は Task 6 手順 6 の AT-01〜AT-09 に記録 |
| 対象外（強制への切り替え、`report-to`、保存・集計、`/api` へのヘッダー、collab-worker） | 実装しない |
