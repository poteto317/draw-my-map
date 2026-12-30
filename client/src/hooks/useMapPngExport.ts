"use client";

import { useCallback, useRef, useState } from "react";
import { mapImageExportImporters } from "@/hooks/mapImageExportImporters";
import { useExportMountedRef } from "@/hooks/useExportMountedRef";
import { createMapImageFileName } from "@/services/imageExport/mapImageFileName";
import { downloadBlob } from "@/services/download/downloadBlob";
import { PngSizeLimitError } from "@/services/imageExport/pngSizeLimitError";
import type {
  CreateSvgExport,
  DownloadImage,
  RasterizePng,
} from "@/types/mapImageExport";
import type { Node } from "@/types/node";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapPngExportOptions = {
  nodes: readonly Node[];
  mapName: string;
  publishNotice: (notice: OperationNotice) => void;
  createSvgExport?: CreateSvgExport;
  rasterizePng?: RasterizePng;
  downloadPng?: DownloadImage;
};

export function useMapPngExport({
  nodes,
  mapName,
  publishNotice,
  createSvgExport,
  rasterizePng,
  downloadPng = downloadBlob,
}: UseMapPngExportOptions): {
  exportPng: () => Promise<void>;
  isExportingPng: boolean;
} {
  const [isExportingPng, setIsExportingPng] = useState(false);
  const exportingPngRef = useRef(false);
  const mountedRef = useExportMountedRef();

  const exportPng = useCallback(async () => {
    if (exportingPngRef.current) return;

    // 変換中にマップ名が変わっても、書き出しを始めた時点の名前を使う
    const exportMapName = mapName;
    exportingPngRef.current = true;
    setIsExportingPng(true);
    try {
      let svgExport = null;
      if (createSvgExport) {
        svgExport = createSvgExport(nodes);
      } else if (nodes.length > 0) {
        const snapshot = nodes.map((node) => ({ ...node }));
        const { createMapSvgExport } = await mapImageExportImporters.svg();
        if (!mountedRef.current) return;
        svgExport = createMapSvgExport(snapshot, "png");
      }
      if (!svgExport) {
        publishNotice({
          kind: "warning",
          message: "書き出すノードがありません。",
        });
        return;
      }

      const rasterize = rasterizePng ?? (await mapImageExportImporters.png()).rasterizeMapSvgToPng;
      if (!mountedRef.current) return;
      const pngBlob = await rasterize(
        svgExport.svg,
        svgExport.width,
        svgExport.height,
      );
      if (!mountedRef.current) return;
      downloadPng(pngBlob, createMapImageFileName("png", exportMapName));
      publishNotice({
        kind: "status",
        message: "PNGファイルを書き出しました。",
      });
    } catch (error) {
      if (!mountedRef.current) return;
      publishNotice({
        kind: "error",
        message: error instanceof PngSizeLimitError
          ? "マップの大きさがPNGの上限を超えています。SVG形式で書き出してください。"
          : "PNGファイルを書き出せませんでした。",
      });
    } finally {
      exportingPngRef.current = false;
      if (mountedRef.current) setIsExportingPng(false);
    }
  }, [createSvgExport, downloadPng, mapName, mountedRef, nodes, publishNotice, rasterizePng]);

  return { exportPng, isExportingPng };
}
