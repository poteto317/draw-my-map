import { createMapFileName } from "@/domain/mapLibrary/mapFileName";
import type { OutlineExportFormat } from "@/domain/outline/outlineExport";
import { downloadBlob } from "@/services/download/downloadBlob";

export function downloadOutlineText(
  text: string,
  mapName: string,
  format: OutlineExportFormat,
  now = new Date(),
): void {
  const blob = new Blob([text], {
    type: format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8",
  });
  downloadBlob(blob, createMapFileName(mapName, format, now));
}
