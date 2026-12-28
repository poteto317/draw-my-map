# 共同編集セッションに利用者ごとの件数・保存量の上限を設ける 実装プラン

**Goal:** `localMapId` の 128 文字上限と、所有者ごとの未終了数・直近 24 時間開始数・保持成果物数の上限を D1 単一 SQL で原子的に適用し、超過時に HTTP 409 と画面への理由表示を行う。上限の値と理由は正本 `docs/setup/share-setup.md` §4.4 に記録する（かんばん #208）。

**設計書:** [2026-12-28-collab-session-limits.md](../specs/2026-12-28-collab-session-limits.md)

## Global Constraints

- 上限値・エラーコード・判定条件・結果処理は設計書 §1〜§3 に従う（重複記載せず参照する）。
- 追加のテーブルやマイグレーションは行わない。`collab-worker/` は変更しない。
- `domain/collab/collabLimits.ts` は `server/`・React・DOM に依存しない純粋定数のみとする（`npm run test:layers` を通す）。
- 上限の値と理由の正本は `docs/setup/share-setup.md` §4.4 とし、他文書には値を書き写さずリンクのみを置く（L-355）。
- 文書内の番号は必ず「かんばん #N」「GitHub PR #M」で区別する（L-7654。かんばん #230 と GitHub PR #230 の衝突に注意）。
- TDD: 各タスクでテストを先に書いて RED を確認してから実装し GREEN にする。
- 実装はタスクごとに新しいサブエージェントが行い、別のサブエージェントで二段階レビュー（仕様適合・品質）を行う。コミットはしない。

## Task 1: ドメイン定数・HTTP ステータス・画面メッセージ

**Files:**
- 新規: `client/src/domain/collab/collabLimits.ts`
- 新規: `client/src/domain/collab/__tests__/collabLimits.test.ts`
- 変更: `client/src/domain/collab/collabOperationMessages.ts`
- 変更: `client/src/domain/collab/__tests__/collabOperationMessages.test.ts`
- 変更: `client/src/server/collab/collabResponses.ts`
- 確認/変更: `client/src/server/collab/__tests__/collabResponses.test.ts`（存在すれば追記、無ければ `handleCollabApi.test.ts` で 409 を検証）

- [ ] **RED**: `collabLimits.test.ts` に `COLLAB_LIMITS.localMapId === SHARE_LIMITS.localMapId`（128）および各上限値（5 / 20 / 24h / 200）・`COLLAB_QUOTA_EXCEEDED === "quota-exceeded"` のテストを書く。`collabOperationMessages.test.ts` に `COLLAB_QUOTA_EXCEEDED` が専用文言（誤った回復手段だけを案内しない設計書 §2 の文言）を返すテストを追加する。
- [ ] **GREEN**:
  - `client/src/domain/collab/collabLimits.ts` に設計書 §1 の `COLLAB_LIMITS` と `COLLAB_QUOTA_EXCEEDED` を追加する。
  - `client/src/domain/collab/collabOperationMessages.ts` に `case COLLAB_QUOTA_EXCEEDED:` を追加する。
  - `client/src/server/collab/collabResponses.ts` の `STATUS_BY_REASON` に `[COLLAB_QUOTA_EXCEEDED]: 409` を追加する。
- [ ] 検証: `client/` で `npx jest src/domain/collab/__tests__/collabLimits.test.ts src/domain/collab/__tests__/collabOperationMessages.test.ts` と `npm run test:layers` が通ること。

## Task 2: `CollabStore` の予備チェック・原子的 `insertSession` と実 SQLite テスト

**Files:**
- 変更: `client/src/server/collab/collabStore.ts`
- 変更: `client/src/server/collab/testing/memoryCollabStore.ts`
- 変更: `client/src/server/collab/__tests__/collabStore.test.ts`
- 新規: `client/src/server/collab/__tests__/collabQuota.test.ts`
- 変更（既存テスト追随）: `client/src/server/share/__tests__/handleShareApi.test.ts`（`sharedRooms()` で同一 `ownerUserId`・`localMapId` の未終了行を複数入れる箇所を、`localMapId` 分離またはテスト専用投入関数へ修正）

- [ ] **RED**:
  - `collabStore.test.ts` を新契約（`insertSession` が `"inserted" | "already-exists" | "quota-exceeded" | "blocked"` を返し、throw しないこと）と `checkStartQuota` のテストへ更新する。`"inserted"` 時は原因判別 `SELECT CASE` を呼ばないこと、0 行時のみ 2 クエリ目を実行すること、および新 `insertSession` の SQL バインド配列を検証する。
  - `collabQuota.test.ts` を新規作成し、`createMemoryCollabStore` と実 `node:sqlite`（`createCloudflareCollabStore`）の両方で以下を検証する:
    - 未終了 `openSessionsPerOwner`: 5 件ちょうど成功、6 件目と 5 件目競合の同時開始（`Promise.all`）で 1 件 `"inserted"`・1 件 `"quota-exceeded"`。`status = 'ended' AND disconnect_pending = 1` を含み、`disconnect_pending = 0` や `failed` は含まないこと。
    - 直近 24 時間 `sessionsPerDayPerOwner`: 20 件ちょうど成功、21 件目と同時開始で超過、`failed` 行を含むカウント、24 時間境界ちょうど（`created_at === windowStartIso` はカウント対象）と 1 ms 前の境界外で復帰
    - 保持成果物 `retainedArtifactsPerOwner`: 200 件ちょうど成功、201 件目と同時開始で超過（`artifact_r2_key IS NULL` は数えない）
    - 同一マップ同時開始: 1 件 `"inserted"`・1 件 `"already-exists"`
    - 優先順位: 同一マップ未終了かつ満枠のとき `"already-exists"` が `"quota-exceeded"` より優先されること
    - 所有者分離: 所有者 A が満枠でも所有者 B は `"inserted"`
    - `shared_map_id` が `collab_closing = 1` のときは `"blocked"` が最優先されること（両ストア共通）
    - `shared_maps` の不在・所有者不一致・`local_map_id` 不一致（L-959 の所属検証）のとき `"blocked"` が最優先されること（`node:sqlite` / `createCloudflareCollabStore` 専用）
    - `checkStartQuota`: 3 上限すべて未満で `true`、いずれか到達で `false`
- [ ] **GREEN**:
  - `client/src/domain/collab/collabSessionWindow.ts` に純粋関数 `export function computeWindowStartIso(createdAt: string, fallbackMs: number): string`（`Date.parse(createdAt)` が有限ならその値、非有限なら `fallbackMs` を基準に `COLLAB_LIMITS.sessionWindowMs` を引いた ISO 文字列を返す）を置く。
  - `collabStore.ts` に `CollabInsertSessionResult`、`checkStartQuota`、単一 SQL（設計書 §3 の 5 条件＋0 行時の原因判別 `SELECT CASE ...`）による `insertSession` を実装する（`windowStartIso` 省略時は `computeWindowStartIso(row.createdAt, Date.now())` を呼ぶ）。
  - `memoryCollabStore.ts` に同じ 5 条件・優先順位で `checkStartQuota` と同期チェック付き `insertSession` を実装する（`computeWindowStartIso` を `@/domain/collab/collabSessionWindow` から再利用する）。
  - `handleShareApi.test.ts` の `sharedRooms()` を修正する（必要なら `createdAt` も有効な ISO 文字列に揃える）。
- [ ] 検証: `client/` で `npx jest src/server/collab/__tests__/collabStore.test.ts src/server/collab/__tests__/collabQuota.test.ts src/server/share/__tests__/handleShareApi.test.ts` が通ること。

## Task 3: `collabService.ts` の入力長チェック・予備チェック・結果分岐と API/UI 経路テスト

**Files:**
- 変更: `client/src/server/collab/collabService.ts`
- 変更: `client/src/server/collab/__tests__/collabService.test.ts`
- 変更: `client/src/server/collab/__tests__/handleCollabApi.test.ts`
- 変更/確認: `client/src/server/share/__tests__/shareService.ownerCheck.test.ts`
- 確認/変更: `client/src/services/collab/__tests__/collabSessionRuntime.test.ts`（`quota-exceeded` の画面通知文言テストを追加）

- [ ] **RED**:
  - `collabService.test.ts` に以下を追加:
    - `localMapId` 128 文字（ASCII および絵文字サロゲートペアの 128 コードポイント）は開始成功、129 文字は `invalid-request` かつ D1・R2 呼び出し 0 回
    - `checkStartQuota` が `false` のとき `resolveSeedUpdate`（R2 読込）を呼ばずに `{ ok: false, reason: "quota-exceeded" }` を返す
    - 満枠時も `already-exists`・不正 `sharedMapId`・`not-found` が `checkStartQuota` より先に返ること（`checkStartQuota` 未呼び出しの確認）
    - `nowIso()` が 1 回だけ呼ばれ、同じ `createdAt`・`windowStartIso` が `checkStartQuota`・`insertSession`・`addParticipant` へ渡ること
    - `nowIso()` が非有限文字列を返す場合に `nowMs()` 基準で `windowStartIso` が算出されること
    - `insertSession` の戻り値 `"already-exists"` → `"already-exists"`、`"quota-exceeded"` → `"quota-exceeded"`、`"blocked"` → `"storage-error"` かつ `room.seed` を呼ばない
    - 未認証要求が `unauthenticated` を返し、上限件数や `checkStartQuota` を呼ばない
  - `handleCollabApi.test.ts` に、`quota-exceeded` が HTTP 409 と `Cache-Control: private, no-store` を返すテスト、および `localMapId` 129 文字が HTTP 400 を返すテストを追加する。
  - `collabSessionRuntime.test.ts` に、`startSession` が `{ ok: false, reason: "quota-exceeded" }` を返したときに画面通知へ設計書 §2 の専用文言が渡るテストを追加する。
- [ ] **GREEN**:
  - `collabService.ts` の `startSession` を設計書 §3 の実行順序（1〜7）に沿って更新する（`windowStartIso` 算出は `computeWindowStartIso(createdAt, nowMs())` を再利用する）。
  - 既存の `collabService.test.ts` / `handleCollabApi.test.ts` / `shareService.ownerCheck.test.ts` で新しい `insertSession` 戻り値（`"inserted"` 等）に合わせて必要な箇所を更新する。
- [ ] 検証: `client/` で対象 Jest テスト群がすべて通ること。

## Task 4: 文書とロードマップの更新

**Files:**
- 変更: `docs/setup/share-setup.md`
- 変更: `docs/specifications/features.md`
- 変更: `ROADMAP.md`
- 変更: `docs/roadmap-history.md`

- [ ] `docs/setup/share-setup.md` §4.4 の保存量の説明に、正本として以下を追記する:
  - `localMapId` 128 文字（Unicode コードポイント単位）、所有者ごとの未終了 5 件・直近 24 時間開始 20 件（`failed` 含む）・保持成果物 200 件の上限値とそれぞれの理由
  - 上限超過時は HTTP 409 `quota-exceeded` を返し、画面に理由を表示すること
  - 古い成果物（R2）と終了済みルーム文書（Durable Object）の削除機能は別カード「かんばん #230（GitHub PR #230＝かんばん #209 とは別）」へ分離したこと
- [ ] `docs/specifications/features.md` 41.1 章に、上限の値を書き写さず `docs/setup/share-setup.md` §4.4 への短いリンクだけを追記する（L-355）。
- [ ] `ROADMAP.md` の「現在地」1 行目（かんばん #210 の行）を、かんばん #208 の要約と `docs/setup/share-setup.md` §4.4 へのリンクだけに置き換える（「最終更新」は `2026-12-28` のまま）。チェックボックスと他行は変更しない。
- [ ] `docs/roadmap-history.md` の「改善と検証の記録」先頭に、外した「かんばん #210（GitHub PR #236）」の行を移す（L-7654。相対リンクから先頭の `docs/` を除き `development/developer-guide.md#14-github-actions-とローカル検証` にする。既存の行は書き換えない）。

## 最終検証

- [ ] `git diff --check` が成功すること。
- [ ] `client/` で `npm run verify`（`tailwind:scan`・`lint --max-warnings 0`・`test:layers`・`typecheck`・`jest --runInBand`・`next build`）が成功すること。
- [ ] `node -v` の版を控える。
