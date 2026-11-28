# Phase 30 候補071 単体HTML書き出し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 本リポジトリではインライン実行せず、タスクごとにサブエージェントを起動する（AGENTS.md）。

**Goal:** オフライン閲覧可能な単一 `.html`（埋め込み SVG）を既存画像書き出し群からダウンロードできるようにし、候補071／かんばん #58 を完了する。

**Architecture:** `createMapSvgExport` の SVG を `createStandaloneHtmlDocument` で包み、`text/html` Blob として既存 `downloadMapImage` で保存。`ExportFormat` に `html` を追加し、スコープ可否は SVG と同型（`all`/`visible` のみ）。UI は `MapImageExportControls` にボタン追加。設定ダイアログなし。

**Tech Stack:** TypeScript, React, Jest（jsdom）, 既存 imageExport／exportScope／collab ガード

**Spec:** `docs/superpowers/specs/2026-11-29-phase30-standalone-html-export-design.md`

## Global Constraints

- 描画は `createMapSvgExport` のみ。Pixi／画面スクショ禁止。
- CDN・外部フォント・API・ネットワーク参照なし。`innerHTML` への生ラベル直書き禁止。
- パン／ズーム・MapDocument JSON 埋め込み・選択スコープ・関連線／グループ／ノート／ツアーは非目標。
- 空・失敗で成功 notice／ダウンロードしない（L-001）。文言は設計書どおり。
- 出力サイズの明示上限は本版なし（L-133: 将来バイト判定するなら `.length` 禁止）。
- MapDocument V3 スキーマ変更なし。新しい localStorage キーなし（永続化層・型の document 定義を触らない）。
- コミットはしない（後続 `/commit-ja`）。各タスク後に該当 Jest を通し、最終で `client` の `npm run verify`。
- 知見: L-001, L-722（script 埋め込みはしない）, escapeMapXmlText 再利用, `applyCollabOutlineExportBlock` に `html`。

---

## File map

| File | Role |
|------|------|
| `client/src/services/imageExport/standaloneHtmlDocument.ts` | title・style・SVG から HTML 文字列を組み立て（DOM／services） |
| `client/src/services/imageExport/__tests__/standaloneHtmlDocument.test.ts` | 文書生成の RED/GREEN |
| `client/src/services/imageExport/createStandaloneHtmlExport.ts` | nodes → SVG → HTML 文字列／null |
| `client/src/services/imageExport/__tests__/createStandaloneHtmlExport.test.ts` | 空・成功 |
| `client/src/services/imageExport/mapImageFileName.ts` | extension に `"html"` |
| `client/src/domain/exportScope/exportFormatAvailability.ts` | `ExportFormat` + ENABLED `html`（svg 同型） |
| `client/src/domain/collab/applyCollabExportFormatBlock.ts` | `ExportFormatControlsLike.html` + block |
| `client/src/hooks/useMapHtmlExport.ts` | SVG hook と同型の notice／download |
| `client/src/hooks/useMapImageExport.ts` | `exportHtml` を露出 |
| `client/src/components/layout/MapImageExportControls.tsx` | 「HTML書き出し」ボタン |
| `client/src/components/map/MapEditor.tsx` | 配線・controls |
| 関連テスト（exportFormatAvailability / applyCollab / MapImageExport / MapEditor / page mocks） | 回帰・collab 無効化 |
| `docs/specifications/features.md` | 概要表・短い 071 節（交換章本文は触らない） |
| `ROADMAP.md` | 候補071 `[x]`・現在地・最終更新 |

---

### Task 1: HTML 文書生成（純関数）

**Files:**
- Create: `client/src/services/imageExport/standaloneHtmlDocument.ts`
- Create: `client/src/services/imageExport/__tests__/standaloneHtmlDocument.test.ts`

**Interfaces:**
```ts
export function createStandaloneHtmlDocument(options: {
  mapName: string;
  svg: string;
}): string;
```

- [x] **Step 1: RED**
  - 出力が `<!DOCTYPE html>` を含み、根要素に `lang="ja"`、`meta charset="utf-8"`（または同等）がある
  - `mapName` が `<title>` に入り、`<` `&` 等はエスケープされる（DOMParser で textContent 確認）
  - 渡した `svg` が body 内に含まれる
  - 結果に `http://` / `https://` の外部参照が style／script／link として無い（インライン SVG の `xmlns` は許容）
  - `<script` 要素が無い
  - フィット用 CSS（例: `svg { max-width: 100%; max-height: 100%; }` および html/body の高さ）が含まれる

- [x] **Step 2: GREEN** — DOM API（jsdom の `document.implementation.createHTMLDocument` 等）またはエスケープ済み結合。`title` は textContent。SVG は既存エスケープ済み前提で挿入。

- [x] **Step 3:** テスト PASS。コミットしない。

---

### Task 2: Export サービス + ファイル名

**Files:**
- Create: `createStandaloneHtmlExport.ts` + test
- Modify: `mapImageFileName.ts` + test（`"html"`）

**Interfaces:**
```ts
export function createStandaloneHtmlExport(
  nodes: readonly Node[],
  mapName: string,
): { html: string } | null;
```

- [x] **Step 1: RED**
  - 空 nodes → null
  - 1 ノード以上 → html 文字列に svg 断片が含まれる
  - ラベルに `<` / `&` / 引用符を含むノードでも、生成 HTML を DOMParser で開きページ構造が壊れず、ラベル相当の textContent が正しい
  - `createMapImageFileName("html", "旅行", now)` → `旅行-….html`

- [x] **Step 2: GREEN** — 内部で `createMapSvgExport` → `createStandaloneHtmlDocument`。Blob 化は hook 側で `new Blob([html], { type: "text/html;charset=utf-8" })`。

- [x] **Step 3:** PASS。コミットしない。

---

### Task 3: ExportFormat + collab ガード

**Files:**
- `exportFormatAvailability.ts` + `__tests__/exportFormatAvailability.test.ts`
- `applyCollabExportFormatBlock.ts` + `__tests__/applyCollabExportFormatBlock.test.ts`

- [x] **Step 1: RED**
  - `html` は `all`/`visible` で enabled、`selection` で disabled（理由「この書き出し対象では使えません」）
  - 空集合（visible で 0 件）は既存どおり empty reason
  - `applyCollabOutlineExportBlock` で `html` も disabled + blockedReason

- [x] **Step 2–3: GREEN→PASS**

---

### Task 4: hook + UI + MapEditor

**Files:**
- Create: `useMapHtmlExport.ts` + test
- Modify: `useMapImageExport.ts` + `__tests__/useMapImageExport.test.tsx`（`exportHtml` 必須）
- Modify: `MapImageExportControls.tsx` / `MapEditor.tsx`
- Tests: controls・MapEditor・page mocks（`exportHtml: jest.fn()` を既存 mock に足す）

**Interfaces:**
```ts
// types（例: mapImageExport.ts）
type CreateHtmlExport = (
  nodes: readonly Node[],
  mapName: string,
) => { html: string } | null; // Task 2 の createStandaloneHtmlExport と同型

// useMapHtmlExport options（注入可能）
type UseMapHtmlExportOptions = {
  nodes: readonly Node[];
  mapName: string;
  publishNotice: (notice: OperationNotice) => void;
  createHtmlExport?: CreateHtmlExport; // 既定: createStandaloneHtmlExport(nodes, mapName)
  downloadHtml?: DownloadImage;
};

// useMapImageExport 返り値に追加
exportHtml: () => void;
// UseMapImageExportOptions にも createHtmlExport? / downloadHtml? を追加可
```

- [x] **Step 1: RED**
  - `useMapImageExport` が `exportHtml` を返し、呼び出しで `createHtmlExport(nodes, mapName)` → Blob → download が走る（注入モックで検証。SVG の単引数 createSvgExport と混同しない）
  - ボタン名「HTML書き出し」、disabled／aria／title は svg と同型
  - 成功: Blob type が正確に `text/html;charset=utf-8`、ファイル名 `.html`、status「HTMLファイルを書き出しました。」
  - 空: download 無し、warning「書き出すノードがありません。」
  - 例外: error「HTMLファイルを書き出せませんでした。」
  - `exportFormatControls.html` と collab block 時の無効化（MapEditor 既存 PNG/SVG テストと同型）

- [x] **Step 2–3: GREEN→PASS**

---

### Task 5: docs + verify

- [x] Task 5 完了（文書・verify・MapDocument 非変更確認）。

**Files:** `features.md`（概要表 Phase 30・短い 071 節。29/35 章本文は「071 対象外」一文の整理のみ可）、`ROADMAP.md`

- [x] **Step 1:** features／ROADMAP 更新（候補071 `[x]`、現在地・最終更新日付）。MapDocument／localStorage を触っていないことを diff で確認。
- [x] **Step 2:** `cd client && npm run verify`
- [x] **Step 3:** PASS。コミットしない。
