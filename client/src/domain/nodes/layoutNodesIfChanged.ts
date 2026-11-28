import {
  layoutNodeForest,
  type LayoutNodeForestOptions,
} from "@/domain/nodes/nodeAutoLayout";
import { anyNodeHeightsChanged } from "@/domain/nodes/nodeLabelLayout";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { Node } from "@/types/node";

type GeometryChangePredicate = (
  previous: readonly Node[],
  next: readonly Node[],
) => boolean;

/** width または height が変わっていれば true（layout 判定用。resize モジュールへ依存しない） */
export function anyNodeGeometryChanged(
  before: readonly Node[],
  after: readonly Node[],
): boolean {
  const previousById = new Map(before.map((node) => [node.id, node]));
  return after.some((node) => {
    const prior = previousById.get(node.id);
    return (
      prior !== undefined &&
      (prior.width !== node.width || prior.height !== node.height)
    );
  });
}

/** auto かつ高さ変化があるときだけ layout が必要（編集系の経路切替用） */
export function shouldLayoutAfterHeightFit(
  previous: readonly Node[],
  fitted: readonly Node[],
  layoutMode: NodeLayoutMode,
): boolean {
  return layoutMode === "auto" && anyNodeHeightsChanged(previous, fitted);
}

/** auto かつ幅または高さ変化があるときだけ layout が必要 */
export function shouldLayoutAfterGeometryChange(
  previous: readonly Node[],
  next: readonly Node[],
  layoutMode: NodeLayoutMode,
): boolean {
  return layoutMode === "auto" && anyNodeGeometryChanged(previous, next);
}

function layoutNodesIfChanged(
  previous: readonly Node[],
  next: readonly Node[],
  layoutMode: NodeLayoutMode,
  options: LayoutNodeForestOptions | undefined,
  changed: GeometryChangePredicate,
): Node[] | null {
  if (layoutMode !== "auto" || !changed(previous, next)) {
    return next as Node[];
  }
  return layoutNodeForest(next, options);
}

/**
 * fit 後のノードについて、auto かつ高さ変化があれば layout する。
 * layout 不要なら fitted を返す。layout 失敗時は null
 *（呼び出し側が増高破棄 or placement-failed を決める）。
 */
export function layoutNodesIfHeightsChanged(
  previous: readonly Node[],
  fitted: readonly Node[],
  layoutMode: NodeLayoutMode,
  options?: LayoutNodeForestOptions,
): Node[] | null {
  return layoutNodesIfChanged(
    previous,
    fitted,
    layoutMode,
    options,
    anyNodeHeightsChanged,
  );
}

/**
 * auto かつ geometry（幅または高さ）変化なら layoutNodeForest。
 * 不要時は next を返す。失敗時 null。
 */
export function layoutNodesIfGeometryChanged(
  previous: readonly Node[],
  next: readonly Node[],
  layoutMode: NodeLayoutMode,
  options?: LayoutNodeForestOptions,
): Node[] | null {
  return layoutNodesIfChanged(
    previous,
    next,
    layoutMode,
    options,
    anyNodeGeometryChanged,
  );
}
