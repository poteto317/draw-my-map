import type { EditorViewMode } from "@/domain/view/editorViewMode";

export type TouchFloatingToolbarVisibilityInput = {
  viewMode: EditorViewMode;
  selectedNodeId: number | null;
  selectedNodeIdsLength: number;
  canvasSelectionIsNodes: boolean;
  pointerCoarse: boolean;
  editorModalsBlockEditing: boolean;
  learningActive: boolean;
  playingPresentation: boolean;
  storageBlocked: boolean;
  contextMenuOpen: boolean;
};

export function shouldShowTouchFloatingToolbar(
  input: TouchFloatingToolbarVisibilityInput,
): boolean {
  if (input.viewMode !== "map") return false;
  if (input.selectedNodeIdsLength !== 1 || input.selectedNodeId === null) return false;
  if (!input.canvasSelectionIsNodes) return false;
  if (!input.pointerCoarse) return false;
  if (input.editorModalsBlockEditing) return false;
  if (input.learningActive) return false;
  if (input.playingPresentation) return false;
  if (input.storageBlocked) return false;
  if (input.contextMenuOpen) return false;
  return true;
}