import type * as Y from "yjs";
import {
  COLLAB_MAX_DOC_NESTED_VALUES,
  COLLAB_MAX_DOC_STRUCTS,
  COLLAB_MAX_STRUCT_VALUES,
} from "./constants.js";
import type { DocumentBudget } from "./documentBudget.js";
import { measureNovelGrowth, readNovelUpdate } from "./yjsDocumentGrowth.js";
import { scanUpdate, type UpdateScan } from "./yjsUpdateScan.js";

/** update（sync の step2・update と seed）を文書に適用してよいかの判定の結果 */
export type UpdateAdmissionVerdict = "admit" | "message-too-large" | "document-too-large";

/**
 * 1 通の中の数が上限を超えるか（Y.diffUpdate の前に、受けた update 全体で判定する）。
 * 文書の残りの枠ではなく文書の上限そのものと比べる（Worker の作り直し後の step2 は、すでにある内容を含んだまま届くため）。
 */
export function exceedsUpdateCountLimits(scan: UpdateScan): boolean {
  return (
    scan.nested > COLLAB_MAX_DOC_NESTED_VALUES ||
    scan.maxStructValues > COLLAB_MAX_STRUCT_VALUES ||
    scan.deleteRanges > COLLAB_MAX_DOC_STRUCTS
  );
}

/**
 * update を文書に適用してよいかを判定する（ログ・適用・close は呼び出し側）。
 * Y.diffUpdate の前に受けた update 全体を走査し、1 通の中の数が上限を超えるなら message-too-large。
 * 次に decode の前に分かる下限、通れば decode して数えた増加で文書の残りの枠を判定し、超えるなら document-too-large。
 * 通したときは budget が通した量を次の見積もりに足す。
 * 使わない内容の種類・途中で切れた update では例外を投げる（扱いは呼び出し側が決める）。
 */
export function judgeUpdateAdmission(
  doc: Y.Doc,
  budget: DocumentBudget,
  update: Uint8Array,
): UpdateAdmissionVerdict {
  if (exceedsUpdateCountLimits(scanUpdate(update))) return "message-too-large";
  const { novel, lowerBound } = readNovelUpdate(doc, update);
  return budget.admit(lowerBound, () => measureNovelGrowth(doc, novel, lowerBound.nested))
    ? "admit"
    : "document-too-large";
}
