# エディター初期 JS 分割 実装プラン

> **For agentic workers:** このリポジトリでは AGENTS.md に従い、`superpowers:subagent-driven-development` でタスクごとにサブエージェントを起動して進める。チェックボックス（`- [ ]`）で進捗を追う。

**Goal:** 共同編集・Markdown プレビュー・交換取り込み・主要 Dialog・印刷ロジックを初期チャンクから外し、pixi をキャンバス init より前に先行読み込みして、`/` の `firstLoadUncompressedJsBytes` を減らす。

**設計書:** `docs/superpowers/specs/2026-12-11-editor-initial-js-split-design.md`（要件 1〜7。値と契約の正本）

**Tech Stack:** TypeScript、React 19、Next.js 16.4.6（`next/dynamic`）、Jest（jsdom）、`@testing-library/react`。

**適用する知見:** L-060、L-203、L-355、L-521。

## Global Constraints

- TDD: 実装より先にテストを書き、RED を確かめる。
- jest は `cd client && npx jest <file>`。各タスク末尾で `cd client && npx tsc --noEmit`。
- 一括フォーマッタを使わない。コミットはしない（メインがまとめる）。
- コメントは日本語。新しい npm 依存を足さない。
- 常時出る入口（`useMapEditorCollab` / `useExchangeImport` / `MapPrintControls`）はモジュールごと遅延しない。重い依存だけ `import()`。
- `MapConflictConfirmDialog` / `CollabPublishConfirmDialog` / `MapConflictNotice` は静的のまま。
- 交換書き出し（opml/csv/tsv）は対象外。
- サブエージェントはコミットしない。
- First Load 正本は `client/.next/diagnostics/route-bundle-stats.json` の route `"/"` の `firstLoadUncompressedJsBytes` のみ。

---

## 段 0: ベースライン

### Task 1: 分割前 First Load を記録

**Files**

- 参照のみ: `client/.next/diagnostics/route-bundle-stats.json`（build 後に生成）
- 追記先: プラン末尾の「計測メモ」。コード変更なし。

**手順**

- [x] この変更を含まない作業ツリーで `cd client && npm run build`。
- [x] `cd client && python3 -c 'import json; d=json.load(open(".next/diagnostics/route-bundle-stats.json")); print(next(x["firstLoadUncompressedJsBytes"] for x in d if x["route"]=="/"))'` の値を「計測メモ」の before に書く（パスは必ず `client` 配下。リポジトリルートからの相対は `client/.next/diagnostics/route-bundle-stats.json`）。
- [x] 失敗したら build ログを残して停止。推測値は書かない。

**完了条件:** before の整数バイトがプランに記録されている。

---

## 段 1: 重いランタイム境界

### Task 2: 共同編集 — `createCollabDocumentSession` を動的 import

**Files**

- 変更: `client/src/hooks/useMapEditorCollab.ts`
- 変更: `client/src/hooks/__tests__/useMapEditorCollab.test.tsx`
- 必要なら: `client/src/services/collab/collabDocumentSession.ts`（export はそのまま）

**Interfaces**

```ts
// useMapEditorCollab.ts
import type { CollabDocumentSession, CollabLocalAwarenessInput } from "@/services/collab/collabDocumentSession";
// createCollabDocumentSession の静的 import は削除

// attachWs を async にする:
async function attachWs(...): Promise<void> {
  const { createCollabDocumentSession } = await import("@/services/collab/collabDocumentSession");
  if (cancelled) { /* 作らない / 作ったら破棄 */ return; }
  const document = createCollabDocumentSession({ send: ... });
  // ...既存の WS 組み立て
}

// onStartCollab / onRetryCollab / join の呼び出し側は必ず await attachWs(...)
// void attachWs は禁止（開始直後に transport handler が無いと既存テストが落ちる）
```

- import 待ち中の unmount・再入・tearDown では session を runtime に載せず破棄（cancelled フラグ）。
- `useMapEditorCollab` モジュール自体は静的のまま。

**手順**

- [x] テスト RED: (1) 未開始で `collabDocumentSession` の dynamic import 0。(2) 開始後 1 回以上。(3) import 待ち中に unmount / tearDown したら session を載せない。(4) 既存の開始直後 `onOpen` 系は `await` 後に通る。
- [x] 実装: 静的 `createCollabDocumentSession` をやめ、`attachWs` を async + 呼び出し側 await。
- [x] 関連 jest + `tsc --noEmit`。

**完了条件:** 未開始で dynamic import 0、開始後に session が動く、await 契約、既存 collab テスト緑。

**実装で変わった点:** `attachWs` の戻りは `Promise<boolean>`（runtime に載せたら true。待ちの無効化は世代）。未接続のセッションは orphan として覚え、所有者はこの開始で作ったセッションを `endSession` し、参加者は `participantAdded === true` のときだけ `leaveSession` する。end/leave が失敗した行は、同じマップでは閉じるまで `startSession` / `joinSession` をしない。開始・再試行・招待の自動 join は、orphan の await より前に同期の in-flight ロックを取る。

### Task 3: Markdown プレビュー — `NodeNoteMarkdown` を dynamic

**Files**

- 変更: `client/src/components/layout/NodeNoteSection.tsx`
- 変更: `client/src/components/layout/__tests__/NodeNoteSection.test.tsx`
- 参照: `client/src/components/layout/NodeNoteMarkdown.tsx`（中身は静的 import のまま）
- 既存: `client/src/components/layout/__tests__/NodeNoteMarkdown.test.tsx`（直接 import は維持）

**Interfaces**

```tsx
import dynamic from "next/dynamic";

const NodeNoteMarkdown = dynamic(
  () => import("@/components/layout/NodeNoteMarkdown").then((m) => m.NodeNoteMarkdown),
  { ssr: false, loading: () => null },
);

// 条件は現状維持: activeMode === "preview" のときだけ <NodeNoteMarkdown ... />
```

**手順**

- [x] テスト RED（条件付き描画の有無だけでは不合格。既に preview 時だけ描画している）: セクション評価時・編集モードでは `NodeNoteMarkdown` の **loader が走らない**。preview に切り替えたとき初めて loader が走る。同じテストファイルで `next/dynamic` を「loader 呼び出しを数える同期実体化モック」にし、既存の見出し断言（`見出し`）も通す。
- [x] 実装 → jest + tsc。

**完了条件:** 編集中 loader 0、preview で loader ≥1 かつ本文表示。

### Task 4: 交換取り込み — パーサを hook 内で動的 import

**Files**

- 変更: `client/src/hooks/useExchangeImport.ts`
- 変更: `client/src/hooks/__tests__/useExchangeImport.test.tsx`
- 参照: `client/src/domain/exchange/parseExchangeContent.ts`（実装はそのまま）
- 参照: `client/src/domain/exchange/csvTsvCodec.ts`（`defaultDelimiterFromFileName`）

**Interfaces**

```ts
import type {
  ExchangeFormatEntry,
  ParsedExchange,
  ParseExchangeResult,
} from "@/domain/exchange/parseExchangeContent";
// 値の静的 import は parseExchangeContent から禁止（fflate が初期グラフに残る）
import { defaultDelimiterFromFileName } from "@/domain/exchange/csvTsvCodec";

// 解析コールバック内:
const { parseExchangeContent, parseExchangeXmind } = await import("@/domain/exchange/parseExchangeContent");
```

- **パーサモジュールへの値の静的辺をゼロ**にし、解析時だけ動的 import する。
- **解析コールバック初回**で `import()`（開いた瞬間の preload は任意）。

**手順**

- [x] テスト RED: (a) hook ソースに `parseExchangeContent` / `xmindCodec` への値の静的依存が無い。(b) 解析前 dynamic import 0。(c) 解析後 ≥1 で結果が既存どおり。フィクスチャの `fflate` はアプリ経路と分ける。
- [x] 実装（解析経路 async。二重実行・アンマウント後 setState 防止）→ jest + tsc。

**完了条件:** 静的辺なし + 未解析 dynamic import 0。解析後に取り込み成功。

### Task 5: 印刷 — `startMapPrint` を動的 import

**Files**

- 変更: `client/src/hooks/useMapPrintExport.ts`
- 変更: `client/src/hooks/__tests__/useMapPrintExport.test.tsx`
- 変更: `client/src/components/map/__tests__/MapEditor.test.tsx`（未注入経路・マイクロタスク flush）
- 参照: `client/src/services/printExport/printMapSvg.ts`
- 変更しない: `MapPrintControls`（入口は静的）

**Interfaces**

```ts
import type { MapPrintSession, MapPrintSettings, MapPrintResult } from "@/types/mapPrintExport";
// startMapPrint の静的 import は削除

type StartMapPrint = typeof import("@/services/printExport/printMapSvg").startMapPrint;

type UseMapPrintExportOptions = {
  nodes: readonly Node[];
  mapName: string;
  enabled: boolean;
  disabledReason?: string;
  startPrint?: StartMapPrint; // テスト注入。有れば dynamic import しない
};

// start() 内（async 化または内部 IIFE + 状態整合）:
const run = startPrint ?? (await import("@/services/printExport/printMapSvg")).startMapPrint;
if (unmountedBeforeImport) return; // startMapPrint を呼ばない
active.session = run({ ... });
```

- 既定引数 `startPrint = startMapPrint` は禁止（静的依存になる）。

**手順**

- [x] テスト RED: hook — 未注入マウント直後は `printMapSvg` を読まない。`start()` 後に読む。注入時は dynamic import 0。import 完了前 unmount では `startMapPrint` を呼ばない。
- [x] MapEditor 結合: 注入時は今までどおり同期 assert。未注入だけ `await` / `findBy*` でマイクロタスクを flush してから `mockStartMapPrint` を見る（Files に含める）。
- [x] 実装 → jest + tsc。

**完了条件:** 印刷未実行で printMapSvg import 0。実行時に印刷フローが動く。MapEditor 結合緑。

---

## 段 2: Dialog UI の dynamic

### Task 6: 必須 Dialog を `next/dynamic` + 条件付き描画

**Files**

- 変更: `client/src/components/map/MapEditor.tsx`
- 変更: `client/src/components/map/__tests__/MapEditor.test.tsx`（および AI / Share / コメント / 取り込みを開く既存結合）
- 参照のみ: `AiAssistDialog`、`ShareDialog`、`MapCommentsDialog`、`ExchangeImportDialog`

**Interfaces**

```tsx
import dynamic from "next/dynamic";
import type { MapCommentsDialogFilter } from "@/components/layout/MapCommentsDialog"; // type import は残す

const AiAssistDialog = dynamic(() => import("@/components/layout/AiAssistDialog").then(m => m.AiAssistDialog), { ssr: false, loading: () => null });
const ShareDialog = dynamic(() => import("@/components/layout/ShareDialog").then(m => m.ShareDialog), { ssr: false, loading: () => null });
const MapCommentsDialog = dynamic(() => import("@/components/layout/MapCommentsDialog").then(m => m.MapCommentsDialog), { ssr: false, loading: () => null });
const ExchangeImportDialog = dynamic(() => import("@/components/layout/ExchangeImportDialog").then(m => m.ExchangeImportDialog), { ssr: false, loading: () => null });

// 条件式は現状のまま（変えない）:
{aiAssist.view !== null && <AiAssistDialog ... />}
{/* share の既存 open 条件 */}
{commentsDialog.open && <MapCommentsDialog ... />}
{exchangeImport.entry !== null && <ExchangeImportDialog ... />} // 現状どおり entry 監視。screen だけにしない
```

- 静的値 import は削除。props 型は落とさない（L-060）。
- `MapConflictConfirmDialog` / `CollabPublishConfirmDialog` / `MapConflictNotice` / `MapPrintControls` は触らない。

**手順**

- [x] テスト RED（「閉じて非表示」だけでは不合格。既に条件付き）: 閉じているあいだ各 Dialog の **loader が 0 回**。開くと実体が出る。jest で `next/dynamic` を「loader 計測 + 同期で実モジュール描画」モックにし、`loading: () => null` のままでダイアログを見つけられない状態を避ける。
- [x] 実装 → 関連 jest + tsc。

**完了条件:** 必須4 Dialog が dynamic。閉時 loader 0。競合・publish・印刷入口は静的のまま。

---

## 段 3: pixi 先行読み込み

### Task 7: 共有 Promise で pixi を init より前に読み始める

**Files**

- 追加: `client/src/components/map/pixi/preloadPixi.ts`
- 変更: `client/src/components/map/pixi/usePixiApplication.ts`
- 変更: `client/src/components/map/pixi/__tests__/usePixiApplication.test.tsx`
- 追加: `client/src/components/map/pixi/__tests__/preloadPixi.test.ts`

**Interfaces**

```ts
// preloadPixi.ts
let pixiImportPromise: Promise<typeof import("pixi.js")> | null = null;

export function preloadPixi(): Promise<typeof import("pixi.js")> {
  if (!pixiImportPromise) {
    pixiImportPromise = import("pixi.js");
  }
  return pixiImportPromise;
}

// usePixiApplication.ts 内（合格経路はこれのみ）:
// 1) useLayoutEffect(() => { void preloadPixi(); }, []);  // init の useEffect より前のフェーズ
// 2) init 用 useEffect 内: const pixi = await preloadPixi();
// 親 MapStage への preload 配置や <link rel="modulepreload" href> は使わない
// （子 effect が親より先 / チャンク URL がハッシュ依存で不安定）
```

- SSR で `window` に触らない。レンダー中に `preloadPixi` を呼ばない（L-521）。
- **不合格:** init 用 `useEffect` の中だけで初めて `preloadPixi` / `import("pixi.js")` が始まる実装。

**手順**

- [x] テスト RED: 既存 `usePixiApplication` ハーネスだけで、layout フェーズの `preloadPixi` が init effect 入るより前に始まること（スパイ順序）。同一 Promise を init が await すること。
- [x] RED → 実装 → jest + tsc。

**完了条件:** init より前に import 開始 + Application init が同じ Promise を await。

---

## 段 4: 文書・計測・検証

### Task 8: overview / ROADMAP / after 計測 / verify

**Files**

- 変更: `docs/architecture/overview.md`（初期チャンク境界と pixi preload を 1〜2 文）
- 変更: `ROADMAP.md`（現在地・#113 完了・削減量の実測）
- 計測: Task 1 と同じ手順（必ず `cd client`）で after を記録

**手順**

- [x] `cd client && npm run build` のあと、Task 1 と同じ python で after を計測。before より減少していること。減っていなければ静的再 export を調査して戻す。
- [x] overview・ROADMAP を更新（L-203 / L-355）。**ROADMAP と PR 本文の両方に** before/after の実測バイトを書く（同じ数字。推測禁止）。
- [x] `cd client && npm run verify`。

**完了条件:** after < before（実測）、overview / ROADMAP / **PR 本文**に実測を記載、verify 成功。

---

## 計測メモ

| 時点 | route `/` `firstLoadUncompressedJsBytes` | 記録日 |
|------|------------------------------------------|--------|
| before | 1907725 | 2026-12-11 |
| after | 1548017 | 2026-12-11 |

---

## Spec coverage（自己確認）

| 要件 | Task |
|------|------|
| 1 共同編集 yjs 遅延・入口 hook 静的 | 2 |
| 2 Markdown プレビュー遅延 | 3 |
| 3 取り込みパーサ遅延・書き出し対象外 | 4 |
| 4 必須 Dialog dynamic・印刷は printMapSvg・例外静的 | 5, 6 |
| 5 pixi 先行読み込み | 7 |
| 6 First Load 正本・境界テスト・機能確認 | 1, 2–7, 8 |
| 7 overview / ROADMAP | 8 |
