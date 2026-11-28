"use client";

import { useCallback } from "react";
import { createStandaloneHtmlExport } from "@/services/imageExport/createStandaloneHtmlExport";
import { createMapHtmlBlob } from "@/services/imageExport/mapHtmlArtifact";
import { createMapImageFileName } from "@/services/imageExport/mapImageFileName";
import { downloadMapImage } from "@/services/imageExport/mapImageDownload";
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
  createHtmlExport = createStandaloneHtmlExport,
  downloadHtml = downloadMapImage,
}: UseMapHtmlExportOptions): () => void {
  return useCallback(() => {
    try {
      const htmlExport = createHtmlExport(nodes, mapName);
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
      publishNotice({
        kind: "error",
        message: "HTMLファイルを書き出せませんでした。",
      });
    }
  }, [createHtmlExport, downloadHtml, mapName, nodes, publishNotice]);
}