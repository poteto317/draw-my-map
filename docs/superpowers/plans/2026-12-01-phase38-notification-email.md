# Phase 38: コメント通知のメール配信（#89）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `feat/phase38-notification-email`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** アプリ内通知に加え、返信・解決・再開・@メンションを Resend 経由で宛先メールへ best-effort 配信する（#89）。ミュートは #90。

**Architecture:** D1 `share_user_emails` に Auth セッション由来の email を upsert。`insertForRecipients` 成功直後に宛先解決→Resend 送信。失敗・未設定はコメント／アプリ内通知の `ShareResult` を変えない。

**Tech Stack:** TypeScript、Jest、Cloudflare D1 REST、Resend HTTPS API、Next.js Auth.js

**設計:** `docs/superpowers/specs/2026-12-01-phase38-notification-email-design.md`

## Global Constraints

- 設計が正本。
- **TDD**: テスト先行、RED 確認後に実装。
- 各 Task 終わりに `client` で対象テスト成功と `npx tsc --noEmit`。
- email / `sub` を API 応答に出さない（L-1032）。リクエスト本文の email も **受理しない**（無視）。
- メール・upsert 失敗をコメント／通知の成否に混ぜない（L-001 境界）。
- `emailDirectory` / `emailSender` 未注入または未設定 → 送信 skip。
- メール内リンクは `{publicOrigin}/share/{token}` のみ。取れなければリンク行省略。
- 通知 INSERT 失敗→`deleteByIds` 補償のあとでは **send しない**。
- 共有解除で `share_notifications` は消すが `share_user_emails` は **消さない**（削除コードを足さない）。
- ミュート UI・新公開 API は作らない。
- **コミットしない。**

## 気をつける知見 ID

| ID | 要点 |
|---|---|
| L-001 | メール／upsert は best-effort。コメント＋アプリ内通知の Result と分離 |
| L-1032 | email は Auth セッションのみ。クライアント本文から取らない |
| L-203 | 「アプリ内のみ」「メールは #89」表記と `.env.example` / share-setup を同変更で揃える |
| L-059 | Resend は fetch モック。実環境送信は AQ で未実施と書く |

## File Map

| 領域 | ファイル |
|---|---|
| Email sender | 新規 `client/src/server/share/resendEmailSender.ts` + test |
| Email directory | 新規 `shareUserEmailStore.ts`、`testing/memoryShareUserEmailStore.ts` + test |
| Config | 変更 `shareConfig.ts`（EMAIL_* 読取）、`.env.example` |
| Notification service | 変更 `shareNotificationService.ts`（送信フック）、deps・tests |
| Upsert wiring | 変更 `createShareApiDeps.ts`（session/commenter 時 upsert） |
| メール内リンク | DB は `tokenHash` のみのため平文再構築しない。`insertForRecipients` / notify 系に任意の `shareUrl?: string \| null`（絶対 URL）を渡し、トークン経路の API だけが知っている平文 token から組み立てる。所有者経路や不明時は `null`（リンク行省略） |
| docs | share-setup 4.1b、features、ROADMAP、overview、browser AQ、README、親設計注記 |

## Review Focus

1. send 失敗でも通知 Result が ok のまま。
2. 応答に email が無い。
3. 未設定時 no-op。
4. 文書の #89 表記が揃う。

---

### Task 1: Resend sender

**Files:**
- Create: `client/src/server/share/resendEmailSender.ts`
- Create: `client/src/server/share/__tests__/resendEmailSender.test.ts`

**Interfaces:**
- `EmailSendResult = { ok: true } | { ok: false; reason: string }`
- `createResendEmailSender({ apiKey, from, fetchImpl, enabled? }): { send(input: { to; subject; text }): Promise<EmailSendResult> }`
- 未設定（apiKey/from 空、または enabled===false）→ `send` はネットワークせず `{ ok: true }`（no-op）
- 非 2xx → `{ ok: false }`（throw しない）

**Steps:**
- [x] テスト RED（成功 2xx・401・ネットワーク失敗・未設定 no-op の 4 ケース）
- [x] 実装 GREEN
- [x] `npx tsc --noEmit`

---

### Task 2: share_user_emails store

**Files:**
- Create: `client/src/server/share/shareUserEmailStore.ts`
- Create: `client/src/server/share/testing/memoryShareUserEmailStore.ts`
- Create: `client/src/server/share/__tests__/shareUserEmailStore.test.ts`

**Interfaces:**
- `ShareUserEmailStore { upsert({ userId, email, updatedAt }): Promise<void>; getEmail(userId): Promise<string | null> }`
- Cloudflare 実装は既存 D1 client の query 形に合わせる
- memory 実装で単体テスト

**Steps:**
- [x] RED → GREEN → tsc

---

### Task 3: insertForRecipients から best-effort 送信

**Files:**
- Modify: `shareNotificationService.ts` + `shareNotificationService.test.ts`

**Interfaces（追加 deps）:**
- `emailDirectory?: Pick<ShareUserEmailStore, 'getEmail'>`
- `emailSender?: { send(...): Promise<EmailSendResult> }`
- notify / `insertForRecipients` 引数に `shareUrl?: string | null`（絶対 URL。無ければリンク行省略）

**Steps:**
- [x] テスト RED:
  - 通知成功後、recipient ごとに send 1 回（件名あり・text に `buildNotificationSummary` と同じ要約・`sub`/他人 email 無し）
  - `shareUrl` あり → text にその URL／なし・null → リンク行なし
  - getEmail null → send しない
  - send `{ ok:false }` でも insert 結果 ok
  - send が throw／reject しても insert 結果 ok
  - 未注入 → send なし
  - INSERT 失敗→補償後は send を呼ばない
- [x] 実装
- [x] tsc

---

### Task 4: wiring（config・upsert・deps）

**Files:**
- Modify: `shareConfig.ts`、`createShareApiDeps.ts`
- Modify: `createShareApiDeps` 経由でマップ／コメント／通知の各 handle が使う `getSession` / `getCommenter`（upsert はここ集約）
- Modify: `client/.env.example`
- 確認のみ: 共有解除パスが `share_user_emails` を DELETE しない

**Steps:**
- [x] `getSession`（所有者: マップ・コメント・通知 API）成功時に upsert
- [x] `getCommenter`（トークン経路コメント）成功時にセッション email を読んで upsert（commenter 型には email を載せない）
- [x] notification service に directory・sender を注入
- [x] トークン経路のコメント書込みから notify へ `shareUrl`（`{publicOrigin}/share/{token}`）を渡す。所有者経路は渡さない（リンク省略）
- [x] テスト: upsert 失敗でも API Result ok／リクエスト本文の email を無視／一覧・participants・コメント／通知応答に email・`sub` 無し／解除が `share_user_emails` を消さない
- [x] tsc

---

### Task 5: 文書・ROADMAP

**Files:** 設計 §7 一覧 + 親設計注記

**Steps:**
- [x] #89 実装済み・残り見送り #90
- [x] share-setup 4.1b DDL + EMAIL_* 表
- [x] AQ: 実環境 Resend 未実施
- [x] `npm run verify`（client）

---

## 完了条件

- 全 Task 完了、`client` で `npm run verify` 成功
- 設計の非目標を破っていない
- **コミットしていない**
