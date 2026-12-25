import { isRecord } from "@/domain/shared/unknownRecord";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import { isValidViewport, type Viewport } from "@/types/viewport";

function isViewport(value: unknown): value is Viewport {
  if (!isRecord(value)) return false;
  const { offsetX, offsetY, scale } = value;
  return typeof offsetX === "number" && typeof offsetY === "number" && typeof scale === "number"
    && isValidViewport({ offsetX, offsetY, scale });
}

function isNodeIdOrNull(value: unknown): boolean {
  return value === null || Number.isSafeInteger(value);
}

// 配列の空き（穴）も拒否するため、空きを飛ばす every ではなく for...of で調べる
function isNodeIdList(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  for (const id of value) {
    if (!Number.isSafeInteger(id)) return false;
  }
  return true;
}

function isResolutionLevel(value: unknown): boolean {
  return value === "high" || value === "medium" || value === "all";
}

// 保存した値（ブックマーク・ツアー）が表示の状態の形をしているか。余分な項目は問わない（取り除くのは呼び出し側）
export function isMapViewSnapshot(value: unknown): value is MapViewSnapshot {
  return isRecord(value) && isViewport(value.viewport) && isNodeIdOrNull(value.selectedNodeId)
    && isNodeIdOrNull(value.focusRootId) && isNodeIdList(value.selectedNodeIds)
    && isNodeIdList(value.collapsedNodeIds) && isResolutionLevel(value.autoResolutionLevel)
    && (value.resolutionMode === "auto" || isResolutionLevel(value.resolutionMode));
}
