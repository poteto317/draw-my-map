# ノード手動リサイズ — 実装プラン

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. このリポジトリではインライン実行禁止（AGENTS.md）。コミットしない。

**Goal:** 単一選択ノードに 8 ハンドルを出し、辺・角ドラッグで縦・横・斜めに `width`/`height`（必要なら `x`/`y`）を変え、永続化する。

**Architecture:** domain 純関数でアンカー付きリサイズ＋clamp＋Shift 比。PointerGesture でプレビュー／1 Undo 確定。auto かつ geometry 変化時は #51 同型の tree 経路で layout（原子的 boolean）。

**Tech Stack:** 既存 Node / PointerGesture / stageInteractions / renderMapNodes / useNodes / layoutNodesIfHeightsChanged

**設計:** `docs/superpowers/specs/2026-11-28-node-manual-resize-design.md`

## Global Constraints

- ハンドル 8（N/E/S/W + NW/NE/SW/SE）。本体ドラッグは移動のまま
- min: 幅 `RECT_WIDTH`、高さ `RECT_HEIGHT` または `ILLUSTRATED_NODE_HEIGHT`。max: 800×600
- Shift: 開始時アスペクト比。辺+Shift は対辺固定＋直交軸は N/W 固定。**clamp 優先**（比は破れうる）
- リサイズ中は `fitNodeHeightToLabel` を呼ばない。省略表示は都度導出で追従
- L-001 / L-1384: auto+幅or高さ変化 → layout を同じ確定適用に含め、失敗時は寸法も不変。成功 `boolean`
- L-467: 幾何計算は純関数。render 中 setState 禁止
- L-775: リサイズ中は remote/poll 文書差し替えを適用しない。nodeId 不一致は cancel
- 単一選択のみ。`locked`・保護モード・`assertNodesEditable` 相当で編集不可ならハンドルなし／開始不可。新永続フィールドなし
- TDD。`npm run verify`。features + ROADMAP 現在地。コミットしない

## File Map

| 領域 | ファイル |
|------|----------|
| domain | Create `nodeResize.ts` + tests（`resizeNodeFromHandle` / clamp / Shift） |
| layout helper | `layoutNodesIfHeightsChanged.ts` を geometry（幅含む）対応に一般化、または `layoutNodesIfGeometryChanged` を追加して既存呼び出しを移行 |
| gesture | Create `nodeResizeGesture.ts`（DragActivation + history lease、移動と同型） |
| stage | `stageInteractions.ts` — ハンドル pointerdown → resize kind |
| pixi | `renderMapNodes.ts` — 選択時 8 ハンドル（interactive、本体より手前） |
| hooks | `useNodes.ts` — `previewNodeResize` / `commitNodeResize`（boolean、auto layout 原子化）。リサイズ中フラグで collab apply ガード |
| docs | features.md 新節、ROADMAP 現在地 |

### Interfaces（正本）

```ts
type ResizeHandle = "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw";

type ResizePointer = { x: number; y: number }; // world

/** 開始時ノードとハンドル・ポインタから次の矩形を返す（純関数） */
function resizeNodeFromHandle(input: {
  start: Pick<Node, "x" | "y" | "width" | "height" | "illustration">;
  handle: ResizeHandle;
  pointer: ResizePointer;
  shiftKey: boolean;
}): Pick<Node, "x" | "y" | "width" | "height">;

/** width または height が変わっていれば true */
function anyNodeGeometryChanged(
  before: readonly Node[],
  after: readonly Node[],
): boolean;

/**
 * 既存 `layoutNodesIfHeightsChanged(previous, fitted, layoutMode, options?)` と同型。
 * auto かつ geometry 変化なら layoutNodeForest。不要時は `next` を返す。失敗時 null。
 */
function layoutNodesIfGeometryChanged(
  previous: readonly Node[],
  next: readonly Node[],
  layoutMode: "auto" | "manual",
  options?: LayoutNodeForestOptions,
): Node[] | null;
```

hooks（名前は既存流儀に合わせてもよいが責務は固定）:

```ts
/** 移動と同型: ジェスチャ開始で history lease を開く */
beginNodeResize(id: number): void;

/** lease 中のプレビュー更新（別 Undo エントリを増やさない）。対象 id が無ければ no-op */
previewNodeResize(id: number, next: Pick<Node, "x" | "y" | "width" | "height">): void;

/** 確定。layout 要なら tree 経路。成功 boolean。lease を閉じ 1 Undo にする */
commitNodeResize(id: number, next: Pick<Node, "x" | "y" | "width" | "height">): boolean;

/** cancel: 開始矩形へ戻し lease 破棄 */
cancelNodeResize(): void;

isNodeResizeInProgress(): boolean; // collab/poll ガード用
```

---

### Task 0: domain 幾何

- [x] RED: 各ハンドルの対辺固定、min/max clamp、イラスト高さ下限、Shift 比、辺+Shift の N/W 直交固定、clamp 優先で比破れ、**両軸同時に clamp 不可なら開始寸法・座標のまま**、純関数（Pixi 非 import）
- [x] `anyNodeGeometryChanged` / `layoutNodesIfGeometryChanged`（または heights ヘルパ拡張）の RED: auto+幅変化で layout、manual で layout しない、失敗 null
- [x] GREEN。コミットしない

---

### Task 1: ジェスチャ + stage + pixi ハンドル

- [x] RED: 単一選択で 8 ハンドル interactive。ハンドル pointerdown が移動を開始しない
- [x] RED: locked／保護モード／編集不可／複数選択ではハンドル無し・開始不可
- [x] RED: リサイズ中に `fitNodeHeightToLabel` を呼ばない。プレビュー寸法で省略表示が矩形内に追従する
- [x] `nodeResizeGesture`: しきい値後に preview、up で commit、cancel で開始矩形へ。Shift は move 中の event.shiftKey
- [x] stageInteractions で kind 分岐
- [x] GREEN。コミットしない

---

### Task 2: useNodes 確定・原子性・L-775

- [x] RED: begin→preview→commit が **1 Undo**（移動の history lease 同型）。auto+寸法変化で layout、失敗時寸法不変・false
- [x] RED: リサイズ中フラグ中は remote/replace 適用をスキップまたは保留（既存 collab 入口にガード）。nodeId 消失で cancel
- [x] RED: リサイズ後にラベル確定すると既存 #51 commit fit が走る（手動余白は次の content commit で縮みうる）
- [x] cancel で開始矩形へ戻し lease 破棄。commit 成功後フラグ解除
- [x] GREEN。コミットしない

---

### Task 3: docs + verify

- [x] features.md に手動リサイズ節（#51 fit との関係・入口表を含む）
- [x] ROADMAP 現在地に #52 完了行
- [x] `cd client && npm run verify`
- [x] コミットしない

## 実行順

Task 0 → 1 → 2 → 3。各タスクは別サブエージェント。完了後に仕様適合レビューとコード品質レビュー。
