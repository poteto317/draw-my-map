import { repairMapDocumentGraph } from "@/domain/collab/repairMapDocumentGraph";
import { validateMapDocumentGraph } from "@/domain/persistence/mapDocumentGraph";
import {
  normalizeMapDocumentOptionalFields,
  projectMapDocumentOptionalFields,
  type MapDocumentOptionalFields,
} from "@/domain/persistence/mapDocumentOptionalFields";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";

export type CollabCodecResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: "invalid-document" | "id-collision" | "encode-error" | "decode-error";
    };

export const NODES_KEY = "nodes";
export const META_KEY = "meta";

export function isLayoutMode(value: unknown): value is NodeLayoutMode {
  return value === "manual" || value === "auto";
}

function hasDuplicateNodeIds(nodes: readonly Node[]): boolean {
  const seen = new Set<number>();
  for (const current of nodes) {
    if (seen.has(current.id)) return true;
    seen.add(current.id);
  }
  return false;
}

export function validateNodes(
  nodes: Node[],
  repairGraph: boolean,
  detachedCache?: WeakMap<Node, Node>,
): CollabCodecResult<Node[]> {
  if (hasDuplicateNodeIds(nodes)) {
    return { ok: false, reason: "id-collision" };
  }
  const graph = validateMapDocumentGraph(
    repairGraph ? repairMapDocumentGraph(nodes, detachedCache) : nodes,
  );
  if (!graph.ok) {
    return { ok: false, reason: "invalid-document" };
  }
  return { ok: true, value: graph.value };
}

export function normalizeOptionalMeta(
  raw: Parameters<typeof normalizeMapDocumentOptionalFields>[0],
  nodes: readonly Node[],
): CollabCodecResult<MapDocumentOptionalFields> {
  const normalized = normalizeMapDocumentOptionalFields(raw, nodes);
  if (!normalized.ok) return { ok: false, reason: "invalid-document" };
  return { ok: true, value: projectMapDocumentOptionalFields(normalized.value) };
}
