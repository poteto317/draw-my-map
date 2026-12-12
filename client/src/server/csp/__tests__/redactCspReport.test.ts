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

  it.each(["..%2F..%2Fshare%2FSECRET_TOKEN", "..%5c..%5cshare", "%252Fshare%252FSECRET_TOKEN"])(
    "エンコードされた区切り文字や % を含むパス %s は出さない",
    (path) => {
      expect(redact({ "source-file": `${ORIGIN}/_next/static/${path}` })).not.toHaveProperty(
        "source",
      );
    },
  );

  it("%5Bid%5D のような Next.js のチャンク名は出す", () => {
    const path = "/_next/static/chunks/app/share/%5Bid%5D/page.js";
    expect(redact({ "source-file": `${ORIGIN}${path}` })?.source).toBe(path);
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

  it.each([-1, 1.5, "12", null, Number.NaN, 1e308, Number.MAX_SAFE_INTEGER + 1])("line-number の %j は出さない", (line) => {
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
