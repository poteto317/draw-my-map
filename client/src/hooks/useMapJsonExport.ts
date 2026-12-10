"use client";

import { useCallback } from "react";
import { downloadMapJson } from "@/services/persistence/mapJsonDownload";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapJsonExportOptions = {
  /** クリック時だけ呼ぶ。描画のたびに文字列を渡さない */
  getSnapshot: () => string;
  mapName: string;
  publishNotice: (notice: OperationNotice) => void;
  downloadJson?: (json: string, mapName: string) => void;
};

export function useMapJsonExport({
  getSnapshot,
  mapName,
  publishNotice,
  downloadJson = downloadMapJson,
}: UseMapJsonExportOptions): () => void {
  return useCallback(() => {
    try {
      downloadJson(getSnapshot(), mapName);
      publishNotice({
        kind: "status",
        message: "JSONファイルを書き出しました。",
      });
    } catch {
      publishNotice({
        kind: "error",
        message: "JSONファイルを書き出せませんでした。",
      });
    }
  }, [getSnapshot, mapName, downloadJson, publishNotice]);
}
