import dynamic from "next/dynamic";
import { dynamicChunkLoading } from "@/components/layout/dynamicChunkLoading";
import { resolveOutlineParentCandidate } from "@/components/layout/outlineParentCandidate";
import type { useExchangeImport } from "@/hooks/useExchangeImport";
import type { useOutlineImport } from "@/hooks/useOutlineImport";
import type { Node } from "@/types/node";
import { OutlineImportDialog } from "./LazyEditorDialogs";

// 閉じているあいだはチャンクを読まない。開いたときだけ Dialog を読む。
const ExchangeImportDialog = dynamic(
  () => import("@/components/layout/ExchangeImportDialog").then((m) => m.ExchangeImportDialog),
  { ssr: false, loading: dynamicChunkLoading },
);

type MapEditorImportDialogsProps = {
  outlineImport: ReturnType<typeof useOutlineImport>;
  exchangeImport: ReturnType<typeof useExchangeImport>;
  nodes: readonly Node[];
  onMouseClick: () => void;
};

export function MapEditorImportDialogs({
  outlineImport,
  exchangeImport,
  nodes,
  onMouseClick,
}: MapEditorImportDialogsProps) {
  return (
    <>
      {exchangeImport.screen !== "closed" && exchangeImport.entry !== null && (
        <ExchangeImportDialog
          screen={exchangeImport.screen === "preview" ? "preview" : "input"}
          entry={exchangeImport.entry}
          fileName={exchangeImport.fileName}
          delimiter={exchangeImport.delimiter}
          inputError={exchangeImport.inputError}
          parsed={exchangeImport.parsed}
          preview={exchangeImport.preview}
          parentCandidate={resolveOutlineParentCandidate(
            nodes,
            exchangeImport.parentCandidateId,
            exchangeImport.parentCandidateStale,
          )}
          target={exchangeImport.target}
          dialogNotices={exchangeImport.dialogNotices}
          focusRequest={exchangeImport.focusRequest}
          onFocusRequestApplied={exchangeImport.consumeFocusRequest}
          onFileLoad={exchangeImport.setFile}
          onFileBytesLoad={exchangeImport.setFileBytes}
          onLoadError={exchangeImport.reportInputError}
          onDelimiterChange={exchangeImport.setDelimiter}
          onPreview={exchangeImport.requestPreview}
          onCancel={exchangeImport.close}
          onBack={exchangeImport.back}
          onTargetChange={exchangeImport.setTarget}
          onSubmit={exchangeImport.submit}
          onMouseClick={onMouseClick}
        />
      )}
      {outlineImport.screen !== "closed" && (
        <OutlineImportDialog
          screen={outlineImport.screen}
          text={outlineImport.text}
          textLength={outlineImport.textLength}
          inputError={outlineImport.inputError}
          outline={outlineImport.outline}
          preview={outlineImport.preview}
          parentCandidate={resolveOutlineParentCandidate(
            nodes,
            outlineImport.parentCandidateId,
            outlineImport.parentCandidateStale,
          )}
          target={outlineImport.target}
          dialogNotices={outlineImport.dialogNotices}
          focusRequest={outlineImport.focusRequest}
          onFocusRequestApplied={outlineImport.consumeFocusRequest}
          onTextChange={outlineImport.setText}
          onPreview={outlineImport.requestPreview}
          onCancel={outlineImport.close}
          onBack={outlineImport.back}
          onTargetChange={outlineImport.setTarget}
          onSubmit={outlineImport.submit}
          onMouseClick={onMouseClick}
        />
      )}
    </>
  );
}
