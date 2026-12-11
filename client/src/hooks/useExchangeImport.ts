"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  ForestInsertionTarget,
  ForestItem,
} from "@/domain/nodes/nodeForestInsertion";
import {
  formatExchangeDecodeError,
  formatExchangeImportSuccess,
  formatExchangeInsertFailure,
} from "@/domain/exchange/exchangeMessages";
import { isExchangeTextTooLong } from "@/domain/exchange/exchangeLimits";
import { buildExchangePreview } from "@/domain/exchange/exchangePreview";
import { defaultDelimiterFromFileName } from "@/domain/exchange/csvTsvCodec";
import type {
  ExchangeFormatEntry,
  ParsedExchange,
  ParseExchangeResult,
} from "@/domain/exchange/parseExchangeContent";
import { OUTLINE_TOO_LONG_MESSAGE } from "@/domain/outline/outlineMessages";
import { resolveForestImportInsertionTarget } from "@/domain/nodes/resolveForestImportInsertionTarget";
import type { InsertForestResult } from "@/hooks/useNodes";
import { useRevisionScopedNotice } from "@/hooks/useRevisionScopedNotice";
import type { OperationNotice } from "@/types/operationNotice";
import type { OutlineImportTarget } from "@/domain/nodes/resolveForestImportInsertionTarget";
import type { OutlinePreview } from "@/domain/outline/outlinePreview";

export type ExchangeImportScreen = "closed" | "input" | "preview";
export type ExchangeInputError = { sequence: number; message: string | null };
export type ExchangeDialogNotices = {
  sequence: number;
  status: string | null;
  alert: string | null;
};
export type ExchangeImportFocusRequest = "input" | "preview" | "header";

export type UseExchangeImportOptions = {
  selectedNodeId: number | null;
  documentRevision: number;
  insertForest: (
    items: readonly ForestItem[],
    target: ForestInsertionTarget,
  ) => InsertForestResult;
  expandNodes: (nodeIds: readonly number[]) => void;
};

export type UseExchangeImportReturn = {
  screen: ExchangeImportScreen;
  entry: ExchangeFormatEntry | null;
  fileName: string | null;
  fileText: string;
  delimiter: "," | "\t";
  inputError: ExchangeInputError;
  parsed: ParsedExchange | null;
  preview: OutlinePreview | null;
  parentCandidateId: number | null;
  parentCandidateStale: boolean;
  target: OutlineImportTarget;
  dialogNotices: ExchangeDialogNotices;
  focusRequest: ExchangeImportFocusRequest | null;
  lastEntry: ExchangeFormatEntry | null;
  notice: OperationNotice | null;
  open: (entry: ExchangeFormatEntry) => void;
  close: () => void;
  setFile: (fileName: string, text: string) => void;
  setFileBytes: (fileName: string, bytes: ArrayBuffer) => void;
  setDelimiter: (delimiter: "," | "\t") => void;
  requestPreview: () => Promise<void>;
  back: () => void;
  setTarget: (target: OutlineImportTarget) => void;
  submit: () => void;
  consumeFocusRequest: () => void;
  reportInputError: (message: string) => void;
};

type ImportState = {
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

/**
 * 交換取り込みのパーサだけを遅延読み込みする。
 * モジュール自体は静的のまま。呼び出しはプロパティ経由（import の失敗をテストが再現できる）。
 */
export const parseExchangeContentImporter = {
  load: () => import("@/domain/exchange/parseExchangeContent"),
};

type ExchangeParsers = Awaited<ReturnType<typeof parseExchangeContentImporter.load>>;

const EXCHANGE_PARSER_LOAD_FAILED_MESSAGE =
  "取り込みの準備に失敗しました。もう一度お試しください。";

type ExchangeParseSource = {
  entry: ExchangeFormatEntry;
  fileText: string;
  fileBytes: ArrayBuffer | null;
  delimiter: "," | "\t";
};

const INITIAL_STATE: ImportState = {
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

function changeInputError(state: ImportState, message: string | null): ExchangeInputError {
  return state.inputError.message === message
    ? state.inputError
    : { sequence: state.inputError.sequence + 1, message };
}

function showInputError(state: ImportState, message: string): ExchangeInputError {
  return { sequence: state.inputError.sequence + 1, message };
}

function clearDialogNotices(state: ImportState): ExchangeDialogNotices {
  return { sequence: state.dialogNotices.sequence + 1, status: null, alert: null };
}

function openDialog(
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

function closeDialog(state: ImportState): ImportState {
  return {
    ...state,
    screen: "closed",
    entry: null,
    parsed: null,
    dialogNotices: clearDialogNotices(state),
    focusRequest: "header",
  };
}

function closeAfterSuccess(state: ImportState): ImportState {
  return {
    ...closeDialog(state),
    fileName: null,
    fileText: "",
    fileBytes: null,
  };
}

function showInsertFailure(state: ImportState, message: string): ImportState {
  return {
    ...state,
    dialogNotices: { sequence: state.dialogNotices.sequence + 1, status: null, alert: message },
  };
}

function backToInput(state: ImportState): ImportState {
  return {
    ...state,
    screen: "input",
    parsed: null,
    dialogNotices: clearDialogNotices(state),
    focusRequest: "input",
  };
}

function isSameCapturedSource(left: ExchangeParseSource, right: ExchangeParseSource): boolean {
  return (
    left.entry === right.entry &&
    left.fileText === right.fileText &&
    left.fileBytes === right.fileBytes &&
    left.delimiter === right.delimiter
  );
}

function isSameExchangeSource(state: ImportState, source: ExchangeParseSource): boolean {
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
function withLoadedFile(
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

function applyExchangeParseResult(state: ImportState, result: ParseExchangeResult): ImportState {
  if (!result.ok) {
    return { ...state, inputError: showInputError(state, formatExchangeDecodeError(result.reason)) };
  }
  return {
    ...state,
    screen: "preview",
    parsed: result.parsed,
    inputError: changeInputError(state, null),
    focusRequest: "preview",
  };
}

export function useExchangeImport(options: UseExchangeImportOptions): UseExchangeImportReturn {
  const { selectedNodeId, documentRevision, insertForest, expandNodes } = options;
  const [state, setState] = useState<ImportState>(INITIAL_STATE);
  const { notice, publishNotice } = useRevisionScopedNotice(documentRevision);

  const stateRef = useRef(state);
  const selectedNodeIdRef = useRef(selectedNodeId);
  const documentRevisionRef = useRef(documentRevision);
  const insertForestRef = useRef(insertForest);
  const expandNodesRef = useRef(expandNodes);
  const publishNoticeRef = useRef(publishNotice);
  const mountedRef = useRef(false);
  // 解析ロック。同じ世代・同じソースの再入だけ捨て、ソースが変わった再入は新しいチケットで解析する。
  // finally は自分のチケットのときだけ下ろす。古い解析が、差し替え後の解析のロックを消さない。
  const nextPreviewTicketRef = useRef(0);
  const inflightPreviewRef = useRef<{
    ticket: number;
    generation: number;
    source: ExchangeParseSource;
  } | null>(null);
  // open / close ごとに進める。await 後の screen だけでは、閉じたあとに開いた別セッションを見分けられない。
  const dialogGenerationRef = useRef(0);

  // 同じターンの setFile / open を、await 前に読む requestPreview が見えるようにする。
  // レンダー後の layout effect だけだと、飛行中の解析元と直後の再プレビューが古い state を掴む。
  const replaceState = useCallback((recipe: (prev: ImportState) => ImportState) => {
    const next = recipe(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  useLayoutEffect(() => {
    stateRef.current = state;
    selectedNodeIdRef.current = selectedNodeId;
    documentRevisionRef.current = documentRevision;
    insertForestRef.current = insertForest;
    expandNodesRef.current = expandNodes;
    publishNoticeRef.current = publishNotice;
  }, [state, selectedNodeId, documentRevision, insertForest, expandNodes, publishNotice]);

  // StrictMode の二重実行でも、再セットアップで true に戻す
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const open = useCallback((entry: ExchangeFormatEntry) => {
    dialogGenerationRef.current += 1;
    const parentCandidateId = selectedNodeIdRef.current;
    const openedRevision = documentRevisionRef.current;
    replaceState((prev) => openDialog(prev, entry, parentCandidateId, openedRevision));
  }, [replaceState]);

  const close = useCallback(() => {
    dialogGenerationRef.current += 1;
    replaceState(closeDialog);
  }, [replaceState]);

  const setFile = useCallback((fileName: string, text: string) => {
    replaceState((prev) => {
      const delimiter = prev.entry === "csv-tsv"
        ? defaultDelimiterFromFileName(fileName)
        : prev.delimiter;
      const message = isExchangeTextTooLong(text) ? OUTLINE_TOO_LONG_MESSAGE : null;
      return withLoadedFile(prev, {
        fileName,
        fileText: text,
        fileBytes: null,
        delimiter,
        inputError: changeInputError(prev, message),
      });
    });
  }, [replaceState]);

  const setFileBytes = useCallback((fileName: string, bytes: ArrayBuffer) => {
    replaceState((prev) =>
      withLoadedFile(prev, {
        fileName,
        fileText: "",
        fileBytes: bytes,
        delimiter: prev.delimiter,
        inputError: changeInputError(prev, null),
      }),
    );
  }, [replaceState]);

  const setDelimiter = useCallback((delimiter: "," | "\t") => {
    replaceState((prev) => (prev.delimiter === delimiter ? prev : { ...prev, delimiter }));
  }, [replaceState]);

  const requestPreview = useCallback(async () => {
    // 同じ世代かつ同じソースの再入だけ捨てる。
    // ファイル・区切り・バイト列が変わった再入と、close → open の別世代は、飛行中でも解析する。
    const generation = dialogGenerationRef.current;
    const current = stateRef.current;
    if (current.screen !== "input" || current.entry === null) return;

    // XMind は bytes 経路。fileText が空でも bytes があれば empty に倒さない（L-002）
    if (current.entry === "xmind") {
      if (current.fileBytes === null) {
        const message = formatExchangeDecodeError("empty");
        replaceState((prev) => ({ ...prev, inputError: showInputError(prev, message) }));
        return;
      }
    } else if (current.fileText.trim() === "") {
      const message = formatExchangeDecodeError("empty");
      replaceState((prev) => ({ ...prev, inputError: showInputError(prev, message) }));
      return;
    } else if (isExchangeTextTooLong(current.fileText)) {
      replaceState((prev) => ({ ...prev, inputError: showInputError(prev, OUTLINE_TOO_LONG_MESSAGE) }));
      return;
    }

    // パーサ（fflate）は解析のときだけ読む。解析元は await の前に固定する。
    // 適用時に entry / fileText / fileBytes / delimiter が違えば捨てる。
    // finally は自分のチケットのときだけ下ろす。import() の reject はここで握り、Promise は resolve する。
    const source: ExchangeParseSource = {
      entry: current.entry,
      fileText: current.fileText,
      fileBytes: current.fileBytes,
      delimiter: current.delimiter,
    };
    const inflight = inflightPreviewRef.current;
    if (
      inflight !== null &&
      inflight.generation === generation &&
      isSameCapturedSource(inflight.source, source)
    ) {
      return;
    }

    const ticket = ++nextPreviewTicketRef.current;
    inflightPreviewRef.current = { ticket, generation, source };
    const stillOwnsPreview = () => inflightPreviewRef.current?.ticket === ticket;
    try {
      let parsers: ExchangeParsers;
      try {
        parsers = await parseExchangeContentImporter.load();
      } catch {
        if (!mountedRef.current || dialogGenerationRef.current !== generation || !stillOwnsPreview()) {
          return;
        }
        replaceState((prev) =>
          dialogGenerationRef.current !== generation ||
          prev.screen !== "input" ||
          !stillOwnsPreview()
            ? prev
            : { ...prev, inputError: showInputError(prev, EXCHANGE_PARSER_LOAD_FAILED_MESSAGE) },
        );
        return;
      }
      if (!mountedRef.current || dialogGenerationRef.current !== generation || !stillOwnsPreview()) {
        return;
      }

      const latest = stateRef.current;
      if (latest.screen !== "input" || !isSameExchangeSource(latest, source)) return;

      const { parseExchangeContent, parseExchangeXmind } = parsers;
      let result: ParseExchangeResult;
      if (source.entry === "xmind") {
        if (source.fileBytes === null) return;
        result = parseExchangeXmind(source.fileBytes);
      } else {
        result = parseExchangeContent(source.fileText, source.entry, source.delimiter);
      }

      if (!mountedRef.current || dialogGenerationRef.current !== generation || !stillOwnsPreview()) {
        return;
      }
      replaceState((prev) =>
        dialogGenerationRef.current !== generation ||
        prev.screen !== "input" ||
        !isSameExchangeSource(prev, source) ||
        !stillOwnsPreview()
          ? prev
          : applyExchangeParseResult(prev, result),
      );
    } finally {
      if (stillOwnsPreview()) {
        inflightPreviewRef.current = null;
      }
    }
  }, [replaceState]);

  const back = useCallback(() => {
    replaceState(backToInput);
  }, [replaceState]);

  const setTarget = useCallback((target: OutlineImportTarget) => {
    replaceState((prev) => (prev.target === target ? prev : { ...prev, target }));
  }, [replaceState]);

  const submit = useCallback(() => {
    const current = stateRef.current;
    if (current.screen !== "preview" || current.parsed === null) return;

    const resolved = resolveForestImportInsertionTarget({
      placement: current.target,
      parentCandidateId: current.parentCandidateId,
      parentCandidateStale: documentRevisionRef.current !== current.openedRevision,
    });
    if (!resolved.ok) {
      const message = formatExchangeInsertFailure(resolved.reason);
      replaceState((prev) => showInsertFailure(prev, message));
      return;
    }

    const result = insertForestRef.current(current.parsed.items, resolved.target);
    switch (result.ok) {
      case true:
        if (resolved.target.kind === "child") expandNodesRef.current([resolved.target.parentId]);
        publishNoticeRef.current({
          kind: "status",
          message: formatExchangeImportSuccess(result.count),
        });
        replaceState(closeAfterSuccess);
        return;
      case false: {
        const message = formatExchangeInsertFailure(result.reason);
        replaceState((prev) => showInsertFailure(prev, message));
        return;
      }
      default: {
        const unreachable: never = result;
        throw new Error(`Unknown insert forest result: ${JSON.stringify(unreachable)}`);
      }
    }
  }, [replaceState]);

  const preview = useMemo(
    () => (state.parsed === null ? null : buildExchangePreview(state.parsed.items)),
    [state.parsed],
  );

  const consumeFocusRequest = useCallback(() => {
    replaceState((prev) => (prev.focusRequest === null ? prev : { ...prev, focusRequest: null }));
  }, [replaceState]);

  const reportInputError = useCallback((message: string) => {
    replaceState((prev) => ({
      ...prev,
      fileName: null,
      fileText: "",
      fileBytes: null,
      inputError: showInputError(prev, message),
    }));
  }, [replaceState]);

  return {
    screen: state.screen,
    entry: state.entry,
    fileName: state.fileName,
    fileText: state.fileText,
    delimiter: state.delimiter,
    inputError: state.inputError,
    parsed: state.parsed,
    preview,
    parentCandidateId: state.parentCandidateId,
    parentCandidateStale: state.screen !== "closed" && documentRevision !== state.openedRevision,
    target: state.target,
    dialogNotices: state.dialogNotices,
    focusRequest: state.focusRequest,
    lastEntry: state.lastEntry,
    notice,
    open,
    close,
    setFile,
    setFileBytes,
    setDelimiter,
    requestPreview,
    back,
    setTarget,
    submit,
    consumeFocusRequest,
    reportInputError,
  };
}
