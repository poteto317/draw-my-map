import { projectMapDocumentNode } from "@/domain/persistence/mapDocumentNodeProjection";
import {
  projectMapDocumentOptionalFields,
  type MapDocumentOptionalFields,
} from "@/domain/persistence/mapDocumentOptionalFields";
import type { MapDocument, MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";

export function createMapDocument(
  nodes: readonly Node[],
  layoutMode: NodeLayoutMode,
  options: MapDocumentOptionalFields = {},
): MapDocumentV3 {
  return {
    version: 3,
    layoutMode,
    nodes: nodes.map(projectMapDocumentNode),
    ...projectMapDocumentOptionalFields(options),
  };
}

export function encodeMapDocumentJson(
  nodes: readonly Node[],
  layoutMode: NodeLayoutMode,
  options?: MapDocumentOptionalFields,
): string {
  return `${JSON.stringify(createMapDocument(nodes, layoutMode, options), null, 2)}\n`;
}

export function serializeMapDocument(document: MapDocument): string {
  return `${JSON.stringify(
    createMapDocument(document.nodes, document.layoutMode, document),
    null,
    2,
  )}\n`;
}
