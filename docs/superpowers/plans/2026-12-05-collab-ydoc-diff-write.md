# 共同編集の Y.Doc 書き込みを差分にし、文書全体の大きさに上限を設ける（#120）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。Task は番号順に 1 つずつ実行する（前の Task のレビュー完了後に次へ）。作業場所: メインのチェックアウトのブランチ `feat/collab-ydoc-diff-write`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** client の `writeDocumentIntoYDoc` を差分書き込みにして tombstone の増加を止め、collab-worker は sync の step2・update と seed を適用する前に適用後の文書の大きさ（struct の数・byte 数）を見積もり、上限を超えるなら適用せずに `4413`・`document-too-large` で閉じる。client は `4413` で閉じられたら再接続せずに文言を出す。前回の成果物から seed するときは JSON を通して作り直す（カード #120）。

**Architecture:**
- client: `mapDocumentYjs.ts` の差分書き込み（`writeNodeFields`・`setIfChanged`、lib0 の `equalityDeep`）。`collabDocumentSession.ts` はセッション最初の書き込みを Undo が追跡しない origin（`COLLAB_INITIAL_LOCAL_ORIGIN`）で書く。close コードは transport → `collabWsSession`（`onTerminalClose`）→ `useMapEditorCollab` へ渡す。`collabDocumentCodec.ts` の `recompactYjsUpdate` を `collabService.ts` の `seedFromArtifact` で使う。
- collab-worker: `documentBudget.ts`（Yjs に依存しない判定）、`yjsProtocol.ts` の `readSyncUpdatePayload`・`measureNovelUpdate`・`countDocStructs`、`CollabRoom.ts` の `rejectSocket` と sync・seed の判定。
- **配備順: Next（client）を先、Worker を後。** PR 本文にも書く（`pr-ja` の段階）。

**Tech Stack:** TypeScript、Yjs 13.6.33・lib0 0.2.120（client と collab-worker の両方で確認済み）、Cloudflare Workers（Durable Object）、Jest（client は next/jest（SWC・jsdom）、collab-worker は ts-jest の ESM）

**設計:** `docs/superpowers/specs/2026-12-05-collab-ydoc-diff-write-design.md`

## Global Constraints

- 設計書が正本。食い違ったら設計書に従う。下の「Yjs API の確認結果」の 2 点（pending は V2 形式で `Y.decodeUpdateV2` で数える、分割の対象は長さ 2 以上の `Y.Item` だけ）と、Worker の新しい定数を型注釈なしの `export const NAME = 式;` で書くことは、設計書の「方針」の collab-worker の節にも反映済み。
- **TDD**: 各 Task でテストを先に書き、RED（失敗）を確かめてから実装する。RED にならない回帰テスト（設計書で回帰用と明記したもの、または既存の挙動を固定するだけのもの）は、その旨を報告に書く。
- **型はテストの実行では検査されない**（client は SWC、collab-worker は ts-jest の `isolatedModules`）。型の変更は client は `npx tsc --noEmit`、collab-worker は `npm run typecheck` で確かめる。未定義の関数・定数を参照するテストは、実行時の失敗で RED を確かめる。
- **client のコマンド**: `cd client && npx jest <テストファイル>`（対象テスト）、`npx tsc --noEmit`（型）。最後の Task で `npm run verify`。
- **collab-worker のコマンド**: `cd collab-worker && npm test -- tests/<file>.test.ts`（対象テスト）、`npm test`（全体）、`npm run typecheck`（型）。`npx jest` は ESM の挙動と一致しないので使わない。`jest.fn`・`jest.spyOn` を使うテストファイルは先頭で `import { jest } from "@jest/globals";` する。
- collab-worker の `src` 内の import は既存どおり `.js` 拡張子付き（`./constants.js` など）。テストからは拡張子なし（`../src/constants`）。
- 各 Task の終わりに、変更したパッケージの全テストと型検査が通ること（client は対象テストと `npx tsc --noEmit`、collab-worker は `npm test` と `npm run typecheck`）。
- **ログには理由だけを出す。** userId・update の中身・byte 数・チケット平文を出さない。書式は既存の `ws-auth-failed reason=…` に合わせ、`ws-message-rejected reason=document-too-large`・`ws-message-rejected reason=invalid-message`・`seed-too-large` の固定文言にする。
- 定数の値の写しをテストに作らない（L-1310）。Worker の定数を client のテストで使うときは `client/src/testing/readCollabWorkerConstant.ts`（Task 1 で作る）で `collab-worker/src/constants.ts` の実ファイルを読む。
- collab-worker の `onSocketMessage` の認証後の経路に `await` を足さない（既存テストはメッセージの処理が同期で終わる前提で書かれている）。
- `SECURITY.md` は変えない。#100（1 通の上限・awareness の clientID・`4400`）の実装はしない。
- **コミットしない。**

## Yjs API の確認結果（client・collab-worker の `node_modules` で確認済み）

両方とも `yjs@13.6.33`、`lib0@0.2.120`。`dist/yjs.mjs` の export 一覧と `dist/src/**/*.d.ts` で確かめた。

| API | シグネチャ（d.ts） | 使い方・注意 |
| --- | --- | --- |
| `Y.diffUpdate` | `(update: Uint8Array, sv: Uint8Array) => Uint8Array` | `Y.diffUpdate(update, Y.encodeStateVector(doc))`。壊れた update では例外（`Unexpected end of array` など）。`Uint8Array.of(0, 0)` は空の update として通る。 |
| `Y.decodeUpdate` | `(update: Uint8Array) => { structs: (GC \| Item \| Skip)[]; ds: DeleteSet }` | V1 形式専用。`ds.clients` は `Map<number, { clock: number; len: number }[]>`。`structs` には `Y.Skip` が入りうる（数えない）。 |
| `Y.decodeUpdateV2` | `(update: Uint8Array, YDecoder?) => { structs; ds }` | **pending の読み取りに使う。** `doc.store.pendingStructs.update` と `doc.store.pendingDs` は **V2 形式**で保存される（`yjs.mjs` の `readUpdateV2`）。設計書の「`Y.decodeUpdate` で数える」を V1 のまま使うと 0 個になる（実測: 2 個の pending struct が V1 では 0、V2 では 2）。`pendingDs` は削除範囲だけで struct は 0 個。 |
| `Y.getState` | `(store: StructStore, client: number) => number` | その client の次の clock。`clock < getState(...)` で範囲内かを確かめる。 |
| `Y.findIndexSS` | `(structs: Array<Item \| GC>, clock: number) => number` | `doc.store.clients.get(client)` の配列から clock を含む struct の index を二分探索で返す（範囲外では例外を投げるので、先に `getState` で確かめる）。 |
| `doc.store` | `StructStore`: `clients: Map<number, Array<GC \| Item>>`、`pendingStructs: { missing: Map<number, number>; update: Uint8Array } \| null`、`pendingDs: Uint8Array \| null` | `Y.Doc` の公開プロパティとして型が付いている。 |
| `Y.Item` | `origin: ID \| null`、`rightOrigin: ID \| null`、`id: ID`、`length: number` | `ID` は `{ client: number; clock: number }`。 |
| `Y.GC`・`Y.Skip` | クラスとして export | `instanceof` で判定する。 |
| `equalityDeep`（`lib0/function`） | `(a: any, b: any) => boolean` | Object はキーの集合と各値で比べる（キーの順序によらない）。constructor が違えば `false`（`Y.Map` とプレーンなオブジェクトは不一致）。client の `package.json` に `lib0` は直接の依存として既にある。 |
| `y-protocols/sync` | `messageYjsSyncStep1 = 0`、`messageYjsSyncStep2 = 1`、`messageYjsUpdate = 2` | `readSyncUpdatePayload` の判定に使う。 |

**分割の対象は `Y.Item` だけ。** Yjs が struct を分けるのは `Item` だけ（`findIndexCleanStart` は `struct instanceof Item` のときだけ `splitItem` する）。`GC` は分かれない。地図の文書でノードを削除すると、子のフィールドが長さ 2 以上の `GC` にまとまる（実測: 500 ノードから 100 ノード削除で、長さ 8 の `GC` が 100 個）。`GC` を「update の中の分割の上界」に数えると、空の Worker への復元で 700 個を余計に数える。そのため、Worker の文書の側も update の中の側も、長さ 2 以上の **`Y.Item`** だけを数える。これは設計書の「実際に起こりうるものだけを数える」の具体化である。

**試作での確認（設計書の計測と一致）:** 20 万文字の Y.Text に既存の item の途中を指す 1 文字の挿入 5 万回の update（939 KB）を、同じ Y.Text を持つ文書に当てると見積もり `structs = 150,000`（実際の増加 100,000）、まとめて空の文書に当てると `250,000`（実際 100,001）。分割を数えない見積もりは 50,000 で下回る。500 ノード × 1,000 回編集の地図（Map の値だけ）は、空の文書へ `structs = 5,500`（実数と一致）、同じ文書へ `structs = 0`・`bytes ≈ 1.5 KB`。1 つの Map に base36 の短いキーで値 `0` を 150,001 個詰めた update は約 1.75 MB（byte 数の上限より小さい）、135,000 個は約 1.57 MB。

## 気をつける知見 ID

- L-1310: 「他パッケージと一致」テストはコピー照合ではなく相手の実ファイルを読む → Worker の定数は `readCollabWorkerConstant` で読む。close コードの同期テストも同じ。
- L-921 / L-628: メモリ上の値から全体を書き直し、別経路の更新を消す・後続操作を全体置換とみなして他の変更を消す → 差分書き込みにする（フィールド単位の後勝ちへ狭める）。
- L-025 / L-1492: 外部から来るデータの展開後の大きさ・合計の大きさを検証せず、メモリを使い尽くす → 適用後の文書の大きさを適用前に見積もる。
- L-003: 取り消せない操作（適用・配信）を、失敗しうる検証より先に実行する → 見積もりと判定を `handleSyncMessage`・`applySeedUpdate` より前に置く。
- L-061: 新しい制限を入口の一部にしか掛けない → sync の step2・update と管理 API の seed の両方に掛ける。step1 だけは文書を増やさないので外す。
- L-050 / L-044: 判定関数が例外を握りつぶして「通す」に倒す・認識できない入力がフォールバックに流れる → 読めない update・未知の sync 種別は `invalid-message` で捨てる（適用しない）。
- L-001 / L-002: 失敗を成功・空として扱う → seed の 413 は Next で `seed-failed`。`recompactYjsUpdate` は `decodeYjsUpdate` の失敗理由（`export-empty`・`decode-error` など）をそのまま返す。pending の struct も数える。
- L-836: 上限を入力にだけ掛け、正規化後の保存値が読み込み側の上限で拒否される → 稼働中に受け入れた文書が、Worker の作り直し後の step2 でも通ることをテストで固定する。
- L-017 / L-029 / L-031: ログ・応答に中身を出さない → 固定文言のログだけ。
- L-060: 省略可能な引数のせいで配線漏れをテストが検出しない → `onTerminalClose` は省略可能なので、`useMapEditorCollab` のテストで実際の配線（`4413` で文言が出て再接続しない）を確かめる。
- L-059: モックだけでは実物を検証できない → Yjs は実物で測る。workerd・実ブラウザでの確認は未実施と ROADMAP に書く。

## ファイル構成

- 新規 `client/src/testing/readCollabWorkerConstant.ts` — `readCollabWorkerConstant(name: string): unknown`
- 変更 `client/src/domain/collab/collabRoomPolicy.ts` — `COLLAB_CLOSE_TOO_LARGE`・`COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE`・`isTerminalCollabCloseCode`
- 変更 `client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`
- 変更 `client/src/domain/collab/mapDocumentYjs.ts`、`client/src/domain/collab/__tests__/mapDocumentYjs.test.ts`
- 変更 `client/src/domain/collab/collabUndoManager.ts`（`COLLAB_INITIAL_LOCAL_ORIGIN`）、`client/src/services/collab/collabDocumentSession.ts`、`client/src/services/collab/__tests__/collabDocumentSession.test.ts`
- 変更 `client/src/services/collab/collabWsSession.ts`、`client/src/services/collab/browserCollabWsTransport.ts` と各テスト
- 変更 `client/src/domain/collab/collabOperationMessages.ts`、`client/src/hooks/useMapEditorCollab.ts`、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`
- 新規 `client/src/server/collab/testing/fullRewriteYjsUpdate.ts`（全書き直しで膨らんだ update をテストで作る）
- 変更 `client/src/server/collab/collabDocumentCodec.ts`、`client/src/server/collab/collabService.ts` と `__tests__/collabDocumentCodec.test.ts`・`__tests__/collabService.test.ts`
- 変更 `collab-worker/src/constants.ts`
- 新規 `collab-worker/src/documentBudget.ts`、`collab-worker/tests/documentBudget.test.ts`
- 変更 `collab-worker/src/yjsProtocol.ts`、`collab-worker/tests/yjsProtocol.test.ts`
- 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`
- 変更 `collab-worker/README.md`、`docs/specifications/features.md`（41 章）、`ROADMAP.md`

---

### Task 1: close コードと文書の上限の定数、Worker の定数を読むヘルパー

**Files:** 変更 `collab-worker/src/constants.ts`、`client/src/domain/collab/collabRoomPolicy.ts`、`client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`、新規 `client/src/testing/readCollabWorkerConstant.ts`、新規 `client/src/domain/collab/__tests__/collabRoomPolicy.test.ts`

- [x] **Step 1: テストを書く**

1. `collabRoomPolicy.sync.test.ts` の `readWorkerExport` と `WORKER_CONSTANTS_PATH` を消し、`import { readCollabWorkerConstant } from "@/testing/readCollabWorkerConstant";` に置き換える（既存の 5 つの照合は `readCollabWorkerConstant(...)` に書き換えるだけで、期待値は変えない）。未使用になる `readFileSync`（`node:fs`）と `path`（`node:path`）の import も消す。`it` を 1 つ足す。

```ts
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_EMPTY_ROOM_TTL_MS,
} from "@/domain/collab/collabRoomPolicy";

it("文書が大きすぎるときの close コードと理由が worker constants と一致する", () => {
  expect(COLLAB_CLOSE_TOO_LARGE).toBe(readCollabWorkerConstant("COLLAB_CLOSE_TOO_LARGE"));
  expect(COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE).toBe(
    readCollabWorkerConstant("COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE"),
  );
});
```

2. 新規 `client/src/domain/collab/__tests__/collabRoomPolicy.test.ts`:

```ts
import {
  COLLAB_CLOSE_TOO_LARGE,
  isTerminalCollabCloseCode,
} from "@/domain/collab/collabRoomPolicy";

describe("isTerminalCollabCloseCode", () => {
  it("4413 は再接続しないコード", () => {
    expect(COLLAB_CLOSE_TOO_LARGE).toBe(4413);
    expect(isTerminalCollabCloseCode(4413)).toBe(true);
  });

  it.each([undefined, 1000, 1006, 4401, 4410, 4429, 4400])("%p は再接続しないコードではない", (code) => {
    expect(isTerminalCollabCloseCode(code)).toBe(false);
  });
});
```

（`4400` は #100 で足すまで `false`。#100 がこのテストを改める。）

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts src/domain/collab/__tests__/collabRoomPolicy.test.ts`。`@/testing/readCollabWorkerConstant` が無いため sync テストのモジュール解決が失敗し、`collabRoomPolicy.test.ts` は `isTerminalCollabCloseCode is not a function`・`COLLAB_CLOSE_TOO_LARGE` が `undefined` で失敗する。

- [x] **Step 3: 実装する**

1. 新規 `client/src/testing/readCollabWorkerConstant.ts`（`__tests__` の下に置くと Jest がテスト 0 件のファイルとして失敗するため `src/testing/` に置く）:

```ts
import { readFileSync } from "node:fs";
import path from "node:path";

/** collab-worker の定数の正本（実ファイル）。値の写しは作らない（L-1310） */
const WORKER_CONSTANTS_PATH = path.resolve(
  __dirname,
  "../../../collab-worker/src/constants.ts",
);

/**
 * テスト専用: `collab-worker/src/constants.ts` の `export const NAME = <式>;` を読み、式を評価して返す。
 * 式はリテラル・算術・`as const` のみを想定する。見つからなければ例外。
 */
export function readCollabWorkerConstant(name: string): unknown {
  const source = readFileSync(WORKER_CONSTANTS_PATH, "utf8");
  const match = source.match(new RegExp(`export const ${name}\\s*=\\s*([^;]+);`));
  if (!match?.[1]) {
    throw new Error(`collab-worker constants に ${name} が無い: ${WORKER_CONSTANTS_PATH}`);
  }
  const expression = match[1].replace(/\s+as\s+const\s*$/, "").trim();
  return new Function(`"use strict"; return (${expression});`)();
}
```

`client/src/testing/` から `collab-worker/` への相対パスは `../../../collab-worker/src/constants.ts`（`client/src/testing` → `client/src` → `client` → リポジトリのルート）。書いたら、既存の照合が通ることでパスの正しさを確かめる。

2. `collab-worker/src/constants.ts` の末尾に足す（冒頭のコメントに「close コード正本: `client/src/domain/collab/collabRoomPolicy.ts`（`COLLAB_CLOSE_TOO_LARGE`・理由）。文書の上限（`COLLAB_MAX_DOC_*`）は Worker が正本で、client のテストは `client/src/testing/readCollabWorkerConstant.ts` で読む。」を書き足す）。型注釈は付けない（読み取りの正規表現が `export const NAME = 式;` を前提にしているため）。

```ts
/** 文書の struct の数の上限（#120。生きた struct で約 66〜72 MB） */
export const COLLAB_MAX_DOC_STRUCTS = 150_000;

/** 文書の encodeStateAsUpdate の byte 数の上限（#120） */
export const COLLAB_MAX_DOC_BYTES = 2 * 1024 * 1024;

/** 文書が大きすぎるときの WS close コード（HTTP 413 + 4000。client で再接続しない） */
export const COLLAB_CLOSE_TOO_LARGE = 4413;

/** 適用後の文書が上限を超えるときの close の理由 */
export const COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large";
```

3. `client/src/domain/collab/collabRoomPolicy.ts` の末尾に足す（冒頭のコメントに「close コード（`COLLAB_CLOSE_*`）もここが正本」を書き足す）:

```ts
/** 文書（#100 では 1 通）が大きすぎるときの WS close コード。再接続しない */
export const COLLAB_CLOSE_TOO_LARGE = 4413;

/** `4413` の理由: 適用後の文書が Worker の上限を超えた */
export const COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large";

/** 再接続しない close コードか（#100 が `4400` を足す） */
export function isTerminalCollabCloseCode(code: number | undefined): boolean {
  return code === COLLAB_CLOSE_TOO_LARGE;
}
```

- [x] **Step 4: GREEN** — Step 2 のコマンドと `cd client && npx tsc --noEmit`。collab-worker で `npm test` と `npm run typecheck`（定数を足しただけなので既存が通ること）。

**Interfaces（後続 Task が使う）:**
- client: `import { COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE, isTerminalCollabCloseCode } from "@/domain/collab/collabRoomPolicy";`
- client テスト: `import { readCollabWorkerConstant } from "@/testing/readCollabWorkerConstant";` → `readCollabWorkerConstant("COLLAB_MAX_DOC_STRUCTS")` は `150000`、`"COLLAB_MAX_DOC_BYTES"` は `2097152`（戻り値は `unknown`。`as number` で受ける）。
- collab-worker: `import { COLLAB_MAX_DOC_STRUCTS, COLLAB_MAX_DOC_BYTES, COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE } from "./constants.js";`

---

### Task 2: `writeDocumentIntoYDoc` を差分書き込みにする

**Files:** 変更 `client/src/domain/collab/mapDocumentYjs.ts`、`client/src/domain/collab/__tests__/mapDocumentYjs.test.ts`

依存: Task 1 の `readCollabWorkerConstant`。

- [x] **Step 1: テストを書く**（`mapDocumentYjs.test.ts` の末尾に `describe("applyMapDocumentToYDoc の差分書き込み", ...)` を足す。`applyMapDocumentToYDoc` を import に足し、既存の `node()` ヘルパーと `createMapDocument` を使う）

テスト内の補助関数:

```ts
function countStructs(doc: Y.Doc): number {
  let total = 0;
  for (const structs of doc.store.clients.values()) total += structs.length;
  return total;
}

function chain(count: number): Node[] {
  // 1 が根、2..count は 1 の子（validateMapDocumentGraph を通る形）
  return Array.from({ length: count }, (_, index) =>
    node(index + 1, index === 0 ? null : 1),
  );
}

function withNode(document: MapDocumentV3, id: number, patch: Partial<Node>): MapDocumentV3 {
  return {
    ...document,
    nodes: document.nodes.map((current) => (current.id === id ? { ...current, ...patch } : current)),
  };
}

function writeOrThrow(doc: Y.Doc, document: MapDocumentV3, origin: unknown = null): void {
  const result = applyMapDocumentToYDoc(doc, document, origin);
  if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
}
```

ケース（期待値）:

1. **長い編集（RED の中心）**: `const doc = new Y.Doc();` に `createMapDocument(chain(100), "manual")` を書く。`initialStructs = countStructs(doc)`、`initialBytes = Y.encodeStateAsUpdate(doc).byteLength`。`i = 0..199` で、ノード `(i % 99) + 2` の `label` を `edit-${i}` に変えた文書を書く（毎回、直前の文書から作る）。
   - `countStructs(doc) - initialStructs` が `200 + 10` 以下。
   - `Y.encodeStateAsUpdate(doc).byteLength` が `initialBytes * 2` 以下。
   - 最後に `yDocToMapDocument(doc)` が最後に書いた文書と `toEqual`。
   - 今の全書き直しでは 1 回あたり約 203 個（200 回で約 4 万個）増えて失敗する。
2. **同じ内容では update が出ない**: 10 ノードの文書を書いた後、`doc.on("update", spy)` を付けて同じ文書をもう一度書く → `spy` が呼ばれない（`jest.fn()`）。
3. **1 フィールドの変更の update は小さい**: 100 ノードの文書を書き、`full = Y.encodeStateAsUpdate(doc).byteLength`。`doc.on("update", (u) => updates.push(u))` を付け、ノード 50 の `x` だけを変えて書く → `updates.length === 1` で、`updates[0].byteLength * 10 < full`（文書全体の 1/10 未満）。
4. **削除の反映**:
   - ノード 2 に `note: "メモ"` を付けて書き、`note` の無いノード 2 で書く → `doc.getMap("nodes").get("2")` の `has("note")` が `false`。
   - `note: undefined` を明示したノード 2 で書いても `has("note")` が `false`（`undefined` のフィールドは削除）。
   - 3 ノードの文書から 3 を除いた文書を書く → `doc.getMap("nodes").has("3")` が `false`。
   - `relations` を持つ文書（ノード 1 と 2 をつなぐ 1 本。形は型 `MapRelation`（`client/src/types/mapRelation.ts`）に合わせる。関係の `id` はノードの `id` と重ならない値にする（`normalizeGroups` などの `reservedEntityIds` でノードの id と照合されるため）。往復で同じ `relations` が返ることを先に `expect` する）を書き、`relations` の無い文書を書く → `doc.getMap("meta").has("relations")` が `false`。
   - どの場合も `yDocToMapDocument(doc)` が最後に書いた文書と一致する。
5. **キーの順序だけが違う入れ子の値では update が出ない**: `layoutSpacing` を持つ文書を書く（値は `normalizeMapDocumentLayoutSpacing`（`@/domain/persistence/mapDocumentLayoutSpacing`）を通る値を選び、往復で同じ値が返ることを先に `expect` する）。`const stored = doc.getMap("meta").get("layoutSpacing") as Record<string, unknown>;` を、キーを逆順にしたオブジェクト `Object.fromEntries(Object.entries(stored).reverse())` で `doc.getMap("meta").set("layoutSpacing", reversed)` する（リモートの書き込みの代わり）。その後 `doc.on("update", spy)` を付けて同じ文書を書く → `spy` が呼ばれない。
6. **Y.Map でないノードの値は作り直す**: 2 ノードの文書を書いた後、`doc.getMap("nodes").set("2", "broken")` する。同じ文書を書く → `doc.getMap("nodes").get("2")` が `Y.Map` のインスタンスで、`yDocToMapDocument(doc)` が書いた文書と一致する。
7. **検証に失敗したら Y.Doc を変えない**（既存の挙動の回帰）: 2 ノードを書いた後、`doc.on("update", spy)` を付けて、ノード 2 の `parentId` を存在しない `99` にした文書を書く → 戻り値が `{ ok: false, reason: "invalid-document" }`、`spy` は呼ばれない。
8. **要件 11（開始できる最大に近い文書の長い編集）**: `it(..., 60_000)` でタイムアウトを明示する。
   - `chain(2000)` の各ノードの `label` を `node-${id}` にした `createMapDocument(nodes, "manual")` を書く。`JSON.stringify(document).length` が `256 * 1024` 未満であることを先に `expect` する（2,000 ノードで約 218,509 文字）。テストのコメントに「インデントなしで測る。`serializeMapDocument` はインデント付きで 366,526 文字になり、開始の body の上限との比較に使えない。インデントなしで 256 KiB 未満に収まる文書の方がノードが多く、大きい文書で試すことになるので安全側」と書く。
   - `initialStructs`・`initialBytes` を測る。`EDITS = 200` 回、`i` が偶数なら ノード `((i * 37) % 1999) + 2` の `label` の末尾に `"+"` を足し、奇数ならそのノードの `x` と `y` を `i` ずつ増やした文書を書く（文書は直前の値から作る）。
   - `perEditStructs = (countStructs(doc) - initialStructs) / EDITS`、`perEditBytes = (Y.encodeStateAsUpdate(doc).byteLength - initialBytes) / EDITS`。
   - `initialStructs + perEditStructs * 10_000` が `readCollabWorkerConstant("COLLAB_MAX_DOC_STRUCTS") as number` 以下、`initialBytes + perEditBytes * 10_000` が `readCollabWorkerConstant("COLLAB_MAX_DOC_BYTES") as number` 以下。
   - 全書き直しでは 1 回あたり約 4,000 個増え、外挿した 1 万回の値が上限を超えて失敗する（同期のテストなので Jest のタイムアウトでは失敗しない。RED の理由は上限超過だけ）。
9. 既存の往復・検証・欠落の区別のテストは変えない。

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/domain/collab/__tests__/mapDocumentYjs.test.ts`。ケース 1・2・3・5・8 が失敗する（全書き直しで struct が増える・同じ内容で update が出る・update が大きい・外挿が上限を超える）。全書き直しの 2,000 ノード × 200 回は Node 単体で約 19 秒・ヒープ約 230 MB かかるので、RED の実行には数十秒かかる。ケース 4・6・7 と既存の往復は今のコードでも通る回帰テストである（報告に書く）。

- [x] **Step 3: 実装する**（`mapDocumentYjs.ts`）

1. `import { equalityDeep } from "lib0/function";` を足す。
2. `encodeNodeToYMap` を消し、次の 2 つを足す。

```ts
/**
 * 値が変わったときだけ set する（深い比較はキーの順序によらない）。
 * 値が undefined なら delete する。保存する値も比べる値も cloneJsonValue を通す。
 */
function setIfChanged(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key);
    return;
  }
  const next = cloneJsonValue(value);
  if (map.has(key) && equalityDeep(map.get(key), next)) return;
  map.set(key, next);
}

/** ノード 1 個のフィールドを差分で書く。node に無いフィールドは delete する */
function writeNodeFields(yNode: Y.Map<unknown>, node: Node): void {
  const written = new Set<string>();
  for (const [key, value] of Object.entries(node)) {
    if (value === undefined) continue;
    written.add(key);
    setIfChanged(yNode, key, value);
  }
  for (const key of [...yNode.keys()]) {
    if (!written.has(key)) yNode.delete(key);
  }
}
```

3. `writeDocumentIntoYDoc` の本体（トランザクションと origin の渡し方は変えない）:

```ts
ydoc.transact(() => {
  const wanted = new Map(document.nodes.map((current) => [String(current.id), current]));
  for (const key of [...nodesMap.keys()]) {
    if (!wanted.has(key)) nodesMap.delete(key);
  }
  for (const [key, current] of wanted) {
    const existing = nodesMap.get(key);
    // 無いノード・Y.Map でない値（壊れたリモートの書き込み）は新しい Y.Map で作り直す
    const yNode = existing instanceof Y.Map ? existing : nodesMap.set(key, new Y.Map<unknown>());
    writeNodeFields(yNode as Y.Map<unknown>, current);
  }

  setIfChanged(meta, "nextId", initialNextId(document.nodes));
  setIfChanged(meta, "version", document.version);
  setIfChanged(meta, "layoutMode", document.layoutMode);

  for (const key of [
    "treeDirection", "layoutSpacing", "layoutStyle", "branchLayouts",
    "relations", "groups", "tour", "learn",
  ] as const) {
    // 無いキーと undefined のキーは delete（setIfChanged が undefined を delete する）
    setIfChanged(meta, key, Object.hasOwn(document, key) ? document[key] : undefined);
  }
}, origin);
```

- 新しい Y.Map は先に `nodesMap.set` で文書へ入れてから（統合後に）フィールドを書く。`Y.Map.prototype.set` は入れた値を返す。
- `nodesMap` は `ydoc.getMap(NODES_KEY)`（`Y.Map<unknown>`）。`nodesMap.get(key)` の型に合わせて必要なら `as Y.Map<unknown>` で受ける。
- Y.Map のキー順は、Yjs が削除したキーも内部の Map に残すので変わらない（設計書「決めたこと」）。新しいノードは末尾に入る。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npx jest src/domain/collab src/services/collab src/server/collab`（`collabDocumentSession.test.ts` の「自操作は Undo でき…」は Task 3 で直すので、ここでは**失敗してよい**。それ以外が通ること。失敗したテスト名を報告に書く）、`npx tsc --noEmit`。

**Interfaces:** `applyMapDocumentToYDoc(ydoc: Y.Doc, doc: MapDocumentV3, origin?: unknown): CollabCodecResult<void>` と `mapDocumentToYDoc`・`yDocToMapDocument` のシグネチャは変えない。同じ内容の書き込みは update を出さない。

---

### Task 3: セッションの最初の書き込みを Undo の対象にしない

**Files:** 変更 `client/src/domain/collab/collabUndoManager.ts`、`client/src/services/collab/collabDocumentSession.ts`、`client/src/services/collab/__tests__/collabDocumentSession.test.ts`

依存: Task 2 の差分書き込み。

- [x] **Step 1: テストを書く**（`collabDocumentSession.test.ts`）

1. 既存の「自操作は Undo でき、リモート origin の変更は消さない」を次の手順と期待値に改める（設計書「既存のテストへの影響」）。

```ts
it("最初の push の後は Undo できず、2 回目の自操作だけを Undo し、リモートのノードは残す", () => {
  const session = createCollabDocumentSession({ send: () => {} });

  expect(session.pushLocalDocument(baseDoc)).toBe(true);
  expect(session.undo.canUndo()).toBe(false);

  expect(session.pushLocalDocument({
    ...baseDoc,
    nodes: [{ ...baseDoc.nodes[0]!, label: "自分" }],
  })).toBe(true);
  expect(session.undo.canUndo()).toBe(true);

  applyMapDocumentToYDoc(
    session.doc,
    {
      ...baseDoc,
      nodes: [
        { ...baseDoc.nodes[0]!, label: "自分" },
        { id: 2, parentId: 1, label: "他者", importance: "low", x: 1, y: 1, width: 10, height: 10 },
      ],
    },
    COLLAB_REMOTE_WS_ORIGIN,
  );

  expect(session.undo.undo()).toBe(true);
  const after = session.readDocument();
  expect(after?.nodes.find((n) => n.id === 1)?.label).toBe("ルート");
  expect(after?.nodes.some((n) => n.id === 2)).toBe(true);
  session.destroy();
});
```

2. 新しいテスト「最初の push は Undo できないが Worker へ送られる」:

```ts
it("最初の push は Undo の対象にならず、sync update として送られる", () => {
  const send = jest.fn();
  const session = createCollabDocumentSession({ send });
  expect(session.pushLocalDocument(baseDoc)).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(session.undo.canUndo()).toBe(false);
  expect(session.undo.undo()).toBe(false);
  expect(session.readDocument()).toEqual(baseDoc);
  session.destroy();
});
```

3. 新しいテスト「最初の push が検証に失敗したら、次の push が最初の書き込みになる」: `parentId: 99` のノードだけの文書で `pushLocalDocument` → `false`、`send` は呼ばれない。続けて `baseDoc` を push → `true`、`canUndo()` が `false`。

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/services/collab/__tests__/collabDocumentSession.test.ts`。最初の push の後の `canUndo()` が `true` になって 3 つとも失敗する。

- [x] **Step 3: 実装する**

1. `collabUndoManager.ts` に定数を足す（`trackedOrigins` には入れない）:

```ts
/** セッション最初のローカル書き込み（空の Y.Doc に全ノードを作る）。Undo しない（他者のノードの親まで消えるため） */
export const COLLAB_INITIAL_LOCAL_ORIGIN = "local-initial";
```

2. `collabDocumentSession.ts`: `let initialPushDone = false;` を持ち、`pushLocalDocument` で origin を切り替える。成功したときだけ `initialPushDone = true` にする（検証に失敗した書き込みは何も書かないため）。`onDocUpdate` は origin がリモートでなければ送るので、最初の書き込みも今と同じく送られる。

```ts
pushLocalDocument(document) {
  if (destroyed) return false;
  pushingLocal = true;
  try {
    const origin = initialPushDone ? COLLAB_LOCAL_ORIGIN : COLLAB_INITIAL_LOCAL_ORIGIN;
    const result = applyMapDocumentToYDoc(doc, document, origin);
    if (result.ok) initialPushDone = true;
    return result.ok;
  } finally {
    pushingLocal = false;
  }
},
```

`CollabDocumentSession.pushLocalDocument` の JSDoc を「ローカル MapDocument を Yjs 正本へ。セッション最初の成功した書き込みは Undo 対象外、2 回目以降は自操作 Undo 対象」に改める。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npx jest src/domain/collab src/services/collab src/hooks/__tests__/useMapEditorCollab.test.tsx`、`npx tsc --noEmit`。

**Interfaces:** `import { COLLAB_INITIAL_LOCAL_ORIGIN } from "@/domain/collab/collabUndoManager";`（値 `"local-initial"`）。`CollabDocumentSession` の型は変えない。

---

### Task 4: transport と WS セッションで close コードを扱う

**Files:** 変更 `client/src/services/collab/collabWsSession.ts`、`client/src/services/collab/browserCollabWsTransport.ts`、`client/src/services/collab/__tests__/collabWsSession.test.ts`、`client/src/services/collab/__tests__/browserCollabWsTransport.test.ts`

依存: Task 1 の `COLLAB_CLOSE_TOO_LARGE`・`COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE`・`isTerminalCollabCloseCode`。

- [x] **Step 1: テストを書く**

1. `browserCollabWsTransport.test.ts` に足す:

```ts
it("close イベントのコードと理由を onClose に渡す", () => {
  const transport = createBrowserCollabWsTransport();
  const events = handlers();
  transport.connect("wss://collab.example.test/session", events);
  const [socket] = TestSocket.instances;
  socket.dispatchEvent(Object.assign(new Event("close"), { code: 4413, reason: "document-too-large" }));
  expect(events.onClose).toHaveBeenCalledWith({ code: 4413, reason: "document-too-large" });
});
```

2. `collabWsSession.test.ts`: `createFakeTransport` の `onClose` の型を `((event?: { code: number; reason: string }) => void) | null` にし、`closeWith(code: number, reason: string): void`（`onClose?.({ code, reason })` を呼ぶ）を足す。`onTerminalClose` は必須にする（L-060）ので、既存のテストの `createCollabWsSession` の呼び出しすべてに `onTerminalClose: jest.fn()` を明示的に渡す。テスト:
   - 受理後（`connect` → `open` → `deliver`）に `closeWith(4413, "document-too-large")` → `onTerminalClose`（`jest.fn()`）が `{ code: 4413, reason: "document-too-large" }` で 1 回呼ばれ、`getState()` が `"error"`、`onStateChange` の記録に `"reconnecting"` が無い。
   - 受理後に `closeWith(4413, "message-too-large")` でも `error`（理由は問わない）。
   - 受理後に `closeWith(4401, "unauthorized")` → `"reconnecting"`、`onTerminalClose` は呼ばれない。
   - 受理後に `close()`（コードなし）→ `"reconnecting"`（既存の挙動の回帰）。
   - `disconnect()` の後に `closeWith(4413, ...)` が届いても `onTerminalClose` は呼ばれず `"closed"` のまま。

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/services/collab/__tests__/collabWsSession.test.ts src/services/collab/__tests__/browserCollabWsTransport.test.ts`。transport は `onClose` を引数なしで呼ぶので失敗し、セッションは `4413` でも `reconnecting` になり `onTerminalClose` が呼ばれないので失敗する。`4401`・コードなし・`disconnect()` の後の `4413` のケースは今のコードでも通る回帰テスト。型は `npx tsc --noEmit` で、`onTerminalClose` が `CollabWsSessionOptions` に無いエラーになることも確かめる。

- [x] **Step 3: 実装する**

1. `collabWsSession.ts`:

```ts
import { isTerminalCollabCloseCode } from "@/domain/collab/collabRoomPolicy";

export type CollabWsCloseEvent = { code: number; reason: string };

export type CollabWsTransportHandlers = {
  onOpen: () => void;
  onMessage: (data: Uint8Array) => void;
  onClose: (event?: CollabWsCloseEvent) => void;
  onError: (message: string) => void;
};

export type CollabWsSessionOptions = {
  // 既存の項目はそのまま
  /** 再接続しない close コード（`isTerminalCollabCloseCode`）で閉じられたとき。error にする前に呼ぶ。配線漏れを型で検出するため必須（L-060） */
  onTerminalClose: (event: CollabWsCloseEvent) => void;
};
```

`onClose` の処理（意図した切断の判定と、既に `error`・`closed` のときの早期 return の後に置く）:

```ts
onClose: (event) => {
  if (intentionalClose) {
    setState("closed");
    return;
  }
  if (state === "error" || state === "closed") return;
  if (event && isTerminalCollabCloseCode(event.code)) {
    options.onTerminalClose(event);
    setState("error");
    return;
  }
  // 以降は既存のまま（初回未受理は error、それ以外は reconnecting）
},
```

2. `browserCollabWsTransport.ts`: `socket.addEventListener("close", (event) => handlers.onClose({ code: event.code, reason: event.reason }));`

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npx jest src/hooks/__tests__/useMapEditorCollab.test.tsx`（transport の型が変わっても既存が通ること）、`npx tsc --noEmit`（`useMapEditorCollab.test.tsx` の `handlers.onClose` の型が合わなければ、Task 5 を待たずにここで `(event?: { code: number; reason: string }) => void` に直す）。

  **省略すると型エラーになることの確認（L-060）**: この Task の終わりの `npx tsc --noEmit` は、`useMapEditorCollab.ts` の `createCollabWsSession` の呼び出し（本番の唯一の呼び出し）で `onTerminalClose` が無いという型エラーを 1 件だけ出す。これを、省略すると型で検出されることの確認とする（報告に書く）。ほかの型エラーが無いことを確かめ、この 1 件は Task 5 で `onTerminalClose` を渡して解消する（Task 4 で仮の値を渡さない）。

**Interfaces:** `CollabWsCloseEvent = { code: number; reason: string }`、`CollabWsTransportHandlers.onClose(event?: CollabWsCloseEvent)`、`CollabWsSessionOptions.onTerminalClose: (event: CollabWsCloseEvent) => void`（必須。`setState("error")` の直前に同期で呼ばれる。本番の呼び出しは `useMapEditorCollab.ts` の `createCollabWsSession` の 1 か所だけで、Task 5 で渡す）。

---

### Task 5: `useMapEditorCollab` で `document-too-large` の文言を出す

**Files:** 変更 `client/src/domain/collab/collabOperationMessages.ts`、`client/src/hooks/useMapEditorCollab.ts`、`client/src/hooks/__tests__/useMapEditorCollab.test.tsx`、`client/src/domain/collab/__tests__/` の `collabOperationMessages` のテスト（既存が無ければ新規 `collabOperationMessages.test.ts`）

依存: Task 1 の `COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE`、Task 4 の `onTerminalClose`。

- [x] **Step 1: テストを書く**

1. `collabOperationFailureMessage("document-too-large")` が `"共同編集の文書が大きくなりすぎたため、接続を終了しました。"` を返す。
2. `useMapEditorCollab.test.tsx`: `createTransport` の `handlers.onClose` の型を `(event?: { code: number; reason: string }) => void` にする（Task 4 で直していればそのまま）。既存の「reconnecting 中は ticket 再発行してから WS 再接続する」と同じ準備（`onStartCollab` → `onOpen` → `onMessage` で `active`）の後に:
   - `act(() => transport.handlers.onClose?.({ code: 4413, reason: "document-too-large" }))` → `result.current.collabSession.status` が `"error"`、`result.current.notice?.kind` が `"error"`、`result.current.notice?.message` が `"共同編集の文書が大きくなりすぎたため、接続を終了しました。"`。`await act(async () => {})` で effect を流した後も `api.reissueTicket` は呼ばれていない。
   - 別のテストで `{ code: 4413, reason: "message-too-large" }` → `status` が `"error"` で、`notice?.message` が `"共同編集の接続に失敗しました。"`（`connection-error` の文言）。`api.reissueTicket` は呼ばれない。
   - 別のテストで、`4413`・`document-too-large` で error になった後に `onStartCollab` で開始し直し（`attachWs` が再び走る）、受理前の切断（`onOpen` → `onClose()`）で error にする → 文言は `connection-error` のもの（覚えた理由が `attachWs` のたびに消えること）。開始し直しの前提（`error` から開始できるか）は既存の「再試行開始で通知をクリアし、成功が error を置換する」テストの手順に倣う。このテストは今のコードでも通る回帰テストとして扱う（Task 10 の一覧に入れる）。

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/hooks/__tests__/useMapEditorCollab.test.tsx src/domain/collab/__tests__/collabOperationMessages.test.ts`。文言が既定の `"共同編集の操作に失敗しました。"`・`connection-error` の文言になって失敗する。`message-too-large` のケースと、開始し直し後の `connection-error` のケースは、Task 4 の後では通る回帰テスト。

- [x] **Step 3: 実装する**

1. `collabOperationMessages.ts` の `switch` に足す:

```ts
case "document-too-large":
  return "共同編集の文書が大きくなりすぎたため、接続を終了しました。";
```

2. `useMapEditorCollab.ts` に `import { COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE } from "@/domain/collab/collabRoomPolicy";` を足す。`attachWs` の中（`let reconnectingSince` の隣）に `let terminalCloseReason: string | null = null;` を置く（`attachWs` のたびに作り直されるので、理由は接続ごとに消える）。

```ts
const ws = createCollabWsSession({
  // 既存の項目
  onTerminalClose: (event) => {
    terminalCloseReason =
      event.reason === COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE ? event.reason : null;
  },
});
```

`applyConnection` の `publishConnectionError` の分岐:

```ts
if (plan.publishConnectionError) {
  const message = collabOperationFailureMessage(terminalCloseReason ?? "connection-error");
  setNoticeState((prev) => publishShareError(prev, message));
}
```

`onTerminalClose` は `setState("error")` の直前に同期で呼ばれる（Task 4）ので、`applyConnection("error")` の時点で理由が入っている。`collabSession` の `error` の値（`connection-error`）は変えない。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npx jest src/hooks src/domain/collab src/services/collab`、`npx tsc --noEmit`（Task 4 で残した `onTerminalClose` の型エラーが消え、0 件になること）。

**Interfaces:** `collabOperationFailureMessage("document-too-large")` の文言。フックの戻り値の型は変えない。

---

### Task 6: `seedFromArtifact` は成果物を作り直してから seed にする

**Files:** 変更 `client/src/server/collab/collabDocumentCodec.ts`、`client/src/server/collab/collabService.ts`、`client/src/server/collab/__tests__/collabDocumentCodec.test.ts`、`client/src/server/collab/__tests__/collabService.test.ts`、新規 `client/src/server/collab/testing/fullRewriteYjsUpdate.ts`

依存: Task 2（`mapDocumentToYDoc` は差分書き込みになっている）。

- [x] **Step 1: テスト用の膨らんだ update と、テストを書く**

1. 新規 `client/src/server/collab/testing/fullRewriteYjsUpdate.ts`（テスト専用。差分書き込みになる前の全書き直しを再現する）:

```ts
import * as Y from "yjs";
import { mapDocumentToYDoc } from "@/domain/collab/mapDocumentYjs";
import type { MapDocumentV3 } from "@/types/mapDocument";

/**
 * テスト専用: 全ノードの Y.Map を rewrites 回作り直した（#120 以前の全書き直しで膨らんだ）Yjs update。
 * 投影すると document と同じ文書になる。
 */
export function createFullRewriteYjsUpdate(document: MapDocumentV3, rewrites: number): Uint8Array {
  const encoded = mapDocumentToYDoc(document);
  if (!encoded.ok) throw new Error(`文書を Y.Doc にできない: ${encoded.reason}`);
  const ydoc = encoded.value;
  const nodes = ydoc.getMap("nodes");
  for (let round = 0; round < rewrites; round++) {
    ydoc.transact(() => {
      for (const current of document.nodes) {
        const yNode = new Y.Map<unknown>();
        for (const [key, value] of Object.entries(current)) {
          if (value !== undefined) yNode.set(key, JSON.parse(JSON.stringify(value)));
        }
        nodes.set(String(current.id), yNode);
      }
    });
  }
  const update = Y.encodeStateAsUpdate(ydoc);
  ydoc.destroy();
  return update;
}
```

2. `collabDocumentCodec.test.ts` に足す（`recompactYjsUpdate` を import）:
   - 20 ノード（1 が根、他は 1 の子）の文書で `inflated = createFullRewriteYjsUpdate(document, 200)`（試作で約 15 倍。50 回では削除されたノードの子が GC にまとまるため約 4.4〜4.5 倍にとどまり、5 倍の比較が通らない）。`recompactYjsUpdate(inflated)` が `ok: true` で、`value.byteLength * 5 < inflated.byteLength`、`decodeYjsUpdate(value)` が `decodeYjsUpdate(inflated)` と `toEqual`（同じ MapDocument の JSON に戻る）。
   - `recompactYjsUpdate(new Uint8Array())` は `{ ok: false, reason: "export-empty" }`。
   - `recompactYjsUpdate(Uint8Array.from([1, 2, 3]))` は `ok: false` で、`reason` が `decodeYjsUpdate(Uint8Array.from([1, 2, 3]))` の `reason` と同じ。
   - ノードが 0 個の文書の update（`encodeDocumentJson(serializeMapDocument(createMapDocument([], "manual")))` の値）は `ok: false` で、`reason` は `decodeYjsUpdate` の理由と同じ（nodes の Y.Map に struct が無く share に nodes が現れないため `decode-error`。Task 2 より前から同じ挙動）。
3. `collabService.test.ts` に足す:
   - 「前回の成果物を作り直して seed にする」: `store.insertSession`（`status: "ended"`・`artifactR2Key: "artifact"`・`endedAt: NOW`）と `store.putArtifact("artifact", inflated)`（`inflated` は 1 と同じ作り方で、`createFullRewriteYjsUpdate(document, 200)`）。`const seed = jest.spyOn(room, "seed");` の後に `service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true })` が `ok: true`。`seed` の第 2 引数 `seeded` が `seeded.byteLength < inflated.byteLength` で、`decodeYjsUpdate(seeded)` が `decodeYjsUpdate(inflated)` と `toEqual`。
   - 「成果物を JSON に戻せないときは開始しない」: 成果物が `Uint8Array.of(1, 2, 3)` → 結果が `{ ok: false, reason: <decodeYjsUpdate の理由> }`（`decode-error` などを固定値で書かず、`decodeYjsUpdate(Uint8Array.of(1, 2, 3))` の結果から期待値を作る）。`seed` は呼ばれず、`store.findOpenByOwnerAndLocalMapId("owner", "local-1")` が `null`。

- [x] **Step 2: RED を確かめる** — `cd client && npx jest src/server/collab/__tests__/collabDocumentCodec.test.ts src/server/collab/__tests__/collabService.test.ts`。`recompactYjsUpdate is not a function` で codec のテストが失敗し、service は成果物そのものを seed に渡すので `byteLength` の比較で失敗する。壊れた成果物のケースは、今は seed が呼ばれて（メモリの room は中身を見ない）`ok: true` になって失敗する。

- [x] **Step 3: 実装する**

1. `collabDocumentCodec.ts` に足す:

```ts
/**
 * Yjs update を MapDocument の JSON に戻してから新しい Y.Doc の update にする（tombstone を落とす）。
 * JSON に戻せなければ decodeYjsUpdate の理由（export-empty / invalid-document / decode-error など）を返す。
 */
export function recompactYjsUpdate(update: Uint8Array): ShareResult<Uint8Array> {
  const documentJson = decodeYjsUpdate(update);
  if (!documentJson.ok) return documentJson;
  return encodeDocumentJson(documentJson.value);
}
```

2. `collabService.ts` の `seedFromArtifact` の分岐で `yjsUpdate = artifact;` を次に置き換え、import に `recompactYjsUpdate` を足す:

```ts
const recompacted = recompactYjsUpdate(artifact);
if (!recompacted.ok) return recompacted;
yjsUpdate = recompacted.value;
```

（`insertSession` より前なので、失敗時に `creating` の行は残らない。空の成果物の既存の `export-empty` の分岐はそのまま残す。）

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npx jest src/server/collab`、`npx tsc --noEmit`。

**Interfaces:** `recompactYjsUpdate(update: Uint8Array): ShareResult<Uint8Array>`（`@/server/collab/collabDocumentCodec`）。`createFullRewriteYjsUpdate(document: MapDocumentV3, rewrites: number): Uint8Array`（`@/server/collab/testing/fullRewriteYjsUpdate`、テスト専用）。

---

### Task 7: collab-worker の `documentBudget`

**Files:** 新規 `collab-worker/src/documentBudget.ts`、新規 `collab-worker/tests/documentBudget.test.ts`

依存: なし（Yjs に依存しない）。

- [x] **Step 1: テストを書く**

```ts
import { jest } from "@jest/globals";
import { createDocumentBudget } from "../src/documentBudget";

function budget(options: { structs?: number; measured?: number[] } = {}) {
  let structs = options.structs ?? 0;
  const measured = [...(options.measured ?? [])];
  const encodedBytes = jest.fn(() => measured.shift() ?? 0);
  const subject = createDocumentBudget({
    countStructs: () => structs,
    encodedBytes,
    limits: { maxStructs: 100, maxBytes: 100 },
  });
  return { subject, encodedBytes, setStructs: (value: number) => { structs = value; } };
}

describe("createDocumentBudget", () => {
  it("struct の数は上限ちょうどまで通し、1 つ超えると拒否する", () => {
    const { subject, setStructs } = budget({ structs: 99 });
    expect(subject.admit({ structs: 1, bytes: 0 })).toBe(true);
    setStructs(100);
    expect(subject.admit({ structs: 1, bytes: 0 })).toBe(false);
    expect(subject.admit({ structs: 0, bytes: 0 })).toBe(true);
  });

  it("今の struct の数が上限を超えていても、新しい struct が 0 の growth は byte 数だけで判定する", () => {
    // pending の予約で countStructs が上限を超えた後も、struct を増やさない step2 は通す（レビュー指摘で追加、RED）
    const { subject } = budget({ structs: 150 });
    expect(subject.admit({ structs: 0, bytes: 2 })).toBe(true);
    expect(subject.admit({ structs: 1, bytes: 2 })).toBe(false);
    expect(subject.admit({ structs: 0, bytes: 1_000 })).toBe(false);
  });

  it("byte 数の見積もりが上限内なら測り直さない", () => {
    const { subject, encodedBytes } = budget();
    expect(subject.admit({ structs: 0, bytes: 50 })).toBe(true);
    expect(subject.admit({ structs: 0, bytes: 50 })).toBe(true);
    expect(encodedBytes).not.toHaveBeenCalled();
  });

  it("見積もりが上限を超えるときだけ測り直し、測った値で通す・拒否する", () => {
    const { subject, encodedBytes } = budget({ measured: [60, 61] });
    expect(subject.admit({ structs: 0, bytes: 100 })).toBe(true);
    // 見積もり 0 + 100 + 1 > 100 → 測り直し（60）→ 60 + 1 ≤ 100 で通す
    expect(subject.admit({ structs: 0, bytes: 1 })).toBe(true);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
    // 通した 1 が次の見積もりに足される: 60 + 1 + 40 > 100 → 測り直し（61）→ 61 + 40 > 100 で拒否
    expect(subject.admit({ structs: 0, bytes: 40 })).toBe(false);
    expect(encodedBytes).toHaveBeenCalledTimes(2);
  });

  it("測り直した後は、ちょうど上限まで通す", () => {
    const { subject, encodedBytes } = budget({ measured: [60] });
    expect(subject.admit({ structs: 0, bytes: 100 })).toBe(true);
    // 見積もり 100 + 40 > 100 → 測り直し（60）→ 60 + 40 = 100 で通す
    expect(subject.admit({ structs: 0, bytes: 40 })).toBe(true);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
  });

  it("拒否した分は見積もりに足さない", () => {
    const { subject, encodedBytes } = budget({ measured: [90] });
    expect(subject.admit({ structs: 0, bytes: 101 })).toBe(false);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
    // 測った 90 + 10 ≤ 100 なので測り直さずに通す
    expect(subject.admit({ structs: 0, bytes: 10 })).toBe(true);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
  });

  it("struct の数で拒否したときは byte 数を測らない", () => {
    const { subject, encodedBytes } = budget({ structs: 100 });
    expect(subject.admit({ structs: 1, bytes: 1_000 })).toBe(false);
    expect(encodedBytes).not.toHaveBeenCalled();
  });
});
```

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/documentBudget.test.ts`。モジュールが無いため失敗する。

- [x] **Step 3: 実装する**

```ts
/** 適用で文書が増える量の見積もり */
export type DocumentGrowth = { bytes: number; structs: number };

export type DocumentBudgetOptions = {
  /** 今の文書の struct の数（pending を含む） */
  countStructs: () => number;
  /** 今の文書の encodeStateAsUpdate の byte 数（重いので必要なときだけ呼ぶ） */
  encodedBytes: () => number;
  limits: { maxStructs: number; maxBytes: number };
};

export type DocumentBudget = {
  /** 適用してよければ true（通した bytes を次の見積もりに足す）。超えるなら false（何も足さない） */
  admit: (growth: DocumentGrowth) => boolean;
};

/**
 * 文書の大きさの見積もりと上限の判定（Yjs に依存しない）。
 * byte 数は「最後に測った値 + その後に通した量」で見積もり、上限を超えそうなときだけ測り直す。
 */
export function createDocumentBudget(options: DocumentBudgetOptions): DocumentBudget {
  const { maxStructs, maxBytes } = options.limits;
  let lastMeasuredBytes = 0;
  let pendingBytes = 0;
  return {
    admit(growth) {
      // 新しい struct が 0 の update は struct を増やさず pending も解けないので、struct の数は判定しない
      // （pending の予約で countStructs が上限を超えた後も、参加者の step2 を通すため）
      if (growth.structs > 0 && options.countStructs() + growth.structs > maxStructs) return false;
      if (lastMeasuredBytes + pendingBytes + growth.bytes > maxBytes) {
        lastMeasuredBytes = options.encodedBytes();
        pendingBytes = 0;
        if (lastMeasuredBytes + growth.bytes > maxBytes) return false;
      }
      pendingBytes += growth.bytes;
      return true;
    },
  };
}
```

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `import { createDocumentBudget, type DocumentBudget, type DocumentGrowth } from "./documentBudget.js";`。`createDocumentBudget({ countStructs, encodedBytes, limits: { maxStructs, maxBytes } }).admit(growth: DocumentGrowth): boolean`。

---

### Task 8: collab-worker の `readSyncUpdatePayload`・`measureNovelUpdate`・`countDocStructs`

**Files:** 変更 `collab-worker/src/yjsProtocol.ts`、`collab-worker/tests/yjsProtocol.test.ts`

依存: Task 7 の `DocumentGrowth` 型。

- [x] **Step 1: テストを書く**（`yjsProtocol.test.ts` に足す。import に `readSyncUpdatePayload`・`measureNovelUpdate`・`countDocStructs`・`encodeSyncStep1`・`encodeSyncUpdate`・`SPLIT_STATE_BYTES` を足す）

テスト内の補助関数:

```ts
function countStructs(doc: Y.Doc): number {
  let total = 0;
  for (const structs of doc.store.clients.values()) total += structs.length;
  return total;
}

function syncMessage(syncType: number, payload: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  encoding.writeVarUint(encoder, syncType);
  encoding.writeVarUint8Array(encoder, payload);
  return encoding.toUint8Array(encoder);
}

/** 差分書き込みの地図に似た文書（ノードごとの Y.Map と、長さ 1 の値だけ） */
function editedMapDoc(nodes: number, edits: number): Y.Doc {
  const doc = new Y.Doc();
  const nodesMap = doc.getMap<Y.Map<unknown>>("nodes");
  doc.transact(() => {
    for (let id = 1; id <= nodes; id++) {
      const yNode = new Y.Map<unknown>();
      nodesMap.set(String(id), yNode);
      for (const [key, value] of Object.entries({
        id, parentId: id === 1 ? null : 1, label: `node-${id}`,
        x: id * 10, y: id * 5, width: 160, height: 64, importance: "medium",
      })) yNode.set(key, value);
    }
  });
  for (let edit = 0; edit < edits; edit++) {
    const yNode = nodesMap.get(String(1 + (edit % nodes)))!;
    if (edit % 2 === 0) yNode.set("label", `label-${edit}`);
    else yNode.set("x", edit);
  }
  return doc;
}
```

ケース:

1. `readSyncUpdatePayload`:
   - `encodeSyncStep1(new Y.Doc())` → `null`。
   - `syncMessage(syncProtocol.messageYjsSyncStep2, update)` と `encodeSyncUpdate(update)` → `update` と `toEqual`。
   - `Uint8Array.of(MSG_SYNC)`（sync 種別が無い）、`Uint8Array.of(MSG_SYNC, 9)`（未知の sync 種別）、`Uint8Array.of(MSG_SYNC, 2, 5, 1)`（長さが足りない）で例外を投げる（`expect(() => ...).toThrow()`）。
2. `measureNovelUpdate` の基本:
   - `source = editedMapDoc(50, 100)`、`update = Y.encodeStateAsUpdate(source)`。空の `new Y.Doc()` に対して `{ bytes: update.byteLength, structs: countStructs(source) }`（長さ 1 の struct だけなので分割 0）。
   - その update を適用済みの文書に対しては `structs === 0`、`bytes === Y.diffUpdate(update, Y.encodeStateVector(target)).byteLength`、かつ `bytes * 10 < update.byteLength`（削除の情報だけ）。
   - 壊れた update（`Uint8Array.of(1, 2, 3)`）で例外を投げる。
3. **分割の上界（RED）**:

```ts
it("既存の item の途中を指す挿入の分割を数え、実際の増加を下回らない", () => {
  const base = new Y.Doc();
  base.getText("t").insert(0, "a".repeat(200_000));
  const baseUpdate = Y.encodeStateAsUpdate(base);
  const attacker = new Y.Doc();
  Y.applyUpdate(attacker, baseUpdate);
  const sv = Y.encodeStateVector(attacker);
  const text = attacker.getText("t");
  attacker.transact(() => {
    for (let i = 0; i < 50_000; i++) text.insert(i * 4 + 1, "b");
  });
  const attack = Y.encodeStateAsUpdate(attacker, sv);

  const worker = new Y.Doc();
  Y.applyUpdate(worker, baseUpdate);
  const before = countStructs(worker);
  const growth = measureNovelUpdate(worker, attack);
  Y.applyUpdate(worker, attack);
  const actual = countStructs(worker) - before;
  // 分割を数えない見積もり（新しい struct の数だけ）は実際を下回る
  expect(Y.decodeUpdate(attack).structs.length).toBeLessThan(actual);
  expect(growth.structs).toBeGreaterThanOrEqual(actual);
  expect(growth.bytes).toBeGreaterThanOrEqual(attack.byteLength);

  const full = Y.encodeStateAsUpdate(attacker);
  const empty = new Y.Doc();
  const emptyGrowth = measureNovelUpdate(empty, full);
  Y.applyUpdate(empty, full);
  expect(emptyGrowth.structs).toBeGreaterThanOrEqual(countStructs(empty));
});
```

（試作の値: `growth.structs = 150,000`・実際 100,000、`emptyGrowth.structs = 250,000`・実際 100,001。等号で固定せず上界であることだけを確かめる。）

4. **長さ 1 の struct だけの文書では分割 0**: 500 ノードから 100 ノードを削除した文書（`editedMapDoc(500, 0)` の後に `doc.transact(() => { for (let id = 2; id <= 101; id++) nodesMap.delete(String(id)); })`）の `Y.encodeStateAsUpdate` を空の文書に当てると `structs === countStructs(doc)`、`bytes === update.byteLength`（削除で生じる長さ 2 以上の `GC` を数えない）。
5. **削除範囲の端**: `base` に `"abcdef"` の Y.Text を作り、別の文書で `delete(2, 2)` した差分 update（`Y.encodeStateAsUpdate(editor, svBefore)`）を `base` と同じ内容の文書に当てると、`structs` が実際の増加（適用前後の `countStructs` の差）以上で、`bytes` が `diffUpdate` の長さ + `2 * SPLIT_STATE_BYTES` 以上。
6. `countDocStructs`:
   - 空の文書は 0。`editedMapDoc(10, 5)` の update を当てた文書は `countStructs(doc)` と等しい。
   - **pending も予約として数える（RED）**: `a` で `set("x", 1)` → `sv` を取る → `set("y", 2)`・`set("z", 3)` → `tail = Y.encodeStateAsUpdate(a, sv)`。新しい文書 `p` に `tail` だけを当てると `countStructs(p) === 0` だが `countDocStructs(p) === 6`（長さ 1 の Item 2 個 × 「長さ + 2」= (1 + 2) × 2）。続けて `p` に `Y.encodeStateAsUpdate(a)` を当てると pending が解け、`countDocStructs(p) === countStructs(p) === 3`。
   - 同じ pending のまま 2 回呼んでも同じ値（覚えた値を使う経路）。
   - pending が別の値に変わったら数え直す: `x`・`y`・`z` を 1 通ずつ `set` した update のうち、`z` だけを当てると 3（1 + 2）、続けて `y` を当てると pending が `y`・`z` に変わり 6。
   - pending の `Y.Skip` は予約に数えない: `x`・`y`・`z`・`w` のうち `y` と `w` を当てると pending に Skip が入り、6（Item 2 個 × 3）。
7. **pending が解けるときの分割（RED、レビュー指摘で追加）**: 各 update について「判定の直前の `countDocStructs` + `measureNovelUpdate` の `structs`」≥「適用後の `countStructs`」を確かめる補助 `expectBoundedSequence`。
   - client 1 が 50 文字ずつ 3 通追記（1 個の Item にまとまる）。client 2 はそれを持った上で、先頭に `B`（B:0）を入れ、次の transaction で A の文字の間に 40 文字を挿入（origin・rightOrigin ともに A の Item の内側）。Worker へ「40 文字の update（B:0 が欠けて pending）→ A の 3 通 → B:0」の順に当てる。予約なしでは B:0 の判定で上限 42 に対し実数 82。
   - pending の削除範囲: client 1 が `"abc"`・`"defghi"` の 2 通。別の文書で `delete(4, 3)`（2 通目の Item の内側）。Worker へ「1 通目 → 削除（`pendingDs` になる）→ 2 通目」で、2 通目の見積もりの（長さ − 1）に収まる（RED にはならない回帰。（長さ − 1）を外すと落ちる）。
   - **予約で上限を超えた後の step2（RED、レビュー指摘で追加）**: 参加者の文書（`"abcdef"` から 2 文字削除）を Worker に当て、`createDocumentBudget({ countStructs: () => countDocStructs(worker), encodedBytes, limits: { maxStructs: 100, maxBytes: 1_000_000 } })` を作る。B:0 が欠けた長さ 1 の Map の値 40 個の update を `admit` に通して当てると `countDocStructs > 100`。続く参加者の step2（`Y.encodeStateAsUpdate(participant, Y.encodeStateVector(worker))`）は `structs === 0`・`bytes > 2` で、`admit` が `true`（Task 7 の修正前は `false`）。
8. **分割の数え方の境界（レビュー指摘で追加。どれも誤りを入れると落ちることを確認済み）**:
   - `Y.mergeUpdates([1,000 文字の base, 500 文字の挿入])` を空の文書に当てると `structs` ≥ 実数（（長さ − 1）を外すと 501 < 1,001）。
   - `Y.mergeUpdates` で欠けた範囲を Skip で埋めた update は Skip を数えない（`structs === 2`）。
   - client 1 の `"abcdef"` に、末尾の後と先頭の前へ 1 文字ずつ挿入: `{ structs: 2, bytes: 新しい部分の長さ }`（境界のずれ・after と before の入れ替えで落ちる）。
   - origin だけ（A:2、rightOrigin なし）・rightOrigin だけ（A:3、origin なし）が内側を指す 1 文字の Item を lib0 の encoding で直接書いた V1 の update: `{ structs: 2, bytes: update の長さ + SPLIT_STATE_BYTES }`。実際の増加は rightOrigin だけなら 2、origin だけなら 2 以下（"X" が "def" の後ろに並び、分かれた Item が transaction の終わりにまとめ直される）。
   - 長さ 2 以上の `GC`（Y.Map の値の Y.Text を Map から消す）の内側を指す挿入: `{ structs: 1, bytes: 新しい部分の長さ }`。
   - 削除範囲の始まりだけ・終わりだけが内側（`delete(0, 2)`・`delete(4, 2)`）: `{ structs: 1, bytes: 新しい部分の長さ + SPLIT_STATE_BYTES }`、実際の増加 1。
   - Worker で削除済みの長い Item の内側を指す削除範囲（レビュー指摘で追加、RED）: client 1 の `"abcdefghij"` を、古い参加者が `delete(3, 3)`、Worker では別の client が `delete(0, 10)`（長さ 10 の削除済み Item 1 個）。古い参加者の step2 は `{ structs: 0, bytes: 新しい部分の長さ }`、適用後も struct の数は変わらない。同じ状態で pending の予約により上限を超えた budget の `admit` も `true`。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/yjsProtocol.test.ts`。ESM では存在しない名前付き export の import でファイル全体の読み込みが失敗する（`does not provide an export named ...`）。これを RED とする。型は `npm run typecheck` でも失敗する。

- [x] **Step 3: 実装する**（`yjsProtocol.ts`）

```ts
import type { DocumentGrowth } from "./documentBudget.js";

/** 分割 1 個あたりの state の増分の見積もり（item の見出し: info・origin・rightOrigin・長さ。設計書「決めたこと」） */
export const SPLIT_STATE_BYTES = 20;

/**
 * sync メッセージが step2・update なら中の update を返し、step1 なら null を返す。
 * 読めない・未知の sync 種別なら例外を投げる（呼び出し側で invalid-message として捨てる）。
 */
export function readSyncUpdatePayload(data: Uint8Array): Uint8Array | null {
  const decoder = decoding.createDecoder(data);
  decoding.readVarUint(decoder); // MSG_SYNC
  const syncType = decoding.readVarUint(decoder);
  if (syncType === syncProtocol.messageYjsSyncStep1) return null;
  if (
    syncType === syncProtocol.messageYjsSyncStep2 ||
    syncType === syncProtocol.messageYjsUpdate
  ) {
    return decoding.readVarUint8Array(decoder);
  }
  throw new Error("unknown-sync-message");
}
```

`decoding.readVarUint8Array` が長さ不足で例外を投げない版の lib0 だった場合に備え、テスト 1 の「長さが足りない」ケースで例外になることを必ず確かめる（例外にならなければ、読んだ長さと残りの長さを比べて自分で投げる）。

```ts
/**
 * Worker の文書で clock の位置にある Item が長さ 2 以上で、その位置で分かれるか。
 * by が "deletion" なら削除済みの Item は分けない（Yjs の readAndApplyDeleteSet は削除済みの struct を分けない）。
 * origin・rightOrigin（by が "origin"）は削除済みでも分ける。
 */
function splitsExistingItem(
  doc: Y.Doc,
  client: number,
  clock: number,
  side: "after" | "before",
  by: "origin" | "deletion",
): boolean {
  if (clock >= Y.getState(doc.store, client)) return false;
  const structs = doc.store.clients.get(client);
  if (!structs) return false;
  const struct = structs[Y.findIndexSS(structs, clock)];
  // Yjs が分けるのは Item だけ（GC は分けない）。長さ 1 は分けられない
  if (!(struct instanceof Y.Item) || struct.length < 2) return false;
  if (by === "deletion" && struct.deleted) return false;
  return side === "after"
    ? clock < struct.id.clock + struct.length - 1 // origin・削除の終わり: 最後以外を指すと後ろで分かれる
    : clock > struct.id.clock; // rightOrigin・削除の始まり: 最初以外を指すと前で分かれる
}

/**
 * update から Worker の文書にすでにある部分を除いた残り（新しい部分）で、適用後の増分を見積もる。
 * structs = 新しい struct の数 + 分割数、bytes = 新しい部分の byte 数 + 分割数 × SPLIT_STATE_BYTES。
 * 分割数 = Worker の文書の分割（Item の内側を指す origin・rightOrigin・削除範囲の端）
 *        + update の中の分割の上界（長さ 2 以上の Item の（長さ − 1）の合計）。
 * update を読めなければ例外を投げる。
 */
export function measureNovelUpdate(doc: Y.Doc, update: Uint8Array): DocumentGrowth {
  const novel = Y.diffUpdate(update, Y.encodeStateVector(doc));
  const { structs, ds } = Y.decodeUpdate(novel);
  let newStructs = 0;
  let splits = 0;
  for (const struct of structs) {
    if (struct instanceof Y.Skip) continue;
    newStructs++;
    if (!(struct instanceof Y.Item)) continue;
    if (struct.length > 1) splits += struct.length - 1;
    const { origin, rightOrigin } = struct;
    if (origin && splitsExistingItem(doc, origin.client, origin.clock, "after", "origin")) splits++;
    if (rightOrigin && splitsExistingItem(doc, rightOrigin.client, rightOrigin.clock, "before", "origin")) splits++;
  }
  for (const [client, deletes] of ds.clients) {
    for (const range of deletes) {
      if (splitsExistingItem(doc, client, range.clock, "before", "deletion")) splits++;
      if (splitsExistingItem(doc, client, range.clock + range.len - 1, "after", "deletion")) splits++;
    }
  }
  return {
    structs: newStructs + splits,
    bytes: novel.byteLength + splits * SPLIT_STATE_BYTES,
  };
}

type PendingCount = {
  structsUpdate: Uint8Array | null;
  dsUpdate: Uint8Array | null;
  count: number;
};
const pendingCounts = new WeakMap<Y.Doc, PendingCount>();

/**
 * pending の struct を、解けたときに増えうる数の予約として数える。
 * Item は「長さ + 2」: 自身 1 + origin・rightOrigin による既存の Item の分割 2
 * + 後から届く update に内側を指される分割（長さ − 1）。GC は 1、Skip は 0。
 * pending は V2 形式で保存される（yjs 13.6 の readUpdateV2）ので decodeUpdateV2 で読む。
 */
function reservePendingStructs(update: Uint8Array | null): number {
  if (!update) return 0;
  let reserved = 0;
  for (const struct of Y.decodeUpdateV2(update).structs) {
    if (struct instanceof Y.Skip) continue;
    reserved += struct instanceof Y.Item ? struct.length + 2 : 1;
  }
  return reserved;
}

/**
 * 文書の struct の数。依存の欠けた pending の struct は、解けたときに増えうる数の予約として足す。
 * pending の数は、pending の update が変わったとき（参照で比べる）だけ数え直す。
 */
export function countDocStructs(doc: Y.Doc): number {
  let total = 0;
  for (const structs of doc.store.clients.values()) total += structs.length;
  const structsUpdate = doc.store.pendingStructs?.update ?? null;
  const dsUpdate = doc.store.pendingDs;
  if (!structsUpdate && !dsUpdate) return total;
  const cached = pendingCounts.get(doc);
  if (cached && cached.structsUpdate === structsUpdate && cached.dsUpdate === dsUpdate) {
    return total + cached.count;
  }
  // pendingDs は削除範囲だけで struct を持たない（予約は 0）。分割は対象が届いた update の（長さ − 1）に収まる
  const count = reservePendingStructs(structsUpdate) + reservePendingStructs(dsUpdate);
  pendingCounts.set(doc, { structsUpdate, dsUpdate, count });
  return total + count;
}
```

- `range` の型は `Y.decodeUpdate(...).ds.clients` から推論される（`{ clock: number; len: number }`）。推論されない場合は `import type { DeleteItem }` を使わず、`(range: { clock: number; len: number })` と注釈する。
- `CollabRoomEmptyUpdate.test.ts` は `...protocol` で yjsProtocol を差し替えているので、新しい export もそのまま引き継がれる（変更不要）。

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`、`npm run typecheck`。

**Interfaces:** `readSyncUpdatePayload(data: Uint8Array): Uint8Array | null`（例外あり）、`measureNovelUpdate(doc: Y.Doc, update: Uint8Array): DocumentGrowth`（例外あり）、`countDocStructs(doc: Y.Doc): number`（pending の Item は「長さ + 2」、GC は 1 の予約）、`SPLIT_STATE_BYTES = 20`（すべて `./yjsProtocol.js`）。

---

### Task 9: `CollabRoom` で sync と seed の前に上限を判定する

**Files:** 変更 `collab-worker/src/CollabRoom.ts`、`collab-worker/tests/CollabRoom.test.ts`

依存: Task 1 の定数、Task 7 の `createDocumentBudget`、Task 8 の `readSyncUpdatePayload`・`measureNovelUpdate`・`countDocStructs`。

- [x] **Step 1: テストを書く**（`CollabRoom.test.ts` に `describe("CollabRoom の文書の上限", ...)` を足す。既存の `createRoom`・`TestSocket`・`makeUpdate`・`readName` を使う。定数は `../src/constants` から import する）

テスト内の補助関数:

```ts
function encodeSyncStep2(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep2);
  encoding.writeVarUint8Array(encoder, update);
  return encoding.toUint8Array(encoder);
}

/** 1 つの Map に base36 の短いキーで値 0 を count 個（150,001 個で約 1.75 MB） */
function manyKeysUpdate(count: number): Uint8Array {
  const doc = new Y.Doc();
  const map = doc.getMap("m");
  doc.transact(() => {
    for (let i = 0; i < count; i++) map.set(i.toString(36), 0);
  });
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

async function exportBytes(admin: ReturnType<typeof createRoom>["admin"]): Promise<Uint8Array> {
  return new Uint8Array(await (await admin("export")).arrayBuffer());
}
```

`editedMapDoc`（Task 8 のテストと同じ形）もこのファイルに置く（テストファイル間で共有しない。重複は 20 行程度で許容する）。`import * as encoding from "lib0/encoding"; import * as syncProtocol from "y-protocols/sync";` と `MSG_SYNC` を import に足す。

ケース（各ケースで `sender`・`receiver` を `open` → `authenticate` し、`send.mockClear()` してから始める）:

1. **struct の上限**: `update = manyKeysUpdate(COLLAB_MAX_DOC_STRUCTS + 1)`。`expect(update.byteLength).toBeLessThan(COLLAB_MAX_DOC_BYTES)` を先に確かめる。`before = await exportBytes(admin)`。`sender.message(encodeSyncUpdate(update))` →
   - `sender.close` が `(COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE)` で呼ばれる。
   - `console.log` が `"ws-message-rejected reason=document-too-large"` で呼ばれる。
   - `receiver.send`・`sender.send` は呼ばれない。`exportBytes(admin)` が `before` と等しい。
   - `receiver.close` は呼ばれない。
2. **byte 数の上限**: Map に `"x".repeat(COLLAB_MAX_DOC_BYTES + 1)` を 1 つ入れた update を送る → 1 と同じく閉じ、配信されず、export は変わらない。
3. **拒否の後も他の接続は続く**: 1 の後、`receiver.message(encodeSyncUpdate(makeUpdate("Peer")))` → `readName(await exportBytes(admin))` が `"Peer"`、`receiver.send` に配信がある（送った本人にも返る既存の挙動）。`receiver.close` は呼ばれていない。このケースの中でも、先に `sender.close` が `(COLLAB_CLOSE_TOO_LARGE, COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE)`（`4413`・`"document-too-large"`）で呼ばれたことを `expect` する（これが無いと今のコードでも通り RED にならない）。
4. **閉じた後のメッセージは無視する**: 1 の後、`sender.message(encodeSyncUpdate(makeUpdate("After")))` → `readName(...)` が `undefined` のまま、`receiver.send` は呼ばれない。`sender.message(encodeSyncStep1(new Y.Doc()))` にも `sender.send` は呼ばれない。
5. **壊れた update**: `sender.message(encodeSyncUpdate(Uint8Array.of(1, 2, 3)))` と、未知の sync 種別（`Uint8Array.of(MSG_SYNC, 9)`）→ `console.log` が `"ws-message-rejected reason=invalid-message"` で呼ばれ、`sender.close` は呼ばれず、`receiver.send` も呼ばれない。続けて `sender.message(encodeSyncUpdate(makeUpdate("Valid")))` は適用される（接続は閉じていない）。
6. **Worker の作り直し後の復元**: 新しいルームに `full = Y.encodeStateAsUpdate(editedMapDoc(500, 1000))` を `sender.message(encodeSyncStep2(full))` → `sender.close` は呼ばれない。続けて `receiver.message(encodeSyncStep2(full))` も `receiver.close` は呼ばれない。`exportBytes(admin)` を新しい Y.Doc に当てた `nodes` の数が 500。さらに要件 11 の文書として、別の新しいルームに `Y.encodeStateAsUpdate(editedMapDoc(2000, 10_000))`（試作で state 約 459 KB、構築約 80 ms）を同じ手順で 2 つの接続から step2 で送り、どちらも閉じられず、`nodes` の数が 2,000 になることを確かめる（設計書の要件 4「要件 11 の文書で確かめる」に対応）。
7. **上限の近くまで育てた文書の復元（回帰。今のコードでは RED にならない）**: `near = manyKeysUpdate(Math.floor(COLLAB_MAX_DOC_STRUCTS * 0.9))`（135,000 個・約 1.57 MB）。`expect(Y.decodeUpdate(near).structs.length * 3).toBeGreaterThan(COLLAB_MAX_DOC_STRUCTS)`（一律 × 3 の見積もりなら拒否される文書であることの確認）と `expect(near.byteLength).toBeLessThan(COLLAB_MAX_DOC_BYTES)`。新しいルームへ `sender.message(encodeSyncStep2(near))` → `sender.close` は呼ばれず、export の Map のキーの数が 135,000。
8. **step1 は判定しない**: 1 と同じ大きさの文書を持つルームは作れないので、`sender.message(encodeSyncStep1(new Y.Doc()))` が既存どおり step2 で応答されること（`sender.send` が 1 回）だけを確かめる（回帰）。
9. **seed の上限**: `admin("seed", "POST", manyKeysUpdate(COLLAB_MAX_DOC_STRUCTS + 1))` が `status: 413`、`console.log` が `"seed-too-large"` で呼ばれ、export は空の文書のまま（`Y.encodeStateAsUpdate(new Y.Doc())` と等しい）。続けて `admin("seed", "POST", makeUpdate("Seed"))` は 204。
10. 既存の配信・レート制限・seed・export・alarm・秘密のテストは変えずに通る。

- [x] **Step 2: RED を確かめる** — `cd collab-worker && npm test -- tests/CollabRoom.test.ts`。1・2・3（`close` が呼ばれない）・4（拒否が無いので後の update が適用される）・5（`invalid-message` が出ない。今は `handleSyncMessage` の例外が async の中で捨てられる）・9（204 になる）が失敗する。6・7・8 は今のコードに上限が無いので通る回帰テスト（報告に書く）。

- [x] **Step 3: 実装する**（`CollabRoom.ts`）

1. import を足す: `COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE`・`COLLAB_CLOSE_TOO_LARGE`・`COLLAB_MAX_DOC_BYTES`・`COLLAB_MAX_DOC_STRUCTS`（`./constants.js`）、`createDocumentBudget`（`./documentBudget.js`）、`countDocStructs`・`measureNovelUpdate`・`readSyncUpdatePayload`（`./yjsProtocol.js`）。
2. `SessionSocket` に `rejected: boolean;` を足し、`handleWebsocket` の初期値を `rejected: false` にする。
3. フィールドを足す（クロージャで `this.doc` を遅れて読むので、コンストラクタで `doc` を作る前に宣言してよい）:

```ts
private readonly documentBudget = createDocumentBudget({
  countStructs: () => countDocStructs(this.doc),
  encodedBytes: () => encodeStateAsUpdate(this.doc).byteLength,
  limits: { maxStructs: COLLAB_MAX_DOC_STRUCTS, maxBytes: COLLAB_MAX_DOC_BYTES },
});
```

4. `onSocketMessage` の先頭（`data` の変換より前）に `if (session.rejected) return;`。
5. sync の分岐（レート制限の後、`handleSyncMessage` の前）:

```ts
if (kind === "sync") {
  if (!this.docLimiter.allow(`${session.userId}:doc`, now)) return;
  if (!this.admitSyncMessage(session, data)) return;
  const reply = handleSyncMessage(this.doc, data);
  // 以降は既存のまま
}
```

6. private メソッドを足す（`await` を使わない）:

```ts
/**
 * sync メッセージを適用してよいか。step1 は文書を増やさないので通す。
 * 読めなければ invalid-message をログに出して捨てる（接続は閉じない。#100 で決める）。
 * 適用後の文書が上限を超えるなら 4413 で閉じる。
 */
private admitSyncMessage(session: SessionSocket, data: Uint8Array): boolean {
  let growth: DocumentGrowth;
  try {
    const update = readSyncUpdatePayload(data);
    if (update === null) return true;
    growth = measureNovelUpdate(this.doc, update);
  } catch {
    logSafe("ws-message-rejected reason=invalid-message");
    return false;
  }
  if (this.documentBudget.admit(growth)) return true;
  this.rejectSocket(
    session,
    COLLAB_CLOSE_TOO_LARGE,
    COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
    "document-too-large",
  );
  return false;
}

/** 接続を拒否して閉じる。以後その接続のメッセージは処理しない（#100 もこれを使う） */
private rejectSocket(
  session: SessionSocket,
  code: number,
  reason: string,
  logReason: string,
): void {
  session.rejected = true;
  logSafe(`ws-message-rejected reason=${logReason}`);
  try {
    session.socket.close(code, reason);
  } catch {
    /* ignore */
  }
}
```

`DocumentGrowth` は `import type { DocumentGrowth } from "./documentBudget.js";`。

7. `handleSeed`: 空の body の判定の後、`applySeedUpdate` の前に足す。`measureNovelUpdate` の例外は捕まえない（壊れた seed は今も `applySeedUpdate` の例外になる。挙動を変えない）。

```ts
if (!this.documentBudget.admit(measureNovelUpdate(this.doc, body))) {
  logSafe("seed-too-large");
  return new Response("Payload Too Large", { status: 413 });
}
```

- [x] **Step 4: GREEN** — Step 2 のコマンド、`npm test`（`CollabRoomEmptyUpdate.test.ts` を含む全体）、`npm run typecheck`。

**Interfaces:** `CollabRoom` の private `rejectSocket(session: SessionSocket, code: number, reason: string, logReason: string): void` と `SessionSocket.rejected`（#100 が使う）。ログ: `ws-message-rejected reason=document-too-large`・`ws-message-rejected reason=invalid-message`・`seed-too-large`。seed の上限超過は HTTP 413。

---

### Task 10: ドキュメント・ROADMAP と最終検証

**Files:** 変更 `collab-worker/README.md`、`docs/specifications/features.md`、`ROADMAP.md`

- [x] **Step 1: README** — `collab-worker/README.md` の「制約」の箇条書きの末尾に足し、その後に「配備の順序」の節を足す。

```markdown
- 文書の上限: struct の数 150,000（`COLLAB_MAX_DOC_STRUCTS`）、`encodeStateAsUpdate` の byte 数 2 MiB（`COLLAB_MAX_DOC_BYTES`）。sync の step2・update は適用の前に、Worker がすでに持っている部分を除いた残りで適用後の大きさを見積もり、超えるなら適用・配信せずにその接続だけを `4413`（理由 `document-too-large`）で閉じる。ログは `ws-message-rejected reason=document-too-large`。client は `4413` で再接続しない
- 読めない sync メッセージは適用せずに捨てる（ログ `ws-message-rejected reason=invalid-message`。接続は閉じない）
- 管理 API の `seed` も同じ上限で判定し、超えるなら 413（ログ `seed-too-large`）。Next は `seed-failed` になる
- 値は `src/constants.ts` の 1 か所で変える。close コードの client 側の正本は `client/src/domain/collab/collabRoomPolicy.ts`
```

```markdown
## 配備の順序

#120（文書の上限）を含む版は、**Next（client）を先、Worker を後**に配備する。古い client は close コードを見ないため、Worker を先に更新すると、膨らんだ Y.Doc を持つ古いタブが `4413` の後に再接続を繰り返す（ページの再読み込みで止まる）。
```

- [x] **Step 2: features.md の 41 章** — 41.1 節の箇条書きの「**全員切断**」の行の後に足す。

```markdown
- **文書の大きさの上限**: 共同編集中の文書は、struct の数 150,000・Yjs の state 2 MiB までにする（Worker の DO のメモリを守るため）。client は編集のたびに、変わったフィールドだけを Yjs に書く（差分書き込み）。上限を超える変更を送った接続は Worker に閉じられ（WebSocket の close コード `4413`）、再接続せずにエラーになり、「共同編集の文書が大きくなりすぎたため、接続を終了しました。」と表示する。他の参加者の接続はそのまま続く。前回の成果物から開始するときは、成果物を MapDocument の JSON に戻してから作り直して seed にする（作り直しても上限を超えるときは `seed-failed`）。
```

41.1 節の「**Undo**」の行の末尾に「共同編集の開始（接続）後の最初の書き込み（全ノードの作成）は Undo の対象外。差分書き込みのため Undo はフィールド単位で戻る。」を書き足す。

41.5 節の末尾の「実 DO・実ブラウザでの確認は未実施」の文はそのまま残す。

- [x] **Step 3: ROADMAP** — `ROADMAP.md` の「最終更新」を `2026-12-05` にし、「現在地」の #99 の行の直後に次の 1 行を足す。チェックボックスの項目は、該当する未完了項目が無ければ追加しない。

```markdown
- #120（共同編集の Y.Doc の差分書き込みと文書の上限）が完了（ロードマップ外・かんばん #120）。client は編集のたびに文書全体を書き直さず、変わったフィールドだけを Yjs に書く（セッション最初の書き込みは Undo の対象外）。collab-worker は sync の step2・update と seed を適用する前に、Worker がすでに持っている部分を除いて適用後の文書の大きさを見積もり、struct 150,000・state 2 MiB を超えるなら適用・配信せずに `4413`（`document-too-large`）で閉じる（seed は 413 → `seed-failed`）。client は `4413` で再接続せずに文言を出す。前回の成果物は JSON を通して作り直してから seed にする。配備は Next を先、Worker を後。1 通の上限と awareness の clientID の制限はカード #100。client の Jest と `npm run verify`、collab-worker の Jest と typecheck で確認済み。workerd での実測と実ブラウザでの確認は未実施。
```

- [x] **Step 4: 最終検証** — 次をすべて実行し、成功を確かめてから完了を報告する。
  - `cd collab-worker && npm test`
  - `cd collab-worker && npm run typecheck`
  - `cd client && npm run verify`（tailwind:scan・lint・typecheck・Jest 全体・build）

報告には、RED にならなかった回帰テストの一覧（Task 2 のケース 4・6・7、Task 4 の `4401`・コードなし・`disconnect()` の後の `4413`、Task 5 の `message-too-large` と開始し直し後の `connection-error`、Task 9 のケース 6・7・8）と、Task 2 のケース 8 の実測の値（1 回あたりの struct と byte の増え方、外挿した 1 万回の値）を書く。
