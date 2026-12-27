export type DialogError = { sequence: number; message: string | null };

export const INITIAL_DIALOG_ERROR: DialogError = { sequence: 0, message: null };

// 同じ文言でも sequence を進め、読み上げ直させる（L-166）
export function nextDialogError(previous: DialogError, message: string | null): DialogError {
  return { sequence: previous.sequence + 1, message };
}
