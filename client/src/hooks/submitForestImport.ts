import type {
  ForestInsertionFailureReason,
  ForestInsertionTarget,
  ForestItem,
} from "@/domain/nodes/nodeForestInsertion";
import {
  resolveForestImportInsertionTarget,
  type ForestImportPlacement,
} from "@/domain/nodes/resolveForestImportInsertionTarget";
import type { InsertForestResult } from "@/hooks/useNodes";

export type SubmitForestImportInput = {
  items: readonly ForestItem[];
  placement: ForestImportPlacement;
  parentCandidateId: number | null;
  parentCandidateStale: boolean;
  insertForest: (
    items: readonly ForestItem[],
    target: ForestInsertionTarget,
  ) => InsertForestResult;
  expandNodes: (nodeIds: readonly number[]) => void;
};

export type SubmitForestImportResult =
  | { ok: true; count: number }
  | { ok: false; reason: ForestInsertionFailureReason };

// 箇条書きとファイルの取り込みで共通の確定処理。文言・通知・画面の状態は各フックが扱う
export function submitForestImport({
  items,
  placement,
  parentCandidateId,
  parentCandidateStale,
  insertForest,
  expandNodes,
}: SubmitForestImportInput): SubmitForestImportResult {
  const resolved = resolveForestImportInsertionTarget({
    placement,
    parentCandidateId,
    parentCandidateStale,
  });
  if (!resolved.ok) return { ok: false, reason: resolved.reason };

  const result = insertForest(items, resolved.target);
  if (!result.ok) return { ok: false, reason: result.reason };

  if (resolved.target.kind === "child") expandNodes([resolved.target.parentId]);
  return { ok: true, count: result.count };
}
