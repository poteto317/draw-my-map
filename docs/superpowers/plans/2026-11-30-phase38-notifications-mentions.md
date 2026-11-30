# Phase 38（098）: 変更通知・メンション Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェントで、前の Task のレビューが終わってから次へ進む。作業場所: メインのチェックアウトのブランチ `feat/phase38-notifications-mentions`（worktree 不使用）。**コミットしない**（コミットは開発ループの `commit-ja` で行う）。

**Goal:** コメントの返信・解決・再開・@メンションをアプリ内未読インボックスで関係者へ知らせる（候補098 / #70）。メール・ミュート・ポーリングは対象外。

**Architecture:** D1 に `share_notifications` を追加。コメント書込み成功後に同じリクエスト内で通知行を書き、失敗時は補償する。一覧・既読・参加者候補は owner / token 両経路の Route Handlers。クライアントは `ShareResult` の `ok` 時だけ state を差し替え、操作成否は既存 `ShareNoticeState`、永続未読は別 UI。

**Tech Stack:** Next.js App Router、Auth.js、React、TypeScript、Jest、Cloudflare D1 REST

**設計:** `docs/superpowers/specs/2026-11-30-phase38-notifications-mentions-design.md`（以下「設計」）  
**前提:** `docs/superpowers/specs/2026-11-27-phase38-comments-design.md`

## Global Constraints

- 設計が正本。食い違いに気づいたら止めて報告する。
- **TDD**: 各 Step で先にテストを足し、`npx jest <対象>` で **RED を確認してから** 実装する。
- **各 Task の終わりに** `client` で `npx tsc --noEmit` と対象テスト成功。
- 成否は `ShareResult<T>`。void 成功は使わない（L-001）。クライアントは `ok` のときだけ一覧・未読・既読を差し替える。
- Google `sub`・メールは **どの API 応答にも含めない**（L-1032）。participants は `displayName` のみ。
- 未投稿の所有者は参加者候補にもメンション解決にも載せない。
- reply/resolve の受信者は **残存コメントの `author_user_id` distinct**（actor 除く）。resolve/reopen 通知は **実遷移時のみ**。
- 通知 INSERT 失敗時: このリクエストで書いた通知行をすべて消してからコメント／ステータスを補償し `storage-error`。
- 上限は `(recipient_user_id, shared_map_id)` ごと 500 件。
- ポーリング・メール・ミュート UI・view リンクの通知 UI・ノードへ移動は作らない。
- インボックスと `ShareNoticeState` を相互クリアしない。
- 既存のコメント書込み API の応答形（value の形）は変えない。通知は別 GET。
- `comment-participants` / `notifications` / `notifications/read` は既存の **読み取り**レート枠。書込み枠はコメント投稿系のみ。
- **コミットしない。**

## 気をつける知見 ID

| ID | 要点 |
|---|---|
| L-001 | Result・補償・クライアントは ok 時のみ更新 |
| L-1032 | 表示名／userId をクライアントから受け取らない |
| L-059 | D1 モックは既存 `d1Client` 形。実環境確認項目は設計 §9 |
| L-166 | 操作 notice とインボックスを分離 |
| L-037 / L-040 | 一覧取得の世代・要求番号で古い応答を捨てる（コメント hook と同型） |

## File Map

| 領域 | ファイル |
|---|---|
| ドメイン | 新規 `shareNotification.ts`（View 型）、`parseShareMentions.ts`、`shareNotificationSummary.ts`、`shareNotificationMessages.ts`（必要なら） |
| Store | 新規 `shareNotificationStore.ts`、`testing/memoryShareNotificationStore.ts`。変更 `shareCommentStore.ts`（参加者 query が必要なら）／共有解除で通知 DELETE |
| Service | 新規 `shareNotificationService.ts`。変更 `shareCommentService.ts`（書込み後に通知委譲）、`handleShareCommentsApi.ts` または新規 `handleShareNotificationsApi.ts` |
| Routes | 新規 `.../comment-participants/route.ts`、`.../notifications/route.ts`、`.../notifications/read/route.ts`（owner + token） |
| Client | 新規 `shareNotificationsApiClient.ts`、`useShareNotifications.ts`（または controller 拡張）。変更 `CommentsControl`／`MapCommentsDialog`／`ShareCommentsPanel`、mention autocomplete 用小さなコンポーネント |
| docs | `share-setup.md`・`features.md`・`api.md`・`browser-test-cases.md`・`overview.md`・`ROADMAP.md` |

## Review Focus

1. 応答に `sub` / メールが無い。
2. 通知失敗でコメントだけ残らない（補償）。
3. 冪等 resolve で通知が増えない。
4. 既読が他マップ／他人に届かない。
5. view リンクに通知 UI が無い。

---

### Task 1: ドメイン（メンション・要約・型）

**Files:**
- Create: `client/src/domain/share/shareNotification.ts`
- Create: `client/src/domain/share/parseShareMentions.ts`
- Create: `client/src/domain/share/shareNotificationSummary.ts`
- Create: `client/src/domain/share/__tests__/parseShareMentions.test.ts`
- Create: `client/src/domain/share/__tests__/shareNotificationSummary.test.ts`

**Interfaces:**
- `ShareNotificationKind = 'reply' | 'resolve' | 'reopen' | 'mention'`
- `ShareNotificationView`（設計 §5。`sub` なし）
- `parseShareMentions(body: string, participants: { userId: string; displayName: string }[]): { userId: string; displayName: string }[]` — 最長一致・ちょうど1人のみ・同一 userId は1回
- `buildNotificationSummary(kind, actorName, bodyExcerpt?): string` — 日本語固定、UTF-16 で 120 まで

**Steps:**
- [x] 上記テストを RED
- [x] 実装して GREEN
- [x] `npx tsc --noEmit`

**完了条件:** 曖昧・最長一致・自己除外（呼び出し側で actor 除去でも、パースは重複畳み）と summary 切り詰めのテストが通る。

---

### Task 2: Notification Store + メモリ実装

**Files:**
- Create: `client/src/server/share/shareNotificationStore.ts`
- Create: `client/src/server/share/testing/memoryShareNotificationStore.ts`
- Create: `client/src/server/share/__tests__/shareNotificationStore.test.ts`（メモリ実装向け契約テスト）
- Modify: 共有解除パス（`shareService` または既存 delete shared map）で `deleteBySharedMapId` を呼ぶ。テーブル欠落（`no such table`）はコメントと同様許容。

**Interfaces:**（成功パスの永続化は **単件 `insert` のループのみ**。`insertMany` は作らない）

```ts
type ShareNotificationInsert = {
  id: string;
  sharedMapId: string;
  recipientUserId: string;
  actorUserId: string;
  actorName: string;
  kind: ShareNotificationKind;
  threadId: string;
  commentId: string | null;
  summary: string;
  createdAt: string;
};

interface ShareNotificationStore {
  insert(row: ShareNotificationInsert): Promise<void>;
  deleteByIds(ids: readonly string[]): Promise<void>;
  listForRecipient(sharedMapId: string, recipientUserId: string): Promise<ShareNotificationView[]>;
  countUnread(sharedMapId: string, recipientUserId: string): Promise<number>;
  markRead(args: {
    sharedMapId: string;
    recipientUserId: string;
    ids?: readonly string[]; // 省略または空 = 当該 map の自分宛すべて
  }): Promise<{ readIds: string[]; unreadCount: number }>;
  trimToLimit(sharedMapId: string, recipientUserId: string, limit?: number): Promise<void>;
  deleteBySharedMapId(sharedMapId: string): Promise<void>; // no such table は成功扱い
}
```

- participants: `ShareCommentStore.listParticipants(sharedMapId): Promise<{ userId: string; displayName: string }[]>`（最新 `author_name`、表示名昇順・同一名重複可）

**Steps:**
- [x] 契約テスト RED（既読: 省略/空＝全部・範囲外無視、trim 500、共有解除、`no such table` 許容）
- [x] メモリ実装 GREEN
- [x] D1 実装を追加。`meta.changes` とエラー形は既存 `d1Client` に合わせ、テストコメントに根拠を残す（L-059）

**完了条件:** メモリと D1 モックで契約が通る。共有解除がテーブル無しでも成功。

---

### Task 3: Notification Service + Comment Service 配線

**Files:**
- Create: `client/src/server/share/shareNotificationService.ts`
- Create: `client/src/server/share/__tests__/shareNotificationService.test.ts`
- Modify: `shareCommentService.ts`（create/reply/resolve/reopen 後）
- Modify: `createShareApiDeps.ts`

**Interfaces:**

```ts
// ShareNotificationService — 通知行の INSERT と、失敗時の「書いた通知の deleteByIds」までを担当。
// コメント／ステータスの補償は ShareCommentService が Result を見て行う。
notifyForReply(args: { sharedMapId; threadId; commentId; actorUserId; actorName; body }): Promise<ShareResult<void>>;
notifyForMentions(args: { sharedMapId; threadId; commentId; actorUserId; actorName; body }): Promise<ShareResult<void>>;
notifyForResolve(args: { sharedMapId; threadId; actorUserId; actorName; didTransition: boolean }): Promise<ShareResult<void>>;
notifyForReopen(/* 同上 */): Promise<ShareResult<void>>;
```

- `createThread`: 成功後に `notifyForMentions` のみ（reply 通知なし）
- `reply`: 成功後に `notifyForReply` のあと `notifyForMentions`（同一受信者でも kind 違いで 2 行可）。どちらか失敗したら通知側は自前で書いた行を消し、CommentService がコメント／空スレッドを補償
- `resolve` / `reopen`: `didTransition === false` なら通知も trim もスキップして ok

**Steps:**
- [x] サービス単体テスト RED（複数宛先の途中失敗で書いた通知が消える、冪等遷移なし、メンション曖昧は無通知で成功、**同一受信者への reply+mention が2行**、INSERT 成功後に `trimToLimit`、kind ごとに `commentId`、新規スレッドで通知失敗時は CommentService 結合で **コメントとスレッドの両方**削除）
- [x] 実装 GREEN
- [x] 書込み成功応答の形が通知導入前と同じであることを断言

**完了条件:** 設計 §4 補償と §6 受信者規則をテストで固定。

---

### Task 4: HTTP API（participants / notifications / read）

**Files:**
- Create: `handleShareNotificationsApi.ts`（または comments handler 拡張）
- Create: owner/token の `comment-participants`・`notifications`・`notifications/read` の `route.ts`
- Create: handler テスト

**Interfaces:**（設計 §5）

```ts
// GET comment-participants → { participants: { displayName: string }[] }
// GET notifications → { notifications: ShareNotificationView[]; unreadCount: number }
// POST notifications/read body { ids?: string[] }
//   → { readIds: string[]; unreadCount: number }
// ids 省略または [] → 当該 map の自分宛をすべて既読
```

**Steps:**
- [x] 未ログイン `notifications` → 401、view トークン → 404（コメントと同様）、応答に userId 文字が無いこと RED→GREEN
- [x] 未ログイン `comment-participants` → **200 で `participants: []`**（401 にしない）。ログイン時は表示名 **昇順**、同一名の重複を保持
- [x] read: 範囲外 ids 無視、**省略／空配列で全既読**
- [x] 読み取り枠のレート制限キー／分類が既存 list 系と同じであることをテストまたはコードレビューで固定

**完了条件:** Review Focus 1・4 と設計 §5 participants 契約をテストで固定。

---

### Task 5: クライアント API + hook

**Files:**
- Create: `shareNotificationsApiClient.ts`
- Create: `useShareNotifications.ts`（世代・要求番号）
- Create: テスト

**Interfaces:**

```ts
// shareNotificationsApiClient: list / markRead / listParticipants → Promise<ShareResult<...>>
// useShareNotifications({ scope, generationKey, enabled }):
//   { notifications, unreadCount, listState, notice, noticeSequence, reload, markRead, markAllRead }
// listState: idle|loading|ready|error（コメント hook と同型）
// notice: ShareNoticeState — 取得・既読の成否のみ。インボックス行はここへ載せない（L-166）
// API 呼び出し直前に操作 notice をクリア。送信前のローカル検証で止めた経路は前の notice を消さない
```

**Steps:**
- [x] `ok` 以外で state が変わらないテスト RED→GREEN
- [x] 取り込み契機: **パネル／ダイアログを開いたとき**・**手動再読み込み**・**書込み成功直後**に `reload`
- [x] 取得／既読失敗で `ShareNoticeState` error、成功時だけ一覧差し替え。インボックス操作で操作 notice を消さない／その逆もしない

**完了条件:** L-001 / L-166 クライアント契約と設計・決めたこと 9 をテストで固定。

---

### Task 6: UI（ベル・一覧・オートコンプリート）

**Files:**
- Create: `ShareNotificationsPanel.tsx`（または Popover）
- Create: `ShareMentionComposer.tsx` / autocomplete 補助（既存 composer を拡張しても可）
- Modify: `CommentsControl.tsx`・`MapCommentsDialog.tsx`・`ShareCommentsPanel.tsx`・必要なら `MapEditor.tsx` / `ShareViewer.tsx`
- Create: UI テスト

**Steps:**
- [x] 未読バッジ、**1 件既読**、すべて既読、項目クリックで threadId フォーカス
- [x] `@` で候補、注意文表示
- [x] パネルを開いたときに一覧を再取得すること
- [x] view 経路で通知 UI がマウントされないこと（既存 view テストに断言）

**完了条件:** 設計 §7。操作 notice と相互クリアしない。

---

### Task 7: ドキュメントと ROADMAP

**Files:**
- Modify: `docs/setup/share-setup.md`（DDL）
- Modify: `docs/specifications/features.md`・`api.md`
- Modify: `docs/testing/browser-test-cases.md`（通知節＋L-059 項目）
- Modify: `docs/architecture/overview.md`
- Modify: `ROADMAP.md`（098 完了、現在地、最終更新）

**Steps:**
- [x] 設計どおり文言を反映
- [x] `browser-test-cases.md` に設計 §9 の実 D1 確認 4 項目を列挙し、いずれも「実環境未実施」と明記（L-059）
- [x] `client` で `npm run verify`

**完了条件:** verify 成功。098 が ROADMAP で完了、メール／ミュートは未完了のまま（#89/#90）。

---

## 完了後

`require-feature-reviews.sh` 通過後、開発ループの refactor-srp → review → commit-ja → pr-ja … へ進む（本プラン実行中はコミットしない）。
