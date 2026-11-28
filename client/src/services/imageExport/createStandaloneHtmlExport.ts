import { createStandaloneHtmlDocument } from "@/services/imageExport/standaloneHtmlDocument";
import { createMapSvgExport } from "@/services/imageExport/createMapSvgExport";
import type { Node } from "@/types/node";

export function createStandaloneHtmlExport(
  nodes: readonly Node[],
  mapName: string,
): { html: string } | null {
  const svgExport = createMapSvgExport(nodes);
  if (!svgExport) return null;

  const html = createStandaloneHtmlDocument({ mapName, svg: svgExport.svg });
  return { html };
}