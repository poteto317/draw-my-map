import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";

export function resolveHighlightAlpha(
  firstId: number,
  secondId: number,
  highlightNodeIds: ReadonlySet<number>,
): number {
  if (highlightNodeIds.size === 0) return 1;
  const bothHighlighted = highlightNodeIds.has(firstId) && highlightNodeIds.has(secondId);
  return bothHighlighted ? 1 : HIGHLIGHT_DIM_ALPHA;
}
