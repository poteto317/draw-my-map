import { INITIAL_DIALOG_ERROR, nextDialogError, type DialogError } from "@/hooks/dialogError";
import type { Node } from "@/types/node";

export type BranchExtractFocusRequest = "dialog" | "header" | null;

export type BranchExtractDialogState = {
  screen: "closed" | "open";
  sourceId: number | null;
  openedRevision: number;
  focusRequest: BranchExtractFocusRequest;
  error: DialogError;
};

const STALE_MESSAGE = "マップが更新されました。閉じてから切り出す枝を選び直してください。";

export function createBranchExtractDialogState(): BranchExtractDialogState {
  return {
    screen: "closed",
    sourceId: null,
    openedRevision: 0,
    focusRequest: null,
    error: INITIAL_DIALOG_ERROR,
  };
}

export function openBranchExtractDialog(
  state: BranchExtractDialogState,
  opened: { sourceId: number; revision: number },
): BranchExtractDialogState {
  return {
    ...state,
    screen: "open",
    sourceId: opened.sourceId,
    openedRevision: opened.revision,
    focusRequest: "dialog",
    error: nextDialogError(state.error, null),
  };
}

export function closeBranchExtractDialog(state: BranchExtractDialogState): BranchExtractDialogState {
  return { ...state, screen: "closed", focusRequest: "header" };
}

export function failBranchExtractDialog(state: BranchExtractDialogState, message: string): BranchExtractDialogState {
  return { ...state, error: nextDialogError(state.error, message) };
}

export function consumeBranchExtractFocusRequest(state: BranchExtractDialogState): BranchExtractDialogState {
  return state.focusRequest === null ? state : { ...state, focusRequest: null };
}

export function canSubmitBranchExtract(input: {
  state: BranchExtractDialogState;
  source: Node | undefined;
  stale: boolean;
}): boolean {
  return input.state.screen === "open"
    && input.state.sourceId !== null
    && input.source !== undefined
    && !input.stale;
}

export function staleBranchExtractError(error: DialogError): DialogError {
  return nextDialogError(error, STALE_MESSAGE);
}
