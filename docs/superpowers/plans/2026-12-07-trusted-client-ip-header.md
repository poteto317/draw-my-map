# レート制限のクライアント IP を、偽装できるヘッダーから取らない（#104）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `fix/trusted-client-ip-header`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** レート制限のキーにするクライアント IP を、クライアントが自由に付けられる `cf-connecting-ip`・`x-forwarded-for` の先頭から取るのをやめ、env の `TRUSTED_IP_HEADER`（と `TRUSTED_PROXY_HOPS`）で許したヘッダーだけから取る。未設定ならどのヘッダーも信頼せず `"unknown"`（全員で 1 つの枠）。呼び出し元 4 か所（STT・閲覧 API・コメント系のトークン経路の読み取り枠・コメント書き込み）を切り替え、経路ごとの設定表を `docs/specifications/api.md` の 7.3 節に置く（カード #104）。

**Architecture:** 純関数のモジュール `client/src/server/clientIp/trustedClientIp.ts`（`readTrustedClientIpConfig`・`clientIpFromRequest`）を新設する。share は `ShareApiDeps` の必須の項目 `trustedClientIp` で設定を受け取り（`createShareApiDepsFromEnv` が env から読む）、STT は既存の `deps.env` からリクエストごとに読む。旧 `clientIpFromRequest`（`handleShareApi.ts`）は消し、互換の再 export は置かない。制限器（プロセス共有）・キーの形・回数は変えない。route（`client/src/app/api/**/route.ts`）と `createSttRouteDeps.ts` は変えない。

**Tech Stack:** Next.js 16（Route Handler、Node ランタイム）、TypeScript（strict）、Jest（`next/jest`・SWC。型は `npm run typecheck` で確かめる）、`node:net` の `isIP`

**設計:** `docs/superpowers/specs/2026-12-07-trusted-client-ip-header-design.md`

## Global Constraints

- 設計書が正本。食い違いに気付いたら、勝手に決めずに報告して止まる。
- TDD: 各 Task はテストを先に書き、`cd /Users/mash/Desktop/draw-my-map/client && npx jest <path>` で RED（下に書いた理由で落ちること）を確かめてから実装し、GREEN にする。
- `TrustedClientIpConfig`・`readTrustedClientIpConfig`・`clientIpFromRequest`・`UNKNOWN_CLIENT_IP`・`TRUSTED_PROXY_HOPS_MAX` の名前と引数の形は Task 1 のとおりにする（後の Task が import する）。
- `ShareApiDeps.trustedClientIp` は必須（省略可能にしない。L-060）。テストの既定の fixture は `trustedClientIp: { kind: "none" }`（信頼しない）にし、IP を見るテストだけが明示的に設定する。
- `handleShareApi.ts` に `clientIpFromRequest` の互換の再 export を置かない。
- キーの形（`stt:ip:<ip>`・`view:ip:<ip>`・`comment-write:ip:<ip>`）、回数、制限器（`processShare*RateLimiter`・`createSttRouteDeps.ts` の `sttRateLimiter`）は変えない（L-1230）。
- route（`client/src/app/api/**/route.ts`）、`client/src/server/stt/createSttRouteDeps.ts`、`collab-worker/` は変えない。
- 不正な env の値の警告ログ・起動時の検証は足さない（対象外）。
- テストの IP は文書用の範囲（`203.0.113.0/24`・`198.51.100.0/24`・`2001:db8::/32`）を使う。例外は設計書が指定した偽装の値（`1.2.3.4, 5.6.7.8, 203.0.113.5`）だけ。
- 文書: 経路ごとの設定表の正本は `docs/specifications/api.md` の 7.3 節の 1 か所。ほかの文書へ表を写さない（L-591・L-355）。`SECURITY.md` の追記は英語、ほかは日本語。`docs/superpowers/` の過去の設計書・計画は直さない。`README.md`・`client/README.md` は変えない。
- client を変えた Task（1〜4）は、最後に `cd /Users/mash/Desktop/draw-my-map/client && npm run verify` を通す。
- **コミットしない。**

## 気をつける知見 ID

- L-1029: レート制限の IP に改ざんできる X-Forwarded-For の先頭を使う。XFF は末尾から数え、ヘッダーの扱いは表の形のテストで固定する。
- L-1231: 検証なしの転送ヘッダーを使う。env で許したものだけを使い、既定では使わない。
- L-752: env の値を trim せず、数値の env の上限を検証しない。`TRUSTED_PROXY_HOPS` は 1〜10。
- L-044: 不正な値を「指定なし」へ流さない。不正な値は既定（1 段）へ戻さず、どのヘッダーも信頼しない側へ倒す。
- L-1230: リクエストごとに制限器を作り直す。制限器は変えず、キーの IP の取り出しだけを変える。
- L-060: 省略可能な引数と既定値のせいで、組み立て役の配線漏れをどのテストも検出しない。`trustedClientIp` を必須にし、配線をテストする。
- L-591・L-355: 同じ事実を複数の文書へ写す／新しい設定を一部の文書にだけ書く。表の正本は api.md 7.3 節だけ。

---

### Task 1: 純関数のモジュール `trustedClientIp` を作る

**Files:** 新規 `client/src/server/clientIp/trustedClientIp.ts`、`client/src/server/clientIp/__tests__/trustedClientIp.test.ts`（作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`）

- [ ] **Step 1: テストを書く** — 次の内容で `client/src/server/clientIp/__tests__/trustedClientIp.test.ts` を作る（`describe`・`it.each` の行の名前は Task 5 の変異の確認で使うので変えない）。

```ts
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
    ["cf: IPv6 は小文字にそろえる", CF, [["cf-connecting-ip", "2001:DB8::1"]], "2001:db8::1"],
    ["cf: IPv4 射影アドレスは IPv4 に直さない", CF, [["cf-connecting-ip", "::FFFF:203.0.113.1"]], "::ffff:203.0.113.1"],
  ])("%s", (_name, config, headers, expected) => {
    expect(clientIpFromRequest(requestWith(headers), config)).toBe(expected);
  });
});
```

- [ ] **Step 2: RED を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/clientIp
```

期待: `Test Suites: 1 failed`・`Tests: 0 total`。理由は `Cannot find module`（`trustedClientIp` がまだ無い）。ほかの理由で落ちたら止まって報告する。

- [ ] **Step 3: 実装する** — 次の内容で `client/src/server/clientIp/trustedClientIp.ts` を作る。

```ts
import { isIP } from "node:net";

/** 信頼できる IP が取れないときのキー（全員で 1 つの枠を共有する） */
export const UNKNOWN_CLIENT_IP = "unknown";

/** TRUSTED_PROXY_HOPS の上限。実際の構成は 1〜2 段で、超える値は設定の誤りとみなす（L-752） */
export const TRUSTED_PROXY_HOPS_MAX = 10;

export type TrustedClientIpConfig =
  | { kind: "none" }
  | { kind: "single"; header: "cf-connecting-ip" | "x-real-ip" }
  | { kind: "forwarded-for"; hops: number };

const NONE: TrustedClientIpConfig = { kind: "none" };

// 前後の空白・改行を除き、空白だけは未設定とみなす（L-752）
function readEnv(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/** 未設定は既定の 1。1〜TRUSTED_PROXY_HOPS_MAX の 10 進の整数でなければ null（既定へ黙って戻さない。L-044） */
function readProxyHops(raw: string | undefined): number | null {
  if (raw === undefined) return 1;
  if (!/^[0-9]+$/.test(raw)) return null;
  const hops = Number(raw);
  return hops >= 1 && hops <= TRUSTED_PROXY_HOPS_MAX ? hops : null;
}

/** env から読む。未設定・不正は { kind: "none" }（どのヘッダーも信頼しない） */
export function readTrustedClientIpConfig(
  env: Record<string, string | undefined>,
): TrustedClientIpConfig {
  const header = readEnv(env, "TRUSTED_IP_HEADER")?.toLowerCase();
  if (header === "cf-connecting-ip" || header === "x-real-ip") {
    return { kind: "single", header };
  }
  // 3 つ以外の値は、別のヘッダーへ切り替えず信頼しない側へ倒す（L-044）
  if (header !== "x-forwarded-for") return NONE;
  const hops = readProxyHops(readEnv(env, "TRUSTED_PROXY_HOPS"));
  return hops === null ? NONE : { kind: "forwarded-for", hops };
}

/** IP の形でなければ unknown。IPv6 は小文字にそろえるだけ（IPv4 射影アドレスも IPv4 に直さない） */
function toClientIp(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  return isIP(trimmed) === 0 ? UNKNOWN_CLIENT_IP : trimmed.toLowerCase();
}

/** config で許したヘッダーだけを読む。取れなければ UNKNOWN_CLIENT_IP */
export function clientIpFromRequest(
  request: Request,
  config: TrustedClientIpConfig,
): string {
  if (config.kind === "none") return UNKNOWN_CLIENT_IP;
  if (config.kind === "single") {
    return toClientIp(request.headers.get(config.header) ?? undefined);
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded === null) return UNKNOWN_CLIENT_IP;
  // 先頭はクライアントが自由に書ける。手前の信頼するプロキシが足した末尾側から数える（L-1029）。
  // 項目が足りなければ添字が負になり undefined → unknown（先頭側へは戻らない）
  const items = forwarded.split(",");
  return toClientIp(items[items.length - config.hops]);
}
```

- [ ] **Step 4: GREEN を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/clientIp
cd /Users/mash/Desktop/draw-my-map/client && npm run verify
```

期待: 1 つ目は `Tests: 44 passed, 44 total`（`readTrustedClientIpConfig` の表 22 行＋上限の 1 件＋`clientIpFromRequest` の表 21 行）。2 つ目が成功する。

**Interfaces:**

```ts
// client/src/server/clientIp/trustedClientIp.ts
export const UNKNOWN_CLIENT_IP = "unknown";
export const TRUSTED_PROXY_HOPS_MAX = 10;
export type TrustedClientIpConfig =
  | { kind: "none" }
  | { kind: "single"; header: "cf-connecting-ip" | "x-real-ip" }
  | { kind: "forwarded-for"; hops: number };
export function readTrustedClientIpConfig(env: Record<string, string | undefined>): TrustedClientIpConfig;
export function clientIpFromRequest(request: Request, config: TrustedClientIpConfig): string;
```

import のパスは `@/server/clientIp/trustedClientIp`。Task 5 は、このファイルの `items[items.length - config.hops]` と `hops >= 1 && hops <= TRUSTED_PROXY_HOPS_MAX` の文字列を変異の対象にする。

---

### Task 2: share の配線（`ShareApiDeps.trustedClientIp` を必須で足し、`createShareApiDepsFromEnv` で設定する）

**Files:** 変更 `client/src/server/share/handleShareApi.ts`、`client/src/server/share/createShareApiDeps.ts`、テスト `client/src/server/share/__tests__/createShareApiDeps.test.ts`・`client/src/app/api/share/__tests__/routes.test.ts`・`client/src/server/share/__tests__/handleShareApi.test.ts`・`handleShareCommentsApi.test.ts`・`handleShareNotificationsApi.test.ts`・`handleShareNotificationPrefsApi.test.ts`（作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`）

前提: Task 1 が終わっていること。この Task では呼び出し元（`handleViewShare` など）はまだ変えない（Task 4）。

- [ ] **Step 1: 配線のテストを書く（`createShareApiDeps.test.ts`）**
  - 先頭の import を次のとおり変える（`createShareApiDepsFromEnv` を足す）。

変更前:

```ts
import {
  createShareCommentServiceFromApiDeps,
  createShareNotificationServiceFromApiDeps,
} from "@/server/share/createShareApiDeps";
```

変更後:

```ts
import {
  createShareApiDepsFromEnv,
  createShareCommentServiceFromApiDeps,
  createShareNotificationServiceFromApiDeps,
} from "@/server/share/createShareApiDeps";
```

  - ファイルの末尾（既存の `describe("createShareApiDeps wiring（email・shareUrl）", ...)` の閉じかっこの後）に、別の `describe` として次を足す。

```ts

describe("createShareApiDepsFromEnv の trustedClientIp（#104・L-060）", () => {
  // client/src/app/api/share/__tests__/routes.test.ts の configuredEnv と同じ値
  const configuredEnv: Record<string, string | undefined> = {
    NODE_ENV: "test",
    CF_SHARE_TOKEN_SECRET: "test-token-secret",
    CF_SHARE_ACCOUNT_ID: "account",
    CF_SHARE_API_TOKEN: "test-api-token",
    CF_SHARE_D1_DATABASE_ID: "database",
    CF_SHARE_R2_ACCESS_KEY_ID: "test-access-key",
    CF_SHARE_R2_SECRET_ACCESS_KEY: "test-secret-key",
    CF_SHARE_R2_BUCKET: "bucket",
    CF_SHARE_R2_ENDPOINT: "https://r2.example.test",
  };

  it("TRUSTED_IP_HEADER: cf-connecting-ip なら trustedClientIp は single の cf-connecting-ip", () => {
    const deps = createShareApiDepsFromEnv({
      ...configuredEnv,
      TRUSTED_IP_HEADER: "cf-connecting-ip",
    });
    expect(deps).not.toBeNull();
    expect(deps?.trustedClientIp).toEqual({
      kind: "single",
      header: "cf-connecting-ip",
    });
  });

  it("TRUSTED_IP_HEADER: x-forwarded-for と TRUSTED_PROXY_HOPS: 2 なら forwarded-for の hops 2", () => {
    const deps = createShareApiDepsFromEnv({
      ...configuredEnv,
      TRUSTED_IP_HEADER: "x-forwarded-for",
      TRUSTED_PROXY_HOPS: "2",
    });
    expect(deps?.trustedClientIp).toEqual({ kind: "forwarded-for", hops: 2 });
  });

  it("TRUSTED_IP_HEADER が無ければ trustedClientIp は none", () => {
    const deps = createShareApiDepsFromEnv(configuredEnv);
    expect(deps).not.toBeNull();
    expect(deps?.trustedClientIp).toEqual({ kind: "none" });
  });
});
```

- [ ] **Step 2: route → `createShareApiDepsFromEnv` → handler の配線のテストを書く（`routes.test.ts`）** — `describe.each(routes)(...)` の中の既存の `it("passes the request and route parameters to the handler", ...)` の直後（`describe.each` の閉じかっこ `});` の前）に次を足す（全 30 経路で走る）。

```ts

  it("passes trustedClientIp read from TRUSTED_IP_HEADER to the handler", async () => {
    jest.replaceProperty(process, "env", {
      ...configuredEnv,
      TRUSTED_IP_HEADER: "cf-connecting-ip",
    });
    const request = new Request(new URL(path, "https://maps.example.test"), { method });
    jest.mocked(handler).mockResolvedValue(new Response("handler result", { status: 202 }));

    await route(request, context);

    expect(handler).toHaveBeenCalledWith(request, ...handlerParams, expect.objectContaining({
      trustedClientIp: { kind: "single", header: "cf-connecting-ip" },
    }));
  });
```

- [ ] **Step 3: RED を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share/__tests__/createShareApiDeps.test.ts src/app/api/share/__tests__/routes.test.ts
```

期待: `Tests: 33 failed, 66 passed, 99 total`。落ちるのは新しい `describe` の 3 件（`trustedClientIp` が `undefined`）と、routes の "passes trustedClientIp read from TRUSTED_IP_HEADER to the handler" の 30 件（deps に `trustedClientIp` が無い）。

- [ ] **Step 4: 実装する**
  - `client/src/server/share/handleShareApi.ts`: 2 行目（`import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";`）の直後に次の 1 行を足す。

```ts
import type { TrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
```

  - 同じファイルの `export type ShareApiDeps` の `publicOrigin: string;` の直後に次を足す（必須。`?` を付けない）。

```ts
  /** レート制限のクライアント IP の取り出し方（TRUSTED_IP_HEADER）。渡し忘れを型で防ぐため必須（L-060） */
  trustedClientIp: TrustedClientIpConfig;
```

  - `client/src/server/share/createShareApiDeps.ts`: `} from "@/domain/share/shareSession";` の直後（`import type { ShareApiDeps } from "@/server/share/handleShareApi";` の前）に次を足す。

```ts
import { readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
```

  - 同じファイルの `createShareApiDepsFromEnv` の戻り値で、`publicOrigin: resolveSharePublicOrigin(env, request),` の直後に次を足す。

```ts
    trustedClientIp: readTrustedClientIpConfig(env),
```

- [ ] **Step 4.5: 省略した fixture が型エラーになることを確かめる（L-060）** — fixture を足す前に次を実行する。

```sh
cd /Users/mash/Desktop/draw-my-map/client && npm run typecheck 2>&1 | grep -E "error TS(2322|2741)" | cut -d'(' -f1 | sort -u
```

期待: 下の Step 5 の 6 か所のファイル（`handleShareApi.test.ts` は 2 か所）だけが `trustedClientIp` の欠落で `error TS2322`／`TS2741` になる。ほかのファイルが出たら、そこも `ShareApiDeps` を組み立てているので Step 5 の対象に加え、報告に書く。

- [ ] **Step 5: テストの fixture に既定の値を足す（6 か所）** — 次の 6 か所で、`publicOrigin: ...,` の行の直後に `trustedClientIp: { kind: "none" },`（インデントは前の行に合わせる）を足す。fixture の後ろにある `...overrides`／`...rest` はそのままにする（テストごとに上書きできる）。
  - `client/src/server/share/__tests__/handleShareApi.test.ts` の `function deps(...)` の戻り値（`publicOrigin: "http://localhost:3000",` の次が `store: createMemoryShareStore(),`）
  - 同じファイルの "d1/r2 は deps 経由で注入され、store 未指定時に createCloudflareShareStore 経路を使う" の `const d: ShareApiDeps = { ... }`（`publicOrigin: "http://localhost:3000",` の次が `// store なし → d1 が呼ばれる`）
  - `client/src/server/share/__tests__/handleShareCommentsApi.test.ts` の `setup()` の `deps: (actor, overrides = {}) => ({ ... })`
  - `client/src/server/share/__tests__/handleShareNotificationsApi.test.ts` の `setup()` の `deps: (actor, overrides = {}) => ({ ... })`
  - `client/src/server/share/__tests__/handleShareNotificationPrefsApi.test.ts` の `setup()` の `deps: (actor, overrides = {}) => ({ ... })`
  - `client/src/server/share/__tests__/createShareApiDeps.test.ts` の `setup()` の中の `function deps(...)` の戻り値（`publicOrigin: "https://app.example",` の次が `store,`）

  `createShareService({ ... })`・`createShareCommentService({ ... })` に渡している `tokenSecret`・`publicOrigin` は `ShareApiDeps` ではないので足さない。漏れは Step 6 の typecheck で分かる（fixture を足す前に typecheck すると、上の 6 か所だけが `trustedClientIp` の欠落で `error TS2322`／`TS2741` になる）。

- [ ] **Step 6: GREEN を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share/__tests__/createShareApiDeps.test.ts src/app/api/share/__tests__/routes.test.ts
cd /Users/mash/Desktop/draw-my-map/client && npm run typecheck
cd /Users/mash/Desktop/draw-my-map/client && grep -rn 'trustedClientIp: { kind: "none" }' src | wc -l
cd /Users/mash/Desktop/draw-my-map/client && npm run verify
```

期待: 1 つ目は `Tests: 99 passed, 99 total`。2 つ目はエラー無し。3 つ目は `6`。4 つ目が成功する。

**Interfaces:** `ShareApiDeps` に必須の `trustedClientIp: TrustedClientIpConfig`。`createShareApiDepsFromEnv(env, request)` が `trustedClientIp: readTrustedClientIpConfig(env)` を設定する。テストの fixture（6 か所）の既定は `{ kind: "none" }` で、`deps({ trustedClientIp: ... })`／`f.deps(actor, { trustedClientIp: ... })` で上書きできる。Task 5 は `createShareApiDeps.ts` の `trustedClientIp: readTrustedClientIpConfig(env),` を変異の対象にする。

---

### Task 3: STT を新しい取り出しに切り替える

**Files:** 変更 `client/src/server/stt/handleSttRequest.ts`、テスト `client/src/server/stt/__tests__/handleSttRequest.test.ts`（作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`）

前提: Task 1 が終わっていること。`SttRouteDeps`・`createSttRouteDeps.ts`・route は変えない。

- [ ] **Step 1: テストを書く**
  - 2 行目の import を次のとおり変える。

変更前:

```ts
import { createShareRateLimiter } from "@/server/share/shareRateLimit";
```

変更後:

```ts
import { createShareRateLimiter, type ShareRateLimiter } from "@/server/share/shareRateLimit";
```

  - ファイルの末尾（`describe("Host の許可リスト", ...)` の後）に次を足す。

```ts

describe("handleSttTranscribeRequest のレート制限のキー（#104）", () => {
  /** take に渡ったキーを記録し、常に許可する */
  function recordingLimiter(): ShareRateLimiter & { keys: string[] } {
    const keys: string[] = [];
    return {
      keys,
      take(key) {
        keys.push(key);
        return true;
      },
      size: () => 0,
    };
  }

  it("TRUSTED_IP_HEADER が無ければ x-forwarded-for・cf-connecting-ip を付けてもキーは stt:ip:unknown", async () => {
    const limiter = recordingLimiter();
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const response = await handleSttTranscribeRequest(
      multipart(audio, { "x-forwarded-for": "198.51.100.9, 203.0.113.5", "cf-connecting-ip": "198.51.100.1" }),
      { ...deps(), rateLimiter: limiter },
    );
    expect(response.status).toBe(200);
    expect(limiter.keys).toEqual(["stt:ip:unknown"]);
  });

  it("TRUSTED_IP_HEADER: x-forwarded-for なら先頭を偽装しても末尾の値がキーになる", async () => {
    const limiter = recordingLimiter();
    const audio = new Blob([new Uint8Array([1])], { type: "audio/webm" });
    const response = await handleSttTranscribeRequest(
      multipart(audio, { "x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.5", "cf-connecting-ip": "198.51.100.1" }),
      { ...deps(), env: { ...ENV, TRUSTED_IP_HEADER: "x-forwarded-for" }, rateLimiter: limiter },
    );
    expect(response.status).toBe(200);
    expect(limiter.keys).toEqual(["stt:ip:203.0.113.5"]);
  });
});
```

- [ ] **Step 2: RED を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/stt/__tests__/handleSttRequest.test.ts
```

期待: `Tests: 2 failed, 18 passed, 20 total`。2 件とも、今の旧 `clientIpFromRequest`（`handleShareApi.ts`）が `cf-connecting-ip` の値を返すので、キーが `stt:ip:198.51.100.1` になって落ちる。

- [ ] **Step 3: 実装する**（`client/src/server/stt/handleSttRequest.ts`）
  - 2 行目の import を変える（STT が share の HTTP 層に依存しなくなる）。

変更前:

```ts
import { clientIpFromRequest } from "@/server/share/handleShareApi";
```

変更後:

```ts
import { clientIpFromRequest, readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
```

  - `handleSttTranscribeRequest` のレート制限の行を変える（設定は `deps.env` からリクエストごとに読む。`readSttAllowedHosts(deps.env)`・`readSttConfig(deps.env)` と同じ形）。

変更前:

```ts
  if (!deps.rateLimiter.take(`stt:ip:${clientIpFromRequest(request)}`)) {
```

変更後:

```ts
  const clientIp = clientIpFromRequest(request, readTrustedClientIpConfig(deps.env));
  if (!deps.rateLimiter.take(`stt:ip:${clientIp}`)) {
```

- [ ] **Step 4: GREEN を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/stt
cd /Users/mash/Desktop/draw-my-map/client && grep -rn "server/share/handleShareApi" src/server/stt | wc -l
cd /Users/mash/Desktop/draw-my-map/client && npm run verify
```

期待: 1 つ目は `Tests: 34 passed, 34 total`（`src/server/stt` の全 4 スイート）。2 つ目は `0`。3 つ目が成功する。

**Interfaces:** `handleSttTranscribeRequest` は `clientIpFromRequest(request, readTrustedClientIpConfig(deps.env))` でキー `stt:ip:<ip>` を作る。`SttRouteDeps` は変わらない。Task 5 は `handleSttRequest.ts` の `readTrustedClientIpConfig(deps.env)` を変異の対象にする。

---

### Task 4: share の呼び出し元 3 か所を切り替え、旧 `clientIpFromRequest` を消す

**Files:** 変更 `client/src/server/share/handleShareApi.ts`・`shareScopeHttp.ts`・`handleShareCommentsApi.ts`、テスト `client/src/server/share/__tests__/handleShareApi.test.ts`・`handleShareCommentsApi.test.ts`（作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`）

前提: Task 1〜3 が終わっていること（Task 3 で STT が旧関数を import しなくなっているので、旧関数を消せる）。

- [ ] **Step 1: `handleShareApi.test.ts` のテストを書く**
  - import を 2 か所変える。`import { tokenHash } from "@/domain/share/tokenHash";` の直後に次の 1 行を足す。

```ts
import { readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
```

  - `@/server/share/shareRateLimit` の import に `type ShareRateLimiter` を足す。

変更前:

```ts
import {
  createShareRateLimiter,
  SHARE_OWNER_RATE_LIMIT,
  SHARE_VIEW_RATE_LIMIT,
} from "@/server/share/shareRateLimit";
```

変更後:

```ts
import {
  createShareRateLimiter,
  SHARE_OWNER_RATE_LIMIT,
  SHARE_VIEW_RATE_LIMIT,
  type ShareRateLimiter,
} from "@/server/share/shareRateLimit";
```

  - `const SECRET = "test-token-secret";` の直後に次を足す。

```ts
const TRUST_CF = readTrustedClientIpConfig({ TRUSTED_IP_HEADER: "cf-connecting-ip" });

/** take に渡ったキーを記録し、判定は元の制限器（1 分 limit 回）へ委ねる */
function recordingViewLimiter(limit: number): ShareRateLimiter & { keys: string[] } {
  const inner = createShareRateLimiter({ limit, windowMs: 60_000 });
  const keys: string[] = [];
  return {
    keys,
    take(key) {
      keys.push(key);
      return inner.take(key);
    },
    size: () => inner.size(),
  };
}

function ipKeys(limiter: { keys: string[] }): string[] {
  return limiter.keys.filter((key) => key.startsWith("view:ip:"));
}

function viewRequest(token: string, headers: Record<string, string>): Request {
  return new Request(`http://localhost/api/share/view/${token}`, {
    method: "GET",
    headers,
  });
}
```

  - `describe("Share API 契約", ...)` の中の既存の 2 件 `it("view API は異なるトークンでも同一 IP ならレート制限する", ...)` と `it("view API は IP が違えば別バケット（token 単位制限は維持）", ...)` を、丸ごと次の 4 件に置き換える（既定が none でも偶然通る 2 件を、設定を明示して IP を区別していることを確かめる形に直し、新しい 2 件を足す）。直後の "d1/r2 は deps 経由で注入され、…" は変えない。

```ts
  it("view API は異なるトークンでも同一 IP ならレート制限する", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter, trustedClientIp: TRUST_CF });
    const first = await handleViewShare(
      viewRequest("tok-a", { "cf-connecting-ip": "203.0.113.10" }),
      "tok-a",
      d,
    );
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      viewRequest("tok-b", { "cf-connecting-ip": "203.0.113.10" }),
      "tok-b",
      d,
    );
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ ok: false, reason: "rate-limited" });
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:203.0.113.10",
      "view:ip:203.0.113.10",
    ]);
  });

  it("view API は IP が違えば別バケット（token 単位制限は維持）", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter, trustedClientIp: TRUST_CF });
    const a = await handleViewShare(
      viewRequest("tok-a", { "cf-connecting-ip": "203.0.113.1" }),
      "tok-a",
      d,
    );
    expect(a.status).toBe(404);
    // トークンも変え、IP の枠だけで許可／429 が決まるようにする
    const b = await handleViewShare(
      viewRequest("tok-b", { "cf-connecting-ip": "203.0.113.2" }),
      "tok-b",
      d,
    );
    expect(b.status).toBe(404);
    // 新しい IP でも、同じトークン（tok-a）は token 側の枠で 429
    const c = await handleViewShare(
      viewRequest("tok-a", { "cf-connecting-ip": "203.0.113.3" }),
      "tok-a",
      d,
    );
    expect(c.status).toBe(429);
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:203.0.113.1",
      "view:ip:203.0.113.2",
      "view:ip:203.0.113.3",
    ]);
  });

  it("view API は既定（none）では cf-connecting-ip・x-forwarded-for を毎回変えても同じ IP の枠に当たり 429", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter });
    const first = await handleViewShare(
      viewRequest("tok-a", {
        "cf-connecting-ip": "203.0.113.21",
        "x-forwarded-for": "198.51.100.31",
      }),
      "tok-a",
      d,
    );
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      viewRequest("tok-b", {
        "cf-connecting-ip": "203.0.113.22",
        "x-forwarded-for": "198.51.100.32",
      }),
      "tok-b",
      d,
    );
    expect(second.status).toBe(429);
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:unknown",
      "view:ip:unknown",
    ]);
  });

  it("view API は設定 cf-connecting-ip なら x-forwarded-for だけを変えても同じ IP の枠に当たり 429", async () => {
    const viewRateLimiter = recordingViewLimiter(1);
    const d = deps({ viewRateLimiter, trustedClientIp: TRUST_CF });
    const first = await handleViewShare(
      viewRequest("tok-a", {
        "cf-connecting-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.41",
      }),
      "tok-a",
      d,
    );
    expect(first.status).toBe(404);
    const second = await handleViewShare(
      viewRequest("tok-b", {
        "cf-connecting-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.42",
      }),
      "tok-b",
      d,
    );
    expect(second.status).toBe(429);
    expect(ipKeys(viewRateLimiter)).toEqual([
      "view:ip:203.0.113.10",
      "view:ip:203.0.113.10",
    ]);
  });
```

- [ ] **Step 2: `handleShareCommentsApi.test.ts` のテストを書く**
  - `import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";` の直後に次の 1 行を足す。

```ts
import { readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
```

  - `const STORAGE_ERROR_BODY = { ok: false, reason: "storage-error" };` の直後に次の 1 行を足す。

```ts
const TRUST_CF = readTrustedClientIpConfig({ TRUSTED_IP_HEADER: "cf-connecting-ip" });
```

  - `describe("コメント API: 判定順", ...)` の既存の `it("書込みの枠はユーザー → IP の順で取る（一覧では取らない）", ...)` の deps に設定を渡す（`cf-connecting-ip: 203.0.113.7` を付けたリクエストで `comment-write:ip:203.0.113.7` を期待しているため。ほかの行は変えない）。

変更前:

```ts
    const d = f.deps(AS_ALICE, { commentWriteRateLimiter: writeLimiter });
    await handleListCommentThreads(
```

変更後:

```ts
    const d = f.deps(AS_ALICE, {
      commentWriteRateLimiter: writeLimiter,
      trustedClientIp: TRUST_CF,
    });
    await handleListCommentThreads(
```

  - 同じ `describe` で、その次の `it("書込み枠の超過は本文が壊れていても 429（ユーザーキー・IP キーそれぞれ）", ...)` の直前に次の 2 件を足す。

```ts
  it("書込みの IP キーは、設定 cf-connecting-ip なら x-forwarded-for を付けても cf-connecting-ip の値のまま", async () => {
    const f = await setup();
    const writeLimiter = recordingLimiter();
    const d = f.deps(AS_ALICE, {
      commentWriteRateLimiter: writeLimiter,
      trustedClientIp: TRUST_CF,
    });
    const response = await handleCreateCommentThread(
      new Request(URL_BASE, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.7",
          "x-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({ nodeId: 1, body: "x" }),
      }),
      tokenScope(f.mapA.commentToken),
      d,
    );
    expect(response.status).toBe(200);
    expect(writeLimiter.keys).toEqual([
      `comment-write:user:${ALICE_ID}`,
      "comment-write:ip:203.0.113.7",
    ]);
  });

  it("書込みの IP キーは、既定（none）では cf-connecting-ip・x-forwarded-for を付けても comment-write:ip:unknown", async () => {
    const f = await setup();
    const writeLimiter = recordingLimiter();
    const d = f.deps(AS_ALICE, { commentWriteRateLimiter: writeLimiter });
    const response = await handleCreateCommentThread(
      new Request(URL_BASE, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.7",
          "x-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({ nodeId: 1, body: "x" }),
      }),
      tokenScope(f.mapA.commentToken),
      d,
    );
    expect(response.status).toBe(200);
    expect(writeLimiter.keys).toEqual([
      `comment-write:user:${ALICE_ID}`,
      "comment-write:ip:unknown",
    ]);
  });

```

  - `describe("コメント API: 経路のレート制限", ...)` の `it("所有者経路は owner リミッタの超過で 429（キーは owner:<userId>）", ...)` の直前（`it("トークン経路は view:ip → view:<tokenHash> の順で取り、空トークンは view:empty", ...)` の後）に次の 2 件を足す（`tokenScope("")` は既存のテストと同じく、トークンを用意せずに読み取り枠のキーだけを見るため。応答は 404）。

```ts
  it("トークン経路の読み取り枠は、設定 cf-connecting-ip なら x-forwarded-for を付けても view:ip:<cf-connecting-ip の値>", async () => {
    const f = await setup();
    const limiter = recordingLimiter();
    const d = f.deps(ANON, { viewRateLimiter: limiter, trustedClientIp: TRUST_CF });
    const response = await handleListCommentThreads(
      new Request(URL_BASE, {
        method: "GET",
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          "x-forwarded-for": "198.51.100.99",
        },
      }),
      tokenScope(""),
      d,
    );
    expect(response.status).toBe(404);
    expect(limiter.keys).toEqual(["view:ip:203.0.113.9", "view:empty"]);
  });

  it("トークン経路の読み取り枠は、既定（none）では cf-connecting-ip・x-forwarded-for を付けても view:ip:unknown", async () => {
    const f = await setup();
    const limiter = recordingLimiter();
    const d = f.deps(ANON, { viewRateLimiter: limiter });
    const response = await handleListCommentThreads(
      new Request(URL_BASE, {
        method: "GET",
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          "x-forwarded-for": "198.51.100.99",
        },
      }),
      tokenScope(""),
      d,
    );
    expect(response.status).toBe(404);
    expect(limiter.keys).toEqual(["view:ip:unknown", "view:empty"]);
  });

```

- [ ] **Step 3: RED を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share/__tests__/handleShareApi.test.ts
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share/__tests__/handleShareCommentsApi.test.ts
```

期待:

- 1 つ目は `Tests: 1 failed, 46 passed, 47 total`。落ちるのは "view API は既定（none）では cf-connecting-ip・x-forwarded-for を毎回変えても同じ IP の枠に当たり 429" だけ（旧 `clientIpFromRequest` がヘッダーの値を返すので、キーが `view:ip:203.0.113.21`／`.22` になり、2 回目も 404）。書き直した 2 件と設定 cf-connecting-ip の 1 件は、旧関数も `cf-connecting-ip` を読むので通る（RED の確認には使わない）。
- 2 つ目は `Tests: 2 failed, 121 passed, 123 total`。落ちるのは 2 件の「既定（none）では … unknown」（キーが `comment-write:ip:203.0.113.7`／`view:ip:203.0.113.9` になる）。

- [ ] **Step 4: 実装する**
  - `client/src/server/share/handleShareApi.ts`: Task 2 で足した型の import を、値も含む import にする。

変更前:

```ts
import type { TrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
```

変更後:

```ts
import {
  clientIpFromRequest,
  type TrustedClientIpConfig,
} from "@/server/clientIp/trustedClientIp";
```

  - 同じファイルの旧関数（`handleDeleteShareMap` と `handleViewShare` の間）を、doc コメントと後ろの空行ごと消す（互換の再 export は置かない）。消す部分:

```ts
/** クライアント識別（CF / 転送ヘッダ）。無いときは unknown で共有窓 */
export function clientIpFromRequest(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

```

  - 同じファイルの `handleViewShare` の `shareViewRateKeys(` の第 1 引数を変える。

変更前:

```ts
    clientIpFromRequest(request),
    token,
```

変更後:

```ts
    clientIpFromRequest(request, deps.trustedClientIp),
    token,
```

  - `client/src/server/share/shareScopeHttp.ts`: import を変える。

変更前:

```ts
import {
  clientIpFromRequest,
  type ShareApiDeps,
} from "@/server/share/handleShareApi";
```

変更後:

```ts
import { clientIpFromRequest } from "@/server/clientIp/trustedClientIp";
import type { ShareApiDeps } from "@/server/share/handleShareApi";
```

  - 同じファイルの `takeScopeRateLimit` で、`clientIpFromRequest(request),` を `clientIpFromRequest(request, deps.trustedClientIp),` にする。
  - `client/src/server/share/handleShareCommentsApi.ts`: import を `shareScopeHttp.ts` と同じ形に変える（変更前・変更後のブロックは上と同じ）。
  - 同じファイルの `takeWriteRateLimit` の最後の行を変える。

変更前:

```ts
  return limiter.take(`comment-write:ip:${clientIpFromRequest(request)}`);
```

変更後:

```ts
  return limiter.take(
    `comment-write:ip:${clientIpFromRequest(request, deps.trustedClientIp)}`,
  );
```

- [ ] **Step 5: GREEN を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share/__tests__/handleShareApi.test.ts src/server/share/__tests__/handleShareCommentsApi.test.ts
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server src/app/api
cd /Users/mash/Desktop/draw-my-map/client && grep -rn "export function clientIpFromRequest" src
cd /Users/mash/Desktop/draw-my-map/client && grep -rn "clientIpFromRequest" src --exclude-dir=__tests__ | wc -l
cd /Users/mash/Desktop/draw-my-map/client && grep -rn "clientIpFromRequest(request)" src | wc -l
cd /Users/mash/Desktop/draw-my-map/client && npm run verify
```

期待:

- 1 つ目は `Tests: 170 passed, 170 total`（47＋123）。
- 2 つ目は `Test Suites: 50 passed, 50 total`・`Tests: 1040 passed, 1040 total`。
- 3 つ目は `src/server/clientIp/trustedClientIp.ts` の 1 行だけ（`handleShareApi.ts` に定義が残っていない）。
- 4 つ目は `9`（定義 1、`handleShareApi.ts` の import と呼び出し 2、`shareScopeHttp.ts` 2、`handleShareCommentsApi.ts` 2、`handleSttRequest.ts` 2）。
- 5 つ目は `0`（1 引数の呼び出しが残っていない）。
- `npm run verify` が成功する。

**Interfaces:** share の呼び出し元 3 か所はすべて `clientIpFromRequest(request, deps.trustedClientIp)`。Task 5 は `handleShareApi.ts`・`shareScopeHttp.ts`・`handleShareCommentsApi.ts` の `clientIpFromRequest(request, deps.trustedClientIp)`（各ファイル 1 か所）を変異の対象にする。

---

### Task 5: 変異の確認（一時的に壊して、対応するテストが落ちることを確かめ、必ず元に戻す）

**Files:** 変更なし（一時的に変えて、同じ Step の中で元に戻す）。作業ディレクトリ: `/Users/mash/Desktop/draw-my-map/client`

前提: Task 1〜4 が終わり、`npm run verify` が通っていること。各変異は 1 つずつ入れ、次の変異の前に必ず元に戻す。退避は `mktemp -d` のリポジトリ外のディレクトリに置く（リポジトリ内に退避ファイルを作らない）。下の件数は、計画どおりにテストを書いた場合の値。

- [ ] **Step 1: 変異の前の状態を記録する** — 次を実行し、出力のハッシュを報告に載せる（Step 9 で同じ値になることを確かめる。`trustedClientIp.ts` は未追跡なので `git diff` に出ないため、中身も合わせてハッシュにする）。

```sh
cd /Users/mash/Desktop/draw-my-map && { git diff; cat client/src/server/clientIp/trustedClientIp.ts client/src/server/clientIp/__tests__/trustedClientIp.test.ts; } | shasum
cd /Users/mash/Desktop/draw-my-map && git status --short
```

- [ ] **Step 2: 変異 (1) 配線を none に固定する**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/share/createShareApiDeps.ts; cp "$F" "$BK/orig"
perl -pi -e 's/trustedClientIp: readTrustedClientIpConfig\(env\),/trustedClientIp: { kind: "none" },/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/share/__tests__/createShareApiDeps.test.ts src/app/api/share/__tests__/routes.test.ts 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `NOT MUTATED` が出ない。`Tests: 32 failed, 67 passed, 99 total`。落ちるのは `createShareApiDeps.test.ts` の "TRUSTED_IP_HEADER: cf-connecting-ip なら trustedClientIp は single の cf-connecting-ip" と "TRUSTED_IP_HEADER: x-forwarded-for と TRUSTED_PROXY_HOPS: 2 なら forwarded-for の hops 2"、`routes.test.ts` の "passes trustedClientIp read from TRUSTED_IP_HEADER to the handler"（30 経路）。最後に `restored`。

- [ ] **Step 3: 変異 (2-1) `handleViewShare` の config を none に差し替える**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/share/handleShareApi.ts; cp "$F" "$BK/orig"
perl -pi -e 's/clientIpFromRequest\(request, deps\.trustedClientIp\)/clientIpFromRequest(request, { kind: "none" })/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/share/__tests__/handleShareApi.test.ts 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `Tests: 3 failed, 44 passed, 47 total`。落ちるのは "view API は異なるトークンでも同一 IP ならレート制限する"、"view API は IP が違えば別バケット（token 単位制限は維持）"、"view API は設定 cf-connecting-ip なら x-forwarded-for だけを変えても同じ IP の枠に当たり 429"。最後に `restored`。

- [ ] **Step 4: 変異 (2-2) `takeScopeRateLimit`（トークン経路の読み取り枠）の config を none に差し替える**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/share/shareScopeHttp.ts; cp "$F" "$BK/orig"
perl -pi -e 's/clientIpFromRequest\(request, deps\.trustedClientIp\)/clientIpFromRequest(request, { kind: "none" })/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/share/__tests__/handleShareCommentsApi.test.ts 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `Tests: 1 failed, 122 passed, 123 total`。落ちるのは "トークン経路の読み取り枠は、設定 cf-connecting-ip なら x-forwarded-for を付けても view:ip:<cf-connecting-ip の値>"。最後に `restored`。

- [ ] **Step 5: 変異 (2-3) `takeWriteRateLimit`（コメント書き込み）の config を none に差し替える**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/share/handleShareCommentsApi.ts; cp "$F" "$BK/orig"
perl -pi -e 's/clientIpFromRequest\(request, deps\.trustedClientIp\)/clientIpFromRequest(request, { kind: "none" })/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/share/__tests__/handleShareCommentsApi.test.ts 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `Tests: 2 failed, 121 passed, 123 total`。落ちるのは "書込みの枠はユーザー → IP の順で取る（一覧では取らない）"（`comment-write:ip:203.0.113.7`）と "書込みの IP キーは、設定 cf-connecting-ip なら x-forwarded-for を付けても cf-connecting-ip の値のまま"。最後に `restored`。

- [ ] **Step 6: 変異 (2-4) STT の config を none に差し替える**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/stt/handleSttRequest.ts; cp "$F" "$BK/orig"
perl -pi -e 's/readTrustedClientIpConfig\(deps\.env\)/{ kind: "none" }/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/stt/__tests__/handleSttRequest.test.ts 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `Tests: 1 failed, 19 passed, 20 total`。落ちるのは "TRUSTED_IP_HEADER: x-forwarded-for なら先頭を偽装しても末尾の値がキーになる"。最後に `restored`。

- [ ] **Step 7: 変異 (3) XFF を末尾でなく先頭から数える（`items[hops - 1]`）**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/clientIp/trustedClientIp.ts; cp "$F" "$BK/orig"
perl -pi -e 's/items\[items\.length - config\.hops\]/items[config.hops - 1]/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/clientIp 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `Tests: 5 failed, 39 passed, 44 total`。落ちるのは "xff hops 1: 末尾を返す"、"xff hops 1: 先頭を偽装しても末尾を返す"、"xff hops 2: 4 項目の末尾から 2 番目を返す"（設計書の (3) が求める 3 行）と、"xff hops 1: 複数行は連結して末尾から数える"、"xff hops 1: 選んだ項目が空なら unknown"。最後に `restored`。

- [ ] **Step 8: 変異 (4) hops の上限を外す**

```sh
cd /Users/mash/Desktop/draw-my-map/client
BK=$(mktemp -d); F=src/server/clientIp/trustedClientIp.ts; cp "$F" "$BK/orig"
perl -pi -e 's/hops >= 1 && hops <= TRUSTED_PROXY_HOPS_MAX/hops >= 1/' "$F"
cmp -s "$BK/orig" "$F" && echo "NOT MUTATED"
npx jest src/server/clientIp 2>&1 | grep -E "●|Tests:"
cp "$BK/orig" "$F" && cmp "$BK/orig" "$F" && echo restored
```

期待: `Tests: 1 failed, 43 passed, 44 total`。落ちるのは "TRUSTED_PROXY_HOPS が 11（上限超え）は none"。最後に `restored`。

- [ ] **Step 9: 元に戻ったことを確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map && { git diff; cat client/src/server/clientIp/trustedClientIp.ts client/src/server/clientIp/__tests__/trustedClientIp.test.ts; } | shasum
cd /Users/mash/Desktop/draw-my-map && git status --short
cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server src/app/api 2>&1 | grep -E "^Tests:"
```

期待: ハッシュが Step 1 と同じ。`git status --short` が Step 1 と同じ（退避ファイルがリポジトリに出ていない）。Jest は `Tests: 1040 passed, 1040 total`。違えば、どの変異が戻っていないかを報告して止まる（`git checkout` などで戻さない。コミットが無いので実装ごと消える）。

期待と違う件数・名前のテストが落ちた（または落ちなかった）ときは、テストか実装を勝手に直さず、変異・出力・期待の差を報告して止まる。

**Interfaces:** なし（変更を残さない）。報告に Step 1 と Step 9 のハッシュ、各変異の `Tests:` の行と落ちたテストの名前を載せる。

---

### Task 6: 文書を更新する

**Files:** 変更 `client/.env.example`、`docs/setup/share-setup.md`、`docs/specifications/api.md`、`docs/specifications/features.md`、`docs/architecture/overview.md`、`SECURITY.md`（作業ディレクトリ: リポジトリのルート `/Users/mash/Desktop/draw-my-map`）

前提: Task 1〜4 が終わっていること。経路ごとの表は api.md 7.3 節にだけ書き、ほかの文書へ写さない。

- [ ] **Step 1: 現状を確かめる**

```sh
cd /Users/mash/Desktop/draw-my-map && grep -rl "TRUSTED_IP_HEADER" docs client/.env.example SECURITY.md | grep -v '^docs/superpowers/' | wc -l
cd /Users/mash/Desktop/draw-my-map && grep -n "^### 7\." docs/specifications/api.md
cd /Users/mash/Desktop/draw-my-map && grep -c 'ShareApiDeps` と `clientIpFromRequest` だけです' docs/architecture/overview.md
```

期待: 1 つ目は `0`。2 つ目は `418:### 7.1 必須セキュリティ対策` と `430:### 7.2 Cloudflare Workers AI のクォータとコスト管理` の 2 行。3 つ目は `1`。

- [ ] **Step 2: `client/.env.example`** — ファイルの末尾（最後の行 `STT_ALLOWED_HOSTS=` の後）に、空行を 1 つ置いて次を足す（ファイルは改行で終える）。

```text
# レート制限のクライアント IP（かんばん #104）。共有の閲覧・コメントとサーバー STT のレート制限のキーに使う。
# ローカルでは空のままでよい（どの転送ヘッダーも信頼せず、全員が 1 つの枠を共有する）。公開するときは必ず設定する。
# 受け付ける値は cf-connecting-ip・x-real-ip・x-forwarded-for のどれか。それ以外の値は、どのヘッダーも信頼しない。
TRUSTED_IP_HEADER=
# TRUSTED_IP_HEADER=x-forwarded-for のときだけ使う。末尾から何番目を読むか（1〜10。既定 1）。
# 経路ごとの値は docs/specifications/api.md の 7.3 節。
TRUSTED_PROXY_HOPS=
```

- [ ] **Step 3: `docs/setup/share-setup.md` の 5 節** — 共同編集の表（手順 5）の後の手順 6 を、次の 2 つの手順に置き換える（新しい手順 6 を足し、「開発サーバーを起動し直します」を 7 にする）。

変更前:

```markdown
6. 開発サーバーを起動し直します（`npm run dev`）。環境変数は起動時に読みます。
```

変更後:

```markdown
6. 公開するときは、`TRUSTED_IP_HEADER`（`x-forwarded-for` にするときは必要に応じて `TRUSTED_PROXY_HOPS` も）を入れます（名前の見本は `client/.env.example`）。ローカルでは空のままでかまいません（全員が 1 つのレート制限の枠を共有します）。値は経路によって違うので、`docs/specifications/api.md` の 7.3 節の表を見て決めます。

7. 開発サーバーを起動し直します（`npm run dev`）。環境変数は起動時に読みます。
```

- [ ] **Step 4: `docs/specifications/api.md`**
  - 7.1 節の 3（レートリミットの導入）: `   - API の連打による無料枠・課金枠の枯渇を防ぐため、IP アドレスまたはユーザー ID 単位でのレート制限を設けます。` の行の直後（`   - 推奨実装: ...` の前）に次の 1 行を足す。

```markdown
   - IP をキーにするときは、7.3 節の `TRUSTED_IP_HEADER` を設定します。
```

  - 7.3 節を新設する: 7.2 節の「運用の注意点」の最後の行 `- クォータを使い切ると HTTP 429 が返却され、ユーザーにはリセット時刻（0:00 UTC）までイラスト生成が制限される旨が表示されます。` の後の空行と `---`（8 章の前の区切り）の間に、次を挿入する（前後に空行を 1 つずつ置く）。

```markdown
### 7.3 レート制限に使うクライアント IP（`TRUSTED_IP_HEADER`・`TRUSTED_PROXY_HOPS`）

経路ごとの設定の正本はこの節です（ほかの文書はこの節を参照します）。

- IP をキーにするレート制限は、共有の閲覧 API（`view:ip:<ip>`）、コメント系のトークン経路の読み取り枠（閲覧 API と同じ枠）、コメントの書き込み（`comment-write:ip:<ip>`）、サーバー STT（`stt:ip:<ip>`）です。キーと回数は 22.6 節・23.2 節を参照します。`<ip>` は `client/src/server/clientIp/trustedClientIp.ts` の `clientIpFromRequest` が、次の設定に従って取り出します。
- **`TRUSTED_IP_HEADER` が未設定なら、どの転送ヘッダーも信頼せず、全員が `unknown` の 1 つの枠を共有します。** ローカルの単一利用者では問題になりませんが、公開すると 1 人の連打で全員が 429 になります。**公開するときは必ず設定します。**
- ヘッダーを信頼してよいのは、アプリ（`next start` のポート）へ直接つなげず、そのヘッダーを付ける（上書きする）プロキシだけを通る経路にしたときだけです。直接つなげる経路があると、クライアントがヘッダーを付けて IP を偽装できます。
- 設定値の規則:
  - `TRUSTED_IP_HEADER`: `cf-connecting-ip`・`x-real-ip`・`x-forwarded-for` のどれか（前後の空白を除き、大文字小文字は問いません）。空・空白だけは未設定と同じです。それ以外の値は、どのヘッダーも信頼しない扱い（全員が `unknown`）になります。
  - `cf-connecting-ip`・`x-real-ip`: ヘッダーの値の全体を 1 つの IP として読みます（カンマを含むなど、IP の形でなければ `unknown`）。
  - `x-forwarded-for`: カンマで区切った項目の**末尾から** `TRUSTED_PROXY_HOPS` 番目を読みます（1 が末尾）。先頭はクライアントが自由に書けるので読みません。項目が足りない・選んだ項目が空のときは `unknown` です（先頭側へは戻りません）。
  - `TRUSTED_PROXY_HOPS`: `TRUSTED_IP_HEADER=x-forwarded-for` のときだけ読みます。既定は 1。前後の空白を除いて 1 以上 10 以下の 10 進の整数だけを受け付け、それ以外（`0`・負・小数・数字以外・11 以上）は、既定の 1 へ戻さず、どのヘッダーも信頼しない扱いになります。
  - 取り出した値は IP の形（IPv4・IPv6）かを確かめ、IPv6 は小文字にそろえます。ヘッダーの値は、ポートや角かっこを付けない IP そのものである必要があります（`203.0.113.1:443`・`[2001:db8::1]` のようにプロキシがポートや角かっこを付けて書く構成では、全員が `unknown` になります）。
- 経路ごとの設定（本番の配信経路は未定です。経路を決めたら、その行の前提を実地で確かめてから設定します）:

| 経路 | `TRUSTED_IP_HEADER` | `TRUSTED_PROXY_HOPS` | 前提・注意 |
|---|---|---|---|
| ローカル（`npm run dev`・`next start` を手元だけで使う） | 未設定 | — | 全員 `unknown`。利用者が 1 人なので問題ない |
| `next start` をそのまま公開（プロキシ無し） | 未設定 | — | 信頼できるヘッダーが無い（Next は XFF が無いときだけ接続元で埋め、クライアントの XFF は残す）。全員 `unknown` の 1 つの枠になる。この形での公開は勧めない |
| 1 段のリバースプロキシ（nginx など）→ Node | `x-real-ip`（`proxy_set_header X-Real-IP $remote_addr;`）または `x-forwarded-for` | XFF なら `1`（`$proxy_add_x_forwarded_for`） | Node のポートをプロキシ以外から到達できないようにする（`127.0.0.1` で待ち受けるなど） |
| Cloudflare のプロキシ → Node | `cf-connecting-ip` または `x-forwarded-for` | XFF なら `1` | オリジンへの接続を Cloudflare の IP に限る。限らないと直接つないで偽装できる（Cloudflare 公式）。クライアントが付けた `CF-Connecting-IP` を Cloudflare が上書きするかは公式に明記が無い（未確認） |
| Cloudflare Tunnel（`cloudflared`）→ Node | `cf-connecting-ip`（勧める） | — | Node のポートを `cloudflared` 以外から到達できないようにする（`127.0.0.1` で待ち受けるなど）。Tunnel 経由での `X-Forwarded-For` の扱い（`cloudflared` が足すか、段数がいくつになるか）は未確認なので、`x-forwarded-for` は使わず `cf-connecting-ip` を勧める。採用時に実地で確かめる |
| Cloudflare → nginx → Node | `x-forwarded-for` | `2`（Cloudflare が足した値の後に nginx が足す） | nginx が Cloudflare からの接続だけを受け、Node へは nginx だけがつなげること。段数は実環境のヘッダーを見て確かめる |
| Cloudflare Workers 上の OpenNext | `cf-connecting-ip` | — | Workers へのリクエストに Cloudflare が付ける値を使う想定。クライアントが付けた値の扱いは未確認なので、採用時に実地で確かめる。`node:net` の `isIP` が Workers で使えるかも未確認（採用時に確かめる） |
| Vercel | 未確認 | 未確認 | ヘッダーの仕様を確かめていない。採用するときに調べて表を更新する |
```

  - 22.6 節: 表の最後の行（`| 書込み（両経路に追加） | ... |`）の後の空行の次、`- 平文トークンをレートキー・ログ・エラー文言に載せない（`tokenHash` を使う）。` の前に、次の 1 行を足す。

```markdown
- `<ip>` は `clientIpFromRequest`（`client/src/server/clientIp/trustedClientIp.ts`）が `TRUSTED_IP_HEADER` に従って取り出す値です。未設定なら `unknown`（全員で 1 つの枠。7.3 節）。
```

  - 22.8 節（関連ソース）: 見出しの次の空行の後、最初の行 `- `client/src/server/share/`（...` の前に次の 1 行を足す。

```markdown
- `client/src/server/clientIp/trustedClientIp.ts`（レート制限のクライアント IP の取り出し。#104）
```

  - 23.2 節の 2 を直す。

変更前:

```markdown
2. **レート制限**: 同一 IP 相当キーで **20 回／分**（`STT_RATE_LIMIT`）。超過 → 429 `rate-limited`。
```

変更後:

```markdown
2. **レート制限**: 同一 IP 相当キー（`stt:ip:<ip>`。`<ip>` の取り出しは 7.3 節。未設定なら全員が 1 つの枠）で **20 回／分**（`STT_RATE_LIMIT`）。超過 → 429 `rate-limited`。
```

  - 23.4 節（公開時の注意）: `- 送信元の確認はブラウザからの別サイト呼び出しと DNS rebinding を拒むためのもので、`curl` などの直接呼び出しは止めません。` の行の直後（`- 音声・文字起こし結果は ...` の前）に次の 1 行を足す。

```markdown
- 公開するときは `TRUSTED_IP_HEADER` を設定します。未設定なら、レート制限の IP は全員が `unknown` の 1 つの枠になります（7.3 節）。
```

  - 23.5 節（関連ソース）: `- `client/src/server/stt/*`（...）` の行の直後に、22.8 節と同じ次の 1 行を足す。

```markdown
- `client/src/server/clientIp/trustedClientIp.ts`（レート制限のクライアント IP の取り出し。#104）
```

- [ ] **Step 5: `docs/specifications/features.md`**（行番号は 2026-12-07 時点の目安。本文で探す）
  - 3589 行付近（38.1 節の表の「API・設定」の行）の末尾を直す。

変更前（行の末尾）:

```markdown
`OPENAI_API_KEY`・任意 `STT_OPENAI_MODEL`・`STT_ALLOWED_HOSTS`（`.env.local`） |
```

変更後（行の末尾）:

```markdown
`OPENAI_API_KEY`・任意 `STT_OPENAI_MODEL`・`STT_ALLOWED_HOSTS`（`.env.local`）。公開するときは `TRUSTED_IP_HEADER` も設定する（レート制限のクライアント IP。api.md の 7.3 節） |
```

  - 3733 行付近（コメントの上限の表の「書込みの回数」の行）の 2 列目を直す（3 列目は変えない）。

変更前（行の先頭から 2 列目まで）:

```markdown
| 書込みの回数 | 利用者ごと・IP ごとに 1 分 20 回（読み取りは閲覧・所有者 API の既存の枠を共有） |
```

変更後（行の先頭から 2 列目まで）:

```markdown
| 書込みの回数 | 利用者ごと・IP ごとに 1 分 20 回（読み取りは閲覧・所有者 API の既存の枠を共有。IP は `TRUSTED_IP_HEADER` で取り出し、未設定なら全員で 1 つの枠。api.md の 7.3 節） |
```

- [ ] **Step 6: `docs/architecture/overview.md`**（「ノードコメント・解決管理・変更通知（Phase 38）」の節）
  - 1222 行（`- **サーバー**（`server/share/`）: ...`）の末尾の括弧を直す。

変更前（行の末尾）:

```markdown
JSON 本文の読取は `shareBody` の `readJsonBody` を使います（`handleShareApi` から受け取るのは `ShareApiDeps` と `clientIpFromRequest` だけです）。
```

変更後（行の末尾）:

```markdown
JSON 本文の読取は `shareBody` の `readJsonBody` を使います（`handleShareApi` から受け取るのは `ShareApiDeps`（`trustedClientIp` を含む）だけで、IP の取り出しは `server/clientIp/trustedClientIp` の `clientIpFromRequest` を使います）。
```

  - その行の直後（`- **API**: トークン経路 ...` の前）に次の 1 項目を足す（設計書の該当行もこの配置に合わせてある。止まらずに進めてよい）。理由: 1195 行は AI 支援の節の中で、`server/` の機能ディレクトリを並べた一覧は overview.md に無い（2.1 節の「6. Server Layer」は `server/illustration/` だけ、129 行のツリーは `server/` の 1 行だけ）。`clientIp` を使う share の説明の直後に置き、STT からも使うことを本文に書く。

```markdown
- **クライアント IP**（`server/clientIp/`）: `trustedClientIp` の `readTrustedClientIpConfig`（env の `TRUSTED_IP_HEADER`・`TRUSTED_PROXY_HOPS` を読む。未設定・不正な値は、どのヘッダーも信頼しない `{ kind: "none" }`）と `clientIpFromRequest`（設定で許したヘッダーだけを読み、取れなければ `unknown`）。共有（閲覧 API・コメント）と STT のレート制限のキーに使い、共有は `ShareApiDeps.trustedClientIp`、STT は `deps.env` から設定を受け取ります（#104。経路ごとの設定は api.md の 7.3 節）。
```

- [ ] **Step 7: `SECURITY.md`（英語）** — `## Local credentials and deployment` の節で、`- If this repository became public, or credentials may have appeared outside git ...` の行の直前（AI assist API の項目の後）に次の 1 項目を足す。

```markdown
- The rate limits of the share view and comment APIs and of the server STT API (`/api/stt/*`) are keyed by client IP. If `TRUSTED_IP_HEADER` is not set, no forwarding header (such as `CF-Connecting-IP` or `X-Forwarded-For`) is trusted, and all clients share a single rate-limit bucket. Before deploying to a public URL, **set `TRUSTED_IP_HEADER`**, and make sure the app can be reached only through the proxy that sets that header (no direct connections to the app). See section 7.3 of `docs/specifications/api.md` for the values for each deployment path.
```

- [ ] **Step 8: ほかに列挙している箇所が無いかを確かめる（L-591）**

`server/` の機能ディレクトリを網羅的に列挙している箇所が無いことも確かめる。

```sh
cd /Users/mash/Desktop/draw-my-map && grep -rnE "server/(aiAssist|share|stt|collab|illustration)/" docs | grep -v '^docs/superpowers/'
```

期待: 1195 行（AI 支援の節）と、1212・1222・1233 行付近の機能別の説明だけで、`server/` の機能ディレクトリを並べた網羅的な一覧は無い。網羅的な一覧が見つかったら、そこへ `server/clientIp/` を足してから報告する。


```sh
cd /Users/mash/Desktop/draw-my-map && grep -rniE "clientIpFromRequest|cf-connecting-ip|x-forwarded-for" docs README.md client/README.md SECURITY.md client/.env.example | grep -v '^docs/superpowers/' | cut -d: -f1 | sort | uniq -c
```

期待: 次の 5 行だけ（順不同。件数は大文字小文字を区別しないで数えた行数）。ほかのファイルが出たら、そこが IP の取り出しやヘッダーを説明しているかを読み、説明していれば同じ周で 7.3 節への参照に直してから報告する。

```text
   2 client/.env.example
   2 docs/architecture/overview.md
   1 docs/setup/share-setup.md
  11 docs/specifications/api.md
   1 SECURITY.md
```

- [ ] **Step 9: 確かめる** — 次を実行する（期待値は、上の文書を入れたファイルで数えて確かめたもの）。

```sh
cd /Users/mash/Desktop/draw-my-map && grep -rl "TRUSTED_IP_HEADER" docs client/.env.example SECURITY.md | grep -v '^docs/superpowers/' | sort
cd /Users/mash/Desktop/draw-my-map && for f in docs/specifications/api.md docs/specifications/features.md docs/setup/share-setup.md docs/architecture/overview.md client/.env.example SECURITY.md; do echo "$f $(grep -c TRUSTED_IP_HEADER "$f")"; done
cd /Users/mash/Desktop/draw-my-map && grep -n "^### 7\." docs/specifications/api.md
cd /Users/mash/Desktop/draw-my-map && grep -c "trustedClientIp.ts" docs/specifications/api.md
cd /Users/mash/Desktop/draw-my-map && grep -c 'ShareApiDeps` と `clientIpFromRequest` だけです' docs/architecture/overview.md
cd /Users/mash/Desktop/draw-my-map && awk '/^### 7\.3/,/^## 8\./' docs/specifications/api.md | grep -c "^|"
cd /Users/mash/Desktop/draw-my-map && git diff --numstat -- client/.env.example docs SECURITY.md
```

上限値の写しの台帳（L-355）も確かめる。次の grep で出る行が、api.md 7.3 節（正本）・`client/.env.example`・`ROADMAP.md` の #104 の行だけで、どれも「1〜10、既定 1」と同じ値であること（コードの `TRUSTED_PROXY_HOPS_MAX` は定数そのもの）。食い違いや別のファイルが出たら直してから報告する。

```sh
cd /Users/mash/Desktop/draw-my-map && grep -rn "1〜10\|1 以上 10 以下" docs client/.env.example ROADMAP.md | grep -v '^docs/superpowers/'
```

期待:

- 1 つ目は次の 6 ファイル。

```text
SECURITY.md
client/.env.example
docs/architecture/overview.md
docs/setup/share-setup.md
docs/specifications/api.md
docs/specifications/features.md
```

- 2 つ目（行数）は `api.md 8`、`features.md 2`、`share-setup.md 1`、`overview.md 1`、`.env.example 2`、`SECURITY.md 1`。
- 3 つ目は `418:### 7.1 必須セキュリティ対策`、`431:### 7.2 Cloudflare Workers AI のクォータとコスト管理`、`446:### 7.3 レート制限に使うクライアント IP（`TRUSTED_IP_HEADER`・`TRUSTED_PROXY_HOPS`）` の 3 行。
- 4 つ目は `4`（7.3 節・22.6 節・22.8 節・23.5 節）。
- 5 つ目は `0`。
- 6 つ目は `10`（7.3 節の表: 見出し・区切り・8 経路）。
- 7 つ目は次の 6 行（順不同）。

```text
1	0	SECURITY.md
8	0	client/.env.example
2	1	docs/architecture/overview.md
3	1	docs/setup/share-setup.md
32	1	docs/specifications/api.md
2	2	docs/specifications/features.md
```

**Interfaces:** 経路ごとの設定表の正本は `docs/specifications/api.md` の 7.3 節（Task 7 の ROADMAP の行から参照する）。

---

### Task 7: ROADMAP と最終確認

**Files:** 変更 `ROADMAP.md`（作業ディレクトリ: リポジトリのルート `/Users/mash/Desktop/draw-my-map`。`npm run verify` は `client`）

前提: Task 1〜6 が終わっていること。Task 5 の報告（変異の確認の結果）を使う。

- [ ] **Step 1: ROADMAP を更新する**
  - 3 行目の「最終更新」を `date +%Y-%m-%d` の日付にする（2026-12-06 → 実行日）。
  - 「現在地」の #103 の行（`- #103（next-auth の版の方針）が完了（ロードマップ外・かんばん #103）。` で始まる行）の直後、`- Phase 26（視覚表現と資料添付）は**進行中**。` の行の前に、次の 1 行を足す。実行した検証の結果に合わせて書き、実施していない確認は「未実施」と書く（Task 5 の変異の確認が期待どおりでなかった場合は、その旨に書き換える）。

```markdown
- #104（レート制限のクライアント IP）が完了（ロードマップ外・かんばん #104）。共有の閲覧 API・コメント（トークン経路の読み取り枠と書き込み）・サーバー STT のレート制限のキーにするクライアント IP を、クライアントが自由に付けられる `cf-connecting-ip`・`x-forwarded-for` の先頭から取るのをやめ、env の `TRUSTED_IP_HEADER`（`cf-connecting-ip`・`x-real-ip`・`x-forwarded-for`）で許したヘッダーだけを読むようにした（新しいモジュール `client/src/server/clientIp/trustedClientIp.ts`。`x-forwarded-for` は `TRUSTED_PROXY_HOPS`（既定 1、1〜10）で末尾から数え、取り出した値は IP の形かを確かめる）。未設定・不正な値ではどのヘッダーも信頼せず、全員が `unknown` の 1 つの枠になる。公開するときは必ず設定する。経路ごとの設定表は `docs/specifications/api.md` の 7.3 節（本番の配信経路は未定で、表の未確認の行は残している）。キーの形と回数、制限器（プロセス共有）は変えていない。client の `npm run verify` と、配線・呼び出し元・XFF の数え方・段数の上限の変異の確認で確認済み。実際のプロキシ経由での確認は未実施（本番の経路が未定のため）。PR の CI での確認は未実施。
```

  - **PR 作成後の差し替え（このタスクでは行わない）:** PR の CI の成功を確かめたら、メインセッションが「PR の CI での確認は未実施。」を「PR #<PR 番号> のチェックで `client`・`collab-worker` の 2 つのジョブが成功することを確認済み。」に直す（#102・#103 と同じ扱い。別のコミットにしてよい）。
  - **差し替えの完了の条件:** リポジトリのルートで `grep -c "PR の CI での確認は未実施" ROADMAP.md` が `0` になること（実装の直後は #104 の行の 1 行に残るので `1`）。メインセッションは実装の完了時に、この宿題を `.claude/dev-flow/state.json` の `prTodo` に残し、`pr-merge` の前にこの grep を実行して、`0` でなければマージせずに差し替えを済ませる。終えたら `prTodo` から消す。

- [ ] **Step 2: 最終確認** — 次を実行する。

```sh
cd /Users/mash/Desktop/draw-my-map/client && npm run verify
cd /Users/mash/Desktop/draw-my-map && git status --short
cd /Users/mash/Desktop/draw-my-map && grep -n "^最終更新" ROADMAP.md
cd /Users/mash/Desktop/draw-my-map && grep -c "^- #104（レート制限のクライアント IP）" ROADMAP.md
cd /Users/mash/Desktop/draw-my-map && grep -n "^- #10[34]\|^- Phase 26" ROADMAP.md | cut -c1-40
cd /Users/mash/Desktop/draw-my-map && grep -c "PR の CI での確認は未実施" ROADMAP.md
cd /Users/mash/Desktop/draw-my-map && git diff --numstat -- ROADMAP.md
cd /Users/mash/Desktop/draw-my-map/client && grep -rn "export function clientIpFromRequest" src
```

期待:

- `npm run verify`（tailwind:scan・lint・typecheck・Jest・build）が成功する。
- `git status --short` が次の 22 行だけ（順不同。設計書の「変更するファイル」と、未追跡の設計書・計画）。

```text
 M ROADMAP.md
 M SECURITY.md
 M client/.env.example
 M client/src/app/api/share/__tests__/routes.test.ts
 M client/src/server/share/__tests__/createShareApiDeps.test.ts
 M client/src/server/share/__tests__/handleShareApi.test.ts
 M client/src/server/share/__tests__/handleShareCommentsApi.test.ts
 M client/src/server/share/__tests__/handleShareNotificationPrefsApi.test.ts
 M client/src/server/share/__tests__/handleShareNotificationsApi.test.ts
 M client/src/server/share/createShareApiDeps.ts
 M client/src/server/share/handleShareApi.ts
 M client/src/server/share/handleShareCommentsApi.ts
 M client/src/server/share/shareScopeHttp.ts
 M client/src/server/stt/__tests__/handleSttRequest.test.ts
 M client/src/server/stt/handleSttRequest.ts
 M docs/architecture/overview.md
 M docs/setup/share-setup.md
 M docs/specifications/api.md
 M docs/specifications/features.md
?? client/src/server/clientIp/
?? docs/superpowers/plans/2026-12-07-trusted-client-ip-header.md
?? docs/superpowers/specs/2026-12-07-trusted-client-ip-header-design.md
```

- 「最終更新」が実行日。
- #104 の行は `1`。並びは #103 → #104 → Phase 26 の順。
- 「PR の CI での確認は未実施」は `1`（PR 作成後に差し替える）。
- `git diff --numstat -- ROADMAP.md` は `2	1	ROADMAP.md`（「最終更新」の日付が変わらなかった場合は `1	0	ROADMAP.md`）。
- `export function clientIpFromRequest` は `src/server/clientIp/trustedClientIp.ts` の 1 行だけ。

一覧に route（`client/src/app/api/**/route.ts`）・`client/src/server/stt/createSttRouteDeps.ts`・`collab-worker/`・`README.md`・`client/README.md` が出たら、Global Constraints に反するので報告して止まる。

**Interfaces:** なし（文書と最終確認）。PR 作成後の差し替えはメインセッションが行う（Step 1）。
