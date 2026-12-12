"use client";

import { useMapJsonExport } from "@/hooks/useMapJsonExport";
import { useMapJsonImport } from "@/hooks/useMapJsonImport";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { NodeMapState } from "@/types/nodeMapState";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapFilePersistenceOptions = {
  getDocumentSnapshot: () => string;
  mapName: string;
  replaceMap: (state: NodeMapState) => void;
  requestSnapshotSave: (snapshot: string) => void;
  publishNotice: (notice: OperationNotice) => void;
  downloadJson?: (json: string, mapName: string) => void;
  readFile?: (file: File) => Promise<MapDocumentResult<string>>;
  isImportBlocked?: () => boolean;
};

export function useMapFilePersistence({
  getDocumentSnapshot,
  mapName,
  replaceMap,
  requestSnapshotSave,
  publishNotice,
  downloadJson,
  readFile,
  isImportBlocked,
}: UseMapFilePersistenceOptions) {
  const exportJson = useMapJsonExport({
    getSnapshot: getDocumentSnapshot,
    mapName,
    publishNotice,
    downloadJson,
  });
  const importJsonFile = useMapJsonImport({
    replaceMap,
    requestSnapshotSave,
    publishNotice,
    readFile,
    isImportBlocked,
  });

  return { exportJson, importJsonFile };
}
