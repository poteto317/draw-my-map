# 通知メールのリンクに、リクエストの Host 由来の origin を使わない（#106）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `fix/email-link-env-origin`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** コメント通知メールのリンク（`{origin}/share/{token}`）の origin を env（`CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL`）だけから決め、無い・使えないときはリンクの行を省く。リクエストの Host（`request.url` の origin）や `http://localhost:3000` へ倒さない。共有リンクの発行 URL の決め方は変えない（カード #106）。

**Architecture:** `shareConfig.ts` に純関数 `readSharePublicOriginFromEnv(env)` を足し、`ShareApiDeps` に必須の `emailLinkOrigin: string | null` を足して `createShareApiDepsFromEnv` が env から入れる。`createShareCommentServiceFromApiDeps` は `ShareCommentServiceDeps.emailLinkOrigin`（`publicOrigin` から改名）へこれを渡す。発行 URL 用の `ShareApiDeps.publicOrigin` と `resolveSharePublicOrigin` はそのまま。

**Tech Stack:** Next.js 16（Route Handler）、TypeScript（strict）、Jest（`next/jest`・SWC。型は `npm run typecheck`）

**設計:** `docs/superpowers/specs/2026-12-09-email-link-env-origin-design.md`

**レビュー:** サブエージェントのプランレビュー 2 周（要件との対応／タスクの整合と知見）済み。

## Global Constraints

- 設計書が正本。食い違いに気付いたら、勝手に決めずに報告して止まる。
- TDD: テストを先に書き、`cd /Users/mash/Desktop/draw-my-map/client && npx jest <path>` で RED（下に書いた理由で落ちること）を確かめてから実装し、GREEN にする。
- `readSharePublicOriginFromEnv(env: Record<string, string | undefined>): string | null` の名前と形は Task 1 のとおり（Task 2 が import する）。
- env の優先順は `CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL`。空文字（既存の `nonEmpty` の判定）は未設定。最初に見つかった値が `new URL` で投げる、またはスキームが `http:`・`https:` 以外なら `null`（後ろの env へ進まない）。
- `resolveSharePublicOrigin` の振る舞い（不正な値をそのまま返す、request・localhost へのフォールバック）は変えない。既存のテストは変えずに通す。
- `ShareApiDeps.emailLinkOrigin` は必須（`?` を付けない。L-060）。`ShareCommentServiceDeps.emailLinkOrigin` は省略可能（`string | null`）。
- ログは足さない。route（`client/src/app/api/**/route.ts`）のコードは変えない。共有リンクの発行（`shareService.ts`）は変えない。
- テストのドメインは `example`・`example.test` を使う。実在のドメインや秘密を書かない。
- 文書は日本語。`docs/superpowers/` の過去の設計書・計画は直さない。
- client を変えた Task（1・2）は、最後に `cd /Users/mash/Desktop/draw-my-map/client && npm run verify` を通す（同時に 2 つ走らせない）。
- **コミットしない。**

## 気をつける知見 ID

- L-1231: 第三者へ届く URL の origin に、検証していないリクエスト由来の値を使わない。
- L-060: 省略可能な引数のせいで組み立て役の配線漏れを検出できない。`ShareApiDeps.emailLinkOrigin` を必須にし、`createShareApiDepsFromEnv` の配線をテストで確かめる。
- L-044: 不正な値を黙ってフォールバックへ流さない（後ろの env・リクエストの origin へ倒さない）。
- L-1877: 「無ければ null」のテストを、対象の 1 つだけが欠けた形にする（ほかの設定をそろえ、足すと非 null になることも確かめる）。
- L-591・L-355: 文書・コメントの写しを grep で洗い出して全部直す。

---

### Task 1: 純関数 `readSharePublicOriginFromEnv` を作る

**Files:**
- Modify: `client/src/server/share/shareConfig.ts`
- Modify: `client/src/server/share/__tests__/shareConfig.test.ts`

- [ ] **Step 1: テストを書く**

`shareConfig.test.ts` の import に `readSharePublicOriginFromEnv` を足し、`describe("resolveSharePublicOrigin", …)` の直後に次を足す。

```ts
describe("readSharePublicOriginFromEnv", () => {
  it.each([
    ["CF_SHARE_PUBLIC_ORIGIN", "https://share.example/"],
    ["AUTH_URL", "https://auth.example/api/auth"],
    ["NEXT_PUBLIC_APP_URL", "http://app.example:3000/path"],
  ])("%s だけがあればその origin を返す（パスと末尾の / を落とす）", (name, value) => {
    expect(readSharePublicOriginFromEnv({ [name]: value })).toBe(
      new URL(value).origin,
    );
  });

  it("3 つともあれば CF_SHARE_PUBLIC_ORIGIN を使う", () => {
    expect(
      readSharePublicOriginFromEnv({
        CF_SHARE_PUBLIC_ORIGIN: "https://share.example",
        AUTH_URL: "https://auth.example",
        NEXT_PUBLIC_APP_URL: "https://app.example",
      }),
    ).toBe("https://share.example");
  });

  it("上位が空文字なら次の env を使う", () => {
    expect(
      readSharePublicOriginFromEnv({
        CF_SHARE_PUBLIC_ORIGIN: "",
        AUTH_URL: "",
        NEXT_PUBLIC_APP_URL: "https://app.example",
      }),
    ).toBe("https://app.example");
  });

  it.each([
    ["どれも無い", {}],
    [
      "すべて空文字",
      { CF_SHARE_PUBLIC_ORIGIN: "", AUTH_URL: "", NEXT_PUBLIC_APP_URL: "" },
    ],
  ])("%s なら null", (_label, env) => {
    expect(readSharePublicOriginFromEnv(env)).toBeNull();
  });

  it.each(["not a url", "foo:bar", "ftp://app.example"])(
    "最初に見つかった値 %s が使えなければ、後ろに正しい値があっても null",
    (bad) => {
      expect(
        readSharePublicOriginFromEnv({
          CF_SHARE_PUBLIC_ORIGIN: bad,
          AUTH_URL: "https://auth.example",
          NEXT_PUBLIC_APP_URL: "https://app.example",
        }),
      ).toBeNull();
    },
  );
});
```

- [ ] **Step 2: RED を確かめる**

`npx jest src/server/share/__tests__/shareConfig.test.ts` → `readSharePublicOriginFromEnv is not a function`（未定義）で落ちること。

- [ ] **Step 3: 実装する**

`shareConfig.ts` の `resolveSharePublicOrigin` を次に置き換える（その前後のコードは変えない）。

```ts
const PUBLIC_ORIGIN_PROTOCOLS: readonly string[] = ["http:", "https:"];

/** 公開 origin の env を優先順（CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL）で見て、最初の非空の値 */
function firstPublicOriginEnvValue(
  env: Record<string, string | undefined>,
): string | null {
  return (
    nonEmpty(env.CF_SHARE_PUBLIC_ORIGIN) ??
    nonEmpty(env.AUTH_URL) ??
    nonEmpty(env.NEXT_PUBLIC_APP_URL)
  );
}

/**
 * env だけで決める共有の公開 origin（メールなど第三者へ届く URL 用）。
 * 優先: CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL。
 * 無い、または最初に見つかった値が http/https の URL として読めなければ null
 * （リクエストの origin・後ろの env へ倒さない）。
 */
export function readSharePublicOriginFromEnv(
  env: Record<string, string | undefined>,
): string | null {
  const fromEnv = firstPublicOriginEnvValue(env);
  if (!fromEnv) return null;
  let url: URL;
  try {
    url = new URL(fromEnv);
  } catch {
    return null;
  }
  if (!PUBLIC_ORIGIN_PROTOCOLS.includes(url.protocol)) return null;
  return url.origin;
}

/**
 * 共有リンク URL の origin（発行した本人への応答用）。
 * 優先: CF_SHARE_PUBLIC_ORIGIN → AUTH_URL → NEXT_PUBLIC_APP_URL。
 * フォールバック: request.url の origin（x-forwarded-* は検証なしのため使わない）。
 * リクエストも無ければ http://localhost:3000。
 * リクエストの Host に倒れうるので、メールなど第三者へ届く URL には使わない（readSharePublicOriginFromEnv を使う）。
 */
export function resolveSharePublicOrigin(
  env: Record<string, string | undefined>,
  request?: Request,
): string {
  const fromEnv = firstPublicOriginEnvValue(env);
  if (fromEnv) {
    try {
      return new URL(fromEnv).origin;
    } catch {
      return fromEnv.replace(/\/$/, "");
    }
  }
  if (request) return new URL(request.url).origin;
  return "http://localhost:3000";
}
```

（`nonEmpty` はファイル内の既存の関数で `string | null` を返す（`shareConfig.ts:32`）。型の調整は不要。）

- [ ] **Step 4: GREEN を確かめる**

`npx jest src/server/share/__tests__/shareConfig.test.ts` が全件通ること（既存の `resolveSharePublicOrigin` のテストも変えずに通る）。続けて `npm run verify`。

---

### Task 2: メールのリンクの origin を `emailLinkOrigin` で配線する

**Files:**
- Modify: `client/src/server/share/handleShareApi.ts`（`ShareApiDeps`）
- Modify: `client/src/server/share/createShareApiDeps.ts`
- Modify: `client/src/server/share/shareCommentService.ts`
- Modify（fixture）: `client/src/app/api/share/__tests__/routes.test.ts`、`client/src/server/share/__tests__/` の `handleShareApi.test.ts`・`handleShareCommentsApi.test.ts`・`handleShareNotificationPrefsApi.test.ts`・`handleShareNotificationsApi.test.ts`・`createShareApiDeps.test.ts`・`shareCommentService.test.ts`・`shareNotificationService.test.ts`

**前提（Task 1）:** `readSharePublicOriginFromEnv(env): string | null` が `@/server/share/shareConfig` から export されている。

- [ ] **Step 1: 新しいテストを書く（RED 用）**

1. `shareCommentService.test.ts`:
   - `Fixture.service` の `ctx` に `emailLinkOrigin?: string | null;` を足す（`createShareCommentService({...})` の `publicOrigin` の置き換えは Step 5 で行う。ここではまだ `publicOrigin: "http://localhost:3000"` のまま）。
   - `describe("ShareCommentService.resolveAccess（トークン経路）", …)` に次を足す。

   ```ts
   it.each([
     ["undefined", undefined],
     ["null", null],
   ])("emailLinkOrigin が %s ならトークン経路でも shareUrl は null", async (_label, origin) => {
     const fx = await setup();
     const service = fx.service({
       session: null,
       commenter: null,
       emailLinkOrigin: origin,
     });
     const result = await service.resolveAccess(tokenScope(fx.mapA), {
       requireActor: false,
     });
     expect(result).toEqual({
       ok: true,
       value: expect.objectContaining({ via: "token", shareUrl: null }),
     });
   });

   it("emailLinkOrigin があればトークン経路の shareUrl はその origin", async () => {
     const fx = await setup();
     const service = fx.service({
       session: null,
       commenter: null,
       emailLinkOrigin: "https://share.example",
     });
     const result = await service.resolveAccess(tokenScope(fx.mapA), {
       requireActor: false,
     });
     expect(result).toEqual({
       ok: true,
       value: expect.objectContaining({
         shareUrl: `https://share.example/share/${fx.mapA.commentToken}`,
       }),
     });
   });
   ```

   （`session: null` が `ctx.session` の型に合わなければ、同じ describe の既存のテストと同じ渡し方に合わせる。）
2. `createShareApiDeps.test.ts`:
   - `setup` の `deps()` が返す `ShareApiDeps` に `emailLinkOrigin: "https://app.example",` を `publicOrigin` の次に足す（82 行目の `createShareService({ publicOrigin })` は変えない）。285 行目のコメントを「createShareCommentServiceFromApiDeps 経由で emailLinkOrigin が渡ることを確認」に直す。
   - `@所有者` のメンションが宛先に解決されるのは、所有者がそのマップにコメントを書いたことがある（`commentStore.listParticipants` に出る）ときだけ（`shareNotificationService.ts:310-330`・`testing/memoryShareCommentStore.ts:247-268`）。そのため、`describe("createShareApiDeps wiring（email・shareUrl）", …)` の中（`setup` の後）に次のヘルパーを足し、下の 2 つのテストで `createThread` の前に呼ぶ（既存の「notification service に directory・sender が注入される」と同じ準備）。

   ```ts
   /** 所有者をメンションの宛先にするため、所有者のメールとコメント（参加者）を入れる */
   async function seedOwnerParticipant(
     f: Awaited<ReturnType<typeof setup>>,
   ): Promise<void> {
     await f.emailStore.upsert({
       userId: OWNER_ID,
       email: OWNER_EMAIL,
       updatedAt: "2026-12-01T00:00:00.000Z",
     });
     await f.commentStore.insertThreadWithinLimits({
       id: "t-owner",
       sharedMapId: f.sharedMapId,
       nodeId: 1,
       nodeLabelSnapshot: "根",
       status: "open",
       createdByUserId: OWNER_ID,
       createdAt: "2026-12-01T00:00:00.000Z",
       updatedAt: "2026-12-01T00:00:00.000Z",
       resolvedByUserId: null,
       resolvedByName: null,
       resolvedAt: null,
     });
     await f.commentStore.insertCommentWithinLimits({
       id: "c-owner",
       threadId: "t-owner",
       sharedMapId: f.sharedMapId,
       authorUserId: OWNER_ID,
       authorName: "所有者",
       body: "先",
       createdAt: "2026-12-01T00:00:00.000Z",
     });
   }
   ```

   （`insertThreadWithinLimits`・`insertCommentWithinLimits` の引数は既存テスト（約 333〜353 行）と同じ形。戻り値が Result なら既存テストと同じく扱う。）
   - `it("トークン経路のコメント書込みは notify に shareUrl を渡し、所有者経路は渡さない", …)` の直後に完了条件のテストを足す。`expect(f.sends.length).toBeGreaterThanOrEqual(1)` は必ず残す（0 通だと否定のアサーションが空振りする）。

   ```ts
   it("emailLinkOrigin が null なら publicOrigin がリクエスト由来の別ホストでも、メール本文にそのホストもリンクも入らない（#106）", async () => {
     const f = await setup();
     await seedOwnerParticipant(f);
     const service = createShareCommentServiceFromApiDeps(
       f.deps(ALICE_SESSION, ALICE, {
         publicOrigin: "https://evil.example",
         emailLinkOrigin: null,
       }),
     );
     const access = await service.resolveAccess(
       { kind: "token", token: f.commentToken },
       { requireActor: true },
     );
     if (!access.ok) throw new Error(access.reason);
     expect(access.value.shareUrl).toBeNull();
     await service.createThread(access.value, {
       nodeId: 1,
       body: "@所有者 見て",
     });
     expect(f.sends.length).toBeGreaterThanOrEqual(1);
     for (const send of f.sends) {
       expect(send.text).not.toContain("evil.example");
       expect(send.text).not.toContain(`/share/${f.commentToken}`);
     }
   });

   it("emailLinkOrigin があれば、メール本文のリンクはその origin（#106）", async () => {
     const f = await setup();
     await seedOwnerParticipant(f);
     const service = createShareCommentServiceFromApiDeps(
       f.deps(ALICE_SESSION, ALICE, {
         publicOrigin: "https://evil.example",
         emailLinkOrigin: "https://share.example",
       }),
     );
     const access = await service.resolveAccess(
       { kind: "token", token: f.commentToken },
       { requireActor: true },
     );
     if (!access.ok) throw new Error(access.reason);
     await service.createThread(access.value, {
       nodeId: 1,
       body: "@所有者 見て",
     });
     expect(f.sends.length).toBeGreaterThanOrEqual(1);
     expect(f.sends[0]?.text).toContain(
       `https://share.example/share/${f.commentToken}`,
     );
     expect(f.sends[0]?.text).not.toContain("evil.example");
   });
   ```

   - `describe("createShareApiDepsFromEnv の trustedClientIp（#104・L-060）", …)` の後に、同じ `configuredEnv` を使う describe を足す。`configuredEnv` は今 trustedClientIp の describe の中（431 行目付近）にあるので、ファイル直下（2 つの describe の外）へ移して共有する（必須。移さないと新しい describe から参照できない）。

   ```ts
   describe("createShareApiDepsFromEnv の emailLinkOrigin（#106・L-060）", () => {
     const evilRequest = () =>
       new Request("https://evil.example/api/share/maps/x/comments");

     it("env の origin が無ければ emailLinkOrigin は null で、publicOrigin はリクエストの origin のまま", () => {
       const deps = createShareApiDepsFromEnv(configuredEnv, evilRequest());
       expect(deps).not.toBeNull();
       expect(deps?.emailLinkOrigin).toBeNull();
       expect(deps?.publicOrigin).toBe("https://evil.example");
     });

     it("CF_SHARE_PUBLIC_ORIGIN があれば emailLinkOrigin はその origin", () => {
       const deps = createShareApiDepsFromEnv(
         { ...configuredEnv, CF_SHARE_PUBLIC_ORIGIN: "https://share.example/" },
         evilRequest(),
       );
       expect(deps?.emailLinkOrigin).toBe("https://share.example");
     });
   });
   ```

- [ ] **Step 2: RED を確かめる**

`npx jest src/server/share/__tests__/shareCommentService.test.ts src/server/share/__tests__/createShareApiDeps.test.ts` で、次が落ちること。
- `createShareApiDeps.test.ts` の 2 つの #106 のテスト（`emailLinkOrigin` が無視され、`shareUrl` が `https://evil.example/share/...`・本文に `evil.example` が入る）。
- `createShareApiDepsFromEnv の emailLinkOrigin` の 2 つ（`deps.emailLinkOrigin` が `undefined`）。
- `shareCommentService.test.ts` の「emailLinkOrigin があれば…」と「emailLinkOrigin が undefined / null なら…」（`ctx.emailLinkOrigin` がまだ使われず `http://localhost:3000/...` になる）。
SWC は型を見ないので、型の不一致では落ちない。

- [ ] **Step 3: `ShareApiDeps` に必須の項目を足し、型の RED を確かめる**

`handleShareApi.ts` の `ShareApiDeps` で `publicOrigin: string;` を次に置き換える。

```ts
  /**
   * 共有リンクの発行 URL 用（発行した本人への応答に入る）。
   * リクエストの origin へフォールバックしうるので、メールなど第三者へ届く URL には使わない（emailLinkOrigin を使う）。
   */
  publicOrigin: string;
  /**
   * 通知メールのリンク用。env だけで決めた origin（readSharePublicOriginFromEnv）。
   * 無ければ null でリンクの行を省く。渡し忘れを型で防ぐため必須（L-060）
   */
  emailLinkOrigin: string | null;
```

`cd /Users/mash/Desktop/draw-my-map/client && npm run typecheck` を流し、型エラーが ① `ShareApiDeps` の fixture（`routes.test.ts:173` 付近、`handleShareApi.test.ts:99`・`:634`、`handleShareCommentsApi.test.ts:160`、`handleShareNotificationPrefsApi.test.ts:149`、`handleShareNotificationsApi.test.ts:154` の各 deps。`handleShareCommentsApi.test.ts:137`・`handleShareNotificationsApi.test.ts:131`・`handleShareNotificationPrefsApi.test.ts:128` は `createShareService` の引数（② 型）なので対象外）と `createShareApiDeps.ts` の `createShareApiDepsFromEnv` だけに出ることを確かめる（Step 1 で `createShareApiDeps.test.ts` の `deps()` には足し済み）。

- [ ] **Step 4: fixture と組み立てを直す**

1. ① の各 fixture（各ファイルの `ShareApiDeps` を返す `deps` の中の `publicOrigin` の隣。`createShareService({ publicOrigin })` の引数（② 型。`handleShareCommentsApi.test.ts:137`・`handleShareNotificationsApi.test.ts:131`・`handleShareNotificationPrefsApi.test.ts:128` など）には足さない） に `emailLinkOrigin: null,` を `publicOrigin` の次に足す（値の既定は `null`。そのファイルのテストがメールのリンクを期待していれば、そのテストが通る origin にする）。
2. `createShareApiDeps.ts`:
   - import に `readSharePublicOriginFromEnv` を足す。
   - `createShareApiDepsFromEnv` の戻り値で `publicOrigin: resolveSharePublicOrigin(env, request),` の次に `emailLinkOrigin: readSharePublicOriginFromEnv(env),` を足す。
   - `createShareCommentServiceFromApiDeps` の `publicOrigin: deps.publicOrigin,` を `emailLinkOrigin: deps.emailLinkOrigin,` に置き換える。

- [ ] **Step 5: `ShareCommentServiceDeps` の改名と型の RED**

`shareCommentService.ts`:

```ts
  /**
   * メール内リンク用の絶対 URL。トークン経路のみ `{emailLinkOrigin}/share/{token}`。
   * 所有者経路・origin 欠落時は null（リンク行省略）。
   */
  readonly shareUrl: string | null;
```

```ts
  /**
   * 通知メールのリンク用。env だけで決めた origin（リクエストの Host 由来の値を渡さない）。
   * 無ければトークン経路でも shareUrl は null
   */
  emailLinkOrigin?: string | null;
```

```ts
function buildTokenShareUrl(
  emailLinkOrigin: string | null | undefined,
  token: string,
): string | null {
  if (typeof emailLinkOrigin !== "string" || emailLinkOrigin.length === 0) {
    return null;
  }
  return `${emailLinkOrigin.replace(/\/$/, "")}/share/${token}`;
}
```

`createShareCommentService` の分割代入の `publicOrigin` と、`buildTokenShareUrl(publicOrigin, token)` の呼び出しを `emailLinkOrigin` に置き換える。

`npm run typecheck` を流し、型エラーが ③ の 2 か所（`shareCommentService.test.ts` の `setup` の `createShareCommentService({...})`（166 行目付近）と `shareNotificationService.test.ts:1570` 付近）だけに出ることを確かめる。そのうえで次のように直す。
1. `shareCommentService.test.ts` の `publicOrigin: "http://localhost:3000"` を `emailLinkOrigin: "emailLinkOrigin" in ctx ? ctx.emailLinkOrigin : "http://localhost:3000"` に置き換える（既存のテストの期待 `http://localhost:3000/share/...` はそのまま通る。`undefined` を明示したときは既定値へ倒れない）。
2. `shareNotificationService.test.ts:1570` 付近の `publicOrigin: "http://localhost:3000"` を `emailLinkOrigin: "http://localhost:3000"` に置き換える（値は変えない）。
3. `shareNotificationService.test.ts:1530`・`shareCommentService.test.ts:138`・`createShareApiDeps.test.ts:82` の `createShareService({ publicOrigin })`（② 型）は変えない。
もう一度 `npm run typecheck` を流し、エラーが 0 件であること。

- [ ] **Step 6: GREEN を確かめる**

`npx jest src/server/share src/app/api/share` が全件通ること。続けて `npm run verify`。

- [ ] **Step 7: コード内の写しを確かめる**

`grep -rn "publicOrigin" /Users/mash/Desktop/draw-my-map/client/src --exclude-dir=__tests__` の結果に、メールのリンクの説明として `publicOrigin` が残っていないこと（発行 URL 用の `shareService.ts`・`handleShareApi.ts`・`createShareApiDeps.ts` の `publicOrigin` は残ってよい）を確かめ、結果を報告に書く。

---

### Task 3: 文書と ROADMAP を直す

**Files:**
- Modify: `docs/specifications/features.md`（3782 行目付近、メール配信 #89 の行）
- Modify: `docs/setup/share-setup.md`（318 行目付近の `CF_SHARE_PUBLIC_ORIGIN` の行、377 行目付近のメールの確認手順、移行の注意）
- Modify: `client/.env.example`（21 行目付近）
- Modify: `ROADMAP.md`

- [ ] **Step 1: `features.md`** — メールのリンクの説明を「リンクは env の origin（`CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL`）で `{origin}/share/{token}` を作る。無い・読めない（http/https の URL でない）ときはリンクの行を省く。リクエストの Host は使わない」という内容に直す。周りの書き方に合わせる。
- [ ] **Step 2: `share-setup.md:318` と `.env.example:21`** — 今の「無ければ `AUTH_URL` → `NEXT_PUBLIC_APP_URL` → リクエスト origin」は発行 URL の説明として残し、「通知メールのリンクは env の origin だけで作り、無ければリンクの行を省く（リクエストの origin は使わない）」を 1 文足す。
- [ ] **Step 3: `share-setup.md` の移行の注意** — `CF_SHARE_PUBLIC_ORIGIN` の説明の近く（または既存の「移行の注意」の節があればそこ）に「通知メールにリンクを出すには、本番で `CF_SHARE_PUBLIC_ORIGIN`（または `AUTH_URL`・`NEXT_PUBLIC_APP_URL`）を必ず設定する。無いとリンクの行が省かれ、ログも出ない」を足す。
- [ ] **Step 4: `share-setup.md:377`** — リンク行が出る条件に「env の origin（`CF_SHARE_PUBLIC_ORIGIN` など）が設定されているとき」を足す。
- [ ] **Step 5: grep の台帳** — リポジトリのルートで次を流し、`CF_SHARE_PUBLIC_ORIGIN` の説明とメールのリンク行の条件に触れる行のうち、メールのリンクがリクエストの origin に倒れると読める記述が残っていないことを確かめる（共有ダイアログの「リンク行」・UI のテスト・`docs/superpowers/` は対象外）。見た行と判断を報告に書く。

```sh
grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.worktrees --exclude-dir=superpowers --exclude-dir=.next --exclude-dir=.claude -e "CF_SHARE_PUBLIC_ORIGIN" -e "リンク行" .
```

- [ ] **Step 6: `ROADMAP.md`** — 「現在地」の #105 の行の後に次の形の行を足し、「最終更新」を `2026-12-09` のままにする（日付が違えば今日にする）。

```markdown
- #106（通知メールのリンクの origin）が完了（ロードマップ外・かんばん #106）。コメント通知メールのリンク（`{origin}/share/{token}`）の origin が、env が無いときにリクエストの Host（`request.url` の origin）へ倒れていた（Host を偽ると第三者へ別ドメインのリンクとトークンが届きうる）のをやめた。`readSharePublicOriginFromEnv`（`client/src/server/share/shareConfig.ts`）で env（`CF_SHARE_PUBLIC_ORIGIN` → `AUTH_URL` → `NEXT_PUBLIC_APP_URL`）だけから決め、無い・使えないときはリンクの行を省く。`ShareApiDeps` に必須の `emailLinkOrigin` を足して配線した。共有リンクの発行 URL の決め方は変えていない。本番で env の origin を設定していないとメールのリンクが消える移行の注意は `docs/setup/share-setup.md` に書いた。client の `npm run verify` で確認済み。実デプロイでの確認は未実施。
```

- [ ] **Step 7:** 文書だけの変更なので `npm run verify` は不要（Task 2 で通している）。`git diff --stat` を報告に書く。
