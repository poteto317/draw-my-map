export type NodeNoteFocusViewMode = "edit" | "preview";

/** 初回マウント同一値・減少・undefined 化は除き、フォーカス要求を適用する */
export function shouldApplyNoteFocusRequestToken(
  previous: number | undefined,
  token: number | undefined,
): boolean {
  if (token === previous) return false;
  if (token === undefined) return false;
  if (previous !== undefined && token <= previous) return false;
  return true;
}

export function shouldSwitchNodeNoteToEditForFocus(
  hasEditableNote: boolean,
  activeMode: NodeNoteFocusViewMode,
): boolean {
  return hasEditableNote && activeMode !== "edit";
}