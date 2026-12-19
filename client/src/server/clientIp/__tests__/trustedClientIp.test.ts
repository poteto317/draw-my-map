/** @jest-environment node */
import {
  clientIpFromRequest,
  readTrustedClientIpConfig,
  TRUSTED_PROXY_HOPS_MAX,
  UNKNOWN_CLIENT_IP,
  type TrustedClientIpConfig,
} from "@/server/clientIp/trustedClientIp";

const NONE: TrustedClientIpConfig = { kind: "none" };
const CF: TrustedClientIpConfig = { kind: "single", header: "cf-connecting-ip" };
const REAL_IP: TrustedClientIpConfig = { kind: "single", header: "x-real-ip" };
const XFF_1: TrustedClientIpConfig = { kind: "forwarded-for", hops: 1 };
const XFF_2: TrustedClientIpConfig = { kind: "forwarded-for", hops: 2 };

/** 同じ名前のヘッダーを複数回付けられるよう、Headers.append で組み立てる */
function requestWith(headers: ReadonlyArray<readonly [string, string]>): Request {
  const h = new Headers();
  for (const [name, value] of headers) h.append(name, value);
  return new Request("http://localhost/api/test", { headers: h });
}

describe("readTrustedClientIpConfig", () => {
  it.each<[string, Record<string, string | undefined>, TrustedClientIpConfig]>([
    ["未設定は none", {}, NONE],
    ["空は none", { TRUSTED_IP_HEADER: "" }, NONE],
    ["空白だけは none", { TRUSTED_IP_HEADER: "  " }, NONE],
    ["cf-connecting-ip は single", { TRUSTED_IP_HEADER: "cf-connecting-ip" }, CF],
    ["前後の空白を除き小文字にして比べる", { TRUSTED_IP_HEADER: " CF-Connecting-IP\n" }, CF],
    ["x-real-ip は single", { TRUSTED_IP_HEADER: "x-real-ip" }, REAL_IP],
    ["x-forwarded-for で TRUSTED_PROXY_HOPS が未設定なら hops 1", { TRUSTED_IP_HEADER: "x-forwarded-for" }, XFF_1],
    ["TRUSTED_PROXY_HOPS が空なら hops 1", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "" }, XFF_1],
    ["TRUSTED_PROXY_HOPS が空白だけなら hops 1", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "  " }, XFF_1],
    ["TRUSTED_PROXY_HOPS が 2", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "2" }, XFF_2],
    ["TRUSTED_PROXY_HOPS の前後の空白を除く", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: " 2 " }, XFF_2],
    ["TRUSTED_PROXY_HOPS が上限の 10", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "10" }, { kind: "forwarded-for", hops: 10 }],
    ["TRUSTED_PROXY_HOPS が 01 は hops 1", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "01" }, XFF_1],
    ["TRUSTED_PROXY_HOPS が 0 は none", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "0" }, NONE],
    ["TRUSTED_PROXY_HOPS が -1 は none", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "-1" }, NONE],
    ["TRUSTED_PROXY_HOPS が 1.5 は none", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "1.5" }, NONE],
    ["TRUSTED_PROXY_HOPS が abc は none", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "abc" }, NONE],
    ["TRUSTED_PROXY_HOPS が 11（上限超え）は none", { TRUSTED_IP_HEADER: "x-forwarded-for", TRUSTED_PROXY_HOPS: "11" }, NONE],
    ["TRUSTED_IP_HEADER が forwarded は none", { TRUSTED_IP_HEADER: "forwarded" }, NONE],
    ["TRUSTED_IP_HEADER が x-forwarded-host は none", { TRUSTED_IP_HEADER: "x-forwarded-host" }, NONE],
    ["TRUSTED_IP_HEADER が true-client-ip は none", { TRUSTED_IP_HEADER: "true-client-ip" }, NONE],
    ["x-forwarded-for 以外では TRUSTED_PROXY_HOPS を読まない", { TRUSTED_IP_HEADER: "cf-connecting-ip", TRUSTED_PROXY_HOPS: "abc" }, CF],
  ])("%s", (_name, env, expected) => {
    expect(readTrustedClientIpConfig(env)).toEqual(expected);
  });

  it("TRUSTED_PROXY_HOPS の上限は 10", () => {
    expect(TRUSTED_PROXY_HOPS_MAX).toBe(10);
  });
});

describe("clientIpFromRequest", () => {
  /** 設定で選んでいないヘッダーに入れる、偽装した値 */
  const SPOOFED: ReadonlyArray<readonly [string, string]> = [
    ["cf-connecting-ip", "198.51.100.1"],
    ["x-real-ip", "198.51.100.2"],
    ["x-forwarded-for", "198.51.100.3"],
  ];

  it.each<[string, TrustedClientIpConfig, ReadonlyArray<readonly [string, string]>, string]>([
    ["none: ヘッダーが無ければ unknown", NONE, [], UNKNOWN_CLIENT_IP],
    ["none: 3 つのヘッダーを付けても unknown", NONE, SPOOFED, UNKNOWN_CLIENT_IP],
    ["cf: cf-connecting-ip の値だけを返す", CF, [["cf-connecting-ip", "203.0.113.7"], ["x-real-ip", "198.51.100.2"], ["x-forwarded-for", "198.51.100.3"]], "203.0.113.7"],
    ["cf: cf-connecting-ip が無ければ、ほかがあっても unknown", CF, [["x-real-ip", "198.51.100.2"], ["x-forwarded-for", "198.51.100.3"]], UNKNOWN_CLIENT_IP],
    ["x-real-ip: x-real-ip の値だけを返す", REAL_IP, [["x-real-ip", "203.0.113.8"], ["cf-connecting-ip", "198.51.100.1"], ["x-forwarded-for", "198.51.100.3"]], "203.0.113.8"],
    ["x-real-ip: x-real-ip が無ければ、ほかがあっても unknown", REAL_IP, [["cf-connecting-ip", "198.51.100.1"], ["x-forwarded-for", "198.51.100.3"]], UNKNOWN_CLIENT_IP],
    ["xff hops 1: 末尾を返す", XFF_1, [["x-forwarded-for", "198.51.100.9, 203.0.113.5"]], "203.0.113.5"],
    ["xff hops 1: 先頭を偽装しても末尾を返す", XFF_1, [["x-forwarded-for", "1.2.3.4, 5.6.7.8, 203.0.113.5"]], "203.0.113.5"],
    ["xff hops 1: cf-connecting-ip は無視する", XFF_1, [["cf-connecting-ip", "198.51.100.1"], ["x-forwarded-for", "203.0.113.5"]], "203.0.113.5"],
    ["xff hops 1: x-forwarded-for が無ければ unknown", XFF_1, [["cf-connecting-ip", "198.51.100.1"]], UNKNOWN_CLIENT_IP],
    ["xff hops 2: 4 項目の末尾から 2 番目を返す", XFF_2, [["x-forwarded-for", "198.51.100.9, 198.51.100.10, 203.0.113.5, 203.0.113.250"]], "203.0.113.5"],
    ["xff hops 2: 項目が 1 つだけなら unknown", XFF_2, [["x-forwarded-for", "203.0.113.5"]], UNKNOWN_CLIENT_IP],
    ["xff hops 1: 複数行は連結して末尾から数える", XFF_1, [["x-forwarded-for", "198.51.100.9"], ["x-forwarded-for", "203.0.113.5"]], "203.0.113.5"],
    ["cf: cf-connecting-ip を 2 回付けると unknown", CF, [["cf-connecting-ip", "203.0.113.1"], ["cf-connecting-ip", "203.0.113.2"]], UNKNOWN_CLIENT_IP],
    ["cf: IP でない値は unknown", CF, [["cf-connecting-ip", "not-an-ip"]], UNKNOWN_CLIENT_IP],
    ["cf: ポート付きは unknown", CF, [["cf-connecting-ip", "203.0.113.1:443"]], UNKNOWN_CLIENT_IP],
    ["cf: 角かっこ付きは unknown", CF, [["cf-connecting-ip", "[2001:db8::1]"]], UNKNOWN_CLIENT_IP],
    ["cf: カンマの列は unknown", CF, [["cf-connecting-ip", "203.0.113.1, 203.0.113.2"]], UNKNOWN_CLIENT_IP],
    ["xff hops 1: 選んだ項目が空なら unknown", XFF_1, [["x-forwarded-for", "203.0.113.1,"]], UNKNOWN_CLIENT_IP],
    ["cf: 2001:DB8::1 を集計する", CF, [["cf-connecting-ip", "2001:DB8::1"]], "2001:db8:0:0::/64"],
    ["cf: 2001:0db8:0:0:1:0:0:1 を集計する", CF, [["cf-connecting-ip", "2001:0db8:0:0:1:0:0:1"]], "2001:db8:0:0::/64"],
    ["cf: fe80::1%en0 を集計する", CF, [["cf-connecting-ip", "fe80::1%en0"]], "fe80:0:0:0::/64"],
    ["cf: ::FFFF:203.0.113.1 を集計する", CF, [["cf-connecting-ip", "::FFFF:203.0.113.1"]], "203.0.113.1"],
    ["cf: ::ffff:cb00:7101 を集計する", CF, [["cf-connecting-ip", "::ffff:cb00:7101"]], "203.0.113.1"],
    ["cf: ::203.0.113.1 を集計する", CF, [["cf-connecting-ip", "::203.0.113.1"]], "0:0:0:0::/64"],
  ])("%s", (_name, config, headers, expected) => {
    expect(clientIpFromRequest(requestWith(headers), config)).toBe(expected);
  });
});
