import {
  checkedAdd,
  checkedMultiply,
  checkedSubtract,
  hasSufficientGap,
} from "@/domain/nodes/nodeLayoutArithmetic";
import { buildDirectionById } from "@/domain/nodes/nodeBranchLayout";
import type { IndexedNodeForest } from "@/domain/nodes/nodeLayoutForest";
import type { LayoutPoint } from "@/domain/nodes/nodeLayoutPlacement";
import { isLayoutPinned } from "@/domain/nodes/nodeLayoutPlacementShared";
import type { BranchLayout, BranchLayoutDirection } from "@/types/branchLayout";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { Node } from "@/types/node";
import type { TreeDirection } from "@/types/treeDirection";

type AABB = { minX: number; minY: number; maxX: number; maxY: number };
type MirrorAxis = "x" | "y";

const isPinned = isLayoutPinned;

function isHorizontal(direction: BranchLayoutDirection): boolean {
  return direction === "lr" || direction === "rl";
}

function baseDirection(direction: BranchLayoutDirection): "lr" | "tb" {
  return isHorizontal(direction) ? "lr" : "tb";
}

function isReversed(direction: BranchLayoutDirection): boolean {
  return direction === "rl" || direction === "bt";
}

function mirrorAxisOf(direction: BranchLayoutDirection): MirrorAxis {
  return isHorizontal(direction) ? "x" : "y";
}

function nodeAABB(node: Node, point: LayoutPoint): AABB {
  return {
    minX: point.x,
    minY: point.y,
    maxX: point.x + node.width,
    maxY: point.y + node.height,
  };
}

function mergeAABB(a: AABB, b: AABB): AABB {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function crossSize(aabb: AABB, direction: BranchLayoutDirection): number {
  return isHorizontal(direction) ? aabb.maxY - aabb.minY : aabb.maxX - aabb.minX;
}

function crossMin(aabb: AABB, direction: BranchLayoutDirection): number {
  return isHorizontal(direction) ? aabb.minY : aabb.minX;
}

function crossMax(aabb: AABB, direction: BranchLayoutDirection): number {
  return isHorizontal(direction) ? aabb.maxY : aabb.maxX;
}

function centerOf(node: Node, point: LayoutPoint): { x: number; y: number } {
  return { x: point.x + node.width / 2, y: point.y + node.height / 2 };
}

/**
 * ノード単位の方向空間:
 * 祖先が同軸を後で鏡映するなら、実効逆転は XOR（反対方向は局所鏡映で打ち消す）。
 */
function resolveLocalMirror(
  direction: BranchLayoutDirection,
  skipMirrorAxis: MirrorAxis | null,
): { axis: MirrorAxis; willLocalMirror: boolean; childSkipAxis: MirrorAxis | null } {
  const axis = mirrorAxisOf(direction);
  const ancestorMirrorsOurAxis = skipMirrorAxis === axis;
  const willLocalMirror = isReversed(direction) !== ancestorMirrorsOurAxis;
  return {
    axis,
    willLocalMirror,
    childSkipAxis: willLocalMirror ? axis : skipMirrorAxis,
  };
}

function placeChildAlongForward(
  parent: Node,
  parentPos: LayoutPoint,
  child: Node,
  forward: "lr" | "tb",
  crossPos: number,
  childGap: number,
): LayoutPoint | null {
  if (forward === "lr") {
    const x = checkedAdd(parentPos.x + parent.width, childGap);
    if (x === null) return null;
    return { x, y: crossPos };
  }
  const y = checkedAdd(parentPos.y + parent.height, childGap);
  if (y === null) return null;
  return { x: crossPos, y };
}

type CrossSegment =
  | { kind: "pinned"; child: Node; min: number; max: number }
  | { kind: "run"; nodes: Node[] };

// 各軸の端点は「係数 × 根の座標 + 定数」。親に追従する辺は1、
// ピンに揃えた辺は0、後者を親中心で鏡映した辺は2。鏡映で係数は2−係数に変わる。
// ピン自身と配下の辺は祖先の鏡映を受けないので別に保持する。
type Range = { min: number; max: number };
type Bounds = { moving: Map<number, Range>; pinned?: Range };
type Summary = Record<MirrorAxis, Bounds>;
type Cache = Map<number, Map<MirrorAxis | null, Summary>>;

function union(a: Range | undefined, b: Range): Range {
  return a ? { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) } : b;
}

function evaluate(bounds: Bounds, position: number, origin = 0): Range {
  let result = bounds.pinned && {
    min: bounds.pinned.min - origin,
    max: bounds.pinned.max - origin,
  };
  for (const [factor, range] of bounds.moving) {
    const offset = (factor - 1) * position + (position - origin);
    result = union(result, { min: offset + range.min, max: offset + range.max });
  }
  return result!;
}

function box(summary: Summary, node: Node, origin: LayoutPoint): AABB {
  const x = evaluate(summary.x, node.x, origin.x);
  const y = evaluate(summary.y, node.y, origin.y);
  return { minX: x.min, maxX: x.max, minY: y.min, maxY: y.max };
}

function includeChild(
  target: Bounds, source: Bounds, child: Node, axis: MirrorAxis,
  offset: number, fixed: boolean, mirrorSize: number | null,
): void {
  if (isPinned(child)) {
    target.pinned = union(target.pinned, evaluate(source, child[axis]));
    return;
  }
  if (source.pinned) target.pinned = union(target.pinned, source.pinned);
  for (const [factor, range] of source.moving) {
    const shift = factor * offset;
    const slope = fixed ? 0 : factor;
    const key = mirrorSize === null ? slope : 2 - slope;
    const edges = mirrorSize === null
      ? { min: shift + range.min, max: shift + range.max }
      : { min: mirrorSize - (shift + range.max), max: mirrorSize - (shift + range.min) };
    target.moving.set(key, union(target.moving.get(key), edges));
  }
}

// 同じ兄弟配置を、計測時は親原点、本配置時はワールド座標で使う。
function placeChildren(
  children: readonly Node[], parent: Node, parentPos: LayoutPoint,
  forward: "lr" | "tb", spacing: LayoutSpacing, boundsOf: (node: Node) => AABB,
  positions: Map<number, LayoutPoint>,
): boolean {
  const { childGap, siblingGap } = spacing;
  const parentCenter = centerOf(parent, parentPos);
  const segments: CrossSegment[] = [];
  let run: Node[] = [];
  const flushRun = () => {
    if (run.length === 0) return;
    segments.push({ kind: "run", nodes: run });
    run = [];
  };
  for (const child of children) {
    if (isPinned(child)) {
      flushRun();
      const aabb = boundsOf(child);
      segments.push({
        kind: "pinned",
        child,
        min: crossMin(aabb, forward),
        max: crossMax(aabb, forward),
      });
    } else {
      run.push(child);
    }
  }
  flushRun();

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]!;
    if (segment.kind === "pinned") continue;

    const runSpans: { child: Node; span: number; relativeMin: number }[] = [];
    let runCross = 0;
    for (const [runIndex, child] of segment.nodes.entries()) {
      const measured = boundsOf(child);
      const span = crossSize(measured, forward);
      runSpans.push({ child, span, relativeMin: crossMin(measured, forward) });
      const next = checkedAdd(runCross, span);
      if (next === null) return false;
      runCross = next;
      if (runIndex + 1 < segment.nodes.length) {
        const withGap = checkedAdd(runCross, siblingGap);
        if (withGap === null) return false;
        runCross = withGap;
      }
    }

    const prev = index > 0 ? segments[index - 1] : null;
    const next = index + 1 < segments.length ? segments[index + 1] : null;

    let cursor: number;
    if (prev?.kind === "pinned" && next?.kind === "pinned") {
      const afterPrev = checkedAdd(prev.max, siblingGap);
      if (afterPrev === null) return false;
      const beforeNext = checkedSubtract(next.min, siblingGap);
      if (beforeNext === null) return false;
      const available = checkedSubtract(beforeNext, afterPrev);
      if (available === null || available < runCross) return false;
      cursor = afterPrev;
    } else if (prev?.kind === "pinned") {
      const afterPrev = checkedAdd(prev.max, siblingGap);
      if (afterPrev === null) return false;
      cursor = afterPrev;
    } else if (next?.kind === "pinned") {
      const beforeNext = checkedSubtract(next.min, siblingGap);
      if (beforeNext === null) return false;
      const aligned = checkedSubtract(beforeNext, runCross);
      if (aligned === null) return false;
      cursor = aligned;
    } else {
      const half = checkedMultiply(runCross, 0.5);
      if (half === null) return false;
      const start = checkedSubtract(
        isHorizontal(forward) ? parentCenter.y : parentCenter.x,
        half,
      );
      if (start === null) return false;
      cursor = start;
    }

    for (const [runIndex, entry] of runSpans.entries()) {
      const crossPos = checkedSubtract(cursor, entry.relativeMin);
      if (crossPos === null) return false;
      const point = placeChildAlongForward(
        parent,
        parentPos,
        entry.child,
        forward,
        crossPos,
        childGap,
      );
      if (point === null) return false;
      positions.set(entry.child.id, point);
      if (runIndex + 1 < runSpans.length) {
        const after = checkedAdd(cursor, entry.span);
        if (after === null) return false;
        const nextCursor = checkedAdd(after, siblingGap);
        if (nextCursor === null) return false;
        cursor = nextCursor;
      }
    }
  }

  return true;
}

const zero = { x: 0, y: 0 };

function boundsAt(cache: Cache, origin: LayoutPoint) {
  return (child: Node) => box(cache.get(child.id)!.get(null)!, child, isPinned(child) ? origin : child);
}

function measure(
  forest: IndexedNodeForest, directions: ReadonlyMap<number, BranchLayoutDirection>,
  spacing: LayoutSpacing,
): Cache | null {
  const cache: Cache = new Map();
  for (const parent of forest.postOrder) {
    // 先頭根と固定根には外接矩形を参照する親がいない。
    if (parent.parentId === null && (parent === forest.roots[0] || isPinned(parent))) continue;
    const children = forest.childrenByParent.get(parent.id) ?? [];
    const direction = directions.get(parent.id)!;
    const forward = baseDirection(direction);
    const mixed = children.some(isPinned);
    const points = new Map<number, LayoutPoint>();
    // ピン配下は本配置と同じ絶対座標で計算し、不要な原点移動による桁落ちを避ける。
    const base = isPinned(parent) ? parent : zero;
    const origin = isPinned(parent) ? zero : parent;
    if (!placeChildren(children, parent, base, forward, spacing, boundsAt(cache, origin), points)) return null;
    const variants = new Map<MirrorAxis | null, Summary>();
    cache.set(parent.id, variants);
    for (const skip of [null, "x", "y"] as const) {
      const { axis, willLocalMirror, childSkipAxis } = resolveLocalMirror(direction, skip);
      const summary: Summary = {
        x: { moving: new Map([[1, { min: 0, max: parent.width }]]) },
        y: { moving: new Map([[1, { min: 0, max: parent.height }]]) },
      };
      for (const child of children) {
        const source = cache.get(child.id)!.get(isPinned(child) ? null : childSkipAxis)!;
        for (const key of ["x", "y"] as const) {
          const fixed = mixed && key !== axis;
          const offset = (points.get(child.id)?.[key] ?? 0) + (fixed ? origin[key] : -base[key]);
          const size = key === "x" ? parent.width : parent.height;
          includeChild(summary[key], source[key], child, key, offset, fixed,
            willLocalMirror && axis === key ? size : null);
        }
      }
      variants.set(skip, summary);
    }
  }
  return cache;
}

type Transform = { sign: number; offset: number };
const identity = { sign: 1, offset: 0 };

function reflect(transform: Transform, center: number): Transform {
  return { sign: -transform.sign, offset: transform.offset + transform.sign * 2 * center };
}

function apply(transform: Transform, point: number, size: number): number {
  return transform.sign === 1 ? transform.offset + point : transform.offset - (point + size / 2) - size / 2;
}

function placeTree(
  root: Node, forest: IndexedNodeForest, directions: ReadonlyMap<number, BranchLayoutDirection>,
  spacing: LayoutSpacing, cache: Cache, positions: Map<number, LayoutPoint>,
): AABB | null {
  let bounds = nodeAABB(root, positions.get(root.id)!);
  const stack: { node: Node; skip: MirrorAxis | null; x: Transform; y: Transform }[] =
    [{ node: root, skip: null, x: identity, y: identity }];
  while (stack.length) {
    const { node, skip, x, y } = stack.pop()!;
    const children = forest.childrenByParent.get(node.id) ?? [];
    const direction = directions.get(node.id)!;
    const point = positions.get(node.id)!;
    if (!placeChildren(children, node, point, baseDirection(direction), spacing, boundsAt(cache, zero), positions)) return null;
    const center = centerOf(node, point);
    const { axis, willLocalMirror, childSkipAxis } = resolveLocalMirror(direction, skip);
    const childX = willLocalMirror && axis === "x" ? reflect(x, center.x) : x;
    const childY = willLocalMirror && axis === "y" ? reflect(y, center.y) : y;
    for (const child of children) {
      if (isPinned(child)) {
        positions.set(child.id, { x: child.x, y: child.y });
        stack.push({ node: child, skip: null, x: identity, y: identity });
      } else {
        stack.push({ node: child, skip: childSkipAxis, x: childX, y: childY });
      }
    }
    const final = { x: apply(x, point.x, node.width), y: apply(y, point.y, node.height) };
    positions.set(node.id, final);
    bounds = mergeAABB(bounds, nodeAABB(node, final));
  }
  return bounds;
}

// 桁落ちで checkedAdd 等の成否まで変わり得る入力では、平行移動や
// 鏡映を合成せず、計測原点ごとに元の順序で演算する。
function precisionMode(forest: IndexedNodeForest, spacing: LayoutSpacing) {
  // 小数部16ビットと、中心計算・鏡映・累積のための上位ビットを確保する。
  const safe = (value: number) => Number.isSafeInteger(value * 2 ** 16)
    && Math.abs(value) < 2 ** 32 / forest.nodes.length;
  if (!safe(spacing.childGap) || !safe(spacing.siblingGap)) return "measure";
  const containsPin = new Set<number>();
  let orderedFinal = false;
  for (const node of forest.postOrder) {
    if (!safe(node.width) || !safe(node.height)) return "measure";
    const fixed = isPinned(node) || containsPin.has(node.id);
    if (fixed && node.parentId !== null) containsPin.add(node.parentId);
    // ピンのない部分木は計測原点に元の座標を使わない。
    if (!safe(node.x) || !safe(node.y)) {
      if (fixed && node !== forest.roots[0]) return "measure";
      if (node.parentId === null) orderedFinal = true;
    }
  }
  return orderedFinal ? "final" : "fast";
}

function orderedPlacement(
  forest: IndexedNodeForest, directions: ReadonlyMap<number, BranchLayoutDirection>,
  spacing: LayoutSpacing, cached?: (node: Node) => AABB,
) {
  const measured = new Map<number, AABB>();
  const boundsOf = cached ?? ((node: Node) => measured.get(node.id)!);
  function place(root: Node, origin: LayoutPoint, points: Map<number, LayoutPoint>): AABB | null {
    const pinned = new Map<number, AABB>();
    const childBounds = (node: Node) => isPinned(node) ? pinned.get(node.id)! : boundsOf(node);
    function visit(node: Node, skip: MirrorAxis | null, movable: Node[]): boolean {
      const children = forest.childrenByParent.get(node.id) ?? [];
      for (const child of children) {
        if (!isPinned(child)) continue;
        points.set(child.id, { x: child.x - origin.x, y: child.y - origin.y });
        const bounds = place(child, origin, points);
        if (!bounds) return false;
        pinned.set(child.id, bounds);
      }
      const point = points.get(node.id)!;
      const direction = directions.get(node.id)!;
      if (!placeChildren(children, node, point, baseDirection(direction), spacing, childBounds, points)) return false;
      const { axis, willLocalMirror, childSkipAxis } = resolveLocalMirror(direction, skip);
      const start = movable.length;
      for (const child of children) {
        if (isPinned(child)) continue;
        movable.push(child);
        if (!visit(child, childSkipAxis, movable)) return false;
      }
      if (willLocalMirror) {
        const center = centerOf(node, point)[axis];
        for (let i = start; i < movable.length; i++) {
          const child = movable[i]!;
          const pos = points.get(child.id)!;
          const half = (axis === "x" ? child.width : child.height) / 2;
          points.set(child.id, { ...pos, [axis]: 2 * center - (pos[axis] + half) - half });
        }
      }
      return true;
    }
    const movable: Node[] = [];
    if (!visit(root, null, movable)) return null;
    let bounds = nodeAABB(root, points.get(root.id)!);
    for (const child of movable) bounds = mergeAABB(bounds, nodeAABB(child, points.get(child.id)!));
    for (const fixed of pinned.values()) bounds = mergeAABB(bounds, fixed);
    return bounds;
  }
  if (cached) return { boundsOf, place };
  for (const node of forest.postOrder) {
    if (isPinned(node) || node === forest.roots[0]) continue;
    const bounds = place(node, node, new Map([[node.id, zero]]));
    if (!bounds) return null;
    measured.set(node.id, bounds);
  }
  return { boundsOf, place };
}

function preparePlacement(
  forest: IndexedNodeForest, directions: ReadonlyMap<number, BranchLayoutDirection>,
  spacing: LayoutSpacing,
) {
  const mode = precisionMode(forest, spacing);
  if (mode === "measure") return orderedPlacement(forest, directions, spacing);
  const cache = measure(forest, directions, spacing);
  if (!cache) return null;
  const boundsOf = boundsAt(cache, zero);
  if (mode === "final") return orderedPlacement(forest, directions, spacing, boundsOf);
  return {
    boundsOf,
    place: (root: Node, _origin: LayoutPoint, points: Map<number, LayoutPoint>) =>
      placeTree(root, forest, directions, spacing, cache, points),
  };
}

function stackRoots(
  roots: readonly Node[],
  forest: IndexedNodeForest,
  dirById: ReadonlyMap<number, BranchLayoutDirection>,
  documentDirection: TreeDirection,
  spacing: LayoutSpacing,
  positions: Map<number, LayoutPoint>,
): boolean {
  const placement = preparePlacement(forest, dirById, spacing);
  if (!placement) return false;
  const treeGap = spacing.siblingGap * 2;
  const stackHorizontal = documentDirection === "tb";

  let nextTop: number | null = null;

  for (const [rootIndex, root] of roots.entries()) {
    if (isPinned(root)) {
      positions.set(root.id, { x: root.x, y: root.y });
    } else if (rootIndex === 0) {
      positions.set(root.id, { x: root.x, y: root.y });
    } else {
      const measured = placement.boundsOf(root);
      if (nextTop === null) return false;
      if (stackHorizontal) {
        positions.set(root.id, {
          x: nextTop - measured.minX,
          y: root.y,
        });
      } else {
        positions.set(root.id, {
          x: root.x,
          y: nextTop - measured.minY,
        });
      }
    }

    const aabb = placement.place(root, zero, positions);
    if (!aabb) return false;
    if (rootIndex + 1 < roots.length) {
      const edge = stackHorizontal ? aabb.maxX : aabb.maxY;
      const next = checkedAdd(edge, treeGap);
      if (next === null) return false;
      nextTop = next;
    }
  }
  return true;
}

/**
 * 親の成長軸に直交する辺で兄弟間隔を検証する。
 * 比較ペアの少なくとも一方が layoutPinned ならスキップ（設計 §5）。
 */
function hasValidBranchSiblingSpacing(
  forest: IndexedNodeForest,
  dirById: ReadonlyMap<number, BranchLayoutDirection>,
  positions: ReadonlyMap<number, LayoutPoint>,
  siblingGap: number,
): boolean {
  for (const parent of forest.nodes) {
    const children = forest.childrenByParent.get(parent.id) ?? [];
    if (children.length < 2) continue;
    const forward = baseDirection(dirById.get(parent.id)!);
    const ordered = [...children].sort((a, b) => {
      const aPos = positions.get(a.id)!;
      const bPos = positions.get(b.id)!;
      const aCross = isHorizontal(forward) ? aPos.y : aPos.x;
      const bCross = isHorizontal(forward) ? bPos.y : bPos.x;
      return aCross - bCross;
    });
    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1]!;
      const current = ordered[index]!;
      if (isPinned(previous) || isPinned(current)) continue;
      const prevPos = positions.get(previous.id)!;
      const currPos = positions.get(current.id)!;
      if (isHorizontal(forward)) {
        const previousBottom = checkedAdd(prevPos.y, previous.height);
        if (previousBottom === null) return false;
        if (!hasSufficientGap(previousBottom, currPos.y, siblingGap)) return false;
      } else {
        const previousRight = checkedAdd(prevPos.x, previous.width);
        if (previousRight === null) return false;
        if (!hasSufficientGap(previousRight, currPos.x, siblingGap)) return false;
      }
    }
  }
  return true;
}

/** orthogonal + branchLayouts 用。radial からは呼ばない。 */
export function layoutForestWithBranchLayouts(
  forest: IndexedNodeForest,
  spacing: LayoutSpacing,
  documentDirection: TreeDirection,
  branchLayouts: readonly BranchLayout[],
): ReadonlyMap<number, LayoutPoint> | null {
  const dirById = buildDirectionById(forest.nodes, branchLayouts, documentDirection);
  const positions = new Map<number, LayoutPoint>();
  if (!stackRoots(
    forest.roots,
    forest,
    dirById,
    documentDirection,
    spacing,
    positions,
  )) return null;

  for (const node of forest.nodes) {
    if (!positions.has(node.id)) return null;
  }

  if (!hasValidBranchSiblingSpacing(
    forest,
    dirById,
    positions,
    spacing.siblingGap,
  )) return null;

  return positions;
}
