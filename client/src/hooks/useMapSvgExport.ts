"use client";

import { useCallback } from "react";
import { mapImageExportImporters } from "@/hooks/mapImageExportImporters";
import { useExportMountedRef } from "@/hooks/useExportMountedRef";
import { createMapImageFileName } from "@/services/imageExport/mapImageFileName";
import { downloadBlob } from "@/services/download/downloadBlob";
import { createMapSvgBlob } from "@/services/imageExport/mapSvgArtifact";
import type { CreateSvgExport, DownloadImage } from "@/types/mapImageExport";
import type { Node } from "@/types/node";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapSvgExportOptions = {
  nodes: readonly Node[];
  mapName: string;
  publishNotice: (notice: OperationNotice) => void;
  createSvgExport?: CreateSvgExport;
  downloadSvg?: DownloadImage;
};

export function useMapSvgExport({
  nodes,
  mapName,
  publishNotice,
  createSvgExport,
  downloadSvg = downloadBlob,
}: UseMapSvgExportOptions): () => void {
  const mountedRef = useExportMountedRef();
  const exportSvg = useCallback(async () => {
    try {
      let svgExport = null;
      if (createSvgExport) {
        svgExport = createSvgExport(nodes);
      } else if (nodes.length > 0) {
        const snapshot = nodes.map((node) => ({ ...node }));
        const { createMapSvgExport } = await mapImageExportImporters.svg();
        if (!mountedRef.current) return;
        svgExport = createMapSvgExport(snapshot);
      }
      if (!svgExport) {
        publishNotice({
          kind: "warning",
          message: "書き出すノードがありません。",
        });
        return;
      }

      downloadSvg(
        createMapSvgBlob(svgExport.svg),
        createMapImageFileName("svg", mapName),
      );
      publishNotice({
        kind: "status",
        message: "SVGファイルを書き出しました。",
      });
    } catch {
      if (!mountedRef.current) return;
      publishNotice({
        kind: "error",
        message: "SVGファイルを書き出せませんでした。",
      });
    }
  }, [createSvgExport, downloadSvg, mapName, mountedRef, nodes, publishNotice]);

  return useCallback(() => { void exportSvg(); }, [exportSvg]);
}
