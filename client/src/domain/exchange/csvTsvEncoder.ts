import { preOrderClosedForest } from "@/domain/exchange/closedNodeForest";
import { HEADER_COLUMNS } from "@/domain/exchange/csvTsvColumns";
import type { Node } from "@/types/node";

// Excel 等が式と解釈しないよう、先頭が = + - @ のセルにはタブを付ける（OWASP CSV 式インジェクション対策）。
function neutralizeCsvFormulaInjection(value: string): string {
  return /^[=+\-@]/.test(value) ? `\t${value}` : value;
}

function csvEscapeField(value: string, delimiter: string): string {
  const safe = neutralizeCsvFormulaInjection(value);
  if (
    safe.includes('"') ||
    safe.includes(delimiter) ||
    safe.includes("\n") ||
    safe.includes("\r")
  ) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

function escapeTagSegment(tag: string): string {
  return tag.replaceAll("\\", "\\\\").replaceAll(";", "\\;");
}

function encodeTags(tags: readonly string[] | undefined): string {
  return tags && tags.length > 0 ? tags.map(escapeTagSegment).join(";") : "";
}

export function encodeCsv(closedNodes: readonly Node[], delimiter: "," | "\t"): string {
  const ordered = preOrderClosedForest(closedNodes);
  const lines = [HEADER_COLUMNS.join(delimiter)];
  for (const node of ordered) {
    const row = [
      String(node.id),
      node.parentId === null ? "" : String(node.parentId),
      node.label,
      node.importance,
      node.note ?? "",
      encodeTags(node.tags),
    ].map((cell) => csvEscapeField(cell, delimiter));
    lines.push(row.join(delimiter));
  }
  return lines.join("\n");
}
