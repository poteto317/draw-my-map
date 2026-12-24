# #178 共同編集 Worker の文書保存を差分の追記にする — 実装計画

**Goal:** update 1 通の保存を、文書全体ではなく差分の追記にする。

設計書: `docs/superpowers/specs/2026-12-24-collab-incremental-persist.md`

## Global Constraints

- 作業は `collab-worker/` 内。テストを先に書き、失敗を確かめてから実装する。
- 既存のテストの期待値は変えない。テスト用の storage に `list` を足すことだけは認める。
- 保存を遅らせない。update を受けた同じターンで `storage.put` を呼ぶ。
- 書き込みの失敗を「保存済み」に読み替えない。ログに文書の内容を出さない。
- Task 1 だけでは `CollabRoom.ts` の `storeDocument` の呼び出しで型が合わないので、Task 1 と Task 2 は同じ実装者が続けて行い、まとめてコミットする。
- コミットは実装者が行わず、メインセッションが行う。

## Task 0: 変更前の計測（メインセッション）

- [x] 偽の storage を渡した `CollabRoom` で、300・1,000・5,000 ノードと、1,000 ノード + メモ各 500 字の文書を測る。x の変更は 100 回・256 回（差分が上限）・300 回（圧縮後）。put の合計・キー数・1 通あたりの CPU・復元時間の中央値を取る。スクリプトはリポジトリの外に置き、変更前の `src` の写しと変更後を同じ機械で続けて測る。
- [x] 実際の workerd（miniflare）で、100 回の変更を 1 回ずつ `storage.sync()` で確定させる時間を測る。

## Task 1: 保存形式と `documentPersistence`

**Files**
- 変更: `collab-worker/src/roomDocument.ts`
- 追加: `collab-worker/src/documentPersistence.ts`、`collab-worker/tests/documentPersistence.test.ts`

**Interfaces**

```ts
// roomDocument.ts
export function storeDocument(storage, sessionId: string, update: Uint8Array, generation: number): Promise<void>;
export function storeDocumentUpdate(storage, generation: number, index: number, update: Uint8Array): Promise<void>;
export type StoredUpdate = { index: number; update: Uint8Array };
/** generation は旧形式なら null（差分は読まない）。updates は同じ世代、nextUpdates は 1 つ新しい世代の差分で、どちらも番号順 */
export function loadDocument(storage): Promise<{ sessionId: string; update: Uint8Array; generation: number | null; updates: StoredUpdate[]; nextUpdates: StoredUpdate[] } | null>;

// documentPersistence.ts
export const MAX_LOG_ENTRIES = 256;
export const MAX_LOG_BYTES = 256 * 1024;
export const MAX_LOG_UPDATE_BYTES = 16 * 1024;
export type DocumentPersistence = {
  restore(): Promise<{ sessionId: string; updates: Uint8Array[] } | null>; // 先頭がスナップショット
  saveUpdate(sessionId: string, update: Uint8Array): void;
  saveSnapshot(sessionId: string): void;
  /** 未完了の書き込みをすべて待つ。失敗が残っていればスナップショットを 1 回書き、だめなら例外 */
  flush(): Promise<void>;
};
export function createDocumentPersistence(options: {
  storage: DurableObjectStorage;
  encodeDocument: () => Uint8Array;
  onWriteFailed: () => void;
}): DocumentPersistence;
```

- [x] テストを書く: 初回はスナップショット、2 通目以降は 1 キーの追記。件数・合計・1 通の大きさの境界（ちょうどと 1 超え）で圧縮。圧縮後に前の世代の差分を読まない。圧縮の `put` が失敗しても前の世代から全編集を復元できる。追記の失敗後の次の保存はスナップショット。追記が失敗し、後の追記が成功しても `flush` は穴を残さない。`flush` の書き直しも失敗したら例外で、その次の `flush` で回復できる。旧形式（`generation` なし）を読め、次の保存はスナップショット。`generation` が不正・差分の形が壊れていれば `invalid-room-document`。続きの番号から追記を再開する。スナップショットの確定待ちの間に追記し、スナップショットだけが失敗しても、確定済みの世代の差分が 1 件も欠けない。確定待ちの間にスナップショットを重ね、後の方だけが失敗しても欠けない。復元で欠番を見つけたら、読める差分を適用し、次の `flush` がスナップショットを書く。差分 k だけが失敗して k+1 が成功し、以後 update が無くても、書き直しで全編集が残る。スナップショットだけが失敗して後続の差分が成功し、以後 update が無い場合も同じ。書き直しは 1 回だけで、失敗し続けても繰り返さない。1 つ新しい世代の差分だけがある storage から復元すると、それも適用し、番号はその続きから使う。復元後の合計バイト数も引き継ぐ（復元後に 256 KiB の境界で圧縮する）。
- [x] 次のテストも書く: スナップショットの確定待ち中の追記が失敗し、その後にそのスナップショットが成功しても、書き直しが 1 回走り、`flush` 後の復元に全編集が残る。書き直しも失敗したら印が残り、`flush` が例外になる。
- [x] 乱数の種を固定した編集列で、任意の時点で復元した文書が元の文書と一致することを確かめるテストを書く。内容（`toJSON()`）と state vector で比べ、バイト列の一致は求めない（Yjs は適用の区切りが違うと符号化が変わりうる）。
- [x] 失敗を確かめてから実装する。

## Task 2: `CollabRoom` へ組み込む

**Files**
- 変更: `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

- [x] テストを書く: 参加者の update 1 通で文書の断片を書き直さない。DO の再生成後に差分を含めて export でき、内容が元と一致する。再生成後の export のバイト列を渡せば `destroy-if-unchanged` が 204 になる。先の書き込みが失敗したままの export は成功を返さない。64 KiB を超える退避で全体が保存される。
- [x] 経路ごとの確定の保証のテストを書く: seed は `put` の保留中は応答せず、確定後に 204、失敗し続ければ例外。export は `put` の保留中に別の update が届いたら 503。URL への退避は `put` が失敗し続ける間は `fetch` を呼ばず、60 秒後の alarm を張る。
- [x] `persistDocument`・`pendingWrite` を `DocumentPersistence` に置き換える。update イベントは `saveUpdate`、seed と 64 KiB 超の退避は `saveSnapshot` と `flush`、`isPersisted` は `flush` を使う。
- [x] `npm test` と `npm run typecheck` が通る。

## Task 3: 計測と文書

- [x] メインセッションが Task 0 と同じ手順で変更後を計測し、復元の中央値の増加が 10 ms を超えるか、書き込み量・CPU の改善がばらつきの範囲内なら取り下げる。結果はどちらの場合もカードに記録する。
- [x] 採用なら `docs/architecture/collaboration.md` に保存方式と旧版へ戻すときの手順を書き、`ROADMAP.md` の「現在地」と `docs/roadmap-history.md` を更新する。
- [x] `client` で `npm run verify` を実行し、成功を確かめる。
