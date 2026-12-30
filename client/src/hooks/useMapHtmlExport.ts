"use client";

import { useCallback } from "react";
import { mapImageExportImporters } from "@/hooks/mapImageExportImporters";
import { useExportMountedRef } from "@/hooks/useExportMountedRef";
import { createMapHtmlBlob } from "@/services/imageExport/mapHtmlArtifact";
import { createMapImageFileName } from "@/services/imageExport/mapImageFileName";
import { downloadBlob } from "@/services/download/downloadBlob";
import type { CreateHtmlExport, DownloadImage } from "@/types/mapImageExport";
import type { Node } from "@/types/node";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapHtmlExportOptions = {
  nodes: readonly Node[];
  mapName: string;
  publishNotice: (notice: OperationNotice) => void;
  createHtmlExport?: CreateHtmlExport;
  downloadHtml?: DownloadImage;
};

export function useMapHtmlExport({
  nodes,
  mapName,
  publishNotice,
  createHtmlExport,
  downloadHtml = downloadBlob,
}: UseMapHtmlExportOptions): () => void {
  const mountedRef = useExportMountedRef();
  const exportHtml = useCallback(async () => {
    try {
      let htmlExport = null;
      if (createHtmlExport) {
        htmlExport = createHtmlExport(nodes, mapName);
      } else if (nodes.length > 0) {
        const snapshot = nodes.map((node) => ({ ...node }));
        const { createStandaloneHtmlExport } = await mapImageExportImporters.html();
        if (!mountedRef.current) return;
        htmlExport = createStandaloneHtmlExport(snapshot, mapName);
      }
      if (!htmlExport) {
        publishNotice({
          kind: "warning",
          message: "書き出すノードがありません。",
        });
        return;
      }

      downloadHtml(
        createMapHtmlBlob(htmlExport.html),
        createMapImageFileName("html", mapName),
      );
      publishNotice({
        kind: "status",
        message: "HTMLファイルを書き出しました。",
      });
    } catch {
      if (!mountedRef.current) return;
      publishNotice({
        kind: "error",
        message: "HTMLファイルを書き出せませんでした。",
      });
    }
  }, [createHtmlExport, downloadHtml, mapName, mountedRef, nodes, publishNotice]);

  return useCallback(() => { void exportHtml(); }, [exportHtml]);
}
