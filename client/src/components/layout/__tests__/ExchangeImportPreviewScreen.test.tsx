import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import { ExchangeImportPreviewScreen } from "@/components/layout/ExchangeImportPreviewScreen";
import { buildExchangePreview } from "@/domain/exchange/exchangePreview";
import {
  EXCHANGE_FREEMIND_LOSSY_NOTICE,
  EXCHANGE_OPML_LOSSY_NOTICE,
  EXCHANGE_XMIND_LOSSY_NOTICE,
} from "@/domain/exchange/exchangeMessages";
import type {
  ExchangeFormatEntry,
  ParsedExchange,
} from "@/domain/exchange/parseExchangeContent";

const items = [
  { label: "親", parentIndex: null },
  { label: "子", parentIndex: 0 },
] as const;

function renderPreview(entry: ExchangeFormatEntry, parsed: ParsedExchange) {
  const preview = buildExchangePreview(parsed.items);
  return render(
    <ExchangeImportPreviewScreen
      headingId="h"
      summaryId="s"
      warningsId="w"
      entry={entry}
      parsed={parsed}
      preview={preview}
      parentCandidate={{ kind: "none" }}
      target="root"
      onTargetChange={() => {}}
      onSubmit={() => {}}
      onBack={() => {}}
      regionRef={createRef()}
    />,
  );
}

describe("ExchangeImportPreviewScreen", () => {
  it("OPML の lossy 案内を警告として出す", () => {
    renderPreview("opml", { items: [...items], warnings: [] });
    expect(screen.getByText(`注意: ${EXCHANGE_OPML_LOSSY_NOTICE}`)).toBeInTheDocument();
  });

  it("XMind の lossy 案内を警告として出す", () => {
    renderPreview("xmind", { items: [...items], warnings: [] });
    expect(screen.getByText(`注意: ${EXCHANGE_XMIND_LOSSY_NOTICE}`)).toBeInTheDocument();
    expect(screen.queryByText(`注意: ${EXCHANGE_OPML_LOSSY_NOTICE}`)).not.toBeInTheDocument();
  });

  it("FreeMind の lossy 案内を警告として出す", () => {
    renderPreview("freemind", { items: [...items], warnings: [] });
    expect(screen.getByText(`注意: ${EXCHANGE_FREEMIND_LOSSY_NOTICE}`)).toBeInTheDocument();
  });

  it("CSV では lossy 案内を出さず warnings を一覧する", () => {
    renderPreview("csv-tsv", {
      items: [...items],
      warnings: ['行2: 不明な importance "foo" を medium にしました'],
    });
    expect(screen.getByText(/不明な importance/)).toBeInTheDocument();
    expect(screen.queryByText(`注意: ${EXCHANGE_OPML_LOSSY_NOTICE}`)).not.toBeInTheDocument();
    expect(screen.queryByText(`注意: ${EXCHANGE_XMIND_LOSSY_NOTICE}`)).not.toBeInTheDocument();
    expect(screen.queryByText(`注意: ${EXCHANGE_FREEMIND_LOSSY_NOTICE}`)).not.toBeInTheDocument();
  });
});
