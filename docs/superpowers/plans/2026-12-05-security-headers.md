# セキュリティヘッダーを付ける（#99）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `feat/security-headers`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** すべての応答にクリックジャッキング・MIME 推測・機能の権限・HSTS のヘッダーを付け、`X-Powered-By` を消す。トークン画面の `no-referrer` と共有 API の `no-referrer` は壊さない（カード #99）。

**Architecture:** ヘッダーの一覧と規則の組み立てを `client/src/config/securityHeaders.ts` に置き、`client/next.config.ts` の `headers()` がそれを返す。全経路の規則には `Referrer-Policy` を入れない。

**Tech Stack:** Next.js 16（`next.config.ts`）、TypeScript、Jest（jsdom）

**設計:** `docs/superpowers/specs/2026-12-05-security-headers-design.md`

## Global Constraints

- 設計書が正本。
- **TDD**: テストを先に書き、`client` で `npx jest <テストファイル>` を実行して RED を確かめてから実装する。
- 各 Task の終わりに、`client` で対象テストの成功と `npx tsc --noEmit` を確かめる。最後の Task で `npm run verify`。
- 全経路（`/:path*`）の規則のヘッダーはちょうど 5 つ: `X-Frame-Options: DENY`、`Content-Security-Policy: frame-ancestors 'none'`、`X-Content-Type-Options: nosniff`、`Permissions-Policy: microphone=(self), camera=(), geolocation=()`、`Strict-Transport-Security: max-age=63072000`。`Referrer-Policy` は入れない。
- トークン画面の規則: `/collab/:token*` と `/share/:token*` に `Referrer-Policy: no-referrer`。全経路の規則より後に並べる。
- `reactCompiler: true` を残し、`poweredByHeader: false` を足す。
- **コミットしない。**

## 気をつける知見 ID

- L-1233: トークンを含む URL のページは metadata の `referrer` と応答ヘッダーの両方で `no-referrer` にする。

---

### Task 1: ヘッダーの一覧と規則の組み立て

**Files:** 新規 `client/src/config/securityHeaders.ts`、新規 `client/src/config/__tests__/securityHeaders.test.ts`

- [x] **Step 1: テストを書く**

```ts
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

  it("トークン画面の一覧は collab と share", () => {
    expect(TOKEN_PAGE_SOURCES).toEqual(["/collab/:token*", "/share/:token*"]);
  });
});
```

- [x] **Step 2: RED** — `cd client && npx jest src/config/__tests__/securityHeaders.test.ts`（モジュールが無いため失敗）。

- [x] **Step 3: 実装する**

```ts
/**
 * 応答に付けるセキュリティヘッダー（next.config の headers() から使う）。
 * 注意: Next の headers() が付けたヘッダーは route handler が付けた同名ヘッダーより優先される。
 * 全経路の規則に Referrer-Policy を入れると、共有 API の handler の no-referrer を上書きするため入れない。
 * また handler 側でここにあるヘッダーを付けても効かない。
 */
export type HeaderEntry = { key: string; value: string };
export type HeaderRule = { source: string; headers: HeaderEntry[] };

export const SECURITY_HEADERS: ReadonlyArray<HeaderEntry> = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

/** 平文トークンを URL に含むページ（L-1233: metadata と応答ヘッダーの両方で no-referrer） */
export const TOKEN_PAGE_SOURCES = ["/collab/:token*", "/share/:token*"] as const;

export function buildHeaderRules(): HeaderRule[] {
  return [
    { source: "/:path*", headers: SECURITY_HEADERS.map((header) => ({ ...header })) },
    ...TOKEN_PAGE_SOURCES.map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    })),
  ];
}
```

- [x] **Step 4: GREEN** — 同じテストと `npx tsc --noEmit`。

**Interfaces:** `buildHeaderRules(): HeaderRule[]`、`SECURITY_HEADERS`、`TOKEN_PAGE_SOURCES`（`@/config/securityHeaders`。`next.config.ts` からは相対パス `./src/config/securityHeaders` で import する）

---

### Task 2: `next.config.ts` に組み込む

**Files:** 変更 `client/next.config.ts`、新規 `client/src/app/__tests__/nextConfig.test.ts`

- [x] **Step 1: テストを書く**

```ts
import nextConfig from "../../../next.config";
import { buildHeaderRules } from "@/config/securityHeaders";

describe("next.config", () => {
  it("X-Powered-By を出さない", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("React Compiler の設定を残す", () => {
    expect(nextConfig.reactCompiler).toBe(true);
  });

  it("headers() はセキュリティヘッダーの規則を返す", async () => {
    const headersFn = nextConfig.headers;
    expect(typeof headersFn).toBe("function");
    await expect(headersFn!()).resolves.toEqual(buildHeaderRules());
  });
});
```

- [x] **Step 2: RED** — `npx jest src/app/__tests__/nextConfig.test.ts`（`poweredByHeader` が undefined、headers が一致しないため失敗）。

- [x] **Step 3: 実装する** — `next.config.ts` を次にする。既存の `/collab` の規則は `buildHeaderRules()` に含まれるので削除する。

```ts
import type { NextConfig } from "next";
import { buildHeaderRules } from "./src/config/securityHeaders";

const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  /** セキュリティヘッダーと、トークン画面の Referrer-Policy（L-1233。metadata と併用） */
  async headers() {
    return buildHeaderRules();
  },
};

export default nextConfig;
```

- [x] **Step 4: GREEN** — 新しいテスト、既存の `src/app/collab/[token]/__tests__/page.metadata.test.ts`、`npx tsc --noEmit`。最後に `npm run build` が通ること（`next.config.ts` から `src` を import できることの確認）。

---

### Task 3: SECURITY.md・完全な CSP の別カード・ROADMAP

**Files:** 変更 `SECURITY.md`、`ROADMAP.md`

- [x] **Step 1: SECURITY.md** — 末尾に英語で次の節を足す（既存の英語の書き方に合わせる）。

```markdown
## Response headers

`client/next.config.ts` adds the following headers to every response (`client/src/config/securityHeaders.ts`):

- `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` (clickjacking protection; the app is never embedded in an iframe)
- `X-Content-Type-Options: nosniff`
- `Permissions-Policy: microphone=(self), camera=(), geolocation=()` (the microphone is used only by voice input)
- `Strict-Transport-Security: max-age=63072000` (ignored by browsers over plain HTTP, so local development is not affected)

`X-Powered-By` is disabled. Pages whose URL contains a plain token (`/collab/...`, `/share/...`) also send `Referrer-Policy: no-referrer`. A global `Referrer-Policy` is intentionally not set, because headers from `next.config.ts` take precedence over headers set by route handlers, and the share API handlers already send `no-referrer`. A full Content Security Policy (script/style restrictions) is not enforced yet.
```

- [x] **Step 2: 完全な CSP の別カード** — 計画作成時にメインのセッションが起票済み: カード #119（https://scrum-board-ajs5phscdq-an.a.run.app/items/119?project=5）。このタスクで起票はしない。PR 本文には `pr-ja` の段階でこの URL を記す。

- [x] **Step 3: ROADMAP** — 「最終更新」を `2026-12-05` にし、「現在地」の #98 の行の直後に次の 1 行を足す。

```markdown
- #99（セキュリティヘッダー）が完了（ロードマップ外・かんばん #99）。全応答に `X-Frame-Options: DENY`・`Content-Security-Policy: frame-ancestors 'none'`・`X-Content-Type-Options: nosniff`・`Permissions-Policy`（マイクのみ self）・HSTS を付け、`X-Powered-By` を止めた。`/collab`・`/share` は応答ヘッダーでも `no-referrer`。全経路の `Referrer-Policy` は共有 API の `no-referrer` を上書きするため付けない。完全な CSP はカード #119。Jest と `npm run verify`、`next start` と curl による応答ヘッダーの確認（`/`・`/share`・`/collab`・共有 API）で確認済み。実ブラウザでの確認は未実施。
```

- [x] **Step 4: 検証** — `client` で `npm run verify`。
