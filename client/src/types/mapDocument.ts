import type { NodeMapState } from "@/types/nodeMapState";

export type MapDocumentVersion = 1 | 2 | 3;

export type MapDocumentV3 = NodeMapState & { version: 3 };

export type MapDocument = MapDocumentV3;

export type MapDocumentResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
