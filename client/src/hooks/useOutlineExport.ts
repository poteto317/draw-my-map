"use client";

import { useState } from "react";
import type { OutlineExportFormat, OutlineExportResult } from "@/domain/outline/outlineExport";
import { buildOutlineRows } from "@/domain/outline/outlineRows";
import { useExportMountedRef } from "@/hooks/useExportMountedRef";
import { downloadOutlineText } from "@/services/outlineExport/outlineTextDownload";
import type { Node } from "@/types/node";
import type { OperationNotice } from "@/types/operationNotice";

export const outlineExportImporter = {
  load: () => import("@/domain/outline/outlineExport"),
};

type UseOutlineExportOptions = {
  nodes: readonly Node[];
  mapName: string;
  downloadText?: (text: string, mapName: string, format: OutlineExportFormat) => void;
};

type UseOutlineExportResult = {
  exportMarkdown: () => void;
  exportPlainText: () => void;
  notice: OperationNotice | null;
};

export function useOutlineExport({ nodes, mapName, downloadText = downloadOutlineText }: UseOutlineExportOptions): UseOutlineExportResult {
  const [notice, setNotice] = useState<OperationNotice | null>(null);
  const mountedRef = useExportMountedRef();

  async function exportFormat(format: OutlineExportFormat) {
    const fileKind = format === "md" ? "Markdown" : "箇条書き";
    try {
      let result: OutlineExportResult = { ok: false, reason: "empty" };
      if (nodes.length > 0) {
        const snapshot = nodes.map((node) => ({ ...node }));
        const { formatOutlineRows } = await outlineExportImporter.load();
        if (!mountedRef.current) return;
        result = formatOutlineRows(buildOutlineRows(snapshot), format);
      }
      if (!result.ok) {
        switch (result.reason) {
          case "empty":
            setNotice({ kind: "warning", message: "書き出すノードがありません。" });
            return;
          case "too-large":
            setNotice({ kind: "warning", message: "書き出すテキストが大きすぎます。JSONで書き出してください。" });
            return;
          case "invalid-structure":
            setNotice({ kind: "error", message: `${fileKind}ファイルを書き出せませんでした。` });
            return;
        }
      }
      downloadText(result.text, mapName, format);
      setNotice({ kind: "status", message: `${fileKind}ファイルを書き出しました。` });
    } catch {
      if (!mountedRef.current) return;
      setNotice({ kind: "error", message: `${fileKind}ファイルを書き出せませんでした。` });
    }
  }

  return {
    exportMarkdown: () => { void exportFormat("md"); },
    exportPlainText: () => { void exportFormat("txt"); },
    notice,
  };
}
