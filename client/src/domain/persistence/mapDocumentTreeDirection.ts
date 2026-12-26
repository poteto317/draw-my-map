import type { MapDocumentResult } from "@/types/mapDocument";
import type { TreeDirection } from "@/types/treeDirection";

export function normalizeMapDocumentTreeDirection(
  raw: unknown,
): MapDocumentResult<TreeDirection> {
  if (raw === undefined) {
    return { ok: true, value: "lr" };
  }
  if (raw === "lr" || raw === "tb") {
    return { ok: true, value: raw };
  }
  return { ok: false, error: "treeDirectionはlrまたはtbである必要があります。" };
}

export function projectMapDocumentTreeDirection(
  direction: TreeDirection | undefined,
): { treeDirection?: TreeDirection } {
  if (direction === "tb") {
    return { treeDirection: "tb" };
  }
  return {};
}