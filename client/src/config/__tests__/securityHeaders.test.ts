import {
  SECURITY_HEADERS,
  TOKEN_PAGE_SOURCES,
  buildHeaderRules,
} from "@/config/securityHeaders";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";

/**
 * Next がサーバーで headers の source を照合するときと同じ組み立て
 * （Next 16.4.6 の next/dist/server/lib/router-utils/filesystem.js の buildCustomRoute）で照合する。
 * 内部 API のため、Next を更新したら buildCustomRoute のオプション（getPathMatch の引数・
 * modifyRouteRegex の呼び方）と照らし直す。
 */
function matchesSource(source: string, pathname: string): boolean {
  const match = getPathMatch(source, {
    strict: true,
    removeUnnamedParams: true,
    regexModifier: (regex) => modifyRouteRegex(regex),
  });
  return match(pathname) !== false;
}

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

describe("source の照合（Next と同じ照合関数）", () => {
  it.each(["/", "/favicon.ico", "/_next/static/chunks/a.js", "/api/share/view/t"])(
    "全経路の規則は %s に当たる",
    (pathname) => {
      const [first] = buildHeaderRules();
      expect(matchesSource(first.source, pathname)).toBe(true);
    },
  );

  it.each([
    ["/share/:token*", "/share/abc"],
    ["/collab/:token*", "/collab/abc"],
  ])("%s は %s に当たる", (source, pathname) => {
    expect(TOKEN_PAGE_SOURCES).toContain(source);
    expect(matchesSource(source, pathname)).toBe(true);
  });

  it.each(TOKEN_PAGE_SOURCES)("%s は /api/share/view/abc に当たらない", (source) => {
    expect(matchesSource(source, "/api/share/view/abc")).toBe(false);
  });
});
