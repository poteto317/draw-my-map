import { useCallback, type Dispatch, type SetStateAction } from "react";
import {
  addMarquee,
  addRange,
  clear as clearSelectionState,
  pruneMissing,
  replaceWithMarquee,
  selectOnly,
  toggle,
  type NodeSelectionState,
} from "@/domain/selection/nodeSelection";
import type { NodeMapState } from "@/types/nodeMapState";

type UseNodeSelectionActionsArgs = {
  setSelection: Dispatch<SetStateAction<NodeSelectionState>>;
  clearNonNodeSelection: () => void;
  selectRelationOnly: (id: number) => void;
  selectGroupOnly: (id: number) => void;
  getCurrentState: () => NodeMapState;
};

export type UseNodeSelectionActionsReturn = {
  selectNode: (id: number | null) => void;
  selectRelation: (id: number) => void;
  selectGroup: (id: number) => void;
  restoreSelection: (selection: NodeSelectionState) => void;
  toggleNodeSelection: (id: number) => void;
  /** Shift範囲選択: アンカー〜target を現在の集合へ加算する（置換ではない。domain の `addRange`）。 */
  selectNodeRange: (targetId: number, visibleNodeIdsOrdered: readonly number[]) => void;
  setSelectionFromMarquee: (args: { mode: "replace" | "add"; ids: readonly number[] }) => void;
  clearSelection: () => void;
  pruneSelectionToVisible: (visibleNodeIds: ReadonlySet<number>) => void;
};

export function useNodeSelectionActions({
  setSelection,
  clearNonNodeSelection,
  selectRelationOnly,
  selectGroupOnly,
  getCurrentState,
}: UseNodeSelectionActionsArgs): UseNodeSelectionActionsReturn {
  const selectNode = useCallback((id: number | null) => {
    clearNonNodeSelection();
    setSelection(id === null ? clearSelectionState() : selectOnly(id));
  }, [clearNonNodeSelection, setSelection]);

  // 関連線／グループ選択時はノード選択を空にする（選択は排他）
  const selectRelation = useCallback((id: number) => {
    selectRelationOnly(id);
    setSelection(clearSelectionState());
  }, [selectRelationOnly, setSelection]);

  const selectGroup = useCallback((id: number) => {
    selectGroupOnly(id);
    setSelection(clearSelectionState());
  }, [selectGroupOnly, setSelection]);

  const toggleNodeSelection = useCallback((id: number) => {
    clearNonNodeSelection();
    const orderedNodeIds = getCurrentState().nodes.map((node) => node.id);
    setSelection((prev) => toggle(prev, id, orderedNodeIds));
  }, [clearNonNodeSelection, getCurrentState, setSelection]);

  // 加算（置換ではない）。公開名は設計の selectNodeRange に合わせる
  const selectNodeRange = useCallback((targetId: number, visibleNodeIdsOrdered: readonly number[]) => {
    clearNonNodeSelection();
    setSelection((prev) => addRange(prev, targetId, visibleNodeIdsOrdered));
  }, [clearNonNodeSelection, setSelection]);

  const setSelectionFromMarquee = useCallback((args: { mode: "replace" | "add"; ids: readonly number[] }) => {
    clearNonNodeSelection();
    setSelection((prev) => (
      args.mode === "replace" ? replaceWithMarquee(args.ids) : addMarquee(prev, args.ids)
    ));
  }, [clearNonNodeSelection, setSelection]);

  const clearSelection = useCallback(() => {
    clearNonNodeSelection();
    setSelection(clearSelectionState());
  }, [clearNonNodeSelection, setSelection]);

  const pruneSelectionToVisible = useCallback((visibleNodeIds: ReadonlySet<number>) => {
    const orderedNodeIds = getCurrentState().nodes.map((node) => node.id);
    setSelection((prev) => pruneMissing(prev, visibleNodeIds, orderedNodeIds));
  }, [getCurrentState, setSelection]);

  const restoreSelection = useCallback((next: NodeSelectionState) => {
    clearNonNodeSelection();
    setSelection(next);
  }, [clearNonNodeSelection, setSelection]);

  return {
    selectNode,
    selectRelation,
    selectGroup,
    restoreSelection,
    toggleNodeSelection,
    selectNodeRange,
    setSelectionFromMarquee,
    clearSelection,
    pruneSelectionToVisible,
  };
}
