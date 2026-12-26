import { collectForestItemsWithTruncatedNotes } from "@/domain/exchange/collectForestItems";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";

export type FreemindDecodeResult =
  | { ok: true; items: ForestItem[]; warnings?: string[] }
  | { ok: false; reason: string };

function nodeLabel(node: Element): string {
  return node.getAttribute("TEXT") ?? "";
}

function notePlainText(node: Element): string | undefined {
  const richContents = node.querySelectorAll(":scope > richcontent");
  for (const rich of Array.from(richContents)) {
    if (rich.getAttribute("TYPE") !== "NOTE") continue;
    const text = rich.textContent ?? "";
    if (text !== "") return text;
  }
  return undefined;
}

function childNodes(parent: Element): Element[] {
  return Array.from(parent.querySelectorAll(":scope > node"));
}

export function decodeFreemind(text: string): FreemindDecodeResult {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };

  const doc = new DOMParser().parseFromString(trimmed, "text/xml");
  const parserError = doc.querySelector("parsererror");
  if (parserError) return { ok: false, reason: "freemind-invalid-xml" };

  const map = doc.querySelector("map");
  if (!map) return { ok: false, reason: "empty" };

  const { items, warnings } = collectForestItemsWithTruncatedNotes(childNodes(map), {
    childrenOf: childNodes,
    labelOf: nodeLabel,
    noteOf: notePlainText,
  });
  if (items.length === 0) return { ok: false, reason: "empty" };

  if (warnings.length > 0) return { ok: true, items, warnings };
  return { ok: true, items };
}
