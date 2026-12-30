"use client";

import { useState } from "react";
import type { ExchangeExportFormat } from "@/domain/exchange/exchangeExportFormat";
import { useExportMountedRef } from "@/hooks/useExportMountedRef";
import { downloadExchangeText } from "@/services/exchange/exchangeTextDownload";
import type { Node } from "@/types/node";
import type { OperationNotice } from "@/types/operationNotice";

export const exchangeExportImporter = {
  load: () => import("@/domain/exchange/encodeExchangeExport"),
};

type UseExchangeExportOptions = {
  closedNodes: readonly Node[];
  mapName: string;
  downloadText?: (text: string, mapName: string, format: ExchangeExportFormat) => void;
};

type UseExchangeExportResult = {
  exportOpml: () => void;
  exportCsv: () => void;
  exportTsv: () => void;
  notice: OperationNotice | null;
};

const FORMAT_LABELS: Record<ExchangeExportFormat, string> = {
  opml: "OPML",
  csv: "CSV",
  tsv: "TSV",
};

export function useExchangeExport({
  closedNodes,
  mapName,
  downloadText = downloadExchangeText,
}: UseExchangeExportOptions): UseExchangeExportResult {
  const [notice, setNotice] = useState<OperationNotice | null>(null);
  const mountedRef = useExportMountedRef();

  async function exportFormat(format: ExchangeExportFormat) {
    const label = FORMAT_LABELS[format];
    try {
      const snapshot = closedNodes.map((node) => node.tags ? { ...node, tags: [...node.tags] } : { ...node });
      const { encodeExchangeExport } = await exchangeExportImporter.load();
      if (!mountedRef.current) return;
      const text = encodeExchangeExport(snapshot, format);
      downloadText(text, mapName, format);
      setNotice({ kind: "status", message: `${label}ファイルを書き出しました。` });
    } catch {
      if (!mountedRef.current) return;
      setNotice({ kind: "error", message: `${label}ファイルを書き出せませんでした。` });
    }
  }

  return {
    exportOpml: () => { void exportFormat("opml"); },
    exportCsv: () => { void exportFormat("csv"); },
    exportTsv: () => { void exportFormat("tsv"); },
    notice,
  };
}
