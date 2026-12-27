import { isExchangeTextTooLong } from "@/domain/exchange/exchangeLimits";
import { formatExchangeDecodeError } from "@/domain/exchange/exchangeMessages";
import type {
  ExchangeFormatEntry,
  ParsedExchange,
  ParseExchangeResult,
} from "@/domain/exchange/parseExchangeContent";
import type { OutlineImportTarget } from "@/domain/nodes/resolveForestImportInsertionTarget";
import { OUTLINE_TOO_LONG_MESSAGE } from "@/domain/outline/outlineMessages";
import { nextDialogError } from "@/hooks/dialogError";

export type ExchangeImportScreen = "closed" | "input" | "preview";
export type ExchangeInputError = { sequence: number; message: string | null };
export type ExchangeDialogNotices = {
  sequence: number;
  status: string | null;
  alert: string | null;
};
export type ExchangeImportFocusRequest = "input" | "preview" | "header";

export type ImportState = {
  screen: ExchangeImportScreen;
  entry: ExchangeFormatEntry | null;
  fileName: string | null;
  fileText: string;
  fileBytes: ArrayBuffer | null;
  delimiter: "," | "\t";
  inputError: ExchangeInputError;
  parsed: ParsedExchange | null;
  parentCandidateId: number | null;
  openedRevision: number;
  target: OutlineImportTarget;
  dialogNotices: ExchangeDialogNotices;
  focusRequest: ExchangeImportFocusRequest | null;
  lastEntry: ExchangeFormatEntry | null;
};

export type ExchangeParseSource = {
  entry: ExchangeFormatEntry;
  fileText: string;
  fileBytes: ArrayBuffer | null;
  delimiter: "," | "\t";
};

export const INITIAL_STATE: ImportState = {
  screen: "closed",
  entry: null,
  fileName: null,
  fileText: "",
  fileBytes: null,
  delimiter: ",",
  inputError: { sequence: 0, message: null },
  parsed: null,
  parentCandidateId: null,
  openedRevision: 0,
  target: "root",
  dialogNotices: { sequence: 0, status: null, alert: null },
  focusRequest: null,
  lastEntry: null,
};

export function changeInputError(state: ImportState, message: string | null): ExchangeInputError {
  return state.inputError.message === message
    ? state.inputError
    : { sequence: state.inputError.sequence + 1, message };
}

function clearDialogNotices(state: ImportState): ExchangeDialogNotices {
  return { sequence: state.dialogNotices.sequence + 1, status: null, alert: null };
}

export function openDialog(
  state: ImportState,
  entry: ExchangeFormatEntry,
  parentCandidateId: number | null,
  openedRevision: number,
): ImportState {
  return {
    ...state,
    screen: "input",
    entry,
    lastEntry: entry,
    parentCandidateId,
    openedRevision,
    target: "root",
    parsed: null,
    fileName: null,
    fileText: "",
    fileBytes: null,
    delimiter: ",",
    dialogNotices: clearDialogNotices(state),
    inputError: changeInputError(state, null),
    focusRequest: "input",
  };
}

export function closeDialog(state: ImportState): ImportState {
  return {
    ...state,
    screen: "closed",
    entry: null,
    parsed: null,
    dialogNotices: clearDialogNotices(state),
    focusRequest: "header",
  };
}

export function closeAfterSuccess(state: ImportState): ImportState {
  return {
    ...closeDialog(state),
    fileName: null,
    fileText: "",
    fileBytes: null,
  };
}

export function showInsertFailure(state: ImportState, message: string): ImportState {
  return {
    ...state,
    dialogNotices: { sequence: state.dialogNotices.sequence + 1, status: null, alert: message },
  };
}

export function backToInput(state: ImportState): ImportState {
  return {
    ...state,
    screen: "input",
    parsed: null,
    dialogNotices: clearDialogNotices(state),
    focusRequest: "input",
  };
}

export function validateExchangeSource(state: ImportState): string | null {
  // XMind は bytes 経路。fileText が空でも bytes があれば empty に倒さない（L-002）
  if (state.entry === "xmind") {
    return state.fileBytes === null ? formatExchangeDecodeError("empty") : null;
  }
  if (state.fileText.trim() === "") return formatExchangeDecodeError("empty");
  return isExchangeTextTooLong(state.fileText) ? OUTLINE_TOO_LONG_MESSAGE : null;
}

export function isSameCapturedSource(left: ExchangeParseSource, right: ExchangeParseSource): boolean {
  return (
    left.entry === right.entry &&
    left.fileText === right.fileText &&
    left.fileBytes === right.fileBytes &&
    left.delimiter === right.delimiter
  );
}

export function isSameExchangeSource(state: ImportState, source: ExchangeParseSource): boolean {
  if (state.entry === null) return false;
  return isSameCapturedSource(
    {
      entry: state.entry,
      fileText: state.fileText,
      fileBytes: state.fileBytes,
      delimiter: state.delimiter,
    },
    source,
  );
}

// プレビュー確定後のファイル読込は、古い木を残さず入力へ戻す。
// 閉じたままは開かない。screen が closed 以外だと、エディタはダイアログ開きとみなす。
export function withLoadedFile(
  prev: ImportState,
  file: {
    fileName: string;
    fileText: string;
    fileBytes: ArrayBuffer | null;
    delimiter: "," | "\t";
    inputError: ExchangeInputError;
  },
): ImportState {
  const returnToInput = prev.screen !== "input" && prev.screen !== "closed";
  return {
    ...prev,
    ...file,
    screen: returnToInput ? "input" : prev.screen,
    parsed: returnToInput ? null : prev.parsed,
  };
}

export function applyExchangeParseResult(state: ImportState, result: ParseExchangeResult): ImportState {
  if (!result.ok) {
    return { ...state, inputError: nextDialogError(state.inputError, formatExchangeDecodeError(result.reason)) };
  }
  return {
    ...state,
    screen: "preview",
    parsed: result.parsed,
    inputError: changeInputError(state, null),
    focusRequest: "preview",
  };
}
