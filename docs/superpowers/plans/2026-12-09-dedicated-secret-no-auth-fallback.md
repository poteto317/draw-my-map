# 共有トークンと共同編集チケットの秘密を、本番で AUTH_SECRET へフォールバックさせない（#105）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `fix/dedicated-secret-no-auth-fallback`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** `CF_SHARE_TOKEN_SECRET`・`CF_COLLAB_TICKET_SECRET` が未設定のときに `AUTH_SECRET` を使うのを、`NODE_ENV` が `development` か `test` のときだけにする。本番（それ以外）では未設定として扱い、共有 API・共同編集 API を 503（`not-configured`）にする。文書から無条件のフォールバックの案内を消す（カード #105）。

**Architecture:** 純関数 `readDedicatedSecret(env, name)` を `client/src/server/secrets/dedicatedSecret.ts` に新設し、`readShareEnvConfig` の `tokenSecret` と `readCollabEnvConfig` の `ticketSecret` をそれで読む。ほかの env の読み方、route、呼び出し側は変えない。

**Tech Stack:** Next.js 16（Route Handler）、TypeScript（strict）、Jest（`next/jest`・SWC。型は `npm run typecheck`）

**設計:** `docs/superpowers/specs/2026-12-09-dedicated-secret-no-auth-fallback-design.md`

## Global Constraints

- 設計書が正本。食い違いに気付いたら、勝手に決めずに報告して止まる。
- TDD: テストを先に書き、`cd /Users/mash/Desktop/draw-my-map/client && npx jest <path>` で RED（下に書いた理由で落ちること）を確かめてから実装し、GREEN にする。
- `readDedicatedSecret` の名前と引数の形は Task 1 のとおり（Task 2 が import する）。`name` の型は `"CF_SHARE_TOKEN_SECRET" | "CF_COLLAB_TICKET_SECRET"` のユニオン。
- 専用の秘密と `AUTH_SECRET` の値は trim しない。「設定済み」は「文字列で、trim した長さが 0 でない」。
- フォールバックを許す `NODE_ENV` は `"development"`・`"test"` の完全一致だけ（trim・小文字化しない）。`NODE_ENV` は引数の `env` から読み、`process.env` を直接読まない。
- `readShareEnvConfig`・`readCollabEnvConfig` のほかの項目（D1・R2・WS origin・service secret）の読み方は変えない。
- ログは足さない。route（`client/src/app/api/**/route.ts`）、`createShareApiDeps.ts`・`createCollabApiDeps.ts`、`collab-worker/` のコードは変えない。
- テストの秘密の値は意味のないダミー（`"dedicated-secret"`・`"auth-secret"` など）にする。実際の秘密を書かない。
- 文書は日本語。`docs/superpowers/` の過去の設計書・計画は直さない。
- client を変えた Task（1・2）は、最後に `cd /Users/mash/Desktop/draw-my-map/client && npm run verify` を通す。
- **コミットしない。**

## 気をつける知見 ID

- L-462: 未設定時のフォールバックが本番の設定漏れで fail-open になる。空白だけを設定済みにしない。欠如のテストは「専用の秘密だけ空・`AUTH_SECRET` はあり」で固定する。
- L-044: 認識できない値（未設定・未知の `NODE_ENV`）をフォールバックへ流さない。許可リストにする。
- L-752: 空白だけは未設定。値は trim しない（既存のハッシュを変えない）。
- L-591・L-355: 文書の写しを grep の台帳で洗い出して全部直す。
- L-1875: 設定を作る関数のテストでは、対象外の欠如で `null` になる偽陽性を避ける（ほかの必須 env をすべてそろえ、対象の 1 つだけを欠く。足すと非 `null` になることも確かめる）。

---

### Task 1: 純関数 `readDedicatedSecret` を作る

**Files:**
- Create: `client/src/server/secrets/dedicatedSecret.ts`
- Create: `client/src/server/secrets/__tests__/dedicatedSecret.test.ts`

- [ ] **Step 1: テストを書く**

```ts
/** @jest-environment node */

import { readDedicatedSecret } from "@/server/secrets/dedicatedSecret";

const NAMES = ["CF_SHARE_TOKEN_SECRET", "CF_COLLAB_TICKET_SECRET"] as const;
const UNSET_VALUES: (string | undefined)[] = [undefined, "", "   "];

describe("readDedicatedSecret", () => {
  describe.each(NAMES)("%s", (name) => {
    it.each(["production", "development", "test", undefined, "staging"])(
      "専用の秘密があれば NODE_ENV=%s でもその値を返す",
      (nodeEnv) => {
        expect(
          readDedicatedSecret(
            { NODE_ENV: nodeEnv, [name]: "dedicated-secret", AUTH_SECRET: "auth-secret" },
            name,
          ),
        ).toBe("dedicated-secret");
      },
    );

    it("前後に空白のある値は trim せずに返す", () => {
      expect(
        readDedicatedSecret({ NODE_ENV: "production", [name]: " dedicated-secret\n" }, name),
      ).toBe(" dedicated-secret\n");
    });

    it.each(UNSET_VALUES)(
      "専用の秘密が %p で NODE_ENV が development / test なら AUTH_SECRET を返す",
      (value) => {
        for (const nodeEnv of ["development", "test"]) {
          expect(
            readDedicatedSecret(
              { NODE_ENV: nodeEnv, [name]: value, AUTH_SECRET: "auth-secret" },
              name,
            ),
          ).toBe("auth-secret");
        }
      },
    );

    it.each(UNSET_VALUES)(
      "専用の秘密が %p で NODE_ENV が production・未設定・未知の値なら null",
      (value) => {
        for (const nodeEnv of ["production", undefined, "", "staging", "Production", " test"]) {
          expect(
            readDedicatedSecret(
              { NODE_ENV: nodeEnv, [name]: value, AUTH_SECRET: "auth-secret" },
              name,
            ),
          ).toBeNull();
        }
      },
    );

    it.each(UNSET_VALUES)("AUTH_SECRET も %p ならどの NODE_ENV でも null", (authSecret) => {
      for (const nodeEnv of ["development", "test", "production", undefined]) {
        expect(
          readDedicatedSecret({ NODE_ENV: nodeEnv, AUTH_SECRET: authSecret }, name),
        ).toBeNull();
      }
    });
  });

  it("もう一方の専用の秘密を読まない", () => {
    expect(
      readDedicatedSecret(
        { NODE_ENV: "production", CF_COLLAB_TICKET_SECRET: "ticket" },
        "CF_SHARE_TOKEN_SECRET",
      ),
    ).toBeNull();
    expect(
      readDedicatedSecret(
        { NODE_ENV: "production", CF_SHARE_TOKEN_SECRET: "share" },
        "CF_COLLAB_TICKET_SECRET",
      ),
    ).toBeNull();
  });
});
```

> 実装後の注記: SRP リファクタリングで、`for` ループを回していた `it.each` を `cross` ヘルパーで `[value, nodeEnv]` の組に展開し、1 組 1 `it` に分けた（検証する条件は同じ）。実物は `client/src/server/secrets/__tests__/dedicatedSecret.test.ts` を正とする。`shareConfig.test.ts`・`collabConfig.test.ts` の「本番で … null」も、「無ければ null」と「あれば使う」の 2 つの `it` に分けた。

- [ ] **Step 2: RED を確かめる**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/secrets`
Expected: モジュール `@/server/secrets/dedicatedSecret` が無いことで FAIL。

- [ ] **Step 3: 実装する**

```ts
/** AUTH_SECRET へのフォールバックを許す NODE_ENV（許可リスト。L-044・L-462） */
const FALLBACK_NODE_ENVS: readonly string[] = ["development", "test"];

export type DedicatedSecretName = "CF_SHARE_TOKEN_SECRET" | "CF_COLLAB_TICKET_SECRET";

/** 文字列で、trim した長さが 0 でなければ元の値（trim しない）を返す */
function configuredValue(value: string | undefined): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  return value;
}

/**
 * 専用の秘密を読む。未設定のときに AUTH_SECRET へ倒すのは
 * NODE_ENV が development か test のときだけ（本番の設定漏れで fail-open にしない）。
 * 値は trim しない。空文字・空白だけは未設定。
 */
export function readDedicatedSecret(
  env: Record<string, string | undefined>,
  name: DedicatedSecretName,
): string | null {
  const dedicated = configuredValue(env[name]);
  if (dedicated) return dedicated;
  const nodeEnv = env.NODE_ENV;
  if (typeof nodeEnv !== "string" || !FALLBACK_NODE_ENVS.includes(nodeEnv)) {
    return null;
  }
  return configuredValue(env.AUTH_SECRET);
}
```

- [ ] **Step 4: GREEN を確かめる**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/secrets`
Expected: PASS。

- [ ] **Step 5: 検証**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npm run verify`
Expected: 成功。

**Interfaces（Task 2 が使う）:** `import { readDedicatedSecret } from "@/server/secrets/dedicatedSecret";`、`readDedicatedSecret(env, "CF_SHARE_TOKEN_SECRET" | "CF_COLLAB_TICKET_SECRET"): string | null`。

---

### Task 2: `readShareEnvConfig` と `readCollabEnvConfig` を切り替える

**Files:**
- Modify: `client/src/server/share/shareConfig.ts`（`tokenSecret` の 1 行と import）
- Modify: `client/src/server/collab/collabConfig.ts`（`ticketSecret` の読み方と import）
- Modify: `client/src/server/share/__tests__/shareConfig.test.ts`（`readShareEnvConfig` の import とテストを足す）
- Modify: `client/src/server/collab/__tests__/collabConfig.test.ts`（`baseShareEnv` に `CF_SHARE_TOKEN_SECRET` を足し、テストを足す）

- [ ] **Step 1: `shareConfig.test.ts` にテストを足す**

既存の import に `readShareEnvConfig` を加え、ファイルの末尾に次を足す。

```ts
describe("readShareEnvConfig の tokenSecret", () => {
  const requiredShareEnv = {
    CF_SHARE_ACCOUNT_ID: "acct",
    CF_SHARE_API_TOKEN: "token",
    CF_SHARE_D1_DATABASE_ID: "db",
    CF_SHARE_R2_ACCESS_KEY_ID: "ak",
    CF_SHARE_R2_SECRET_ACCESS_KEY: "sk",
    CF_SHARE_R2_BUCKET: "bucket",
    CF_SHARE_R2_ENDPOINT: "https://r2.example",
  };

  it("本番で CF_SHARE_TOKEN_SECRET が無ければ AUTH_SECRET があっても null", () => {
    const env = { ...requiredShareEnv, NODE_ENV: "production", AUTH_SECRET: "auth-secret" };
    expect(readShareEnvConfig(env)).toBeNull();
    expect(
      readShareEnvConfig({ ...env, CF_SHARE_TOKEN_SECRET: "share-secret" })?.tokenSecret,
    ).toBe("share-secret");
  });

  it("NODE_ENV=test で CF_SHARE_TOKEN_SECRET が無ければ AUTH_SECRET を使う", () => {
    expect(
      readShareEnvConfig({ ...requiredShareEnv, NODE_ENV: "test", AUTH_SECRET: "auth-secret" })
        ?.tokenSecret,
    ).toBe("auth-secret");
  });
});
```

- [ ] **Step 2: `collabConfig.test.ts` を直してテストを足す**

`baseShareEnv` に `CF_SHARE_TOKEN_SECRET: "share-secret",` を足す（`AUTH_SECRET` はそのまま残す。既存のテストはフォールバックに頼らなくなる）。`describe("collabConfig", ...)` の中に次を足す。

```ts
  it("本番で CF_COLLAB_TICKET_SECRET が無ければ AUTH_SECRET があっても null（共同編集は無効）", () => {
    const env = {
      ...baseShareEnv,
      NODE_ENV: "production",
      CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
    };
    expect(readCollabEnvConfig(env)).toBeNull();
    expect(
      readCollabEnvConfig({ ...env, CF_COLLAB_TICKET_SECRET: "ticket" })?.ticketSecret,
    ).toBe("ticket");
  });

  it("NODE_ENV=test で CF_COLLAB_TICKET_SECRET が無ければ AUTH_SECRET を使う", () => {
    expect(
      readCollabEnvConfig({
        ...baseShareEnv,
        NODE_ENV: "test",
        CF_COLLAB_WS_ORIGIN: "wss://collab.example.test",
      })?.ticketSecret,
    ).toBe("auth-secret");
  });
```

- [ ] **Step 3: RED を確かめる**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share/__tests__/shareConfig.test.ts src/server/collab/__tests__/collabConfig.test.ts`
Expected: 新しい「本番で … null」の 2 件が、今のコードが `AUTH_SECRET` へフォールバックして `null` にならないことで FAIL。ほかのテスト（`NODE_ENV=test` の 2 件と既存のテスト）は PASS。

- [ ] **Step 4: 実装する**

`shareConfig.ts`:

```ts
import { readDedicatedSecret } from "@/server/secrets/dedicatedSecret";
// …
  const tokenSecret = readDedicatedSecret(env, "CF_SHARE_TOKEN_SECRET");
```

`collabConfig.ts`:

```ts
import { readDedicatedSecret } from "@/server/secrets/dedicatedSecret";
// …
  const ticketSecret = readDedicatedSecret(env, "CF_COLLAB_TICKET_SECRET");
```

`collabConfig.ts` の `readCollabEnvConfig` の JSDoc に「チケット秘密の `AUTH_SECRET` へのフォールバックは NODE_ENV が development / test のときだけ」と 1 行足す。`shareConfig.ts` の `readShareEnvConfig` の JSDoc にもトークン秘密について同じ趣旨を 1 行足す。

- [ ] **Step 5: GREEN と型を確かめる**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npx jest src/server/share src/server/collab src/app/api && npm run typecheck`
Expected: PASS。route のテストは env に `CF_SHARE_TOKEN_SECRET` を明示しているので変わらず通る。

- [ ] **Step 6: 変異の確認**

`dedicatedSecret.ts` の `FALLBACK_NODE_ENVS` に一時的に `"production"` を足して Step 5 の jest を実行し、`shareConfig.test.ts`・`collabConfig.test.ts` の「本番で … null」が落ちることを確かめてから元に戻す（`git diff` で戻したことを確認）。

- [ ] **Step 7: 検証**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npm run verify`
Expected: 成功。

---

### Task 3: 文書と ROADMAP を直す

**Files:**
- Modify: `collab-worker/README.md`（16 行）
- Modify: `docs/setup/share-setup.md`（258・275・310・325 行付近と、移行の注意の追記）
- Modify: `docs/architecture/overview.md`（1212・1234 行）
- Modify: `client/.env.example`（19・32 行）
- Modify: `ROADMAP.md`（「最終更新」と「現在地」の #104 の行の直後）

- [ ] **Step 1: 書き換える**
  - `collab-worker/README.md:16`: `TICKET_SECRET` の行を「Next の `CF_COLLAB_TICKET_SECRET` と同一の専用の秘密（`AUTH_SECRET` と同じ値にしない）」にする。
  - `docs/setup/share-setup.md:258`: 表の Next 列を `CF_COLLAB_TICKET_SECRET` だけにする。
  - `docs/setup/share-setup.md:275` の段落を、「`CF_COLLAB_TICKET_SECRET`・`CF_SHARE_TOKEN_SECRET` が空のときに `AUTH_SECRET` を使うのは `NODE_ENV` が `development` か `test` のとき（ローカル開発とテスト）だけ。本番では両方を必ず設定し、未設定なら共有 API・共同編集 API は 503（`not-configured`）になる。Worker の `TICKET_SECRET` は `CF_COLLAB_TICKET_SECRET` と同一値にし、`AUTH_SECRET` と同じ値にしない」の趣旨に書き換える。続けて設計書の「移行の注意」の 3 項目（共有トークンの秘密の 2 つの選択肢と既存の閲覧リンクへの影響、共同編集の秘密と共有の設定への依存、503 のときに `NODE_ENV` も確かめる）を箇条書きで足す。
  - `docs/setup/share-setup.md:310`・`:325`: 「**空なら `AUTH_SECRET` を使う**」を「**本番では必須**（空のとき `AUTH_SECRET` を使うのは開発とテストだけ）」にする。
  - `docs/architecture/overview.md:1212`・`:1234`: 「`CF_SHARE_TOKEN_SECRET` または `AUTH_SECRET`」「`CF_COLLAB_TICKET_SECRET` または `AUTH_SECRET`」を、専用の秘密を `server/secrets/dedicatedSecret.ts` の `readDedicatedSecret` で読み、`AUTH_SECRET` へのフォールバックは `NODE_ENV` が `development`・`test` のときだけ、の趣旨にする。続けて、クライアント IP（`server/clientIp/`）の箇条書き（`grep -n "server/clientIp/" docs/architecture/overview.md` で探す。1223 行付近）の直後に、`server/secrets/dedicatedSecret.ts`（`readDedicatedSecret`。共有と共同編集の専用の秘密を読む）の箇条書きを 1 つ足す。
  - `client/.env.example:19`・`:32`: コメントを「本番では必須。空のとき AUTH_SECRET を使うのは開発とテスト（NODE_ENV=development / test）だけ。」の趣旨にする（`:32` は「チケット署名秘密。」を先頭に残す）。
  - `ROADMAP.md`: 「最終更新」を作業日（`date '+%Y-%m-%d'`）にし、「現在地」の #104 の行の直後に「#105（共有トークンと共同編集チケットの秘密）が完了（ロードマップ外・かんばん #105）。…」の行を足す。書く内容: 何を変えたか（`readDedicatedSecret`、フォールバックは `development`・`test` だけ、本番は 503）、移行の注意の場所（`docs/setup/share-setup.md`）、確認したこと（`npm run verify`、変異の確認）、未確認の点（本番の env の実際の値、実デプロイでの確認は未実施）。

- [ ] **Step 2: 写しの台帳を確かめる**

Run: `cd /Users/mash/Desktop/draw-my-map && grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.worktrees --exclude-dir=superpowers --exclude-dir=.next --exclude-dir=.claude "AUTH_SECRET" .`
Expected: 無条件に「空なら `AUTH_SECRET`」「または `AUTH_SECRET`」と書いた行が残っていない（残るのは `AUTH_SECRET` 自体の説明、開発とテストだけと条件を書いた行、`dedicatedSecret.ts` とそのテスト、`collabConfig.test.ts`・`shareConfig.test.ts`、`shareConfig.ts`・`collabConfig.ts` の JSDoc）。

- [ ] **Step 3: 検証**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npm run verify`
Expected: 成功（文書だけの変更でも回帰が無いことの確認）。
