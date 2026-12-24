# #179 コメント通知の受信者ごとの直列呼び出しをまとめる — 実装計画

> 実装はサブエージェント駆動で行う（`AGENTS.md`）。

**Goal:** アプリ内通知の D1 呼び出しを受信者の数によらない回数にし、メールを 2 件ずつ並列に送って、コメント API の応答を短くする。

設計: [2026-12-24-comment-notify-batch.md](../specs/2026-12-24-comment-notify-batch.md)

## Global Constraints

- 設計書の「保つ振る舞い」を変えない。応答の形・エラーの種類・SQL の表定義は変えない。
- 1 文のバインド変数は受信者の数に比例させない（`json_each(?)` に JSON を 1 個渡す）。
- テストを先に書き、失敗を確かめてから実装する。D1 用の SQL は `node:sqlite` で実際に実行して確かめる。文字列の一致だけで済ませない。
- 既存のテストは、関数の置き換えに伴う書き換えだけを行い、確かめている振る舞いを弱めない。
- コミットしない（計測後にメインセッションが行う）。

## Task 0: 変更前の計測（メインセッション）

- [x] 設計書の「計測と採否」の条件で、変更前の回数と時間を測る。スクリプトはリポジトリの外に置く。

Task 1 と Task 2 は、同じ保存先の関数を足してから古い関数を消すので、1 つの実装サブエージェントが続けて行う。レビューは 2 つをまとめて受ける。

## Task 1: 保存先のまとめた読み書き

**Files:** `client/src/server/share/{shareNotificationStore,shareNotificationPrefsStore,shareUserEmailStore}.ts`、`testing/memoryShare{Notification,NotificationPrefs,UserEmail}Store.ts`、それぞれの `__tests__`、`testing/sqliteShareD1.ts`（新規。3 つの保存先のテストで使う D1 の代役）、`__tests__/handleShareNotificationPrefsApi.test.ts`（`prefsStore` の偽物に新しい関数を足す）

**Interfaces（Produces）:**

```ts
// ShareNotificationStore（insert と trimToLimit は Task 2 で使わなくなった時点で消す）
insertMany(rows: readonly ShareNotificationInsert[]): Promise<void>;
trimRecipientsToLimit(sharedMapId: string, recipientUserIds: readonly string[], limit?: number): Promise<void>;
// ShareNotificationPrefsStore
getPrefsForUsers(userIds: readonly string[]): Promise<Map<string, ShareNotificationPrefs>>;
// ShareUserEmailStore（getEmail は Task 2 で消す）
getEmails(userIds: readonly string[]): Promise<Map<string, string>>;
```

- [x] テストを書く（`share-setup.md` と同じ表定義の `node:sqlite`。D1 に合わせ、`params` が 100 個を超えたら `D1QueryError` を投げる。5 つの関数すべてを 101 件で確かめる）: 101 件の insert が 1 回の呼び出しで全件入り、`comment_id` の NULL・日本語・引用符・改行がそのまま残る。対にならないサロゲートを含む概要と `actorName` は、その部分が U+FFFD 1 文字になる。1 件でも id が重複すれば 1 件も入らない。整理は、上限ちょうどでは消さず、1 件超えたら最も古い 1 件を消し、同じ時刻は id の小さい方から消す。ほかのマップ・渡していない受信者の行は消さない。超過した 2 人と上限内の 1 人を 1 回で渡すと、超過した人だけがそれぞれ上限まで減る（D1 用とメモリ実装の両方）。`deleteByIds` は 101 件を 1 回で消す。設定は、行の無い人と値の壊れた人を含めず、ほかの人の値を返す。宛先は、行の無い人を含めない。文字列でない宛先は含めない。どの関数も空の配列では D1 を呼ばない。D1 の失敗は `D1QueryError` のまま伝わる。
- [x] メモリ実装も同じ意味にする。`failOnce`・`missingTables` を新しい関数でも使えるようにし、`insertMany` は途中で失敗しても 1 件も残さない。
- [x] 対象のテストと `npm run typecheck` が通る。

## Task 2: 通知サービスの組み替え

**Files:** `client/src/server/common/runWithConcurrency.ts`（新規）、`client/src/server/share/shareNotificationEmailDelivery.ts`（新規。メールの配信をサービスから分ける）、`client/src/server/share/shareNotificationService.ts`、Task 1 の保存先とメモリ実装（古い関数の削除）、`createShareApiDeps.ts`・`shareEmailConfig.ts`（古くなるコメント）、`__tests__/` の `shareNotificationService`・`shareNotificationStore`・`shareUserEmailStore`・`createShareApiDeps`・`handleShareApi`・`handleShareNotificationsApi`、`common/__tests__/runWithConcurrency.test.ts`（新規）

**Interfaces（Produces）:** `runWithConcurrency<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void>`。各枠が次の項目を順に取る。`run` が例外になったら新しい項目は始めず、実行中の分が終わるのを待ってから最初の例外を投げる。`ShareNotificationServiceDeps` の `prefsStore` は `getPrefs` と `getPrefsForUsers`（`upsertPrefs` は任意）、`emailDirectory` は `getEmails` を持つ型にする。

- [x] `runWithConcurrency` のテストを書く: 同時実行の最大がちょうど `limit` になる。全件を 1 回ずつ実行する。空の配列では実行しない。例外（同期的なものも含む）では新しい項目を始めず、実行中の分を待ってから伝え、未処理の拒否を出さない。
- [x] 通知サービスのテストを書く: 受信者 20 人で、アプリ内通知の保存先と設定の呼び出しが計 3 回。メールの同時実行の最大がちょうど 2 件で、全員に 1 回ずつ送られる。1 人の枠の確保・送信の失敗と例外が、ほかの人の送信を止めない。まとめた設定の取得が失敗したら全員に配信する。21 人で 1 組目の宛先の取得だけが失敗したら、1 組目には送らず、残りの 11 人には送り、投稿は成功する。21 人では、設定と宛先を 10 人・10 人・1 人の 3 回に分けて取得し、1 組目の送信中に止めた 2 組目の人には送らない。insert が失敗したら、用意した全 id を `deleteByIds` に渡し、メールを送らない。保存先の偽物は「全件を書いてから例外を投げる」形にし、補償の後に行が残らないことも確かめる。整理の失敗でも同じ。設定で全員が止めていれば insert・整理・メールを呼ばない。
- [x] 実装し、使わなくなった `insert`・`trimToLimit`・`getEmail` を消して、既存のテストを新しい関数に合わせる。
- [x] `client` で通知・コメント・共有のテストと型検査が通る。

## Task 3: 計測と文書（メインセッション）

- [x] Task 0 と同じ手順で変更後を測り、採否を決める。結果はどちらの場合もカードと設計書に記録する。
- [x] 採用なら `docs/architecture/comments.md` の通知の説明、`ROADMAP.md` の「現在地」、`docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` と同じ検査が通る。
