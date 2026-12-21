import { isEditableTarget } from "@/hooks/editableTarget";
import {
  hasSingleCommandModifier,
  isProcessableKeyEvent,
} from "@/hooks/mapHistoryShortcut";

export function isCommandPaletteShortcut(event: KeyboardEvent): boolean {
  if (!isProcessableKeyEvent(event) || !hasSingleCommandModifier(event)) return false;
  if (event.shiftKey) return false;
  if (event.key.toLowerCase() !== "k") return false;
  return !isEditableTarget(event.target);
}
