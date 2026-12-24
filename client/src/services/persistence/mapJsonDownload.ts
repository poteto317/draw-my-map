import { createMapFileName } from "@/domain/mapLibrary/mapFileName";
import { downloadBlob } from "@/services/download/downloadBlob";

export function createMapJsonFileName(mapName: string, now: Date): string {
  return createMapFileName(mapName, "json", now);
}

export function downloadMapJson(json: string, mapName: string, now = new Date()): void {
  const blob = new Blob([json], { type: "application/json" });
  downloadBlob(blob, createMapJsonFileName(mapName, now));
}
