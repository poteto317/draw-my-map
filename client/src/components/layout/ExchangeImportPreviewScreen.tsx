import type { Ref } from "react";
import { ForestImportPreviewScreen } from "@/components/layout/ForestImportPreviewScreen";
import type { OutlineParentCandidate } from "@/components/layout/outlineParentCandidate";
import {
  EXCHANGE_FREEMIND_LOSSY_NOTICE,
  EXCHANGE_OPML_LOSSY_NOTICE,
  EXCHANGE_XMIND_LOSSY_NOTICE,
  formatExchangePreviewSummary,
} from "@/domain/exchange/exchangeMessages";
import type {
  ExchangeFormatEntry,
  ParsedExchange,
} from "@/domain/exchange/parseExchangeContent";
import type { OutlinePreview } from "@/domain/outline/outlinePreview";
import type { OutlineImportTarget } from "@/domain/nodes/resolveForestImportInsertionTarget";

type ExchangeImportPreviewScreenProps = {
  headingId: string;
  summaryId: string;
  warningsId: string;
  entry: ExchangeFormatEntry;
  parsed: ParsedExchange;
  preview: OutlinePreview;
  parentCandidate: OutlineParentCandidate;
  target: OutlineImportTarget;
  onTargetChange: (target: OutlineImportTarget) => void;
  onSubmit: () => void;
  onBack: () => void;
  regionRef: Ref<HTMLDivElement>;
};

function lossyNoticeForEntry(entry: ExchangeFormatEntry): string | null {
  switch (entry) {
    case "opml":
      return EXCHANGE_OPML_LOSSY_NOTICE;
    case "xmind":
      return EXCHANGE_XMIND_LOSSY_NOTICE;
    case "freemind":
      return EXCHANGE_FREEMIND_LOSSY_NOTICE;
    case "csv-tsv":
      return null;
    default: {
      const unreachable: never = entry;
      throw new Error(`Unknown exchange entry: ${JSON.stringify(unreachable)}`);
    }
  }
}

export function ExchangeImportPreviewScreen({
  entry,
  parsed,
  ...rest
}: ExchangeImportPreviewScreenProps) {
  const lossyNotice = lossyNoticeForEntry(entry);

  return (
    <ForestImportPreviewScreen
      {...rest}
      summary={formatExchangePreviewSummary(parsed.items)}
      warnings={lossyNotice === null ? parsed.warnings : [lossyNotice, ...parsed.warnings]}
    />
  );
}
