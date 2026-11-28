import {
  ILLUSTRATED_NODE_HEIGHT,
  RECT_HEIGHT,
  RECT_WIDTH,
} from "@/config/shapes";
import { assertNodesEditable } from "@/domain/nodes/nodeEditLock";
import { layoutNodesIfGeometryChanged } from "@/domain/nodes/layoutNodesIfChanged";
import type { LayoutNodeForestOptions } from "@/domain/nodes/nodeAutoLayout";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { Node } from "@/types/node";

export const NODE_RESIZE_MAX_WIDTH = 800;
export const NODE_RESIZE_MAX_HEIGHT = 600;

export type ResizeHandle = "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw";

export type ResizePointer = { x: number; y: number };

type NodeRect = Pick<Node, "x" | "y" | "width" | "height">;

type ResizeStart = Pick<Node, "x" | "y" | "width" | "height" | "illustration">;

function minHeightFor(start: Pick<Node, "illustration">): number {
  return start.illustration ? ILLUSTRATED_NODE_HEIGHT : RECT_HEIGHT;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function affectsWest(handle: ResizeHandle): boolean {
  return handle === "w" || handle === "nw" || handle === "sw";
}

function affectsEast(handle: ResizeHandle): boolean {
  return handle === "e" || handle === "ne" || handle === "se";
}

function affectsNorth(handle: ResizeHandle): boolean {
  return handle === "n" || handle === "nw" || handle === "ne";
}

function affectsSouth(handle: ResizeHandle): boolean {
  return handle === "s" || handle === "sw" || handle === "se";
}

/** 対辺固定の生の矩形（clamp・比なし） */
function rawRectFromPointer(
  start: ResizeStart,
  handle: ResizeHandle,
  pointer: ResizePointer,
): { left: number; right: number; top: number; bottom: number } {
  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;

  if (affectsWest(handle)) left = pointer.x;
  if (affectsEast(handle)) right = pointer.x;
  if (affectsNorth(handle)) top = pointer.y;
  if (affectsSouth(handle)) bottom = pointer.y;

  return { left, right, top, bottom };
}

/**
 * アンカー（対辺／対角）を保ったまま width/height を clamp する。
 * 西／北を動かしているときは右／下を固定。
 */
function clampAnchoredRect(
  start: ResizeStart,
  handle: ResizeHandle,
  width: number,
  height: number,
  minH: number,
): NodeRect {
  const clampedW = clamp(width, RECT_WIDTH, NODE_RESIZE_MAX_WIDTH);
  const clampedH = clamp(height, minH, NODE_RESIZE_MAX_HEIGHT);

  const right = start.x + start.width;
  const bottom = start.y + start.height;

  const x = affectsWest(handle) && !affectsEast(handle)
    ? right - clampedW
    : start.x;
  const y = affectsNorth(handle) && !affectsSouth(handle)
    ? bottom - clampedH
    : start.y;

  return { x, y, width: clampedW, height: clampedH };
}

function heightInRange(height: number, minH: number): boolean {
  return height >= minH && height <= NODE_RESIZE_MAX_HEIGHT;
}

function widthInRange(width: number): boolean {
  return width >= RECT_WIDTH && width <= NODE_RESIZE_MAX_WIDTH;
}

/**
 * 両軸範囲外のとき、比を保ったまま clamp できる寸法を探す。
 * 幅駆動→高さ駆動の順。どちらも不可なら null（開始維持）。
 */
function clampBothAxesPreservingAspect(
  desiredW: number,
  desiredH: number,
  aspect: number,
  minH: number,
): { width: number; height: number } | null {
  const widthFromW = clamp(desiredW, RECT_WIDTH, NODE_RESIZE_MAX_WIDTH);
  const heightFromW = widthFromW / aspect;
  if (heightInRange(heightFromW, minH)) {
    return { width: widthFromW, height: heightFromW };
  }

  const heightFromH = clamp(desiredH, minH, NODE_RESIZE_MAX_HEIGHT);
  const widthFromH = heightFromH * aspect;
  if (widthInRange(widthFromH)) {
    return { width: widthFromH, height: heightFromH };
  }

  return null;
}

/**
 * Shift: 開始時アスペクト比を維持。辺は対辺固定＋直交軸は N/W 固定。
 * clamp 優先。両軸範囲外でも比維持で clamp 可能なら寄せ、両方不可のときだけ開始維持。
 */
function resizeWithAspect(
  start: ResizeStart,
  handle: ResizeHandle,
  pointer: ResizePointer,
  minH: number,
): NodeRect {
  const aspect = start.width / start.height;
  const startRect: NodeRect = {
    x: start.x,
    y: start.y,
    width: start.width,
    height: start.height,
  };
  const right = start.x + start.width;
  const bottom = start.y + start.height;

  let desiredW: number;
  let desiredH: number;

  if (handle === "e" || handle === "w") {
    desiredW = handle === "e" ? pointer.x - start.x : right - pointer.x;
    desiredH = desiredW / aspect;
  } else if (handle === "n" || handle === "s") {
    desiredH = handle === "s" ? pointer.y - start.y : bottom - pointer.y;
    desiredW = desiredH * aspect;
  } else {
    // 角: ポインタから得た生サイズのうち、対角固定でアスペクト線に載せた候補を選ぶ
    const raw = rawRectFromPointer(start, handle, pointer);
    const rawW = Math.abs(raw.right - raw.left);
    const rawH = Math.abs(raw.bottom - raw.top);
    const fromW = { width: rawW, height: rawW / aspect };
    const fromH = { width: rawH * aspect, height: rawH };
    // ポインタ矩形に収まる方（両方が収まるなら面積が大きい方）
    const fromWFits = fromW.height <= rawH + 1e-9;
    const fromHFits = fromH.width <= rawW + 1e-9;
    if (fromWFits && fromHFits) {
      if (fromW.width * fromW.height >= fromH.width * fromH.height) {
        desiredW = fromW.width;
        desiredH = fromW.height;
      } else {
        desiredW = fromH.width;
        desiredH = fromH.height;
      }
    } else if (fromWFits) {
      desiredW = fromW.width;
      desiredH = fromW.height;
    } else if (fromHFits) {
      desiredW = fromH.width;
      desiredH = fromH.height;
    } else {
      // どちらもポインタ内に収まらない → 大きい方の駆動を採用（後で clamp）
      if (rawW / start.width >= rawH / start.height) {
        desiredW = rawW;
        desiredH = rawW / aspect;
      } else {
        desiredH = rawH;
        desiredW = rawH * aspect;
      }
    }
  }

  const widthOut = !widthInRange(desiredW);
  const heightOut = !heightInRange(desiredH, minH);

  let width = desiredW;
  let height = desiredH;

  if (widthOut && heightOut) {
    const clamped = clampBothAxesPreservingAspect(
      desiredW,
      desiredH,
      aspect,
      minH,
    );
    if (clamped === null) {
      return startRect;
    }
    width = clamped.width;
    height = clamped.height;
  } else if (widthOut) {
    width = clamp(desiredW, RECT_WIDTH, NODE_RESIZE_MAX_WIDTH);
    height = width / aspect;
    height = clamp(height, minH, NODE_RESIZE_MAX_HEIGHT);
    // heightOut と同様: clamp した軸に合わせ、他軸を比どおりに寄せられる範囲まで
    width = height * aspect;
    width = clamp(width, RECT_WIDTH, NODE_RESIZE_MAX_WIDTH);
  } else if (heightOut) {
    height = clamp(desiredH, minH, NODE_RESIZE_MAX_HEIGHT);
    width = height * aspect;
    width = clamp(width, RECT_WIDTH, NODE_RESIZE_MAX_WIDTH);
  }

  // 辺+Shift の直交固定（N/W）と、角の対角固定を反映
  if (handle === "e") {
    return { x: start.x, y: start.y, width, height };
  }
  if (handle === "w") {
    return { x: right - width, y: start.y, width, height };
  }
  if (handle === "s") {
    return { x: start.x, y: start.y, width, height };
  }
  if (handle === "n") {
    return { x: start.x, y: bottom - height, width, height };
  }
  if (handle === "se") {
    return { x: start.x, y: start.y, width, height };
  }
  if (handle === "sw") {
    return { x: right - width, y: start.y, width, height };
  }
  if (handle === "ne") {
    return { x: start.x, y: bottom - height, width, height };
  }
  // nw
  return { x: right - width, y: bottom - height, width, height };
}

/** 開始時ノードとハンドル・ポインタから次の矩形を返す（純関数） */
export function resizeNodeFromHandle(input: {
  start: ResizeStart;
  handle: ResizeHandle;
  pointer: ResizePointer;
  shiftKey: boolean;
}): NodeRect {
  const { start, handle, pointer, shiftKey } = input;
  const minH = minHeightFor(start);

  if (shiftKey) {
    return resizeWithAspect(start, handle, pointer, minH);
  }

  const raw = rawRectFromPointer(start, handle, pointer);
  // 対辺越えで負になっても絶対値化しない。clampAnchoredRect が最小寸法へ寄せ対辺を保つ
  return clampAnchoredRect(
    start,
    handle,
    raw.right - raw.left,
    raw.bottom - raw.top,
    minH,
  );
}

function isFiniteRect(next: Pick<Node, "x" | "y" | "width" | "height">): boolean {
  return (
    Number.isFinite(next.x)
    && Number.isFinite(next.y)
    && Number.isFinite(next.width)
    && Number.isFinite(next.height)
  );
}

function isRectInDomainRange(
  next: Pick<Node, "width" | "height">,
  node: Pick<Node, "illustration">,
): boolean {
  return widthInRange(next.width) && heightInRange(next.height, minHeightFor(node));
}

function rectEquals(
  node: Pick<Node, "x" | "y" | "width" | "height">,
  next: Pick<Node, "x" | "y" | "width" | "height">,
): boolean {
  return (
    node.x === next.x
    && node.y === next.y
    && node.width === next.width
    && node.height === next.height
  );
}

/**
 * 対象ノードの矩形を差し替える。編集不可・対象なし・非有限・範囲外・無変更は null。
 * 副作用なし（プレビュー／確定の共通適用）。寸法範囲は resizeNodeFromHandle と揃える。
 */
export function replaceNodeRect(
  currentNodes: readonly Node[],
  id: number,
  next: Pick<Node, "x" | "y" | "width" | "height">,
): Node[] | null {
  if (!assertNodesEditable([id], currentNodes).ok) return null;
  if (!isFiniteRect(next)) return null;
  const target = currentNodes.find((node) => node.id === id);
  if (!target) return null;
  if (!isRectInDomainRange(next, target)) return null;
  if (rectEquals(target, next)) return null;
  return currentNodes.map((node) => (
    node.id === id
      ? { ...node, x: next.x, y: next.y, width: next.width, height: next.height }
      : node
  ));
}

/**
 * 確定時の最終ノード列（純計算）。auto+geometry 変化なら layout 込み。
 * layout 失敗・不正矩形は null。矩形無変更でも startNodes 相当を返す（lease finish 用）。
 */
export function resolveNodeResizeCommit(input: {
  startNodes: readonly Node[];
  id: number;
  next: Pick<Node, "x" | "y" | "width" | "height">;
  layoutMode: NodeLayoutMode;
  layoutOptions?: LayoutNodeForestOptions;
}): Node[] | null {
  const target = input.startNodes.find((node) => node.id === input.id);
  if (!target) return null;
  if (!assertNodesEditable([input.id], input.startNodes).ok) return null;
  if (!isFiniteRect(input.next) || !isRectInDomainRange(input.next, target)) return null;

  const resized = replaceNodeRect(input.startNodes, input.id, input.next)
    ?? [...input.startNodes];
  return layoutNodesIfGeometryChanged(
    input.startNodes,
    resized,
    input.layoutMode,
    input.layoutOptions,
  );
}
