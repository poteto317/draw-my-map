import { areNodesEqual } from "@/domain/nodes/nodeEquality";
import { areGroupsEqual, areRelationsEqual } from "@/domain/map/relationGroupModel";
import { areLayoutSpacingEqual } from "@/domain/persistence/mapDocumentLayoutSpacing";
import { areBranchLayoutsEqual } from "@/types/branchLayout";
import { areLayoutStylesEqual } from "@/types/layoutStyle";
import { areMapLearnsEqual } from "@/domain/map/mapLearn";
import { areMapToursEqual } from "@/domain/map/mapTour";
import type { NodeMapState } from "@/types/nodeMapState";

export const MAP_HISTORY_LIMIT = 100;

export type MapHistoryState = {
  // 末尾が直前の状態
  past: NodeMapState[];
  present: NodeMapState;
  // 先頭が次の状態
  future: NodeMapState[];
  // 操作グループ中は開始時点の状態。グループ外ではnull
  groupStart: NodeMapState | null;
  // 編集内容の世代。autosave / dirty 用。共同編集の push 信号には使わない。
  // present が変わったときと reset（previousRevision+1）で増やす。空でないグループの finish では据え置く。
  contentRevision: number;
};

export type MapHistoryGroupLease = {
  isActive: () => boolean;
  finish: () => void;
  /** グループ中の preview を破棄し groupStart へ戻す（past には積まない） */
  cancel: () => void;
  /** 共同編集の編集ロックで取り消されたら true。入力中の下書きは捨てる */
  cancelledByLock?: () => boolean;
};

/** reset は世代を進める。番号が同じなら置換は適用されていない（リサイズ中は何もしない）。 */
export function wasDocumentReplacementApplied(revisionBefore: number, revisionAfter: number): boolean {
  return revisionAfter !== revisionBefore;
}

// 省略時の previous は 0 なので初期世代は 1。reset は直前の番号を渡し、0 へ戻さない。
export function createMapHistory(initial: NodeMapState, previousRevision = 0): MapHistoryState {
  return {
    past: [],
    present: initial,
    future: [],
    groupStart: null,
    contentRevision: previousRevision + 1,
  };
}

export function areMapStatesEqual(a: NodeMapState, b: NodeMapState): boolean {
  if (a === b) return true;
  if (a.layoutMode !== b.layoutMode || a.nodes.length !== b.nodes.length) return false;
  if ((a.treeDirection ?? "lr") !== (b.treeDirection ?? "lr")) return false;
  if (!areLayoutSpacingEqual(a.layoutSpacing, b.layoutSpacing)) return false;
  if (!areLayoutStylesEqual(a.layoutStyle, b.layoutStyle)) return false;
  if (!areBranchLayoutsEqual(a.branchLayouts, b.branchLayouts)) return false;
  if (!areRelationsEqual(a.relations, b.relations)) return false;
  if (!areGroupsEqual(a.groups, b.groups)) return false;
  if (!areMapToursEqual(a.tour, b.tour)) return false;
  if (!areMapLearnsEqual(a.learn, b.learn)) return false;
  return a.nodes.every((node, index) => areNodesEqual(node, b.nodes[index]));
}

function appendPast(past: NodeMapState[], entry: NodeMapState): NodeMapState[] {
  return [...past, entry].slice(-MAP_HISTORY_LIMIT);
}

// present の内容が変わったときだけ世代を進める。等価なら据え置く。
function contentRevisionAfterPresentChange(history: MapHistoryState, present: NodeMapState): number {
  return areMapStatesEqual(history.present, present) ? history.contentRevision : history.contentRevision + 1;
}

export function finishMapHistoryGroup(history: MapHistoryState): MapHistoryState {
  const { groupStart } = history;
  if (groupStart === null) return history;
  if (areMapStatesEqual(groupStart, history.present)) return { ...history, groupStart: null };
  return {
    ...history,
    past: appendPast(history.past, groupStart),
    future: [],
    groupStart: null,
  };
}

/** グループを破棄して present を開始時点へ戻す。past / future は触らない。 */
export function cancelMapHistoryGroup(history: MapHistoryState): MapHistoryState {
  const { groupStart } = history;
  if (groupStart === null) return history;
  return {
    ...history,
    present: groupStart,
    groupStart: null,
    contentRevision: contentRevisionAfterPresentChange(history, groupStart),
  };
}

export function commitMapHistory(history: MapHistoryState, next: NodeMapState): MapHistoryState {
  const closed = finishMapHistoryGroup(history);
  if (areMapStatesEqual(closed.present, next)) return closed;
  return {
    past: appendPast(closed.past, closed.present),
    present: next,
    future: [],
    groupStart: null,
    contentRevision: closed.contentRevision + 1,
  };
}

export function previewMapHistory(history: MapHistoryState, next: NodeMapState): MapHistoryState {
  if (history.groupStart === null) return commitMapHistory(history, next);
  if (areMapStatesEqual(history.present, next)) return history;
  return { ...history, present: next, contentRevision: history.contentRevision + 1 };
}

export function beginMapHistoryGroup(history: MapHistoryState): MapHistoryState {
  const closed = finishMapHistoryGroup(history);
  return { ...closed, groupStart: closed.present };
}

export function undoMapHistory(history: MapHistoryState): MapHistoryState {
  const closed = finishMapHistoryGroup(history);
  if (closed.past.length === 0) return closed;
  const present = closed.past[closed.past.length - 1];
  return {
    past: closed.past.slice(0, -1),
    present,
    future: [closed.present, ...closed.future],
    groupStart: null,
    contentRevision: contentRevisionAfterPresentChange(closed, present),
  };
}

export function redoMapHistory(history: MapHistoryState): MapHistoryState {
  const closed = finishMapHistoryGroup(history);
  if (closed.future.length === 0) return closed;
  const present = closed.future[0];
  return {
    past: appendPast(closed.past, closed.present),
    present,
    future: closed.future.slice(1),
    groupStart: null,
    contentRevision: contentRevisionAfterPresentChange(closed, present),
  };
}

// 操作グループ中に実変更があるか。グループを閉じると past へ積まれ、future は捨てられる
function hasPendingGroupChange(history: MapHistoryState): boolean {
  return history.groupStart !== null && !areMapStatesEqual(history.groupStart, history.present);
}

// finishMapHistoryGroup と同じ結果を、配列を作らずに判定する
export function canUndoMapHistory(history: MapHistoryState): boolean {
  return history.past.length > 0 || hasPendingGroupChange(history);
}

export function canRedoMapHistory(history: MapHistoryState): boolean {
  return !hasPendingGroupChange(history) && history.future.length > 0;
}
