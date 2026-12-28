# 共同編集セッションに利用者ごとの件数・保存量の上限を設ける（かんばん #208）

## 背景

- 共同編集の `startSession` が拒否しているのは、同じ所有者・同じ `localMapId` の未終了セッションだけである。所有者全体の未終了数、一定期間の開始数、保持成果物数、および `localMapId` の長さに上限が無い。
- 共有側の上限（かんばん #129、`SHARE_LIMITS`）は共同編集に適用されていない。
- 終了時の成果物はセッションごとに R2 へ保存され、終了したルームの文書も Durable Object に残る。頻度の制限（`COLLAB_RATE_LIMIT`）はプロセス内で 1 利用者 1 分 60 回だけである。
- ログインした 1 人が `localMapId` を変えながら開始・終了を繰り返して保存量を増やし続けられる。Durable Objects の Free プランの保存量は合計 5 GB（戻らない）であり、使い切ると全利用者の共同編集に影響する（`docs/setup/share-setup.md` §4.4）。

## 目的

1. `localMapId` に共有と同じ 128 文字の上限を掛ける。
2. 所有者ごとの未終了セッション数・直近 24 時間の開始数・保持成果物数に上限を設け、同時の要求でも超えない形で D1 上で原子的に判定する。
3. 上限超過時は HTTP 409 と理由を返し、画面に理由を表示する。
4. 上限の値と理由を `docs/setup/share-setup.md` に記録する。
5. 古い成果物（R2）と終了済みルーム文書（Durable Object）の削除機能は範囲が大きいため別カード（かんばん #230）へ分離する。

## 要件

### 1. 上限値と定数（`client/src/domain/collab/collabLimits.ts`）

```ts
/** 件数は所有者単位。文字数は Unicode コードポイント単位。 */
export const COLLAB_LIMITS = {
  localMapId: 128,
  openSessionsPerOwner: 5,
  sessionsPerDayPerOwner: 20,
  sessionWindowMs: 24 * 60 * 60 * 1000,
  retainedArtifactsPerOwner: 200,
} as const;

export const COLLAB_QUOTA_EXCEEDED = "quota-exceeded";
```

- `localMapId` は `SHARE_LIMITS.localMapId` と同じ **128 文字（Unicode コードポイント単位）**。空文字・非文字列・超過は `{ ok: false, reason: "invalid-request" }`（HTTP 400）。D1 参照や R2 読込より前に拒否する（L-003）。
- `openSessionsPerOwner`: **5 件**（`status IN ('creating', 'active') OR disconnect_pending = 1`）。通常利用で同時に複数のマップを共同編集する余裕を残しつつ、1 人による同時ルーム占有を防ぐ。
- `sessionsPerDayPerOwner`: **20 件 / 24 時間**（`created_at >= windowStartIso`、`status` を問わず全行をカウント）。`failed` を含めることで、開始失敗連打による D1 行増殖も防ぐ。
- `retainedArtifactsPerOwner`: **200 件**（`artifact_r2_key IS NOT NULL`）。古い成果物・終了済みルーム文書の削除（かんばん #230）が入るまで、1 人が無限に R2 成果物・DO 文書を積み上げられないようにする。

### 2. HTTP ステータスと画面表示

- 上限超過時の API reason は `COLLAB_QUOTA_EXCEEDED`（`"quota-exceeded"`）。
- `client/src/server/collab/collabResponses.ts` の `STATUS_BY_REASON` に `[COLLAB_QUOTA_EXCEEDED]: 409` を追加する（共有 API の `SHARE_QUOTA_EXCEEDED` と一致）。
- `client/src/domain/collab/collabOperationMessages.ts` に専用文言を追加する:
  - `"共同編集セッションの上限（同時進行数・24時間の開始数・保持成果物数のいずれか）に達したため開始できません。進行中のセッションの終了や時間をおいた再試行で解消しない場合は、管理者に連絡してください。"`
  - （保持成果物数の上限は削除機能〔かんばん #230〕が未実装のため、セッション終了や時間経過では解消しない。誤った回復手段だけを案内しない文言とする。）
- 既存の `collabSessionRuntime.ts` の `publishFailure` → `collabOperationFailureMessage` → `publishShareError` 経路で画面通知へ表示される。
- 所有者確認（`requireOwner`）を最初に行い、未認証時に他人の件数を漏らさない。

### 3. D1 単一 SQL での原子的判定（L-003, L-038, L-959）

追加のテーブルやマイグレーションは不要とする。既存の `collab_sessions` テーブルに対して判定を行う。

- `windowStartIso` の算出:
  - `createdAt = nowIso()` に対し、`Date.parse(createdAt)` が有限ならその値、そうでなければ `nowMs()` を基準時刻とし、`new Date(baseMs - COLLAB_LIMITS.sessionWindowMs).toISOString()` を求める。
  - `CollabStore` インターフェース:
    - `CollabInsertSessionResult = "inserted" | "already-exists" | "quota-exceeded" | "blocked"`
    - `checkStartQuota(ownerUserId: string, windowStartIso: string): Promise<boolean>`: `findOpenByOwnerAndLocalMapId` および `sharedMapId` 検証の後・`resolveSeedUpdate` の前に呼ぶ予備チェック（不要な R2 読込・Yjs エンコードを回避）。3 つの件数上限のいずれも未満のときだけ `true`。
    - `insertSession(row: CollabSessionRow, windowStartIso?: string): Promise<CollabInsertSessionResult>`: 単一 SQL の `INSERT INTO collab_sessions (...) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ... RETURNING id` で以下 5 条件をすべて `AND` で評価する（`windowStartIso` は既存テスト等の 1 引数呼び出しとの互換性確保のため省略可。省略時は `client/src/domain/collab/collabSessionWindow.ts` の純粋関数 `computeWindowStartIso(row.createdAt, Date.now())` で算出し、`Date.parse(row.createdAt)` が非有限なら `Date.now()` 基準とする。`collabService` は常に `computeWindowStartIso(createdAt, nowMs())` を明示的に渡す）:
      1. `(? IS NULL OR EXISTS (SELECT 1 FROM shared_maps WHERE id = ? AND owner_user_id = ? AND local_map_id = ? AND collab_closing = 0))`
      2. `NOT EXISTS (SELECT 1 FROM collab_sessions WHERE owner_user_id = ? AND local_map_id = ? AND (status IN ('creating', 'active') OR disconnect_pending = 1))`
      3. `(SELECT COUNT(*) FROM collab_sessions WHERE owner_user_id = ? AND (status IN ('creating', 'active') OR disconnect_pending = 1)) < ?`
      4. `(SELECT COUNT(*) FROM collab_sessions WHERE owner_user_id = ? AND created_at >= ?) < ?`
      5. `(SELECT COUNT(*) FROM collab_sessions WHERE owner_user_id = ? AND artifact_r2_key IS NOT NULL) < ?`
    - `RETURNING id` が 1 行返れば `"inserted"`。0 行だった場合のみ原因判別用の `SELECT CASE ... END AS reason` を 1 回実行し、次の優先順位で返す（L-001, L-002）:
      1. `shared_map_id` が指定されているのに有効な `shared_maps` 行が無い（または `collab_closing = 1`） → `"blocked"`
      2. 同一所有者・同一 `local_map_id` の未終了行がある → `"already-exists"`
      3. 3 つの件数上限のいずれかに達している → `"quota-exceeded"`
      4. その他 → `"blocked"`
    - `createMemoryCollabStore` は `shared_maps` テーブルを持たないため、条件 1 は `row.sharedMapId !== null && closing.has(row.sharedMapId)` を `"blocked"` として判定し、条件 2〜5 は D1 と同じ定義・優先順位で同期チェック＋挿入を行う。
    - 既存テストで 1 行ずつ種データを投入する箇所（`handleShareApi.test.ts` の `sharedRooms()` 等、同じ `ownerUserId`・`localMapId` の未終了行を意図的に複数入れる箇所）は、テスト内で `localMapId` を分けるか、テスト専用の `seedSession` 等の投入メソッドに分離する（本番の `insertSession` 判定は緩めない）。
  - `collabService.startSession` の実行順序:
    1. `requireOwner(session)`（他人の件数を漏らさない）
    2. `localMapId` 検証（空文字・非文字列・`[...input.localMapId].length > COLLAB_LIMITS.localMapId` → `invalid-request`）
    3. `findOpenByOwnerAndLocalMapId` → あれば `already-exists`
    4. 既存の `sharedMapId` 検証（不正は `invalid-request`、他者/不在は `not-found`）
    5. `createdAt = nowIso()` と `windowStartIso` を 1 回算出し、`store.checkStartQuota(owner.value.userId, windowStartIso)` を呼ぶ。`false` なら `{ ok: false, reason: COLLAB_QUOTA_EXCEEDED }` を返して終了する。`true` なら同じ `createdAt`・`windowStartIso` を後続の `insertSession` と `addParticipant` に使い回す。
    6. `resolveSeedUpdate`
    7. `store.insertSession({ ... }, windowStartIso)` の結果処理:
       - `"inserted"` のときだけ `room.seed` へ進む（L-001, L-003）。
       - `"already-exists"` → `{ ok: false, reason: "already-exists" }`（HTTP 409）
       - `"quota-exceeded"` → `{ ok: false, reason: COLLAB_QUOTA_EXCEEDED }`（HTTP 409）
       - `"blocked"` → `{ ok: false, reason: "storage-error" }`（HTTP 502。既存の `throw new Error("collab-start-blocked")` が `guardStorage` で `storage-error` に変換されていた挙動を維持）

### 4. テスト

- ドメイン単体: `COLLAB_LIMITS` の値、`COLLAB_QUOTA_EXCEEDED` 時の専用文言。
- `localMapId` 境界: 128 文字（ASCII・サロゲートペア含む Unicode コードポイント）は許可、129 文字は `invalid-request`（HTTP 400）、D1 参照や R2 読込が呼ばれないこと。
- 上限ちょうど・超過・同時開始（実 `node:sqlite` と `memoryCollabStore` の両方）:
  - 未終了 `openSessionsPerOwner`（5 件ちょうど成功、6 件目と 5 件目競合の同時開始で 1 件成功・1 件 `quota-exceeded`）
  - 直近 24 時間 `sessionsPerDayPerOwner`（20 件ちょうど成功、21 件目と同時開始で超過、`failed` 行含む、24 時間境界外で復帰）
  - 保持成果物 `retainedArtifactsPerOwner`（200 件ちょうど成功、201 件目と同時開始で超過）
  - 同一マップ同時開始（1 件成功・1 件 `already-exists`）
  - 所有者分離（所有者 A が満枠でも所有者 B は開始可能）
  - 共有解除 `collab_closing = 1` 時は `"blocked"`（`storage-error`）が優先されること
- HTTP 応答・画面表示: `quota-exceeded` が HTTP 409 を返すこと、`collabSessionRuntime` 経由で画面通知に専用文言が出ること。
- **既存テストの更新**: `collabStore.test.ts`（SQL バインド配列と `"blocked"` 戻り値の検証）、`collabService.test.ts`、`handleCollabApi.test.ts`、`handleShareApi.test.ts`（`sharedRooms()` の投入方法）、`shareService.ownerCheck.test.ts` を新しい `insertSession` 契約に合わせて更新する。

### 5. 文書

- 上限の値と理由の正本は `docs/setup/share-setup.md` §4.4 の 1 か所にまとめる（L-355）。
  - `docs/setup/share-setup.md` §4.4 の保存量の説明に、上限の値と理由、および古い成果物・終了済みルーム文書削除の別カード（かんばん #230。GitHub PR #230＝かんばん #209 とは別）への参照を追記する（L-355, L-7654）。
  - `docs/specifications/features.md` 41.1 章には上限値を書き写さず、`docs/setup/share-setup.md` §4.4 への短いリンクだけを追記する（L-355）。
- `ROADMAP.md` の「現在地」1 行目を、かんばん #208 の要約（詳細は `docs/setup/share-setup.md` §4.4 へリンク）に更新し、外した「かんばん #210（GitHub PR #236）」を `docs/roadmap-history.md` の先頭へ移す（L-7654。番号は常に「かんばん #N」または「GitHub PR #M」を明記し、混同しない）。

## 対象外

- 古い成果物（R2）と終了済みルーム文書（Durable Object storage）の自動・手動削除機能（別カード: かんばん #230）。
- 同一利用者が 1 ルームに張れる同時接続数の上限（既存の別カード: かんばん #213）。
- 共有 API 側の上限（`SHARE_LIMITS`）の変更。
- 既存の `collab_sessions` テーブルのスキーマ変更やマイグレーション。
- `collab-worker/` の変更。

## 決めたこと

- **既存スキーマをそのまま使う。** `collab_sessions` の列（`owner_user_id`, `local_map_id`, `status`, `disconnect_pending`, `artifact_r2_key`, `created_at`）だけで 3 上限をすべて判定できるため、マイグレーションのリスクを負わない。
- **直近 24 時間カウントに `failed` 行も含める。** `room.seed` 失敗を繰り返して D1 行を増殖させる経路を塞ぐため。
- **予備チェックと挿入時チェックの 2 段構成にする（L-003）。** 満枠時に不要な R2 読込や Yjs 変換を走らせないため `checkStartQuota` を先に呼び、同時実行時のすり抜けは `insertSession` の単一 SQL 条件で防ぐ（L-038, L-959）。
- **削除機能は別カード（かんばん #230）へ分離する。** 退避・切断確認中のデータ保護や Worker 管理 API の追加を含め、単独の設計・実装単位として扱う。
- **定数の配置**: レイヤー依存を明瞭にするため、`localMapId` は `SHARE_LIMITS.localMapId` と同じ 128 を `domain/collab/collabLimits.ts` の `COLLAB_LIMITS` として定義する（`shareLimits.ts` と同じ値であることをコメントとテストで保証）。
