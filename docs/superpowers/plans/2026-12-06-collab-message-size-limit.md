# 共同編集 Worker で update と awareness の大きさに上限を設ける（#100）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。Task は番号順に 1 つずつ実行する（前の Task のレビュー完了後に次へ）。作業場所: メインのチェックアウトのブランチ `feat/collab-message-size-limit`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** collab-worker で、認証後の 1 通（2.5 MiB、sync の step1 は 64 KiB）と認証前の 1 通（4 KiB）に上限を設け、sync の step2・update と seed は `Y.diffUpdate` の前に値を実体化せずに読み通して（走査）内容の種類と 1 通の中の数を確かめ、文書の上限に入れ子の値の数を足して decode の前に判定する。struct の上限を 100,000 に下げる。awareness は 1 通の大きさ・状態の入れ子・接続ごとの clientID を制限し、切断した接続の状態をすぐに消す。client は `4413`・`message-too-large` で専用の文言を出す（カード #100）。

**Architecture:**
- collab-worker:
  - `yjsUpdateScan.ts`（新規）: V1 の update を実体化せずに読む `scanUpdate`。V1 の形式の読み方だけを閉じ込める。
  - `yjsDocumentGrowth.ts`: `readNovelUpdate`（`Y.diffUpdate` と新しい部分の走査）と `measureNovelGrowth`（decode して分割を数える）に分ける。
  - `documentBudget.ts`: 入れ子の値の数を足し、`admit(lowerBound, measure)` で decode の前に判定する。
  - `yjsProtocol.ts`: awareness メッセージの項目の読み書き（`readAwarenessEntries`・`encodeAwarenessEntries`）。
  - `awarenessOwnership.ts`（新規）: awareness の clientID の持ち主だけを持つ（Yjs と WebSocket に依存しない）。
  - `CollabRoom.ts`: 1 通の上限、`judgeSyncMessage` の走査の組み込み、seed、`judgeAwarenessMessage`、切断時の状態の削除。
- client: `collabRoomPolicy.ts` の `knownTerminalCloseReason` と `collabOperationMessages.ts` の文言だけ。`collabWsSession.ts`・`browserCollabWsTransport.ts`・`useMapEditorCollab.ts` は変えない。

**Tech Stack:** TypeScript、Yjs 13.6.33・lib0 0.2.120・y-protocols 1.0.7（collab-worker の `node_modules` で確認済み。client も yjs 13.6.33）、Cloudflare Workers（Durable Object）、Jest（client は next/jest（SWC・jsdom）、collab-worker は ts-jest の ESM）、Node v24.15

**設計:** `docs/superpowers/specs/2026-12-06-collab-message-size-limit-design.md`

## Global Constraints

- 設計書が正本。食い違ったら設計書に従う。この計画で設計書から具体化・補った点は「設計書からの具体化」にまとめた。
- **TDD**: 各 Task でテストを先に書き、RED（失敗）を確かめてから実装する。RED にならない回帰テスト（設計書で回帰用と明記したもの、既存の挙動を固定するだけのもの）は、その旨を報告に書く。
- **型はテストの実行では検査されない**（collab-worker は ts-jest の `isolatedModules`、client は next/jest（SWC））。そのため型の誤りでは RED にならない。**RED は実行時の失敗で確かめる。** collab-worker（ts-jest の ESM）では、存在しない名前付き export を import すると、スイートの読み込みが `SyntaxError: The requested module ... does not provide an export named ...` で失敗する（`Test suite failed to run`、0 件。`undefined` にはならない）。存在しないモジュールの import は `Cannot find module` で同じく読み込みに失敗する。この形の RED は「名前が無い」ことしか示さないので、同じファイルの新しいテストが正しい理由で落ちるかは、実装の後に確かめる（その Task の Step に書く）。client（SWC・CJS）では、存在しない export は `undefined` になり、`is not a function`・期待値の不一致で落ちる。型の変更は collab-worker は `npm run typecheck`、client は `npx tsc --noEmit` で確かめる。
- **collab-worker のコマンド**: `cd collab-worker && npm test -- tests/<file>.test.ts`（対象テスト）、`npm test`（全体）、`npm run typecheck`（型）。`npx jest` は ESM の挙動と一致しないので使わない。`jest.fn`・`jest.spyOn` などの `jest.*` を使うテストファイルは先頭で `import { jest } from "@jest/globals";` する。
- **client のコマンド**: `cd client && npx jest <テストファイル>`（対象テスト）、`npx tsc --noEmit`（型）。最後の Task で `npm run verify`。
- **Jest のタイムアウト**: 数十万〜100 万個の値を持つ update を作るテストは `it(..., 60_000)` でタイムアウトを明示する。マシンの負荷で既定の 5000 ms を超えて失敗したら、失敗したファイルだけを `npm test -- tests/<file>.test.ts -i --testTimeout=60000`（client は `npx jest <file> -i --testTimeout=60000`）で再実行し、タイムアウトか本当の失敗かを切り分けて報告に書く。
- collab-worker の `src` 内の import は既存どおり `.js` 拡張子付き（`./constants.js` など）。テストからは拡張子なし（`../src/constants`）。
- Worker の新しい定数は型注釈なしの `export const NAME = 式;`（式はリテラルと算術だけ）で書く。client のテストは `client/src/testing/readCollabWorkerConstant.ts` で実ファイルを読む（L-1310）。定数の値の写しをテストに作らない（テストは定数を import して使う）。
- 各 Task の終わりに、変更したパッケージの全テストと型検査が通ること（collab-worker は `npm test` と `npm run typecheck`、client は対象テストと `npx tsc --noEmit`）。
- collab-worker の `onSocketMessage` の認証後の経路に `await` を足さない（既存テストはメッセージの処理が同期で終わる前提で書かれている）。
- **ログには理由だけを出す。** userId・clientID・メッセージの中身・byte 数・数えた値は出さない。固定文言は `ws-message-rejected reason=message-too-large`・`ws-auth-failed reason=message-too-large`・`ws-message-rejected reason=awareness-too-large`・`ws-message-rejected reason=awareness-client-limit`・`ws-message-rejected reason=invalid-message`・`ws-message-rejected reason=document-too-large`・`seed-too-large`。見ていない clientID の `null` を落とすときはログを出さない。
- 新しい close コード（`4400` など）は足さない。閉じるのは 1 通が大きすぎる（`4413`・`message-too-large`）、文書が大きすぎる（`4413`・`document-too-large`）、認証前の 1 通が大きすぎる（`4401`・`unauthorized`）だけ。読めない sync・awareness、使わない内容の種類、awareness の違反は捨てるだけで閉じない。
- `SECURITY.md` は変えない。`collabWsSession.ts`・`browserCollabWsTransport.ts`・`useMapEditorCollab.ts` の実装は変えない（テストだけ足す）。
- **コミットしない。**

## 設計書からの具体化

- **走査は境界を自分で確かめる。** lib0 の `decoding.readUint8` は配列の末尾を越えても例外を投げずに `undefined` を返す。lib0 0.2.120 の `readUint8Array`・`readVarString` は `subarray` の範囲を確かめて例外を投げるが、その挙動を lib0 の版に頼らない（sync の payload は受けたメッセージの `subarray`。実装時の確認で、計画作成時の「`subarray` の外まで読める」は 0.2.120 では誤りと分かった）。`scanUpdate` と `readAwarenessEntries` は、1 byte・固定長・長さ付きの読み取りの前に `decoder.pos` と `decoder.arr.length` を比べ、足りなければ例外を投げる。テストは、余分な byte を後ろに持つ `ArrayBuffer` の `subarray` を切った入力で確かめる。
- **`awarenessOwnership.judge` は項目の型を総称にする。** 設計書は `admitted: AwarenessEntry[]` だが、`AwarenessEntry` は `yjsProtocol.ts`（Yjs に依存する）に置くので、`awarenessOwnership.ts` は `E extends { clientID: number; hasState: boolean }` の総称で受けて返す（Yjs に依存しないため）。`CollabRoom` からは `AwarenessEntry` で使う。
- **`yjsDocumentGrowth.test.ts` の Y.Text の既存テスト。** 分割の数え方のテストの多くは Y.Text（`ContentString`）で書かれており、`readNovelUpdate` は走査で `ContentString` を拒否するため、そのままでは通らない。設計書の「`readNovelUpdate` と `measureNovelGrowth` を順に呼ぶ補助関数」は、`readNovelUpdate` の代わりに `Y.diffUpdate` を直接呼んで `measureNovelGrowth(doc, novel, 0)` に渡し、`{ structs, bytes }` だけを返す形にする（期待値は変えない）。`readNovelUpdate` そのものは地図の形（Y.Map だけ）の update で別に確かめる。
- **1 通の中の数の判定は `CollabRoom.ts` のモジュール内の純関数 `exceedsUpdateCountLimits(scan: UpdateScan): boolean` にする**（sync と seed で共有する）。
- **定数のテスト（`COLLAB_MAX_MESSAGE_BYTES > COLLAB_MAX_DOC_BYTES`）は `tests/CollabRoom.test.ts` に置く**（新しいテストファイルを作らない）。
- **seed の「1 通の中の数」の RED は、文書の上限では通るが 1 通の数で拒否される update で確かめる**（`{}` の詰め込みは Task 4 の文書の入れ子の上限で先に 413 になるため）。整数 0 を `COLLAB_MAX_STRUCT_VALUES` 個持つ配列（値の数は配列 1 個＋要素で上限＋1）を使う。

## Yjs・lib0・y-protocols の確認結果（collab-worker の `node_modules` で確認済み）

| 対象 | 内容 |
| --- | --- |
| `Y.UpdateDecoderV1` | yjs の公開の export（`typeof Y.UpdateDecoderV1 === "function"`）。`new Y.UpdateDecoderV1(decoding.createDecoder(update))`。`restDecoder` が lib0 の decoder。`readInfo()` は `readUint8`（末尾を越えると `undefined`）。`readLen`・`readClient`・`readTypeRef`・`readParentInfo`（`readVarUint() === 1`）・`readDsClock`・`readDsLen` は `readVarUint`（末尾で例外）。`readString`・`readKey`・`readJSON`・`readAny`・`readBuf` は値を実体化するので**呼ばない**。 |
| struct の読み方 | `yjs.mjs` 3822 行の `lazyStructReaderGenerator`: 先頭に `numOfStateUpdates`（varuint）、client ごとに `numberOfStructs`・`client`・`clock`（varuint）、struct ごとに `info`（1 byte）。`info === 10` は `Skip`（`readVarUint` で長さ）、`(info & 31) !== 0` は `Item`、それ以外は `GC`（`readLen`）。`Item` は `info & 128` で origin（`readLeftID`＝varuint 2 個）、`info & 64` で rightOrigin（varuint 2 個）、両方とも無いときだけ親（`readParentInfo` が真なら文字列、偽なら varuint 2 個）と、`info & 32` なら parentSub（文字列）。その後に内容（`info & 31`）。 |
| 削除範囲 | `yjs.mjs` 274 行の `readDeleteSet`: `numClients`（varuint）、client ごとに `client`・`numberOfDeletes`（varuint）、範囲ごとに clock・len（varuint）。 |
| `ContentAny` の値 | lib0 0.2.120 の `readAnyLookupTable`（`decoding.js` 505 行）: 127 undefined、126 null、125 整数（varint）、124 float32（4 byte）、123 float64（8 byte）、122 bigint64（8 byte）、121 false、120 true、119 文字列（varuint の長さ＋本体）、118 object（varuint のキーの数、キーの文字列と値の組）、117 array（varuint の要素の数、値）、116 `Uint8Array`（varuint の長さ＋本体）。 |
| `Y.Map.set` の内容 | 文字列・数・object・array などの JSON の値は `ContentAny`。`Uint8Array` を直接 `set` すると `ContentBinary`、`Y.Doc` は `ContentDoc`、`Y.Map`・`Y.Array` などの型は `ContentType`。そのため lib0 のタグ 116 は、配列や object の中の `Uint8Array` で作る。 |
| y-protocols の awareness | `encodeAwarenessUpdate` の形式: varuint の項目数、項目ごとに clientID（varuint）・clock（varuint）・状態の JSON（`writeVarString`、`null` は `"null"`）。`Awareness` のコンストラクタは自身の clientID（`doc.clientID`）に `setLocalState({})` する（`meta` に入る）。`removeAwarenessStates(awareness, clients, origin)` は `states` を消し、自身の clientID のときだけ clock を進める。`outdatedTimeout = 30000`。 |
| client の yjs | `Y.ContentAny`・`Y.ContentDeleted`・`Y.ContentType`・`Y.GC`・`Y.Skip`・`Y.Item` は export されている（client の `node_modules` で確認）。 |

## 気をつける知見 ID

`~/Desktop/dev-flow-kit/lessons/review-lessons.md` の「優先度 A のチェックリスト」と、設計書冒頭の参照知見から選んだ。

- L-1792 / L-1793: CRDT の update の見積もりと、予約で上限を超えた後の拒否 → `admit` の struct の判定は `structs > 0` のときだけ（`lowerBound` と `measure` の両方）。既存のテストを両方の経路で保つ。
- L-025: 展開後の大きさを確かめる前に decode してメモリを使い尽くす → `Y.diffUpdate`・`Y.decodeUpdate` の前に走査し、走査自身は値を実体化しない（`readAny`・`readVarString` を呼ばない）。
- L-1492: 1 件の上限だけで合計を見ない → 1 通の byte 数に加えて、1 通の中の数（入れ子・1 struct・削除範囲）、文書の入れ子の値、awareness の状態の数（接続ごとに 1 個＋切断で削除）を見る。
- L-061: 新しい制限を入口の一部にしか掛けない → 認証前・認証後・文字列・バイナリ・sync の step1・step2・update・seed・awareness のすべてに掛ける。
- L-049: 許可リストが実在する正常な入力を拒否する → client が作る update が許可リストの内側であることを client 側のテストで固定し、Worker 側の地図の書き方の update が通るテストと対にする。正当な最大の文書（`groups` だけで state 2 MiB の 9 割）が通る回帰テスト。
- L-018 / L-023: 検証の値と実行の値の食い違い・同じ事実の複数の表現 → 文字列のメッセージは `length` で先に判定し、UTF-8 の byte 数でもう一度判定する。
- L-022 / L-050: 読めない入力を検査せずに許可する・例外を握りつぶして「通す」に倒す → 走査・awareness の読み取りの例外は `invalid-message` で捨てる（適用しない）。`measure` の例外は見積もりに足さずに投げる。
- L-003: 取り消せない操作（適用・配信）を検証より先に実行する → 判定はすべて `handleSyncMessage`・`handleAwarenessMessage`・`applySeedUpdate` の前。
- L-057: 無言の拒否 → 拒否は理由のログを出し、client は `message-too-large` で専用の文言を出す。見ていない clientID の `null` だけは正当な経路なので黙って落とす（設計書の決定）。
- L-060: 必須の配線 → client の文言は `useMapEditorCollab` のテストで、実際に `4413`・`message-too-large` の close から文言が出て再接続しないことまで確かめる。
- L-059: モックだけでは実物を確かめられない → Yjs・y-protocols は実物で確かめる。走査が実体化しないことは `node --max-old-space-size=16` で手動確認する。workerd での実測は未実施と ROADMAP に書く。
- L-1230: レート制限の窓の保持 → 既存の `docLimiter`・`awarenessLimiter`（ルームごとに 1 つ）をそのまま使い、新しい制限で作り直さない。
- L-029 / L-031: ログに秘密や中身を出さない → 固定文言のログだけ。
- L-1310: 他パッケージの定数の写し → client の close の理由の照合は `readCollabWorkerConstant` で Worker の実ファイルを読む。

## ファイル構成

- 変更 `collab-worker/src/constants.ts`
- 新規 `collab-worker/src/yjsUpdateScan.ts`、`collab-worker/tests/yjsUpdateScan.test.ts`
- 変更 `collab-worker/src/yjsDocumentGrowth.ts`、`collab-worker/tests/yjsDocumentGrowth.test.ts`
- 変更 `collab-worker/src/documentBudget.ts`、`collab-worker/tests/documentBudget.test.ts`
- 変更 `collab-worker/src/yjsProtocol.ts`、`collab-worker/tests/yjsProtocol.test.ts`
- 新規 `collab-worker/src/awarenessOwnership.ts`、`collab-worker/tests/awarenessOwnership.test.ts`
- 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`
- 変更 `client/src/domain/collab/collabRoomPolicy.ts`、`client/src/domain/collab/collabOperationMessages.ts`
- 変更 `client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`・`collabRoomPolicy.test.ts`・`collabOperationMessages.test.ts`、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`
- 新規 `client/src/domain/collab/__tests__/mapDocumentYjsContentKinds.test.ts`
- 変更 `collab-worker/README.md`、`docs/specifications/features.md`（41 章）、`docs/testing/browser-test-cases.md`（AR-03）、`ROADMAP.md`

## Task の一覧と依存

| # | 題名 | 主なファイル | 依存 |
| --- | --- | --- | --- |
| 1 | 定数と struct の上限 100,000 | `constants.ts`、`CollabRoom.test.ts` | — |
| 2 | `scanUpdate`（実体化しない走査） | `yjsUpdateScan.ts`、`yjsUpdateScan.test.ts` | — |
| 3 | `readNovelUpdate`・`measureNovelGrowth` | `yjsDocumentGrowth.ts`、`documentBudget.ts`（型）、`CollabRoom.ts`、各テスト | 2 |
| 4 | `documentBudget.admit(lowerBound, measure)` と文書の入れ子の上限 | `documentBudget.ts`、`CollabRoom.ts`、各テスト | 3 |
| 5 | 1 通の上限（認証後・認証前・文字列・step1） | `CollabRoom.ts`、`CollabRoom.test.ts` | 4 |
| 6 | 1 通の中の数の上限（sync と seed） | `CollabRoom.ts`、`CollabRoom.test.ts` | 5 |
| 7 | awareness の項目の読み書き | `yjsProtocol.ts`、`yjsProtocol.test.ts` | — |
| 8 | `awarenessOwnership` | `awarenessOwnership.ts`、`awarenessOwnership.test.ts` | — |
| 9 | `CollabRoom` の awareness の判定 | `CollabRoom.ts`、`CollabRoom.test.ts` | 6・8 |
| 10 | 切断時の awareness の削除と presence の復帰 | `CollabRoom.ts`、`CollabRoom.test.ts` | 9 |
| 11 | client の `message-too-large` と許可リストのテスト | `collabRoomPolicy.ts`、`collabOperationMessages.ts`、client の各テスト | 1 |
| 12 | ドキュメント | `collab-worker/README.md`、`features.md`、`browser-test-cases.md` | 1〜11 |
| 13 | ROADMAP と最終検証 | `ROADMAP.md` | 1〜12 |

---

### Task 1: 定数と struct の上限 100,000

**Files:** 変更 `collab-worker/src/constants.ts`、`collab-worker/tests/CollabRoom.test.ts`

- [x] **Step 1: テストを書く**（`CollabRoom.test.ts` の末尾に足す。`COLLAB_MAX_MESSAGE_BYTES` を `../src/constants` の import に足す）

```ts
describe("1 通の上限の定数", () => {
  it("認証後の 1 通の上限は文書の byte 数の上限より大きい（文書の上限を上げたときの上げ忘れを防ぐ）", () => {
    expect(COLLAB_MAX_MESSAGE_BYTES).toBeGreaterThan(COLLAB_MAX_DOC_BYTES);
  });
});
```

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/CollabRoom.test.ts`。`../src/constants` に `COLLAB_MAX_MESSAGE_BYTES` の export が無いため、スイートの読み込みが `SyntaxError: The requested module ... does not provide an export named 'COLLAB_MAX_MESSAGE_BYTES'` で失敗する（`Test suite failed to run`、0 件）。新しいテストは比較 1 行だけなので、GREEN の後に確かめる追加の手順は要らない。

- [x] **Step 3: 実装する** — `collab-worker/src/constants.ts`

1. `COLLAB_MAX_DOC_STRUCTS` を 100,000 にし、コメントを直す:

```ts
/** 文書の struct の数の上限（#120、#100 で 150,000 から下げた。最悪の形で約 53 MB。メモリの合計の見積もりは #100 の設計書） */
export const COLLAB_MAX_DOC_STRUCTS = 100_000;
```

2. 末尾に足す（型注釈は付けない）:

```ts
/** 認証後の 1 通の上限（文書の上限 2 MiB ＋ 512 KiB。Worker の作り直し後の step2 を通すため） */
export const COLLAB_MAX_MESSAGE_BYTES = (2 * 1024 + 512) * 1024;

/** 認証前の 1 通（チケット）の上限 */
export const COLLAB_MAX_TICKET_MESSAGE_BYTES = 4 * 1024;

/** sync の step1（state vector の問い合わせ）の 1 通の上限 */
export const COLLAB_MAX_SYNC_STEP1_BYTES = 64 * 1024;

/** awareness の 1 通の上限 */
export const COLLAB_MAX_AWARENESS_MESSAGE_BYTES = 256 * 1024;

/** 入れ子の値（ContentAny の中の object・array と object のキー）の数の上限。文書全体と 1 通の両方に使う */
export const COLLAB_MAX_DOC_NESTED_VALUES = 250_000;

/** 1 つの struct の中の値（入れ子の中まで数えた値と object のキー）の数の上限 */
export const COLLAB_MAX_STRUCT_VALUES = 450_000;

/** awareness の状態の入れ子の値（object・array と object のキー）の数の上限 */
export const COLLAB_MAX_AWARENESS_STATE_NESTED = 64;

/** 1 通が大きすぎるときの close の理由（`4413`） */
export const COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large";
```

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`（既存の文書の上限のテストが 100,000 でも通ること。`overStructLimit()` は `COLLAB_MAX_DOC_STRUCTS + 1` で作るので自動で小さくなる）、`npm run typecheck`。client で `npx jest src/domain/collab/__tests__/mapDocumentYjs.test.ts src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`（`mapDocumentYjs.test.ts` の要件 11 のテストは Worker の `COLLAB_MAX_DOC_STRUCTS` を読むので、100,000 でも通ることを確かめる。回帰で RED にはならない）。

**Interfaces（後続 Task が使う）:** `import { COLLAB_MAX_MESSAGE_BYTES, COLLAB_MAX_TICKET_MESSAGE_BYTES, COLLAB_MAX_SYNC_STEP1_BYTES, COLLAB_MAX_AWARENESS_MESSAGE_BYTES, COLLAB_MAX_DOC_NESTED_VALUES, COLLAB_MAX_STRUCT_VALUES, COLLAB_MAX_AWARENESS_STATE_NESTED, COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE, COLLAB_MAX_DOC_STRUCTS } from "./constants.js";`。値: 2,621,440・4,096・65,536・262,144・250,000・450,000・64・`"message-too-large"`・100,000。

---

### Task 2: `scanUpdate`（実体化しない走査）

**Files:** 新規 `collab-worker/src/yjsUpdateScan.ts`、新規 `collab-worker/tests/yjsUpdateScan.test.ts`

依存: なし（定数は使わない）。

- [x] **Step 1: テストを書く**（新規 `tests/yjsUpdateScan.test.ts`。`import * as Y from "yjs"; import * as encoding from "lib0/encoding"; import { scanUpdate } from "../src/yjsUpdateScan";`）

テスト内の補助関数:

```ts
/** Y.decodeUpdate で数えた正解（Skip は数えない） */
function decodedCounts(update: Uint8Array) {
  const { structs, ds } = Y.decodeUpdate(update);
  let deleteRanges = 0;
  for (const ranges of ds.clients.values()) deleteRanges += ranges.length;
  return { structs: structs.filter((s) => !(s instanceof Y.Skip)).length, deleteRanges };
}

/** JavaScript の値をたどって数えた正解（設計書の数え方。Uint8Array は葉） */
function countValues(value: unknown): { values: number; nested: number } {
  let values = 0;
  let nested = 0;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    values += 1;
    if (Array.isArray(current)) {
      nested += 1;
      stack.push(...current);
    } else if (current !== null && typeof current === "object" && !(current instanceof Uint8Array)) {
      nested += 1;
      for (const child of Object.values(current)) {
        nested += 1; // キー
        values += 1; // キー
        stack.push(child);
      }
    }
  }
  return { values, nested };
}

function recordUpdates(doc: Y.Doc): Uint8Array[] {
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  return updates;
}

/**
 * 1 つの Item だけを持つ V1 の update を手で組む（親は名前 "m"、parentSub "k"、origin なし）。
 * contentRef は info の下位 5 bit。writeContent が内容の byte を書く。
 */
function rawItemUpdate(contentRef: number, writeContent: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 1); // client の数
  encoding.writeVarUint(encoder, 1); // struct の数
  encoding.writeVarUint(encoder, 7); // client
  encoding.writeVarUint(encoder, 0); // clock
  encoding.writeUint8(encoder, contentRef | 32); // BIT6: parentSub あり
  encoding.writeVarUint(encoder, 1); // 親は名前
  encoding.writeVarString(encoder, "m");
  encoding.writeVarString(encoder, "k");
  writeContent(encoder);
  encoding.writeVarUint(encoder, 0); // 削除範囲の client の数
  return encoding.toUint8Array(encoder);
}

/** ContentAny（8）の値 1 個を lib0 の writeAny の byte で直接書く */
function rawAnyUpdate(writeAnyBytes: (encoder: encoding.Encoder) => void): Uint8Array {
  return rawItemUpdate(8, (encoder) => {
    encoding.writeVarUint(encoder, 1); // 値の数
    writeAnyBytes(encoder);
  });
}

/** 後ろに余分な byte を持つ ArrayBuffer の subarray（境界を自分で確かめているかを試す） */
function withTrailingBytes(update: Uint8Array): Uint8Array {
  const padded = new Uint8Array(update.length + 64).fill(0x7f);
  padded.set(update);
  return padded.subarray(0, update.length);
}
```

ケース（期待値）:

1. **struct と削除範囲の数が `Y.decodeUpdate` と一致する**（RED の中心: 関数が無い）。次のそれぞれの update で `scanUpdate(u).structs`・`deleteRanges` が `decodedCounts(u)` と一致する。
   - 地図に似た文書: `nodes` の下に Y.Map のノードを 20 個（各 8 フィールド）作り、いくつかのフィールドを上書き（`ContentDeleted` を作る）、ノード 3 個を `nodes.delete`（`GC` を作る）した文書の `Y.encodeStateAsUpdate`。`Y.decodeUpdate(u).structs` に `Y.GC` と、内容が `Y.ContentDeleted` の `Y.Item` が含まれることを先に `expect` する。
   - origin・rightOrigin・親が ID の Item: 上の文書の各ノードの Y.Map の中の Item（親が ID）と、同じキーの上書き（origin あり）を含む。`doc.on("update")` で取った各 update でも確かめる。
   - origin があって BIT6 も立った Item（info=161。`encodeStateAsUpdate` が origin のある `ContentDeleted` の Item に書く）: 同じ Y.Map のキーを 2 回 `set` した文書の `Y.encodeStateAsUpdate` で、先頭から struct を読んだ info に 161 が含まれることをテストの中で確かめ（`Y.decodeUpdate` の `Y.Item` で `origin !== null` かつ内容が `Y.ContentDeleted` のものがあることを `expect` してよい）、`scanUpdate` が例外を投げずに `decodedCounts` と一致する。parentSub を「origin の有無によらず BIT6 で読む」と書くと、ここで読み違えて失敗する。
   - `parentSub` の無い Item は地図では作らないので、`rawItemUpdate` の info から BIT6 を外した版（`contentRef = 8`、parentSub を書かない）を 1 つ手で組んで確かめる（`structs: 1`）。
   - `Y.Skip`: `yjsDocumentGrowth.test.ts` の「欠けた範囲を埋める Skip は数えない」と同じ作り方（`map.set` を 3 回、`Y.mergeUpdates([updates[0], updates[2]])`）。`structs` は 2。
   - 削除範囲: 上の地図の文書の `Y.encodeStateAsUpdate` の `ds`（ノードの削除・上書きで範囲がある）。`deleteRanges > 0` を先に `expect` する。
2. **`nested` と `maxStructValues` が `countValues` と一致する**。
   - 全部のタグ: `doc.getMap("m").set("all", value)` で、`value = { u: [undefined], n: null, i: 42, neg: -5, f32: 0.5, f64: 0.1, big: [10n], t: true, f: false, s: "文字列", o: { a: 1, b: [1, 2] }, a: [[], {}], bin: [Uint8Array.of(1, 2, 3)] }`（`undefined` と `bigint`・`Uint8Array` は配列の中に入れる）。`scanUpdate(u).nested === countValues(value).nested`、`maxStructValues === countValues(value).values`。
   - 複数の struct: 別のキーに `[1, 2, 3]` と `{ x: { y: {} } }` を `set` した update では、`nested` は 2 つの和、`maxStructValues` は大きい方。
   - 深い入れ子（10,000 段）: `rawAnyUpdate` で tag 117・長さ 1 を 10,000 回書き、最後に tag 125・`writeVarInt(0)`。`nested === 10_000`、`maxStructValues === 10_001`（スタックが溢れないこと）。
3. **地図の書き方の update が例外を投げずに通る**（client の `mapDocumentYjsContentKinds.test.ts` と対）。同じ Y.Doc で次を順に行い、`recordUpdates` で取った各 update と、最後の `Y.encodeStateAsUpdate` の両方を `scanUpdate` に通して例外が無いこと:
   - `nodes` の下に Y.Map を作り、全属性の形の JSON の値を `set`（文字列・数・真偽・`null`・`links`/`tags` の文字列の配列・`sources`/`mapLinks` の object の配列・`task` と `customAttributes` の object）。`meta` に `relations`（`{ id, fromId, toId, kind, directed }` の配列）・`groups`・`layoutSpacing` の object。
   - フィールドの上書きと `delete`、ノードの Y.Map の削除と同じキーでの作り直し、Y.Map でない値（`nodes.set("9", "broken")`）を Y.Map で作り直す書き込み。
   - `new Y.UndoManager([nodes, meta])` を付けて編集し、`undo()` と `redo()`。
4. **使わない内容の種類で例外を投げる**（それぞれ `expect(() => scanUpdate(u)).toThrow()`）:
   - Y.Text の挿入（`ContentString`）: `doc.getText("t").insert(0, "a")`。
   - `ContentEmbed`: `doc.getText("t").insertEmbed(0, { a: 1 })`。`ContentFormat`: `doc.getText("t").insert(0, "a", { bold: true })`（`Y.decodeUpdate` で `Y.ContentFormat` が含まれることを先に `expect`）。
   - `ContentBinary`: `doc.getMap("m").set("k", Uint8Array.of(1))`。`ContentDoc`: `doc.getMap("m").set("k", new Y.Doc())`。
   - Y.Array（`ContentType` の型番号 0）: `doc.getMap("m").set("k", new Y.Array())`。Y.Text の型（番号 2）: `set("k", new Y.Text())`。`YXmlElement`（番号 3）: `set("k", new Y.XmlElement("p"))`。
   - `ContentJSON`（API では作れない）: `rawItemUpdate(2, (e) => { encoding.writeVarUint(e, 1); encoding.writeVarString(e, "1"); })`。
   - 未知の内容の番号: `rawItemUpdate(11, () => {})` と `rawItemUpdate(31, () => {})`。
   - 未知の `writeAny` のタグ: `rawAnyUpdate((e) => encoding.writeUint8(e, 115))` と `writeUint8(e, 0)`。
5. **途中で切れた update で例外を投げる**: ケース 2 の「全部のタグ」の update `u` で、`i = 0..u.length - 1` のすべてについて `scanUpdate(withTrailingBytes(u.subarray(0, i)))` が例外を投げる。元の `u` と `withTrailingBytes(u)` は通る。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/yjsUpdateScan.test.ts`。`../src/yjsUpdateScan` が無いためモジュールの解決で失敗する。

- [x] **Step 3: 実装する** — 新規 `collab-worker/src/yjsUpdateScan.ts`

```ts
import * as decoding from "lib0/decoding";
import * as Y from "yjs";

/** update を実体化せずに読み通して数えた値 */
export type UpdateScan = {
  /** GC と Item の数（Skip は数えない） */
  structs: number;
  /** ContentAny の中の object・array の数と object のキーの数の合計 */
  nested: number;
  /** struct ごとの値の数（入れ子の中まで数えた値と object のキー）の最大 */
  maxStructValues: number;
  /** 削除範囲の数 */
  deleteRanges: number;
};

/**
 * Yjs の V1 の update を、値を実体化せずに読み通して数える（yjs 13.6.33 の lazyStructReaderGenerator と同じ読み方）。
 * 地図の Y.Doc が使う内容（ContentDeleted・ContentAny・Y.Map の ContentType）以外、途中で切れた update では例外を投げる。
 * 文字列と byte 列は長さだけ読んで飛ばす（readAny・readVarString は呼ばない）。
 * yjs・lib0 の版を上げるときは tests/yjsUpdateScan.test.ts（Y.decodeUpdate の数と一致するか）で確かめる。
 */
export function scanUpdate(update: Uint8Array): UpdateScan { /* 下の方針で書く */ }
```

方針:

- `const decoder = new Y.UpdateDecoderV1(decoding.createDecoder(update)); const rest = decoder.restDecoder;`
- 境界を確かめる内部の関数を作る（`decoding.readUint8` は末尾で例外を投げないため）:
  - `readByte(rest)`: `rest.pos >= rest.arr.length` なら `throw new Error("unexpected-end")`、それ以外は `decoding.readUint8(rest)`。
  - `skipBytes(rest, length)`: `length > rest.arr.length - rest.pos` なら例外、それ以外は `rest.pos += length`。
  - `skipVarBytes(rest)`: `skipBytes(rest, decoding.readVarUint(rest))`（文字列・キー・`Uint8Array`）。
  - varuint は `decoding.readVarUint`（lib0 0.2.120 では末尾で例外を投げる）。varint（タグ 125）の `decoding.readVarInt` は 1 byte 目を境界の確認なしで読む（末尾では `undefined` を読んで続ける）ので、呼ぶ前に `rest.pos < rest.arr.length` を確かめ、足りなければ例外を投げる（`readVarIntChecked(rest)` のような内部の関数にする）。2 byte 目以降は lib0 が確かめる。
- struct の部分: `numOfStateUpdates` の回数、client ごとに `numberOfStructs`・client・clock を `readVarUint` で読み、struct ごとに `const info = readByte(rest)`。
  - `info === 10`: `Skip`。`readVarUint` で長さを読む。数えない。
  - `(info & 31) !== 0`: `Item`。`structs += 1`。`info & 128` なら varuint 2 個、`info & 64` なら varuint 2 個。`(info & (64 | 128)) === 0` のときだけ（yjs の `cantCopyParentInfo`）、`readVarUint(rest) === 1` なら `skipVarBytes`（親の名前）、そうでなければ varuint 2 個を読み、さらに `info & 32` なら `skipVarBytes`（parentSub）。**parentSub も origin と rightOrigin が両方無いときだけ読む**（`encodeStateAsUpdate` は origin があっても BIT6 を立てる。例: info=161。このとき parentSub の文字列は書かれていない）。続けて内容を読む。
  - それ以外: `GC`。`structs += 1`。`readVarUint` で長さ。
- 内容（`info & 31`）:
  - 1（`ContentDeleted`）: `readVarUint`（長さ）。
  - 7（`ContentType`）: `readVarUint` の型番号が 1（Y.Map）でなければ例外。
  - 8（`ContentAny`）: `readVarUint` の個数だけ値を読み、struct の値の数を数えて `maxStructValues` を更新する。
  - 2・3・4・5・6・9 と、それ以外の番号: その時点で例外（`unsupported-content`。読み飛ばさない）。
- `ContentAny` の値は明示的なスタック（「残りの値の数」の配列）でたどる。タグを 1 つ読むごとに値の数に 1 を足す。
  - 127・126・121・120: そのまま。125: `readVarIntChecked`（上の境界の確認付き）。124: `skipBytes(4)`。123・122: `skipBytes(8)`。119・116: `skipVarBytes`。
  - 118（object）: `nested += 1`、キーの数 `n` を読み、スタックに「キーと値の組が n 個」を積む。組を 1 つ取り出すたびに、キーを `skipVarBytes`、`nested += 1`・値の数 `+= 1` にしてから値を 1 つ読む。
  - 117（array）: `nested += 1`、要素の数を読み、スタックに「値が n 個」を積む。
  - それ以外のタグ（`readByte` の値が 116〜127 の外）: 例外。
- 削除範囲: `numClients` の回数、client と `numberOfDeletes` を読み、`deleteRanges += numberOfDeletes`、範囲ごとに clock・len を `readVarUint` で読み飛ばす。
- `structs`・`nested`・`deleteRanges` は 1 通全体の合計、`maxStructValues` は `ContentAny` の struct ごとの値の数の最大（`ContentAny` が無ければ 0）。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

- [x] **Step 5: 走査が値を実体化しないことの手動確認**（Jest では確かめにくい。設計書のテストの節）。`collab-worker` で次を実行し、結果を報告に書く。一時ディレクトリは最後に消す。

```bash
cd collab-worker
TMP=$(mktemp -d)
npx tsc src/yjsUpdateScan.ts --outDir "$TMP" --module ESNext --target ES2022 --moduleResolution Bundler --skipLibCheck
ln -s "$PWD/node_modules" "$TMP/node_modules"
echo '{"type":"module"}' > "$TMP/package.json"
# 2.0 MB の {} の配列（1 struct）の update を作る（普通のヒープで）
node --input-type=module -e "
import * as Y from 'yjs'; import { writeFileSync } from 'node:fs';
const doc = new Y.Doc(); doc.getMap('m').set('k', Array.from({ length: 1_000_000 }, () => ({})));
writeFileSync('$TMP/objects.bin', Y.encodeStateAsUpdate(doc));"
cat > "$TMP/scan.mjs" <<'EOF'
import { readFileSync } from "node:fs";
import { scanUpdate } from "./yjsUpdateScan.js";
const update = new Uint8Array(readFileSync(new URL("./objects.bin", import.meta.url)));
console.log(update.byteLength, JSON.stringify(scanUpdate(update)));
EOF
cat > "$TMP/diff.mjs" <<'EOF'
import { readFileSync } from "node:fs";
import * as Y from "yjs";
const update = new Uint8Array(readFileSync(new URL("./objects.bin", import.meta.url)));
console.log(Y.diffUpdate(update, Y.encodeStateVector(new Y.Doc())).byteLength);
EOF
node --max-old-space-size=16 "$TMP/scan.mjs"   # 期待: OOM にならず nested 1000001・maxStructValues 1000001 を出す
node --max-old-space-size=40 "$TMP/diff.mjs"   # 期待: OOM（heap out of memory）で落ちる（比較の対照）
rm -rf "$TMP"
```

`scan.mjs` が 16 MB で OOM になったら、走査が値を実体化している（`readAny`・`readVarString`・`readVarUint8Array` のコピーなど）ので直す。`diff.mjs` が 40 MB で通ってしまった場合は、その旨と出力を報告に書く（対照が成り立たないだけで、`scan.mjs` の結果が主）。

**Interfaces（後続 Task が使う）:** `import { scanUpdate, type UpdateScan } from "./yjsUpdateScan.js";`。`scanUpdate(update: Uint8Array): UpdateScan`（`{ structs; nested; maxStructValues; deleteRanges }`）。使わない内容の種類と途中で切れた update では例外を投げる。

---

### Task 3: `readNovelUpdate`・`measureNovelGrowth`

**Files:** 変更 `collab-worker/src/yjsDocumentGrowth.ts`、`collab-worker/src/documentBudget.ts`（`DocumentGrowth` の型だけ）、`collab-worker/src/CollabRoom.ts`（呼び出しの置き換え）、`collab-worker/tests/yjsDocumentGrowth.test.ts`、`collab-worker/tests/documentBudget.test.ts`（引数の型合わせだけ）、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 2 の `scanUpdate`。

- [x] **Step 1: テストを書く**

1. `yjsDocumentGrowth.test.ts` の import を `countDocStructs, measureNovelGrowth, readNovelUpdate, SPLIT_STATE_BYTES` にし、`import { scanUpdate } from "../src/yjsUpdateScan";` を足し、`measureNovelUpdate` の import を消して、ファイルの先頭に同名の補助関数を置く（既存の `measureNovelUpdate(...)` の呼び出しと期待値はそのまま使える）:

```ts
/**
 * 旧 measureNovelUpdate と同じ結果（{ structs, bytes }）。
 * 分割のテストは Y.Text（ContentString）を使い、readNovelUpdate の走査では拒否されるため、Y.diffUpdate を直接呼ぶ。
 */
function measureNovelUpdate(doc: Y.Doc, update: Uint8Array): { structs: number; bytes: number } {
  const novel = Y.diffUpdate(update, Y.encodeStateVector(doc));
  const { structs, bytes } = measureNovelGrowth(doc, novel, 0);
  return { structs, bytes };
}
```

「pending の予約で上限を超えた後の判定」の 2 つのテストの `budget.admit(...)` には、補助関数の結果に `nested: 0` を足して渡す（`budget.admit({ ...measureNovelUpdate(worker, x), nested: 0 })`。`admit` の形は Task 4 で変える）。

2. `yjsDocumentGrowth.test.ts` に `describe("readNovelUpdate", ...)` を足す（既存の `editedMapDoc` を使う）:
   - 空の文書: `const update = Y.encodeStateAsUpdate(editedMapDoc(50, 100));` → `readNovelUpdate(new Y.Doc(), update)` の `novel` が `Y.diffUpdate(update, Y.encodeStateVector(new Y.Doc()))` と `toEqual`（`update` そのものとは一致しない。yjs 13.6.33 の `encodeStateAsUpdate` は origin のある `ContentDeleted` の Item にも BIT6 を立てて info=161 と書き、`diffUpdate` を通すと 129 になる）、`novel.byteLength` が `update.byteLength` と等しく、`lowerBound` が `{ structs: scanUpdate(update).structs, bytes: update.byteLength, nested: scanUpdate(update).nested }`。
   - 同じ内容を持つ文書: `target` に `update` を適用してから `readNovelUpdate(target, update)` → `lowerBound.structs` が 0、`novel` が `Y.diffUpdate(update, Y.encodeStateVector(target))` と `toEqual`、`lowerBound.bytes === novel.byteLength`、`lowerBound.nested` が 0。
   - 入れ子の値: `doc.getMap("meta").set("relations", [{ id: 1, fromId: 2, toId: 3, kind: "x", directed: true }])` の update を空の文書へ → `lowerBound.nested` が 7（配列 1・object 1・キー 5）で、`scanUpdate(update).nested` と一致する。
   - 下限であること: `editedMapDoc(50, 100)` から 10 ノードを `nodes.delete` した文書（長さ 2 以上の `GC` ができる。`Y.decodeUpdate(update).structs` に `length >= 2` の `Y.GC` があることを先に `expect`）の update を空の文書へ → `lowerBound.structs <= measureNovelGrowth(empty, novel, lowerBound.nested).structs`。
   - 使わない内容の種類: Y.Text の update で `readNovelUpdate` が例外を投げる。
3. `measureNovelGrowth` の `nested`: `measureNovelGrowth(new Y.Doc(), update, 123).nested === 123`（走査の値をそのまま返す）。
4. `documentBudget.test.ts` の `admit({ structs, bytes })` の引数に `nested: 0` を足す（型合わせ。期待値は変えない。Task 4 で書き直す）。
5. `CollabRoom.test.ts` の「CollabRoom の文書の上限」に足す:

```ts
it("使わない内容の種類（Y.Text）の update は適用せずに invalid-message を出し、接続は閉じない", async () => {
  const { admin, sender, receiver } = await openPair();
  const doc = new Y.Doc();
  doc.getText("t").insert(0, "abc");
  const before = await exportBytes(admin);

  sender.message(encodeSyncUpdate(Y.encodeStateAsUpdate(doc)));

  expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
  expect(sender.close).not.toHaveBeenCalled();
  expect(receiver.send).not.toHaveBeenCalled();
  expect(await exportBytes(admin)).toEqual(before);
  sender.message(encodeSyncUpdate(makeUpdate("Valid")));
  expect(readName(await exportBytes(admin))).toBe("Valid");
});
```

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/yjsDocumentGrowth.test.ts tests/CollabRoom.test.ts`。`yjsDocumentGrowth.test.ts` は `../src/yjsDocumentGrowth` に `measureNovelGrowth`・`readNovelUpdate` の export が無いため、スイートの読み込みが `SyntaxError: ... does not provide an export named ...` で失敗する（0 件。既存のテストも走らない）。`CollabRoom.test.ts` は import を変えないので読み込まれ、Y.Text のテストだけが「今は適用される」ことで失敗する。
  - `yjsDocumentGrowth.test.ts` の新しいテスト（`readNovelUpdate`・`measureNovelGrowth` の `nested`）が正しい理由で落ちることは、この RED では確かめられない。Step 4 の GREEN の後に、新しいテストの期待値を 1 つずつ一時的に崩して（例: `lowerBound.nested` の期待を `7` から `8`、`toBeLessThanOrEqual` を `toBeGreaterThan` に、`measureNovelGrowth(..., 123).nested` の期待を `124` に）、そのテストが期待値の不一致で落ちることを確かめてから元に戻す。崩して落ちたテスト名を報告に書く。

- [x] **Step 3: 実装する**

1. `documentBudget.ts` の型を `export type DocumentGrowth = { bytes: number; structs: number; nested: number };` にする（`admit` の実装はまだ変えない。`nested` は読まない）。
2. `yjsDocumentGrowth.ts`: `import { scanUpdate } from "./yjsUpdateScan.js";`。

```ts
/**
 * update から Worker の文書にすでにある部分を除いた残り（新しい部分）を取り出し、実体化せずに数える。
 * lowerBound は decode した後に数える増加（measureNovelGrowth）以下の値（分割を数えないため）。
 * 読めない update・使わない内容の種類では例外を投げる。
 */
export function readNovelUpdate(
  doc: Y.Doc,
  update: Uint8Array,
): { novel: Uint8Array; lowerBound: DocumentGrowth } {
  const novel = Y.diffUpdate(update, Y.encodeStateVector(doc));
  const scan = scanUpdate(novel);
  return { novel, lowerBound: { structs: scan.structs, bytes: novel.byteLength, nested: scan.nested } };
}
```

   今の `measureNovelUpdate(doc, update)` を `measureNovelGrowth(doc: Y.Doc, novel: Uint8Array, nested: number): DocumentGrowth` にする。先頭の `Y.diffUpdate` を消して `novel` を受け取り、戻り値に `nested` を足す。struct の数と byte 数の数え方（分割・`GC`・`Y.Skip`・削除済みの扱い）は変えない。JSDoc を「新しい部分（readNovelUpdate の novel）を decode して…。nested は走査の値をそのまま返す（分割で入れ子の値は増えない）」に直す。`reservePendingStructs` の JSDoc の `measureNovelUpdate` も `measureNovelGrowth` に直す。
3. `CollabRoom.ts`: import を `countDocStructs, measureNovelGrowth, readNovelUpdate` にし、`judgeSyncMessage` と `handleSeed` の `measureNovelUpdate(this.doc, x)` を次に置き換える（`admit` の形は Task 4 で変える）:

```ts
const { novel, lowerBound } = readNovelUpdate(this.doc, update);
growth = measureNovelGrowth(this.doc, novel, lowerBound.nested);
```

   `handleSeed` は例外を捕まえない今の形のまま（`const { novel, lowerBound } = readNovelUpdate(this.doc, body); if (!this.documentBudget.admit(measureNovelGrowth(this.doc, novel, lowerBound.nested))) { ... }`）。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:**
- `readNovelUpdate(doc: Y.Doc, update: Uint8Array): { novel: Uint8Array; lowerBound: DocumentGrowth }`
- `measureNovelGrowth(doc: Y.Doc, novel: Uint8Array, nested: number): DocumentGrowth`
- `DocumentGrowth = { bytes: number; structs: number; nested: number }`（`documentBudget.ts`）
- `measureNovelUpdate` は無くなる。

---

### Task 4: `documentBudget.admit(lowerBound, measure)` と文書の入れ子の上限

**Files:** 変更 `collab-worker/src/documentBudget.ts`、`collab-worker/src/CollabRoom.ts`、`collab-worker/tests/documentBudget.test.ts`、`collab-worker/tests/yjsDocumentGrowth.test.ts`（budget を作る 2 か所）、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 2 の `scanUpdate`、Task 3 の `readNovelUpdate`・`measureNovelGrowth`。

- [x] **Step 1: テストを書く**

1. `documentBudget.test.ts` を書き直す。import は `import { jest } from "@jest/globals";` と `import { createDocumentBudget, type DocumentBudget } from "../src/documentBudget";`。補助関数:

```ts
type Growth = { structs: number; bytes: number; nested: number };

function budget(options: { structs?: number; measured?: Array<{ bytes: number; nested: number }> } = {}) {
  let structs = options.structs ?? 0;
  const measured = [...(options.measured ?? [])];
  const measureDocument = jest.fn(() => measured.shift() ?? { bytes: 0, nested: 0 });
  const subject = createDocumentBudget({
    countStructs: () => structs,
    measureDocument,
    limits: { maxStructs: 100, maxBytes: 100, maxNested: 100 },
  });
  return { subject, measureDocument, setStructs: (value: number) => { structs = value; } };
}

const g = (structs: number, bytes: number, nested = 0): Growth => ({ structs, bytes, nested });

/** lowerBound と measure の結果が同じ（分割の無い update） */
function admitSame(subject: DocumentBudget, growth: Growth): boolean {
  return subject.admit(growth, () => growth);
}
```

   ケース（期待値）:
   - **既存のテストを `lowerBound` と `measure` の両方で**: 既存の 7 つのテスト（struct の上限ちょうど・`structs = 0` は byte 数だけ・見積もりが上限内なら測らない・測り直しで通す・拒否・ちょうど上限・拒否した分は足さない・struct で拒否したら測らない）を `admitSame` で書き直す（`encodedBytes` の値 `60` は `{ bytes: 60, nested: 0 }`）。加えて「`structs = 0` は byte 数だけ」を、`lowerBound = g(0, 2)`・`measure` が `g(0, 2)` と、`lowerBound = g(0, 2)`・`measure` が `g(1, 2)`（予約で上限を超えた後、`measure` で struct が出たら拒否）の 2 通りで確かめる（L-1793）。
   - **`lowerBound` で拒否したら `measure` を呼ばない**（RED の中心）: `measure = jest.fn(() => g(0, 0))`。`budget({ structs: 100 })` で `admit(g(1, 0), measure)` → `false`、`measure` は呼ばれない。`budget({ measured: [{ bytes: 90, nested: 0 }] })` で `admitSame(g(0, 95))` の後（見積もり 95）、`admit(g(0, 11), measure)` → 95 + 11 > 100 で測り直し、90 + 11 > 100 で `false`、`measure` は呼ばれない。入れ子でも同じ（`measured: [{ bytes: 0, nested: 95 }]`、`admitSame(g(0, 0, 95))` の後 `admit(g(0, 0, 6), measure)` → `false`、`measure` は呼ばれない）。
   - **`lowerBound` が通ると `measure` を 1 回呼び、その結果で判定する**（2 つの小ケースはそれぞれ新しい `budget()` で）: `admit(g(0, 10), measure)` で `measure` が `g(0, 101)` を返す → `false`（`measure` は 1 回。RED: 今の `admit` は `measure` を呼ばない）。別の budget で `measure` が `g(0, 30, 40)` を返す → `true`、続く `admitSame(g(0, 70, 60))` は見積もり（30 + 70 ≤ 100、40 + 60 ≤ 100）で測り直さずに通り、さらに `admitSame(g(0, 1))` は 100 + 1 > 100 で測り直す（`measureDocument` が 1 回呼ばれる）。
   - **入れ子の値の見積もり**: `admitSame(g(0, 0, 50))` を 2 回 → どちらも `true`、`measureDocument` は呼ばれない。`budget({ measured: [{ bytes: 0, nested: 60 }] })` で `admitSame(g(0, 0, 100))` → `true`、`admitSame(g(0, 0, 40))` → 見積もり 140 > 100 で測り直し、60 + 40 = 100 で `true`（`measureDocument` 1 回）。`budget({ measured: [{ bytes: 0, nested: 61 }] })` で同じ手順 → 2 回目は `false`。
   - **1 回の `admit` で `measureDocument` は多くても 1 回**: `budget({ measured: [{ bytes: 50, nested: 0 }, { bytes: 0, nested: 0 }] })` で、最初に `admitSame(g(0, 100))` で見積もりを 100 にしておき、`admit(g(0, 10), () => g(0, 60))` → `lowerBound` で測り直し（50 + 10 ≤ 100）、`measure` の 60 は 50 + 60 > 100 で、もう測り直さずに `false`。`measureDocument` は 1 回だけ（2 回目を呼ぶと 0 が返って通ってしまうので、呼び過ぎを検出できる）。続けて `admit(g(0, 10), () => g(0, 40))` → 50 + 10・50 + 40 ≤ 100 で測り直さずに `true`（`measureDocument` は 1 回のまま）。
   - **`measure` が例外を投げたら投げ、見積もりは変わらない**: `admitSame(g(0, 90))` の後、`expect(() => subject.admit(g(0, 1), () => { throw new Error("boom"); })).toThrow("boom")`。続く `admitSame(g(0, 10))` は 90 + 10 ≤ 100 で測り直さずに通る（`measureDocument` は呼ばれない）。
2. `yjsDocumentGrowth.test.ts` の「pending の予約で上限を超えた後の判定」の 2 つの `createDocumentBudget` を `measureDocument: () => { const u = Y.encodeStateAsUpdate(worker); return { bytes: u.byteLength, nested: 0 }; }`・`limits: { maxStructs: 100, maxBytes: 1_000_000, maxNested: 1_000_000 }` にし、`budget.admit(x)` を `budget.admit(x, () => x)`（`x = { ...measureNovelUpdate(...), nested: 0 }`）にする。期待値は変えない。
3. `CollabRoom.test.ts` に足す（`COLLAB_MAX_DOC_NESTED_VALUES` を import に足す）。`emptyObjectsUpdate` は describe の外（`manyKeysUpdate` などと並ぶモジュールの関数）に置き、テストは「CollabRoom の文書の上限」の describe に置く:

```ts
/** 1 つの Map のキーに {} を count 個の配列を入れた update（入れ子の値は count + 1） */
function emptyObjectsUpdate(key: string, count: number): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap("m").set(key, Array.from({ length: count }, () => ({})));
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

it("文書全体の入れ子の値が上限を超える 2 通目は適用せずに document-too-large で閉じる", async () => {
  const { admin, sender, receiver } = await openPair();
  sender.message(encodeSyncUpdate(emptyObjectsUpdate("a", 150_000)));
  expect(sender.close).not.toHaveBeenCalled();
  const before = await exportBytes(admin);
  receiver.send.mockClear();

  sender.message(encodeSyncUpdate(emptyObjectsUpdate("b", 150_000)));

  expectTooLarge(sender);
  expect(receiver.send).not.toHaveBeenCalled();
  expect(await exportBytes(admin)).toEqual(before);
}, 60_000);
```

   （150,000 × 2 ＋ 2 が `COLLAB_MAX_DOC_NESTED_VALUES` を超え、1 通の入れ子は上限の内側であることをテストの中で `expect(150_001).toBeLessThanOrEqual(COLLAB_MAX_DOC_NESTED_VALUES)`・`expect(300_002).toBeGreaterThan(COLLAB_MAX_DOC_NESTED_VALUES)` で示す。）

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/documentBudget.test.ts tests/yjsDocumentGrowth.test.ts tests/CollabRoom.test.ts`。今の `admit` は `measure` を呼ばず `measureDocument` も無い（`options.encodedBytes is not a function`）ため失敗し、CollabRoom の入れ子のテストは 2 通目が適用されて失敗する。

- [x] **Step 3: 実装する**

1. `documentBudget.ts`:

```ts
/** 適用で文書が増える量の見積もり */
export type DocumentGrowth = { bytes: number; structs: number; nested: number };

export type DocumentBudgetOptions = {
  /** 今の文書の struct の数（pending を含む） */
  countStructs: () => number;
  /** 今の文書の encodeStateAsUpdate の byte 数と入れ子の値の数（重いので必要なときだけ呼ぶ） */
  measureDocument: () => { bytes: number; nested: number };
  limits: { maxStructs: number; maxBytes: number; maxNested: number };
};

export type DocumentBudget = {
  /**
   * lowerBound（decode の前に分かる下限）で判定し、超えるなら measure を呼ばずに false。
   * 通れば measure()（decode して数えた増加）で同じ判定をし、通したら byte 数と入れ子の値の数を次の見積もりに足して true。
   * measureDocument を呼ぶのは 1 回の admit で多くても 1 回。measure の例外はそのまま投げる（見積もりには足さない）。
   */
  admit: (lowerBound: DocumentGrowth, measure: () => DocumentGrowth) => boolean;
};
```

   実装の方針: `lastMeasuredBytes`・`lastMeasuredNested`・`pendingBytes`・`pendingNested` を持つ。`admit` の中で `let remeasured = false;` と内部の `fits(growth)` を作る。
   - `growth.structs > 0 && countStructs() + growth.structs > maxStructs` なら `false`（今と同じ）。
   - 見積もり（`last + pending + growth`）が byte 数か入れ子のどちらかで上限を超え、まだ測り直していなければ `measureDocument()` で `last*` を測り直し、`pending*` を 0 にし、`remeasured = true`。測り直した後は `last* + pending* + growth` で判定する（`pending*` は 0 なので、同じ `admit` の 2 回目の判定もこの値で比べる）。
   - `admit`: `if (!fits(lowerBound)) return false; const growth = measure(); if (!fits(growth)) return false; pendingBytes += growth.bytes; pendingNested += growth.nested; return true;`
2. `CollabRoom.ts`:
   - `import { scanUpdate } from "./yjsUpdateScan.js";`、`COLLAB_MAX_DOC_NESTED_VALUES` を import に足す。
   - `documentBudget` の作成を次にする:

```ts
private readonly documentBudget = createDocumentBudget({
  countStructs: () => countDocStructs(this.doc),
  measureDocument: () => {
    const state = encodeStateAsUpdate(this.doc);
    return { bytes: state.byteLength, nested: scanUpdate(state).nested };
  },
  limits: {
    maxStructs: COLLAB_MAX_DOC_STRUCTS,
    maxBytes: COLLAB_MAX_DOC_BYTES,
    maxNested: COLLAB_MAX_DOC_NESTED_VALUES,
  },
});
```

   - `judgeSyncMessage`: `readNovelUpdate` と `admit` を同じ `try` の中に置き、`admit(lowerBound, () => measureNovelGrowth(this.doc, novel, lowerBound.nested))` にする（`measureNovelGrowth` の例外は `invalid-message`）:

```ts
private judgeSyncMessage(data: Uint8Array): SyncMessageVerdict {
  try {
    const update = readSyncUpdatePayload(data);
    if (update === null) return "admit";
    const { novel, lowerBound } = readNovelUpdate(this.doc, update);
    return this.documentBudget.admit(lowerBound, () =>
      measureNovelGrowth(this.doc, novel, lowerBound.nested),
    )
      ? "admit"
      : "document-too-large";
  } catch {
    return "invalid-message";
  }
}
```

   - `handleSeed`: 同じく `admit(lowerBound, () => measureNovelGrowth(this.doc, novel, lowerBound.nested))`。例外は捕まえない。
   - `DocumentGrowth` の import が使われなくなったら消す。
   - `CollabRoomEmptyUpdate.test.ts` は `encodeStateAsUpdate` を空にするが、update を送らないので `measureDocument` は呼ばれない。失敗したら原因を調べて報告する（テストを消さない）。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:**
- `createDocumentBudget({ countStructs, measureDocument, limits: { maxStructs, maxBytes, maxNested } }): DocumentBudget`
- `DocumentBudget.admit(lowerBound: DocumentGrowth, measure: () => DocumentGrowth): boolean`
- `CollabRoom` の `judgeSyncMessage(data: Uint8Array): SyncMessageVerdict`（Task 5・6 が書き足す）
- テスト（`CollabRoom.test.ts` のモジュールの関数）: `emptyObjectsUpdate(key: string, count: number): Uint8Array`（1 つの Map のキーに `{}` を count 個の配列。入れ子の値は count + 1。Task 6 が使う）

---

### Task 5: 1 通の上限（認証後・認証前・文字列・step1）

**Files:** 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 1 の定数、Task 4 の `judgeSyncMessage`。

- [x] **Step 1: テストを書く**（`CollabRoom.test.ts` に `describe("CollabRoom の 1 通の上限", ...)` を足す。`COLLAB_MAX_TICKET_MESSAGE_BYTES`・`COLLAB_MAX_SYNC_STEP1_BYTES`・`COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE` を import に足す。`openPair` は「文書の上限」の describe の外（モジュールの関数）へ移して共有する）

テスト内の補助関数:

```ts
function expectMessageTooLarge(socket: TestSocket) {
  expect(socket.close).toHaveBeenCalledWith(COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE);
  expect(console.log).toHaveBeenCalledWith("ws-message-rejected reason=message-too-large");
  expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=document-too-large");
  expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=invalid-message");
}

/**
 * 全体がちょうど totalBytes の step1。state vector は正しい 1 件（client 1・clock 0）の後ろを 0 で埋める
 * （y-protocols の readSyncStep1 は state vector の後ろの byte を読まない）。
 */
function step1OfSize(totalBytes: number): Uint8Array {
  let svLength = totalBytes - 2;
  for (;;) {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep1);
    const sv = new Uint8Array(svLength);
    sv.set([1, 1, 0]); // 件数 1、client 1、clock 0
    encoding.writeVarUint8Array(encoder, sv);
    const message = encoding.toUint8Array(encoder);
    if (message.byteLength === totalBytes) return message;
    svLength -= message.byteLength - totalBytes;
  }
}
```

ケース（期待値）:

1. **step1 の上限**（RED）: `step1OfSize(COLLAB_MAX_SYNC_STEP1_BYTES)` を送る → 閉じず、`sender.send` が 1 回（step2 の応答）。`step1OfSize(COLLAB_MAX_SYNC_STEP1_BYTES + 1)` を送る → `expectMessageTooLarge(sender)`、`sender.send` は増えない。既存の「step1 は判定せずに step2 で応答する（回帰）」はそのまま通る。
2. **認証後の 1 通の上限**（RED）: `const exact = new Uint8Array(COLLAB_MAX_MESSAGE_BYTES).fill(99);`（先頭 99 は未知の種類）を送る → 閉じない。`new Uint8Array(COLLAB_MAX_MESSAGE_BYTES + 1).fill(99)` → `expectMessageTooLarge`。`ArrayBuffer` で送っても同じ（`.buffer` を渡す）。
3. **上限を超える sync の update は適用も配信もされない**（RED）: `const doc = new Y.Doc(); doc.getMap("map").set("name", "x".repeat(COLLAB_MAX_MESSAGE_BYTES));` の update を `encodeSyncUpdate` で送る → `expectMessageTooLarge(sender)`、`receiver.send` は呼ばれず、`exportBytes` は送る前と同じ。
4. **文字列のメッセージ**（RED）: 認証後に `"a".repeat(COLLAB_MAX_MESSAGE_BYTES + 1)` → `expectMessageTooLarge`。このとき `jest.spyOn(TextEncoder.prototype, "encode")` が呼ばれない（`length` で先に拒否する）。別の接続で `"あ".repeat(Math.floor(COLLAB_MAX_MESSAGE_BYTES / 3) + 1)`（`length` は上限以下、UTF-8 で上限を超える。テストの中で両方を `expect` で示す）→ `expectMessageTooLarge`。
5. **認証前**（RED）: 未認証のソケットに `` `ticket:${"a".repeat(COLLAB_MAX_TICKET_MESSAGE_BYTES)}` `` を送る → 同期的に `close(4401, "unauthorized")`、`console.log` に `ws-auth-failed reason=message-too-large`、`ws-auth-failed reason=invalid-ticket` は出ない。`TextEncoder` でバイナリにして `.buffer` で送っても同じ。
   - ちょうど 4 KiB は大きさでは拒否しない: `` `ticket:${"a".repeat(COLLAB_MAX_TICKET_MESSAGE_BYTES - "ticket:".length)}` `` を送り、既存の「無効なデータを無視し…」と同じく `socket.close.mockImplementationOnce(() => resolve())` の Promise で close を待つ → `4401` で閉じ、ログは `ws-auth-failed reason=invalid-ticket`（`message-too-large` は出ない）。
   - 正当なチケットは今までどおり通る（既存の `authenticate` を使うテストが通ること）。
6. **閉じた後のメッセージは処理しない**: ケース 2 の 1 byte 超えで閉じた後、同じ接続から `encodeSyncUpdate(makeUpdate("After"))` と awareness（`createAwareness(new Y.Doc())` に `setLocalState({ name: "x" })` して `encodeAwarenessUpdate`）を送る → `exportBytes` の名前は `undefined`、`receiver.send` は呼ばれない。
7. **文書の上限との順序（回帰）**: 既存の「適用後の byte 数が上限を超える update は…」（`"x".repeat(COLLAB_MAX_DOC_BYTES + 1)`、1 通の上限の内側）が、今までどおり `document-too-large` で閉じる。`expectTooLarge` に `expect(console.log).not.toHaveBeenCalledWith("ws-message-rejected reason=message-too-large")` を足して固定する。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/CollabRoom.test.ts`。ケース 1〜5 が失敗する（今は大きさを見ない。認証前は `invalid-ticket` になる）。

- [x] **Step 3: 実装する**（`CollabRoom.ts`）

1. `SyncMessageVerdict` に `"message-too-large"` を足す。
2. `onSocketMessage` の冒頭（`rejected` の判定の直後、`TextEncoder` の前）を次にする:

```ts
if (session.rejected) return;
const message =
  typeof raw === "string"
    ? raw
    : raw instanceof ArrayBuffer
      ? new Uint8Array(raw)
      : raw instanceof Uint8Array
        ? raw
        : null;
if (message === null) return;
const limit = session.authed ? COLLAB_MAX_MESSAGE_BYTES : COLLAB_MAX_TICKET_MESSAGE_BYTES;
// 文字列は length（UTF-16 のコード単位）で先に拒否する。UTF-8 の byte 数は length 以上なので正当な文字列を拒否しない
if (this.exceedsMessageLimit(message, limit)) {
  this.rejectOversizedMessage(session);
  return;
}
const data = typeof message === "string" ? new TextEncoder().encode(message) : message;
if (typeof message === "string" && this.exceedsMessageLimit(data, limit)) {
  this.rejectOversizedMessage(session);
  return;
}
```

3. private メソッドを足す:

```ts
/** 1 通が上限を超えるか。文字列は length、byte 列は byteLength で比べる */
private exceedsMessageLimit(message: string | Uint8Array, limit: number): boolean {
  return (typeof message === "string" ? message.length : message.byteLength) > limit;
}

/** 1 通が大きすぎる接続を閉じる。認証前は既存の認証失敗と同じ 4401、認証後は 4413 */
private rejectOversizedMessage(session: SessionSocket): void {
  if (session.authed) {
    this.rejectSocket(
      session,
      COLLAB_CLOSE_TOO_LARGE,
      COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
      "message-too-large",
    );
    return;
  }
  session.rejected = true;
  logSafe("ws-auth-failed reason=message-too-large");
  try {
    session.socket.close(4401, "unauthorized");
  } catch {
    /* ignore */
  }
}
```

4. `judgeSyncMessage` の step1 の分岐を `if (update === null) return data.byteLength > COLLAB_MAX_SYNC_STEP1_BYTES ? "message-too-large" : "admit";` にする（`handleSyncMessage` が state vector を読むのはその後）。
5. `onSocketMessage` の sync の分岐に、`verdict === "message-too-large"` なら `rejectSocket(session, COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE, "message-too-large")` して戻る分岐を足す。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `CollabRoom` の private `exceedsMessageLimit(message: string | Uint8Array, limit: number): boolean`・`rejectOversizedMessage(session: SessionSocket): void`。`SyncMessageVerdict = "admit" | "invalid-message" | "document-too-large" | "message-too-large"`。テストの `openPair`・`expectMessageTooLarge`・`step1OfSize` はモジュールの関数（後続 Task が使う）。

---

### Task 6: 1 通の中の数の上限（sync と seed）

**Files:** 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 2 の `scanUpdate`、Task 4・5 の `judgeSyncMessage`。

- [x] **Step 1: テストを書く**（`describe("CollabRoom の 1 通の中の数", ...)`。`COLLAB_MAX_STRUCT_VALUES`・`COLLAB_MAX_DOC_NESTED_VALUES` を import し、`scanUpdate` を `../src/yjsUpdateScan` から import する。重いテストは `60_000`）

テスト内の補助関数:

```ts
/** 1 つの Map のキーに 0 を count 個の配列を入れた update（1 struct の値の数は count + 1、入れ子は 1） */
function zerosUpdate(count: number): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap("m").set("k", new Array(count).fill(0));
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

/** struct を持たず、client 1 の削除範囲（clock 2i から長さ 1）を count 個持つ V1 の update */
function deleteRangesUpdate(count: number): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0); // struct の client の数
  encoding.writeVarUint(encoder, 1); // 削除範囲の client の数
  encoding.writeVarUint(encoder, 1);
  encoding.writeVarUint(encoder, count);
  for (let i = 0; i < count; i++) {
    encoding.writeVarUint(encoder, i * 2);
    encoding.writeVarUint(encoder, 1);
  }
  return encoding.toUint8Array(encoder);
}
```

ケース（期待値）:

1. **入れ子の値**（RED）: `emptyObjectsUpdate("k", 1_000_000)`（Task 4 の関数。2.0 MB、1 struct）を送る → `expectMessageTooLarge(sender)`、`receiver.send` は呼ばれず、`exportBytes` は送る前と同じ（今は Task 4 の文書の入れ子の上限で `document-too-large` になる）。`emptyObjectsUpdate("k", COLLAB_MAX_DOC_NESTED_VALUES - 1)`（入れ子がちょうど上限）は 1 通の数では拒否されない（`sender.close` が呼ばれない）。
2. **1 struct の値**（RED）: `zerosUpdate(COLLAB_MAX_STRUCT_VALUES)`（値の数は上限＋1）→ `expectMessageTooLarge`。`zerosUpdate(COLLAB_MAX_STRUCT_VALUES - 1)`（ちょうど）→ 閉じない（文書の上限の内側であることを `byteLength < COLLAB_MAX_DOC_BYTES` で示す）。
3. **削除範囲**（RED）: `deleteRangesUpdate(COLLAB_MAX_DOC_STRUCTS + 1)` → `expectMessageTooLarge`。`deleteRangesUpdate(COLLAB_MAX_DOC_STRUCTS)` → 閉じない。
   - ケース 1〜3 の「ちょうど」と「超える」は、別の `it`（それぞれ新しい `openPair()`）で確かめる。超える方で接続が閉じられると、その接続の後のメッセージは処理されないので、同じ接続で続けると「ちょうど」の確認が成り立たない。「ちょうど」の `it` は、閉じないこと（`sender.close` が呼ばれず、`message-too-large` のログが出ない）を確かめる。ケース 1・2 は適用されたこと（`exportBytes` が送る前と変わり、`receiver.send` が呼ばれる）も確かめる。ケース 3 は Worker に無い client への削除範囲だけで、pending の削除になり `update` が出ないので、適用・配信は確かめない。
4. **seed**（RED）: `admin("seed", "POST", zerosUpdate(COLLAB_MAX_STRUCT_VALUES))` → 413、`console.log` に `seed-too-large`、`exportBytes` は空の文書のまま。続けて `makeUpdate("Seed")` の seed は 204。
5. **正当な形の最大に近い文書の step2 が空のルームで通る**（回帰。L-049）:

```ts
/** meta の groups だけの文書（1 件が { id, nodeIds: [2 個], label: "" }、id は 13 桁） */
function groupsOnlyUpdate(count: number): Uint8Array {
  const doc = new Y.Doc();
  const base = 1_700_000_000_000;
  doc.getMap("meta").set(
    "groups",
    Array.from({ length: count }, (_, i) => ({
      id: base + i * 3,
      nodeIds: [base + i * 3 + 1, base + i * 3 + 2],
      label: "",
    })),
  );
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}
```

   `count` は `Math.floor((COLLAB_MAX_DOC_BYTES * 0.9) / 50)` から始め、`update.byteLength` が `COLLAB_MAX_DOC_BYTES * 0.85` 以上・`COLLAB_MAX_DOC_BYTES` 未満であることを `expect` する（外れたら 1 件の大きさを測って `count` の式を直し、報告に書く）。`scanUpdate(update)` の `nested` が 180,000 より大きく `COLLAB_MAX_DOC_NESTED_VALUES` 以下、`maxStructValues` が 330,000 より大きく `COLLAB_MAX_STRUCT_VALUES` 以下であることも `expect` する（テストが上限の近くを試していることの確認）。`encodeSyncStep2(update)` を送る → 閉じず、`exportBytes` を Y.Doc に適用した `meta` の `groups` の長さが `count`。
6. 既存の「Worker の作り直し後、複数の接続が同じ文書を step2 で戻しても通る」と「上限の近くまで育てた文書は空のルームへ step2 で戻しても通る（回帰）」が struct の上限 100,000 でそのまま通る（変更しない）。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/CollabRoom.test.ts`。ケース 1〜4 が失敗する（1 は `document-too-large`、2〜4 は通ってしまう）。

- [x] **Step 3: 実装する**（`CollabRoom.ts`）

1. モジュールの関数を足す（`COLLAB_MAX_STRUCT_VALUES` を `./constants.js` から、`type UpdateScan` を `./yjsUpdateScan.js` の import に足す: `import { scanUpdate, type UpdateScan } from "./yjsUpdateScan.js";`）:

```ts
/**
 * 1 通の中の数が上限を超えるか（Y.diffUpdate の前に、受けた update 全体で判定する）。
 * 文書の残りの枠ではなく文書の上限そのものと比べる（Worker の作り直し後の step2 は、すでにある内容を含んだまま届くため）。
 */
function exceedsUpdateCountLimits(scan: UpdateScan): boolean {
  return (
    scan.nested > COLLAB_MAX_DOC_NESTED_VALUES ||
    scan.maxStructValues > COLLAB_MAX_STRUCT_VALUES ||
    scan.deleteRanges > COLLAB_MAX_DOC_STRUCTS
  );
}
```

2. `judgeSyncMessage` を次にする（`scanUpdate`・`readNovelUpdate`・`measureNovelGrowth` の例外は `invalid-message`）:

```ts
private judgeSyncMessage(data: Uint8Array): SyncMessageVerdict {
  try {
    const update = readSyncUpdatePayload(data);
    if (update === null) {
      return data.byteLength > COLLAB_MAX_SYNC_STEP1_BYTES ? "message-too-large" : "admit";
    }
    if (exceedsUpdateCountLimits(scanUpdate(update))) return "message-too-large";
    const { novel, lowerBound } = readNovelUpdate(this.doc, update);
    return this.documentBudget.admit(lowerBound, () =>
      measureNovelGrowth(this.doc, novel, lowerBound.nested),
    )
      ? "admit"
      : "document-too-large";
  } catch {
    return "invalid-message";
  }
}
```

   JSDoc を「step1 は 64 KiB までなら通す（state vector は読まない）。step2・update は Y.diffUpdate の前に走査し、使わない内容の種類・途中で切れた update は invalid-message、1 通の中の数が上限を超えるなら message-too-large。decode の前に文書の残りの枠で判定し、超えるなら document-too-large」に直す。
3. `handleSeed` の空の body の判定の後を次にする（例外は今までどおり捕まえない）:

```ts
if (exceedsUpdateCountLimits(scanUpdate(body))) {
  logSafe("seed-too-large");
  return new Response("Payload Too Large", { status: 413 });
}
const { novel, lowerBound } = readNovelUpdate(this.doc, body);
if (!this.documentBudget.admit(lowerBound, () => measureNovelGrowth(this.doc, novel, lowerBound.nested))) {
  logSafe("seed-too-large");
  return new Response("Payload Too Large", { status: 413 });
}
```

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `CollabRoom.ts` のモジュール関数 `exceedsUpdateCountLimits(scan: UpdateScan): boolean`。sync の判定はこれで完成（要件 1・4・5・6・13）。テストの `emptyObjectsUpdate`・`zerosUpdate`・`groupsOnlyUpdate` はモジュールの関数。

---

### Task 7: awareness の項目の読み書き

**Files:** 変更 `collab-worker/src/yjsProtocol.ts`、`collab-worker/tests/yjsProtocol.test.ts`

依存: なし（Task 1 の後ならいつでもよいが、番号順に実行する）。

- [x] **Step 1: テストを書く**（`yjsProtocol.test.ts` に `describe("readAwarenessEntries・encodeAwarenessEntries", ...)` を足す。`createAwareness`・`encodeAwarenessUpdate`・`handleAwarenessMessage`・`readAwarenessEntries`・`encodeAwarenessEntries` を import し、`MSG_AWARENESS` を `../src/constants` から import する）

テスト内の補助関数（Task 9・10 の `CollabRoom.test.ts` にも同じものを置く）:

```ts
/** awareness メッセージを手で組む（state は JSON.stringify する。状態の JSON をそのまま書きたいときは stateJson） */
function awarenessMessage(
  entries: Array<{ clientID: number; clock: number; state?: unknown; stateJson?: string }>,
): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const entry of entries) {
    encoding.writeVarUint(inner, entry.clientID);
    encoding.writeVarUint(inner, entry.clock);
    encoding.writeVarString(inner, entry.stateJson ?? JSON.stringify(entry.state ?? null));
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}
```

ケース（期待値）:

1. **y-protocols の項目を読む**（RED: 関数が無い）: 2 つの Awareness（`createAwareness(new Y.Doc())`）の片方に `setLocalState({ userId: "u", selectedNodeIds: [1, 2], viewportCenter: { x: 1, y: 2 } })`、もう片方に `setLocalState(null)` する。片方の Awareness に両方の状態を適用してから `encodeAwarenessUpdate(awareness, [a, b])` を読む → 2 項目。状態ありは `{ clientID: a, hasState: true, nested: 8 }`（外側の object 1＋キー 3＋`selectedNodeIds` の配列 1＋`viewportCenter` の object 1＋そのキー 2）、`clock` は `awareness.meta.get(a).clock`、`stateJson` は `JSON.stringify(state)`。`null` は `{ hasState: false, nested: 0, stateJson: "null" }`。
2. **入れ子の数え方**: `awarenessMessage([{ clientID: 1, clock: 1, state: { a: [{}, {}, {}] } }])` → `nested` は 1＋1＋1＋3 = 6。`state: "text"`・`state: 5` は `nested: 0`、`hasState: true`。
3. **作り直したメッセージの適用**: ケース 1 の項目から状態ありの項目だけを `encodeAwarenessEntries` で作り直し、新しい Awareness に `handleAwarenessMessage` で適用 → `getStates().get(a)` が元の状態と `toEqual`、`meta.get(a).clock` が元の clock、`b` は無い。全項目を作り直したメッセージは元のメッセージと `toEqual`（同じ形式で書く）。
4. **読めないメッセージで例外を投げる**:
   - 途中で切れた: ケース 1 のメッセージ `m` で、`i = 0..m.length - 1` のすべてについて、後ろに余分な byte を持つ `ArrayBuffer` の `subarray(0, i)`（Task 2 の `withTrailingBytes` と同じ作り方）で例外。
   - 状態が JSON として読めない: `awarenessMessage([{ clientID: 1, clock: 1, stateJson: "{" }])` で例外。
   - 種類が awareness でない: `Uint8Array.of(MSG_SYNC, 0)` で例外。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/yjsProtocol.test.ts`。`../src/yjsProtocol` に `readAwarenessEntries`・`encodeAwarenessEntries` の export が無いため、スイートの読み込みが `SyntaxError: ... does not provide an export named ...` で失敗する（0 件。既存の `encodeSyncUpdate`・`readSyncUpdatePayload` のテストも走らない）。新しいテストが正しい理由で落ちることは、GREEN の後に、ケース 1 の `nested` の期待（8）とケース 3 の clock の期待を一時的に崩して落ちることを見てから元に戻す（崩したテスト名を報告に書く）。

- [x] **Step 3: 実装する**（`yjsProtocol.ts`）

```ts
/** awareness メッセージの 1 項目（状態は JSON 文字列のまま持つ。JSON.parse の結果は返さない） */
export type AwarenessEntry = {
  clientID: number;
  clock: number;
  stateJson: string;
  /** 状態が null でない */
  hasState: boolean;
  /** 状態の入れ子の値の数（object・array と object のキー） */
  nested: number;
};

/**
 * awareness メッセージ（MSG_AWARENESS ＋ varUint8Array の update）の項目を読む（y-protocols 1.0.7 と同じ形式）。
 * 状態は JSON.parse して null かを見て入れ子の値を数え、結果は捨てる。
 * 長さが足りない・JSON として読めない・種類が awareness でないときは例外を投げる。
 */
export function readAwarenessEntries(data: Uint8Array): AwarenessEntry[] { /* 下の方針で書く */ }

/** 項目から awareness メッセージ（MSG_AWARENESS 付き）を作り直す。stateJson はそのまま書く */
export function encodeAwarenessEntries(entries: readonly AwarenessEntry[]): Uint8Array { /* 下の方針で書く */ }
```

方針:

- `readAwarenessEntries`: 外側の decoder で `readVarUint` が `MSG_AWARENESS` でなければ例外。update の長さ（`readVarUint`）が残りの byte 数を超えるなら例外、それ以外は `decoding.readUint8Array` で取り出す。内側で個数、項目ごとに clientID・clock（`readVarUint`）、状態の文字列の長さを読み、残りの byte 数を超えるなら例外、それ以外は `new TextDecoder("utf-8", { fatal: true })` で decode して `JSON.parse`（Task 2 と同じく `subarray` の外を読まないため、lib0 の `readVarString` は使わない）。
- 入れ子の値の数は明示的なスタックで数える（`Array.isArray` なら 1、`null` でない object なら 1 とキーの数）。
- `encodeAwarenessEntries`: 内側に個数・clientID・clock・`writeVarString(stateJson)`、外側に `MSG_AWARENESS` と `writeVarUint8Array`。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `import { readAwarenessEntries, encodeAwarenessEntries, type AwarenessEntry } from "./yjsProtocol.js";`。`readAwarenessEntries(data: Uint8Array): AwarenessEntry[]`、`encodeAwarenessEntries(entries: readonly AwarenessEntry[]): Uint8Array`。

テストの補助関数 `awarenessMessage`（Task 9 で `CollabRoom.test.ts` のモジュールの関数としてそのまま写す。テストファイルどうしで import しない）:

```ts
function awarenessMessage(
  entries: Array<{ clientID: number; clock: number; state?: unknown; stateJson?: string }>,
): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const entry of entries) {
    encoding.writeVarUint(inner, entry.clientID);
    encoding.writeVarUint(inner, entry.clock);
    encoding.writeVarString(inner, entry.stateJson ?? JSON.stringify(entry.state ?? null));
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}
```

---

### Task 8: `awarenessOwnership`

**Files:** 新規 `collab-worker/src/awarenessOwnership.ts`、新規 `collab-worker/tests/awarenessOwnership.test.ts`

依存: なし（Yjs と WebSocket に依存しない。項目は総称で受ける）。

- [x] **Step 1: テストを書く**（新規 `tests/awarenessOwnership.test.ts`）

テスト内の補助:

```ts
type Session = { userId: string; name: string };
const alice1: Session = { userId: "alice", name: "alice1" };
const alice2: Session = { userId: "alice", name: "alice2" };
const bob: Session = { userId: "bob", name: "bob" };
const ROOM = 999;
const state = (clientID: number) => ({ clientID, hasState: true });
const removal = (clientID: number) => ({ clientID, hasState: false });
function context(known: number[] = []) {
  return { roomClientId: ROOM, isKnownClientId: (id: number) => known.includes(id) || id === ROOM };
}
```

ケース（期待値。`judge` は記録を変えないので、通すときはテストが `commit` を呼ぶ）:

1. 最初の状態付きの項目は通り `claim` になる: `judge(alice1, [state(1)], context())` → `{ admitted: [state(1)], claim: 1, rejectedState: false }`。
2. 同じ接続の 2 つ目の clientID は落ちる: `commit(alice1, 1)` の後 `judge(alice1, [state(2)], context())` → `{ admitted: [], claim: null, rejectedState: true }`。`judge(alice1, [state(1)], ...)` は通る（`claim: 1`）。
3. 同じメッセージで 2 つ名乗ると 2 つ目が落ちる: 新しい ownership で `judge(alice1, [state(1), state(2)], context())` → `admitted: [state(1)]`、`claim: 1`、`rejectedState: true`。
4. 別の userId の clientID は落ちる: `commit(alice1, 1)` の後 `judge(bob, [state(1)], context())` → `admitted: []`、`rejectedState: true`。
5. 同じ userId の別の接続は通り、`commit` で持ち主が移る: `commit(alice1, 1)` → `judge(alice2, [state(1)], context())` は `claim: 1` → `commit(alice2, 1)` → `judge(bob, [state(1)], ...)` は落ちる。
6. 移した後に古い接続を `release` → `null`。新しい接続は続けて名乗れる（`judge(alice2, [state(1)])` が通る）、別の userId は名乗れない。新しい接続を `release` → `1`。その後も `judge(bob, [state(1)], context())` は落ち（`rejectedState: true`）、`judge(alice1, [state(1)], context())` は通る（`lastUserId` は `release` の後も残る）。
7. 移された古い接続は別の clientID を新しく名乗れる: 5 の後 `judge(alice1, [state(2)], context())` → `claim: 2`、`rejectedState: false`。
8. Worker 自身の clientID: `judge(alice1, [state(ROOM)], context())` → `admitted: []`、`rejectedState: true`。`judge(alice1, [removal(ROOM)], context())` → `admitted: []`、`rejectedState: false`（黙って落ちる）。
9. `null` の項目: 見ていない clientID（`removal(5)`、`context()`）は黙って落ちる（`admitted: []`、`rejectedState: false`、`claim: null`）。見たことのある他人の clientID（`removal(5)`、`context([5])`）は通る（`admitted: [removal(5)]`、`claim: null`）。混ぜた `[removal(5), removal(6)]`・`context([5])` は `[removal(5)]` だけ。
10. `release` を 2 回呼んでも 2 回目は `null`。名乗っていない接続の `release` は `null`。
11. `release` した clientID: `commit(alice1, 1)` → `release(alice1)` の後、`judge(bob, [state(1)], context([1]))` は落ち（`rejectedState: true`）、`judge(alice2, [state(1)], context([1]))` は通る（`claim: 1`）。
12. 他人が持つ clientID の `null`: `commit(alice1, 1)` の後、`judge(bob, [removal(1)], context([1]))` → `admitted: [removal(1)]`、`claim: null`、`rejectedState: false`。その後も `judge(bob, [state(1)], context([1]))` は落ち、`judge(alice1, [state(1)], ...)` は通る（持ち主は alice1 のまま）。
13. 状態付きと `null` の混在: `judge(alice1, [removal(5), state(1)], context([5]))` → `admitted: [removal(5), state(1)]`（受けた順）、`claim: 1`、`rejectedState: false`。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/awarenessOwnership.test.ts`。`../src/awarenessOwnership` が無いためモジュールの解決で失敗する。

- [x] **Step 3: 実装する** — 新規 `collab-worker/src/awarenessOwnership.ts`

```ts
/** judge に渡す Worker の状況 */
export type AwarenessOwnershipContext = {
  /** Worker 自身の Awareness の clientID */
  roomClientId: number;
  /** Worker の Awareness が見たことのある clientID か（awareness.meta にある） */
  isKnownClientId: (clientId: number) => boolean;
};

export type AwarenessJudgement<E> = {
  /** 適用してよい項目（受けた順） */
  admitted: E[];
  /** この接続が状態付きで名乗った clientID（無ければ null）。適用したら commit する */
  claim: number | null;
  /** 状態付きの項目を 1 つ以上落とした（ログ awareness-client-limit） */
  rejectedState: boolean;
};

export type AwarenessOwnership<S> = {
  judge<E extends { clientID: number; hasState: boolean }>(
    session: S,
    entries: readonly E[],
    context: AwarenessOwnershipContext,
  ): AwarenessJudgement<E>;
  commit(session: S, clientId: number): void;
  release(session: S): number | null;
};

/**
 * awareness の clientID の持ち主（接続）だけを持つ。Yjs と WebSocket に依存しない。
 * 持ち主の判定は owners だけで行う。held は「この接続が持っている clientID」の索引で、
 * owners.get(held.get(session)) === session のときだけ有効とみなす。
 */
export function createAwarenessOwnership<S extends { userId: string }>(): AwarenessOwnership<S> { /* 下の規則で書く */ }
```

規則（設計書の要件 10・11）:

- `judge`: 記録は変えない。`current` = `held.get(session)` が `owners` でこの接続を指すならその clientID、そうでなければ `null`。項目を順に見る。
  - `hasState` が偽: clientID が `roomClientId`、または `!isKnownClientId(clientID)` なら黙って飛ばす。それ以外は `admitted` に入れる。
  - `hasState` が真: clientID が `roomClientId` なら落とす（`rejectedState = true`）。`lastUserId.get(clientID)` があり、この接続の `userId` と違えば落とす（`release` の後も残るので、解放した clientID を別の userId の接続は名乗れない）。`claim ?? current` が `null` でなく clientID と違えば落とす。それ以外は `claim = clientID` にして `admitted` に入れる。
- `commit(session, clientId)`: 前の持ち主 `prev = owners.get(clientId)` がこの接続以外で、`held.get(prev) === clientId` なら `held.delete(prev)`。`owners.set(clientId, session)`、`held.set(session, clientId)`、`lastUserId.set(clientId, session.userId)`。
- `release(session)`: `id = held.get(session)`、`held.delete(session)`。`id !== undefined && owners.get(id) === session` なら `owners.delete(id)` して `id` を返す。それ以外は `null`。`lastUserId` は消さない。
- 内部の記録: `owners: Map<number, S>`、`held: WeakMap<S, number>`（`release` を取りこぼしても閉じた接続への参照を残さない）、`lastUserId: Map<number, string>`（clientID → 最後に名乗った userId。寿命は Worker の Awareness の `meta` と同じで、名乗った clientID ごとに数十 byte、接続の回数の分だけ増える。JSDoc に書く）。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `import { createAwarenessOwnership } from "./awarenessOwnership.js";`。`createAwarenessOwnership<S extends { userId: string }>(): AwarenessOwnership<S>`。`judge(session, entries, { roomClientId, isKnownClientId })`・`commit(session, clientId)`・`release(session): number | null`。

---

### Task 9: `CollabRoom` の awareness の判定

**Files:** 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 6（`onSocketMessage` の形）、Task 7 の `readAwarenessEntries`・`encodeAwarenessEntries`、Task 8 の `createAwarenessOwnership`。

- [x] **Step 1: テストを書く**（`describe("CollabRoom の awareness", ...)`。`COLLAB_MAX_AWARENESS_MESSAGE_BYTES`・`COLLAB_MAX_AWARENESS_STATE_NESTED`・`MSG_AWARENESS` を `../src/constants` から、`readAwarenessEntries` を `../src/yjsProtocol` の import に足す。Task 7 の `awarenessMessage` を置く）

テスト内の補助:

```ts
/** Worker 自身の Awareness の clientID（private なのでテストだけ型で開ける） */
function roomClientId(room: CollabRoom): number {
  return (room as unknown as { awareness: { clientID: number } }).awareness.clientID;
}

/** 受け取った awareness の配信を y-protocols の Awareness に適用した結果 */
function receivedStates(socket: TestSocket): Map<number, unknown> {
  const observer = createAwareness(new Y.Doc());
  for (const [data] of socket.send.mock.calls) {
    if (data[0] === MSG_AWARENESS) handleAwarenessMessage(observer, data);
  }
  return observer.getStates();
}

/** 全体がちょうど totalBytes の、状態付き 1 項目の awareness メッセージ（pad の文字列で合わせる） */
function awarenessOfSize(clientID: number, totalBytes: number, clock: number): Uint8Array {
  let pad = totalBytes;
  for (;;) {
    const message = awarenessMessage([{ clientID, clock, state: { pad: "x".repeat(pad) } }]);
    if (message.byteLength === totalBytes) return message;
    pad -= message.byteLength - totalBytes;
  }
}
```

接続の作り方（`CollabRoom.test.ts` のモジュールの関数。Task 5 でモジュールへ移した `openPair` に userId の引数を足し、既存の呼び出しは引数なしのまま動くようにする）:

```ts
/** 開いて userId で認証した接続（認証時の送信は消しておく） */
async function openAs(open: () => Promise<TestSocket>, userId: string): Promise<TestSocket> {
  const socket = await open();
  await socket.authenticate(userId);
  socket.send.mockClear();
  return socket;
}

async function openPair(senderUserId = "sender", receiverUserId = "receiver") {
  const room = createRoom();
  const sender = await openAs(room.open, senderUserId);
  const receiver = await openAs(room.open, receiverUserId);
  return { ...room, sender, receiver };
}
```

awareness のテストは `const { room, open, sender, receiver } = await openPair("alice", "bob");` で、`sender`（userId `alice`）・`receiver`（userId `bob`）を使う。同じ userId の新しい接続は `const alice2 = await openAs(open, "alice");`（同じ userId の複数の接続は `RoomConnectionCore` が参照カウントで許す）。awareness のレート制限（20 回/秒）に当たらないよう、1 つのテストで同じ接続から 20 通を超えて送るときは `jest.advanceTimersByTime(1_000)` を挟む。

ケース（期待値）:

1. **2 つ目の clientID**（RED）: sender が clientID 101 の状態（`awarenessMessage([{ clientID: 101, clock: 1, state: { name: "a" } }])`）を送る → `receivedStates(receiver).get(101)` が `{ name: "a" }`。続けて clientID 102 の状態 → 102 は配信されない（`receivedStates(receiver).has(102)` が `false`）、`console.log` に `ws-message-rejected reason=awareness-client-limit`、sender は閉じない。101 の clock 2 の更新 `{ name: "b" }` は配信される。
2. **別の userId の clientID**（RED）: sender が 101 を名乗った後、receiver（bob）が 101 の状態を clock 5 で送る → 適用されない（`receivedStates(sender).get(101)` は `{ name: "a" }` のまま）、`awareness-client-limit`。
3. **同じ userId の新しい接続**: sender（alice）が 101 を名乗った後、新しい接続 `alice2`（userId `alice`）が 101 の clock 2 の状態を送る → 適用・配信される。
4. **Worker 自身の clientID**（RED）: sender が `roomClientId(room)` の状態 `{ evil: true }` を clock 100 で送る → 配信されず、`awareness-client-limit`。
5. **見ていない clientID の `null`**（RED）: sender が clientID 555 の `null` を clock 1000 で送る（`awarenessMessage([{ clientID: 555, clock: 1000, state: null }])`）→ 何も配信されず（`receiver.send` が呼ばれない）、sender は閉じず、`ws-message-rejected` で始まるログは 1 つも出ない。その後、receiver（bob）が 555 の状態を clock 1 で送る → 適用されて sender へ配信される（`receivedStates(sender).get(555)` が状態）。
6. **見たことのある他人の clientID の `null`**: receiver（bob）が 201 の状態を clock 1 で送った後、sender（alice）が `[201 の null（clock 1）, 556 の null（clock 1。556 は見ていない）]` を 1 通で送る → 201 の削除だけが適用・配信される。`sender.send` に届いた最後の awareness の配信を `readAwarenessEntries` で読むと項目は 201 だけ（`hasState: false`）、`receivedStates(receiver).has(201)` が `false`。（y-protocols 1.0.7 は `currClock < clock || (currClock === clock && state === null && states.has(id))` のときだけ適用するので、201 の `null` は 1 回だけ送る。同じ clock 1 の `null` を 2 回目に送っても状態が無く適用されない。2 回に分けるなら 2 回目の前に receiver が clock 2 の状態を送り、`null` も clock 2 にする。）
7. **1 通の大きさ**（RED）: 同じ clientID 101 で clock を進める。`awarenessOfSize(101, COLLAB_MAX_AWARENESS_MESSAGE_BYTES, 1)` は適用・配信される。`awarenessOfSize(101, COLLAB_MAX_AWARENESS_MESSAGE_BYTES + 1, 2)` は配信されず（clock 2 なので、上限が無ければ適用・配信されるはずのメッセージ。clock 1 のままだと上限が無くても配信されず、確認が空振りになる）、`ws-message-rejected reason=awareness-too-large`、閉じない。
8. **状態の入れ子**（RED）: 3 通とも同じ sender・同じ clientID 101 で、clock を 1・2・3 と進める。clock 1: `{ a: Array.from({ length: COLLAB_MAX_AWARENESS_STATE_NESTED - 3 }, () => ({})) }`（入れ子はちょうど上限: object 1＋キー 1＋配列 1＋要素）は適用・配信される。clock 2: 要素を 1 つ増やした状態は配信されず、`awareness-too-large`、閉じない。clock 3: client が実際に送る形 `{ userId: "alice", displayName: "A", color: "#c2410c", selectedNodeIds: Array.from({ length: 11_000 }, (_, i) => 1_700_000_000_000 + i), viewportCenter: { x: 1, y: 2 } }` は通る（byte 数が上限の内側であることも `expect` する）。
9. **読めない awareness**（RED）: `Uint8Array.of(MSG_AWARENESS, 5, 1)`（長さが足りない）と `awarenessMessage([{ clientID: 101, clock: 1, stateJson: "{" }])` → どちらも配信されず、`ws-message-rejected reason=invalid-message`、閉じない。
10. **ログに中身を出さない**: このテスト群で出た `console.log` の文字列に、clientID（`101` など）・userId（`alice`）が含まれない。
11. 既存の「文書と awareness を配信し…」のテスト（1 接続 1 clientID の通常の presence）がそのまま通る。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/CollabRoom.test.ts`。ケース 1・2・4・5・7・8・9 が失敗する（今は中身を見ずに適用する）。

- [x] **Step 3: 実装する**（`CollabRoom.ts`）

1. import を足す: `createAwarenessOwnership`、`readAwarenessEntries`・`encodeAwarenessEntries`・`type AwarenessEntry`、`COLLAB_MAX_AWARENESS_MESSAGE_BYTES`・`COLLAB_MAX_AWARENESS_STATE_NESTED`。
2. フィールド: `private readonly awarenessOwnership = createAwarenessOwnership<SessionSocket>();`
3. 型:

```ts
/** awareness メッセージの判定の結果 */
type AwarenessMessageVerdict =
  | { kind: "apply"; message: Uint8Array; claim: number | null; rejectedState: boolean }
  | { kind: "drop"; logReason: string | null };
```

4. private メソッド（ログ・適用・`commit` はしない）:

```ts
/**
 * awareness メッセージを適用してよいかを判定する（ログ・適用・commit は呼び出し側）。
 * 256 KiB を超える・状態の入れ子が上限を超えるなら awareness-too-large、読めなければ invalid-message で捨てる。
 * clientID の規則（awarenessOwnership）で通す項目を選び、一部を落としたら通す項目だけで作り直す。
 */
private judgeAwarenessMessage(session: SessionSocket, data: Uint8Array): AwarenessMessageVerdict {
  if (data.byteLength > COLLAB_MAX_AWARENESS_MESSAGE_BYTES) {
    return { kind: "drop", logReason: "awareness-too-large" };
  }
  let entries: AwarenessEntry[];
  try {
    entries = readAwarenessEntries(data);
  } catch {
    return { kind: "drop", logReason: "invalid-message" };
  }
  if (entries.some((entry) => entry.hasState && entry.nested > COLLAB_MAX_AWARENESS_STATE_NESTED)) {
    return { kind: "drop", logReason: "awareness-too-large" };
  }
  const { admitted, claim, rejectedState } = this.awarenessOwnership.judge(session, entries, {
    roomClientId: this.awareness.clientID,
    isKnownClientId: (clientId) => this.awareness.meta.has(clientId),
  });
  if (admitted.length === 0) {
    return { kind: "drop", logReason: rejectedState ? "awareness-client-limit" : null };
  }
  const message = admitted.length === entries.length ? data : encodeAwarenessEntries(admitted);
  return { kind: "apply", message, claim, rejectedState };
}
```

5. `onSocketMessage` の awareness の分岐:

```ts
if (kind === "awareness") {
  if (!this.awarenessLimiter.allow(`${session.userId}:aw`, now)) return;
  const verdict = this.judgeAwarenessMessage(session, data);
  if (verdict.kind === "drop") {
    if (verdict.logReason) logSafe(`ws-message-rejected reason=${verdict.logReason}`);
    return;
  }
  if (verdict.rejectedState) logSafe("ws-message-rejected reason=awareness-client-limit");
  handleAwarenessMessage(this.awareness, verdict.message);
  if (verdict.claim !== null) this.awarenessOwnership.commit(session, verdict.claim);
}
```

`this.awareness` の型が推論で `Awareness` になっていることを確かめる（`meta`・`clientID` を読む）。必要なら `private readonly awareness: awarenessProtocol.Awareness;` と型を書く（`awarenessProtocol` は `./yjsProtocol.js` から import）。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `CollabRoom` の private `awarenessOwnership`（`createAwarenessOwnership<SessionSocket>()`）、`judgeAwarenessMessage(session: SessionSocket, data: Uint8Array): AwarenessMessageVerdict`。テスト（`CollabRoom.test.ts` のモジュールの関数。Task 10 が使う）: `awarenessMessage(entries)`、`roomClientId(room)`、`receivedStates(socket)`、`awarenessOfSize(clientID, totalBytes, clock)`、`openAs(open, userId): Promise<TestSocket>`（開いて認証し、`send` の記録を消した接続）、`openPair(senderUserId = "sender", receiverUserId = "receiver")`（`{ room, open, admin, ..., sender, receiver }`）。Task 10 は `openPair("alice", "bob")` と `openAs(open, "alice")` で接続を作る。

---

### Task 10: 切断時の awareness の削除と presence の復帰

**Files:** 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 9 の `awarenessOwnership`。

- [x] **Step 1: テストを書く**（`describe("CollabRoom の切断時の awareness", ...)`。接続を閉じるのは `socket.dispatchEvent(new Event("close"))`。client 側の Awareness は `createAwareness(new Y.Doc())` で作り、`setLocalState` と `encodeAwarenessUpdate(aw, [aw.clientID])` で送る）

ケース（期待値）:

1. **閉じたら削除がすぐ配信される**（RED）: sender（alice）の Awareness `a` が `setLocalState({ name: "A" })` を送る → receiver の `receivedStates` に `a.clientID`。sender を閉じる → receiver へ配信が届き（`receiver.send` が増える）、`receivedStates(receiver).has(a.clientID)` が `false`（今は 30 秒の期限切れまで残る）。
2. **再接続の名乗りで presence がすぐ戻る**: 1 の後、新しい接続 `alice2`（userId `alice`）を認証する。先に、1 で送ったメッセージ（同じ clock）をそのまま `alice2` から送り直す → Worker で適用されず、receiver の `receivedStates` は `a.clientID` を持たないまま（y-protocols の clock の扱いの固定）。続けて `a.setLocalState({ name: "A" })`（clock が 1 つ進む）を `alice2` から送る → receiver への配信を y-protocols の Awareness（`receivedStates` と同じく、配信を順に `handleAwarenessMessage`）で適用し、最後に `a.clientID` の状態を持つ。
3. **持ち主を移した後に古い接続が閉じても消さない**: sender（alice）が `a` を名乗る → `alice2` が `a.setLocalState(...)` を送る（持ち主が移る）→ sender を閉じる → その後の配信に `a.clientID` の削除が無い（`receivedStates(receiver).get(a.clientID)` が状態のまま）。`alice2` の更新は配信され続け、bob（receiver）が `a.clientID` を状態付きで名乗ると落ちる（`awareness-client-limit`）。
4. **新しい接続が名乗る前に古い接続が閉じ、削除が新しい接続にも届く**: sender（alice）が `a` を名乗る（clock c）→ `alice2` を認証（まだ名乗らない）→ sender を閉じる → `alice2` が受けた削除を `a` に `handleAwarenessMessage(a, msg)` で適用（`a` は自分の clientID の `null` を受けて clock を進め、状態は残る）→ `a.setLocalState({ name: "A" })`（clock c＋2）を `alice2` から送る → 適用され、receiver の `receivedStates` が状態を持つ。
5. **閉じた接続を 2 回処理しても壊れない**: `close` と `error` を両方 dispatch しても、削除の配信は 1 回だけ（2 回目の `release` は `null`）。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/CollabRoom.test.ts`。ケース 1 が失敗する（2・4 も 1 の削除に依存して失敗しうる。どれが失敗したかを報告に書く）。

- [x] **Step 3: 実装する**（`CollabRoom.ts` の `onSocketClose`。`this.sockets.delete(session.socket)` の後に置き、閉じた接続には配信しない）:

```ts
const released = this.awarenessOwnership.release(session);
if (released !== null) {
  // Worker から見て他人の clientID なので clock は進まない（再接続の clock＋1 の名乗りは適用される）
  awarenessProtocol.removeAwarenessStates(this.awareness, [released], null);
}
```

`awarenessProtocol` は `./yjsProtocol.js` から import する。削除は Awareness の `update` から既存の配信で全員へ届く。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `onSocketClose(session)` が持ち主だった clientID の状態を消す。awareness の要件（8〜12）はここで完成。

---

### Task 11: client の `message-too-large` と許可リストのテスト

**Files:** 変更 `client/src/domain/collab/collabRoomPolicy.ts`、`client/src/domain/collab/collabOperationMessages.ts`、`client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`・`collabRoomPolicy.test.ts`・`collabOperationMessages.test.ts`、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`、新規 `client/src/domain/collab/__tests__/mapDocumentYjsContentKinds.test.ts`

依存: Task 1 の Worker の定数 `COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE`。

- [x] **Step 1: テストを書く**

1. `collabRoomPolicy.sync.test.ts` の「文書が大きすぎるときの close コードと理由…」に足す（import に `COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE`）:

```ts
expect(COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE).toBe(
  readCollabWorkerConstant("COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE"),
);
```

2. `collabRoomPolicy.test.ts` の `knownTerminalCloseReason` に足す: `it("message-too-large はそのまま返す", () => expect(knownTerminalCloseReason(COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE)).toBe("message-too-large"))`。知らない理由の `it.each` に `"Message-Too-Large"` を足す。`isTerminalCollabCloseCode` のテストは変えない。
3. `collabOperationMessages.test.ts`: `collabOperationFailureMessage("message-too-large")` が `"送信するデータが大きすぎるため、共同編集の接続を終了しました。"`。
4. `useMapEditorCollab.test.tsx` の「サーバーが再接続しても解消しない理由で閉じたとき（4413）」:
   - 既存の「4413 でも理由が document-too-large でなければ接続失敗の文言を出し、再接続しない」は理由に `"message-too-large"` を使っているので、`"unknown-reason"` に変える（`message-too-large` は知っている理由になるため）。
   - 足す: `MESSAGE_TOO_LARGE_MESSAGE = "送信するデータが大きすぎるため、共同編集の接続を終了しました。"`。`it("message-too-large で閉じられたら error にして送信が大きすぎる旨の文言を出し、再接続しない", ...)`: `renderActiveCollab()` → `transport.handlers.onClose?.({ code: 4413, reason: "message-too-large" })` → `status` が `"error"`、`notice?.kind` が `"error"`、`notice?.message` が `MESSAGE_TOO_LARGE_MESSAGE`、`await act(async () => {})` の後 `api.reissueTicket` が呼ばれない。
   - 足す（回帰。presence が再接続ですぐ戻る前提の固定）: 「再接続して active に戻ったとき local awareness を送る」。「awareness の remote Maps が hook 結果へ伝播する」と同じく `getAwarenessProfile`・`getAwarenessSelection` を渡して `active` にする。回数は固定しない（`useMapEditorCollab.ts` の rAF の effect（446〜458 行）でも `publishLocalAwareness` が呼ばれ、回数がぶれるため）。再接続の直前に `mockSetLocalAwareness.mockClear()` し、`transport.handlers.onClose?.()` → `reconnecting` → `waitFor` で `api.reissueTicket` → `onOpen`・`onMessage(new Uint8Array([1]))` → `waitFor` で `active` → `await waitFor(() => expect(mockSetLocalAwareness).toHaveBeenCalled())`（「reconnecting 中は ticket 再発行してから WS 再接続する」と同じ手順）。
5. 新規 `mapDocumentYjsContentKinds.test.ts`（L-049・L-057。Worker のコードは import しない）:

```ts
import * as Y from "yjs";

/**
 * Worker の scanUpdate（collab-worker/src/yjsUpdateScan.ts）が通す内容の種類と同じ一覧。
 * Worker のコードは client から import しない（パッケージをまたいで実装を読み込まない）。
 * 許可リストか client の書き込みを変えたら、両方のテストを合わせて直す。
 */
function expectAllowedContentKinds(update: Uint8Array): void {
  for (const struct of Y.decodeUpdate(update).structs) {
    if (struct instanceof Y.GC || struct instanceof Y.Skip) continue;
    expect(struct).toBeInstanceOf(Y.Item);
    const content = (struct as Y.Item).content;
    const allowed =
      content instanceof Y.ContentAny ||
      content instanceof Y.ContentDeleted ||
      (content instanceof Y.ContentType && content.type instanceof Y.Map);
    expect({ kind: content.constructor.name, allowed }).toEqual({ kind: content.constructor.name, allowed: true });
  }
}
```

   操作ごとに `doc.on("update")` で取った各 update と、操作後の `Y.encodeStateAsUpdate(doc)` を `expectAllowedContentKinds` に通す（RED にはならない固定のテスト）:
   - 全属性を持つ文書の `applyMapDocumentToYDoc`: ノードに `illustration`・`note`・`links`・`tags`・`sources`・`mapLinks`・`locked`・`layoutPinned`・`labelFontSize`・`labelBold`・`labelUnderline`・`icon`・`kind`・`task`・`customAttributes`、文書に `treeDirection`・`layoutSpacing`・`layoutStyle`・`branchLayouts`・`relations`・`groups`・`tour`・`learn` を持たせる。値は `client/src/types/`（`node.ts`・`mapRelation.ts`・`mapGroup.ts`・`mapTour.ts`・`mapLearn.ts`・`branchLayout.ts`・`layoutSpacing.ts` など）の型と各正規化に合う値にする。**先に `applyMapDocumentToYDoc` の結果が `ok: true` で、`yDocToMapDocument` が書いた文書と `toEqual` であることを `expect` する**（正規化で属性が落ちると、許可リストの確認が空振りするため）。
   - フィールドの変更・削除、ノードの削除、同じ id のノードの作り直し（削除した文書を書いた後、同じ id のノードを持つ文書を書く）、Y.Map でない値を持つノードの作り直し（`doc.getMap("nodes").set("2", "broken")` の後に同じ文書を書く）。
   - `collabUndoManager` の Undo・Redo: `createCollabDocumentSession({ send: () => {} })` で `pushLocalDocument` を 2 回（2 回目でフィールドを変える）、`session.undo.undo()`・`session.undo.redo()`。`session.doc.on("update")` で取る。
   - seed: `encodeDocumentJson(JSON.stringify(document))`（`@/server/collab/collabDocumentCodec`）の結果と、その結果を `recompactYjsUpdate` に通した結果（どちらも `ok: true` を先に `expect`）。

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts src/domain/collab/__tests__/collabRoomPolicy.test.ts src/domain/collab/__tests__/collabOperationMessages.test.ts src/hooks/__tests__/useMapEditorCollab.test.tsx src/domain/collab/__tests__/mapDocumentYjsContentKinds.test.ts`。`COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE` が `undefined`、`knownTerminalCloseReason("message-too-large")` が `null`、文言が汎用、hook の文言が `connection-error` で失敗する。`mapDocumentYjsContentKinds.test.ts` と再接続の awareness のテストは今の client で通る（RED にならない固定のテスト。報告に書く）。

- [x] **Step 3: 実装する**

1. `collabRoomPolicy.ts`:

```ts
/** `4413` の理由: 1 通（またはその中の数）が Worker の上限を超えた */
export const COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large";

/** client が専用の文言を出す、再接続しない close の理由 */
export type KnownTerminalCloseReason =
  | typeof COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE
  | typeof COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE;

export function knownTerminalCloseReason(reason: string): KnownTerminalCloseReason | null {
  if (reason === COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE) return COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE;
  if (reason === COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE) return COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE;
  return null;
}
```

   `COLLAB_CLOSE_TOO_LARGE` のコメントを「文書または 1 通が Worker の上限を超えたときの WS close コード。再接続しない」に直す。`isTerminalCollabCloseCode` は変えない。`useMapEditorCollab.ts` が `knownTerminalCloseReason` の戻り値の型を書いていれば、合併の型で通ることを `npx tsc --noEmit` で確かめる（実装は変えない）。
2. `collabOperationMessages.ts`: `COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE` を import し、`case COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE: return "送信するデータが大きすぎるため、共同編集の接続を終了しました。";` を `document-too-large` の後に足す。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npx jest src/domain/collab src/services/collab src/hooks/__tests__/useMapEditorCollab.test.tsx`、`npx tsc --noEmit`。

**Interfaces:** `import { COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE, knownTerminalCloseReason, type KnownTerminalCloseReason } from "@/domain/collab/collabRoomPolicy";`。

---

### Task 12: ドキュメント

**Files:** 変更 `collab-worker/README.md`、`docs/specifications/features.md`（41 章）、`docs/testing/browser-test-cases.md`（AR-03）

依存: Task 1〜11（実装の値と挙動に合わせる）。

- [x] **Step 1: README** — `collab-worker/README.md` の「制約」:
  - 「文書の上限」の行の struct の数を `100,000` に直し、`encodeStateAsUpdate` の byte 数の後に「入れ子の値（`ContentAny` の中の object・array と object のキー）の数 250,000（`COLLAB_MAX_DOC_NESTED_VALUES`）」を足す。子の箇条に「`Y.diffUpdate` と decode の前に、新しい部分を実体化せずに数えた struct の数・byte 数・入れ子の値の数（下限）で判定し、超えるなら decode しない」を足す。
  - 次の箇条を足す（値と定数名を併記する）:
    - 1 通の上限: 認証後 2.5 MiB（`COLLAB_MAX_MESSAGE_BYTES`、超えると `4413`・`message-too-large`）。sync の step1 は 64 KiB（`COLLAB_MAX_SYNC_STEP1_BYTES`、同じく `4413`）。認証前（チケット）は 4 KiB（`COLLAB_MAX_TICKET_MESSAGE_BYTES`、`4401`・`unauthorized`、ログ `ws-auth-failed reason=message-too-large`）。文字列のメッセージは `length` で先に判定し、UTF-8 の byte 数でもう一度判定する。ログは `ws-message-rejected reason=message-too-large`。
    - sync の step2・update と seed は、`Y.diffUpdate` の前に値を実体化せずに読み通す（`src/yjsUpdateScan.ts`）。使う内容の種類は `GC`・`Skip`・`Item`（`ContentDeleted`・`ContentAny`・Y.Map の `ContentType`）だけ。ほかの種類と途中で切れた update は適用せずに捨てる（`invalid-message`。接続は閉じない。seed は例外）。1 通の中の入れ子の値 250,000・1 struct の値 450,000（`COLLAB_MAX_STRUCT_VALUES`）・削除範囲 100,000 を超えると `4413`・`message-too-large`（seed は 413・`seed-too-large`）。yjs と lib0 の版を上げるときは `tests/yjsUpdateScan.test.ts` で確かめる。
    - awareness: 1 通 256 KiB（`COLLAB_MAX_AWARENESS_MESSAGE_BYTES`）、状態の入れ子 64（`COLLAB_MAX_AWARENESS_STATE_NESTED`）を超えると捨てる（`awareness-too-large`）。状態付きで名乗れる clientID は接続ごとに 1 個で、別の userId の接続の clientID と Worker 自身の clientID は名乗れない（落とす。`awareness-client-limit`）。同じ userId の別の接続の名乗りは持ち主を移す（再接続）。見ていない clientID の `null` は黙って捨てる。接続が閉じたら、その接続が持ち主の clientID の状態を消して全員へ配信する。読めない awareness は捨てる（`invalid-message`）。どれも接続は閉じない。
    - 読めない sync の箇条に「使わない内容の種類も同じ」を足す。
    - ログは理由だけで、userId・clientID・byte 数・数えた値・中身は出さない。
  - 「1 通の上限と awareness の clientID の制限はカード #100」のような未対応の記述が README にあれば消す。
  - client が将来自分から step1 を送るようにするときは、`COLLAB_MAX_SYNC_STEP1_BYTES` と README の上限の記述を見直す、と 1 行書く（設計書「将来 client が step1 を送るようになったときに見直す箇所」）。
- [x] **Step 2: features.md の 41 章** — 41.1 の「**文書の大きさの上限**」の項を直す:
  - 「struct の数 150,000・Yjs の state 2 MiB」を「struct の数 100,000・Yjs の state 2 MiB・入れ子の値 250,000」にする。
  - 1 通の上限を足す: 「送る 1 通は 2.5 MiB まで。大きな変更（枝の貼り付けなど）で 1 通が 2.5 MiB を超えると、接続は閉じられ（`4413`・理由 `message-too-large`）、再接続せずに「送信するデータが大きすぎるため、共同編集の接続を終了しました。」と表示する。2.5 MiB 以下でも適用後の文書が上限を超えるときは、既存の `document-too-large` の文言になる。」
  - 同じ項の「（`4413` で理由が別のときは、既存の接続エラーの文言）」を「（`4413` で理由が `document-too-large`・`message-too-large` 以外のときは、既存の接続エラーの文言）」に直す。
  - 41.2 presence の末尾に足す: 「presence の 1 通は 256 KiB まで、状態の入れ子は 64 個までで、超えるものは他の参加者に届かない（接続は続く）。他の参加者が切断すると、30 秒を待たずにすぐ参加者一覧と presence から消え、再接続すると戻る。」
- [x] **Step 3: browser-test-cases.md の AR-03** — 「期待」の末尾に「切断した参加者の presence（参加者一覧・選択の輪郭・ビューポートの枠）は、他の参加者の画面からすぐ消え、再接続すると戻る。」を足す。「結果」は `-` のまま。
- [x] **Step 4: 確認** — 書いた値が `collab-worker/src/constants.ts` と一致することを `grep -n "COLLAB_MAX_\|COLLAB_CLOSE_REASON" collab-worker/src/constants.ts` で確かめる。`SECURITY.md` は変えない。

**Interfaces:** なし。

---

### Task 13: ROADMAP と最終検証

**Files:** 変更 `ROADMAP.md`

依存: Task 1〜12。

- [x] **Step 1: ROADMAP** — `ROADMAP.md` の「最終更新」を `2026-12-06` にする（すでにその日付なら変えない）。
  - 「現在地」の #101 の行の直後に、既存の #101・#120 の行の書式（「#番号（題名）が完了（ロードマップ外・かんばん #番号）。」で始め、挙動、確認した方法、未実施の確認の順）で次の 1 行を足す:

```markdown
- #100（共同編集 Worker の update と awareness の大きさの上限）が完了（ロードマップ外・かんばん #100）。collab-worker は認証後の 1 通を 2.5 MiB（sync の step1 は 64 KiB）、認証前（チケット）を 4 KiB までにし、超えると `4413`（`message-too-large`）・`4401` で閉じる。sync の step2・update と seed は `Y.diffUpdate` の前に値を実体化せずに読み通し、地図の Y.Doc が使う内容の種類（`ContentAny`・`ContentDeleted`・Y.Map）だけを通し（ほかは適用せずに `invalid-message` で捨てる）、1 通の中の入れ子の値・1 struct の値・削除範囲の数が上限を超えると `message-too-large` で閉じる（seed は 413）。文書の上限に入れ子の値 250,000 を足し、decode の前に文書の残りの枠で判定する。メモリの合計を 128 MB に収めるため、#120 の struct の上限を 150,000 から 100,000 に下げた。awareness は 1 通 256 KiB・状態の入れ子 64 までにし、状態付きで名乗れる clientID を接続ごとに 1 個（別の userId と Worker 自身の clientID は不可。違反は閉じずに捨てる）にし、切断した接続の presence はすぐに消える（再接続ですぐ戻る）。client は `message-too-large` で再接続せずに専用の文言を出す。client の Jest と `npm run verify`、collab-worker の Jest と typecheck、走査の `node --max-old-space-size=16` での手動確認で確認済み。workerd での実測、Worker の実デプロイでの確認、実ブラウザでの確認（`docs/testing/browser-test-cases.md` の AR-03）は未実施。
```

  - #120 の行の「struct 150,000・state 2 MiB を超えるなら」の後に「（struct の上限は #100 で 100,000 に下げた）」を足す。「1 通の上限と awareness の clientID の制限はカード #100。」は「1 通の上限と awareness の clientID の制限は #100 で対応済み。」に直す。
  - チェックボックスの項目は、該当する未完了項目が無ければ追加しない。実装していない項目を完了にしない。
- [x] **Step 2: 最終検証** — 次をすべて実行し、成功を確かめてから完了を報告する。
  - `cd collab-worker && npm test`
  - `cd collab-worker && npm run typecheck`
  - `cd client && npm run verify`（tailwind:scan・lint・typecheck・Jest 全体・build）
  - マシンの負荷で Jest が 5000 ms のタイムアウトで失敗したら、失敗したファイルだけを collab-worker は `npm test -- tests/<file>.test.ts -i --testTimeout=60000`、client は `npx jest <file> -i --testTimeout=60000` で再実行して、タイムアウトか本当の失敗かを切り分ける。タイムアウトだけなら、その旨と再実行の結果を報告に書く（本当の失敗なら直してから全体をやり直す）。

報告には、RED にならなかった回帰・固定のテストの一覧（Task 1 の 100,000 の回帰、Task 5 のケース 7、Task 6 のケース 5・6、Task 9 のケース 3・6・10・11、Task 10 のケース 3・5、Task 11 の許可リストと再接続の awareness）と、Task 2 の手動確認の結果（16 MB での `scanUpdate` の出力、40 MB での `Y.diffUpdate` の結果）を書く。

**ローカルレビュー・PR レビューで追加した変更:** `CollabRoom` で、チケットの検証の await の間に拒否・切断・期限切れになった接続と、同じ接続の 2 通目のチケットを登録しない。接続の close・error は 1 回だけ処理し（`closed`）、閉じた後のメッセージは捨てる。`awarenessOwnership` は clientID ごとに最後に名乗った userId（`lastUserId`）を覚え、`release` の後も同じ userId の接続しかその clientID を名乗り直せない（Task 8）。Task 7 の `readAwarenessEntries` は状態の文字列を `new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })`（lib0 の `utf8TextDecoder` と同じ設定。y-protocols と受理する範囲をそろえる）で decode する。lib0 0.2.120 の `readUint8Array`・`readVarString` が `subarray` の範囲を確かめることを確認し、計画の記述（「`subarray` の外まで読める」）を訂正した。このため Task 13 の ROADMAP の行にも、接続の処理の 1 行と `lastUserId` に合わせた clientID の条件を足した。

**SRP リファクタリングで変えた構成:** 1 通の中の数の判定（`exceedsUpdateCountLimits`）と、sync・seed で共通の update の入場判定の手順（数 → decode 前の下限 → decode 後の増加）は `collab-worker/src/updateAdmission.ts` の `judgeUpdateAdmission` へ、1 通の型の振り分けと大きさの判定（Task 5 の `exceedsMessageLimit`）は `collab-worker/src/inboundMessage.ts` の `readInboundMessage` へ移した。今の文書の大きさの測定（`encodeStateAsUpdate` と `scanUpdate`）は `CollabRoom` から `collab-worker/src/yjsDocumentGrowth.ts` の `measureDocumentSize` へ移し、`CollabRoom` は `yjsUpdateScan` に依存しない。本文の Task 5・6 のコード例は実装時点の記録として残す。

**ローカルレビューで変えた点:** `AwarenessOwnershipContext` の `isKnownClientId` を `clockOf(clientId): number | undefined` にまとめ、この接続が持ち主でない clientID の `null` は clock が `awareness.meta` の clock 以下のときだけ通す（大きな clock の `null` で他人の presence を止められるため）。`commit` は前の持ち主の `held` を消さず、持ち主の判定は `owners` を正本にする。本文の `isKnownClientId` の記述は実装時点の記録として残す。

**PR レビューで変えた点:** 他人の clientID の `null` は clock が `meta` 以下でも同じ clock の繰り返しで presence を消し続けられるため、`judge` は `null` の項目をこの接続が持ち主の clientID のものだけ clock によらず通し、ほかはすべて黙って落とすようにし、使わなくなった `AwarenessOwnershipContext` の `clockOf` を外した（本文の `clockOf` の記述は実装時点の記録として残す）。
