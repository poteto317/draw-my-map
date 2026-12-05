import {
  SECURITY_HEADERS,
  TOKEN_PAGE_SOURCES,
  buildHeaderRules,
} from "@/config/securityHeaders";

describe("buildHeaderRules", () => {
  it("先頭は全経路の規則で、5 つのセキュリティヘッダーをちょうど持つ", () => {
    const [first] = buildHeaderRules();
    expect(first.source).toBe("/:path*");
    expect(first.headers).toEqual([
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000" },
    ]);
  });

  it("全経路の規則に Referrer-Policy を入れない（route handler の no-referrer を上書きしない）", () => {
    const [first] = buildHeaderRules();
    expect(first.headers.map((h) => h.key)).not.toContain("Referrer-Policy");
  });

  it.each(["/collab/:token*", "/share/:token*"])(
    "%s は全経路の規則より後に no-referrer を持つ",
    (source) => {
      const rules = buildHeaderRules();
      const index = rules.findIndex((rule) => rule.source === source);
      expect(index).toBeGreaterThan(0);
      expect(rules[index].headers).toEqual([{ key: "Referrer-Policy", value: "no-referrer" }]);
    },
  );

  it("どのヘッダーの値も空でない", () => {
    for (const rule of buildHeaderRules()) {
      for (const header of rule.headers) {
        expect(header.value.trim()).not.toBe("");
      }
    }
  });

  it("呼ぶたびに新しい配列を返し、一覧の定数を書き換えさせない", () => {
    const rules = buildHeaderRules();
    rules[0].headers.push({ key: "X-Test", value: "1" });
    expect(SECURITY_HEADERS).toHaveLength(5);
    expect(buildHeaderRules()[0].headers).toHaveLength(5);
  });

  it("トークン画面の一覧は collab と share（一覧の変更を検知する）", () => {
    expect(TOKEN_PAGE_SOURCES).toEqual(["/collab/:token*", "/share/:token*"]);
  });
});
