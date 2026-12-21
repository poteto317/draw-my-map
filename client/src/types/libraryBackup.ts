import type { MapDocumentV3 } from "@/types/mapDocument";
import type { MapFolder, MapIndexEntry, MapUserMeta } from "@/types/mapLibrary";
import type { MapStorageSession } from "@/types/mapStorageSession";

export const LIBRARY_BACKUP_FORMAT = "draw-my-map-library-backup";

export type LibraryBackupMap = MapIndexEntry & { document: MapDocumentV3 };

export type LibraryBackupV1 = {
  format: typeof LIBRARY_BACKUP_FORMAT;
  version: 1;
  exportedAt: string;
  currentMapId: string;
  maps: LibraryBackupMap[];
  folders?: readonly MapFolder[];
  mapMeta?: Readonly<Record<string, MapUserMeta>>;
};

export type LibraryBackupPreview = {
  json: string;
  currentSnapshotJson: string;
  fileNameDate: Date;
  missingBodyNames: string[];
  orphanBodyCount: number;
  indexRaw: string;
  session: MapStorageSession;
};

export type LibraryRestorePreview = {
  backup: LibraryBackupV1;
  indexRaw: string;
  session: MapStorageSession;
};
