import {
  LAYOUT_SPACING_MAX,
  LAYOUT_SPACING_MIN,
} from "@/domain/persistence/mapDocumentLayoutSpacing";

export function clampLayoutSpacingValue(value: number): number {
  const rounded = Math.round(value);
  return Math.min(LAYOUT_SPACING_MAX, Math.max(LAYOUT_SPACING_MIN, rounded));
}