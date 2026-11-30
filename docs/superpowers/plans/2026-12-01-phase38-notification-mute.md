# Phase 38: コメント通知のミュート・配信設定（#90）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `feat/phase38-notification-mute`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** 利用者がコメント通知を全部ミュート／種類別 off／メールのみ off できるようにする（#90）。配信頻度・ダイジェストは非目標。

**Architecture:** D1 `share_notification_prefs`（user 単位）。`insertForRecipients` で INSERT 前に prefs ゲート（muted_all／kind）。メールは既存 best-effort の直前に `email_enabled` も見る。GET／PATCH `notification-prefs`（owner＋token comment）。UI は `ShareNotificationsPanel` 内の設定節。

**Tech Stack:** TypeScript、Jest、Cloudflare D1 REST、Next.js Auth.js、React

**設計:** `docs/superpowers/specs/2026-12-01-phase38-notification-mute-design.md`

## Global Constraints

- 設計が正本。
- **TDD**: テスト先行、RED 確認後に実装。
- 各 Task 終わりに `client` で対象テスト成功と `npx tsc --noEmit`。
- API 入出力の prefs は **boolean**。DB は INTEGER 0/1（サーバ内変換のみ）。
- 未知キー・`email`・`sub` は `hasOnlyKeys` で invalid-request（無視しない）。応答に email／`sub` を出さない（L-1032）。
- prefs 未注入・getPrefs null／throw → **配信する**（黙ってミュートしない。L-001）。
- メールは引き続き best-effort（コメント／アプリ内通知の Result に混ぜない）。
- PATCH は単一 upsert（L-862）。
- 共有解除で `share_notification_prefs` を **DELETE しない**。
- ダイジェスト・頻度 UI／列は作らない。
- **コミットしない。**

## 気をつける知見 ID

| ID | 要点 |
|---|---|
| L-001 | prefs 読取失敗・未注入は配信側。メール境界は #89 のまま |
| L-1032 | prefs API に email／sub を出さない・受け取らない |
| L-862 | prefs 保存は `INSERT … ON CONFLICT DO UPDATE` |
| L-203 | 「ミュートは #90」「見送り残り」表記を同変更で揃える |
| L-166 | prefs notice とコメント ShareNotice を相互クリアしない |
| L-059 | D1 実確認は AQ で未実施と書く |

## File Map

| 領域 | ファイル |
|---|---|
| Domain prefs 型 | 新規または `shareNotification.ts` 近傍に `ShareNotificationPrefs`（boolean 6 フィールド）と default／parse |
| Prefs store | 新規 `shareNotificationPrefsStore.ts`、`testing/memoryShareNotificationPrefsStore.ts` + test |
| Notification service | 変更 `shareNotificationService.ts`（ゲート）、deps・tests |
| API handler | 変更または新規 `handleShareNotificationPrefsApi.ts`（GET／PATCH）、tests |
| Routes | 新規 `app/api/share/maps/[id]/notification-prefs/route.ts` と `view/[token]/notification-prefs/route.ts` |
| Wiring | 変更 `createShareApiDeps.ts` / `ShareApiDeps`（prefsStore 注入） |
| Client API | 変更 `shareNotificationsApiClient.ts`（get／patch prefs） |
| Hook | 変更 `useShareNotifications.ts`（または小さな専用フック）で prefs load／save |
| UI | 変更 `ShareNotificationsPanel.tsx` + Control 配線 + tests |
| docs | share-setup 4.1c、features、ROADMAP、overview、browser AQ、README、親／#89 設計注記 |

## Review Focus

1. muted_all／kind off で INSERT も send も無い。
2. email_enabled=0 で INSERT あり・send 無し。
3. getPrefs 失敗でも両方配信。
4. 応答・PATCH に email／sub 無し。
5. 文書で #90 完了・Phase 38 見送り残りなし。

---

### Task 1: Domain prefs 型と default／parse

**Files:**
- Create or Modify: `client/src/domain/share/shareNotificationPrefs.ts`（型・`DEFAULT_SHARE_NOTIFICATION_PREFS`・boolean パース／部分パース）
- Create: `client/src/domain/share/__tests__/shareNotificationPrefs.test.ts`

**Interfaces:**
```ts
export type ShareNotificationPrefs = {
  mutedAll: boolean;
  emailEnabled: boolean;
  replyEnabled: boolean;
  resolveEnabled: boolean;
  reopenEnabled: boolean;
  mentionEnabled: boolean;
};
export const DEFAULT_SHARE_NOTIFICATION_PREFS: ShareNotificationPrefs;
/** PATCH 本文から許可キーだけ。未知キーや非 boolean は失敗 */
export function parseShareNotificationPrefsPatch(body: unknown): ShareResult<Partial<ShareNotificationPrefs>>;
export function kindEnabled(prefs: ShareNotificationPrefs, kind: ShareNotificationKind): boolean;
/** !mutedAll && kindEnabled(kind) */
export function shouldDeliverInApp(prefs: ShareNotificationPrefs, kind: ShareNotificationKind): boolean;
/** shouldDeliverInApp && emailEnabled（muted／kind off なら email も false） */
export function shouldDeliverEmail(prefs: ShareNotificationPrefs, kind: ShareNotificationKind): boolean;
```

**Steps:**
- [x] RED: default・kindEnabled・muted_all 優先・email のみ off（in-app true / email false）・不正 PATCH
- [x] GREEN → `npx tsc --noEmit`

---

### Task 2: prefs store（memory + D1）

**Files:**
- Create: `client/src/server/share/shareNotificationPrefsStore.ts`
- Create: `client/src/server/share/testing/memoryShareNotificationPrefsStore.ts`
- Create: `client/src/server/share/__tests__/shareNotificationPrefsStore.test.ts`

**Interfaces:**
```ts
export type ShareNotificationPrefsStore = {
  getPrefs(userId: string): Promise<ShareNotificationPrefs | null>;
  upsertPrefs(userId: string, patch: Partial<ShareNotificationPrefs>, updatedAt: string): Promise<ShareNotificationPrefs>;
};
```
- Cloudflare: SELECT／`INSERT … ON CONFLICT DO UPDATE`（送られた列だけ更新。未送列は既存 or DEFAULT）
- memory で単体テスト

**Steps:**
- [x] RED ケース列挙:
  - getPrefs: 行無し → null
  - upsert 新規 → 全 DEFAULT＋patch 反映
  - 部分更新: 送ったキーだけ変わり、省略キーは既存維持
  - 同一 user の上書き（2 回 upsert）
- [x] GREEN → tsc

---

### Task 3: insertForRecipients に prefs ゲート

**Files:**
- Modify: `shareNotificationService.ts` + `shareNotificationService.test.ts`
- Modify: `createShareApiDeps.ts`（prefsStore 任意注入）

**Interfaces（追加 deps）:**
- Service: `prefsStore?: Pick<ShareNotificationPrefsStore, 'getPrefs'>`（未注入 → ゲート no-op＝すべて配信）
- `ShareApiDeps.prefsStore?: ShareNotificationPrefsStore`（**フル型**。Task 3 で型と get 注入を足す。Task 4 は同じ deps の `upsertPrefs` を使う）
- INSERT 前ゲートと **メール直前の prefs 再取得**の両方で Task 1 の `shouldDeliverInApp` / `shouldDeliverEmail` を使う（設計 §5。INSERT 時キャッシュだけでメール判定しない）

**Steps:**
- [x] テスト RED:
  - muted_all → INSERT 0・send 0
  - kind off（例 reply）→ その kind のみ skip
  - email_enabled=0 → INSERT あり・send 無し
  - INSERT 後・send 前に prefs を再取得し、その時点で muted／kind off なら send しない（再取得をモックで検証）
  - prefs null → 従来どおり両方
  - getPrefs throw → 両方配信（L-001）
  - INSERT 失敗補償後は send なし（既存回帰）
- [x] 実装
- [x] tsc

---

### Task 4: GET／PATCH notification-prefs API

**Files:**
- Create: `handleShareNotificationPrefsApi.ts` + test
- Create: routes under maps/[id] and view/[token]
- Modify: 必要なら wiring のみ（`ShareApiDeps.prefsStore` は Task 3 で追加済み）

**Interfaces:**
- GET → `{ ok: true, value: ShareNotificationPrefs }`（行無しは DEFAULT）
- PATCH 成功 → `{ ok: true, value: ShareNotificationPrefs }`（`upsertPrefs` が返すフル prefs・boolean）
- Body 検証は Task 1 の `parseShareNotificationPrefsPatch` を使い、失敗は `invalid-request`（handler で許可キーを再実装しない）
- セッション user のみ更新（userId は Auth から。body に userId キーは無い）
- 認証必須（notifications と同型 `requireActor: true`）
- view 権限は既存どおり拒否
- レート制限・scope ヘッダは既存 notifications ハンドラと同型
- ストア失敗は `storage-error`（設計 §1）

**Steps:**
- [x] RED（owner 経路と token comment 経路の両方）:
  - 未認証 → unauthenticated
  - 未知キー／非 boolean／`email`／`sub` → invalid-request（parse 経由）
  - 他人 userId を body で指定できない（キー拒否）
  - GET／PATCH 成功応答に email／sub が無い。PATCH `value` はフル prefs
  - ストア失敗 → storage-error
  - view 権限トークン → 既存どおり拒否
- [x] GREEN → tsc

---

### Task 5: Client API・hook・UI

**Files:**
- Modify: `shareNotificationsApiClient.ts` + tests
- Modify: `useShareNotifications.ts` および／または小型 prefs フック + tests
- Modify: `ShareNotificationsPanel.tsx`・`ShareNotificationsControl.tsx` + tests
- messages 定数を追加

**Interfaces:**
```ts
// client
getNotificationPrefs(scope): Promise<ShareResult<ShareNotificationPrefs>>
patchNotificationPrefs(scope, patch: Partial<ShareNotificationPrefs>): Promise<ShareResult<ShareNotificationPrefs>>
// hook（例）
prefs: ShareNotificationPrefs | null
prefsLoading: boolean
savePrefs(patch: Partial<ShareNotificationPrefs>): Promise<void>
// Panel props 追加
prefs: ShareNotificationPrefs | null
prefsLoading: boolean
onChangePrefs: (patch: Partial<ShareNotificationPrefs>) => void | Promise<void>
```

**Steps:**
- [x] RED: トグル極性（§7 表）・保存コールバック（`onChangePrefs`）
- [x] RED: **読み込み中**の状態表示／notice（sequence）と **保存失敗** notice
- [x] RED: prefs notice とコメント ShareNotice が相互クリアしない（L-166）— 既存の notice 分離テスト方針に合わせる
- [x] GREEN → tsc

---

### Task 6: 文書・ROADMAP・解除回帰

**Files:** 設計 §8 一覧 + 親設計／#89 注記
- Modify: `createShareApiDeps.test.ts`（解除が prefs を消さない）

**Steps:**
- [x] #90 実装済み・Phase 38 見送り残りなし
- [x] share-setup 4.1c DDL
- [x] AQ: 実 D1 prefs 未実施
- [x] 解除が `share_notification_prefs` を DELETE しない
- [x] `npm run verify`（client）

---

## 完了条件

- 全 Task 完了、`client` で `npm run verify` 成功
- 設計の非目標を破っていない
- **コミットしていない**
