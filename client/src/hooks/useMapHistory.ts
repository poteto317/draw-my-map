import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  areMapStatesEqual,
  beginMapHistoryGroup,
  cancelMapHistoryGroup,
  canRedoMapHistory,
  canUndoMapHistory,
  commitMapHistory,
  createMapHistory,
  finishMapHistoryGroup,
  previewMapHistory,
  redoMapHistory,
  undoMapHistory,
  type MapHistoryGroupLease,
  type MapHistoryState,
} from "@/domain/history/mapHistory";
import type { NodeMapState } from "@/types/nodeMapState";

export type UseMapHistoryOptions = {
  onContentCommitted?: () => void;
};

export function useMapHistory(initial: NodeMapState, options?: UseMapHistoryOptions) {
  const [history, setHistory] = useState(() => createMapHistory(initial));
  // イベント内の連続操作でも最新を参照できるよう、refを正としてstateへ同じ結果を渡す
  const historyRef = useRef(history);
  // 世代の同期読み。apply の中でだけ更新し、レンダー中には写さない（L-521）
  const contentRevisionRef = useRef(history.contentRevision);
  // コールバックの最新値。レンダー中には写さない
  const onContentCommittedRef = useRef(options?.onContentCommitted);
  // 現在有効なグループのトークン。グループの有無の正は history.groupStart で、
  // groupStart が閉じたら apply が失効させる（ここ以外でnullにしない）
  const activeTokenRef = useRef<number | null>(null);
  const nextTokenRef = useRef(0);

  useLayoutEffect(() => {
    onContentCommittedRef.current = options?.onContentCommitted;
  }, [options?.onContentCommitted]);

  // notifyContentCommitted が真でも、past が入れ替わったときだけ呼ぶ。
  // グループ中 preview は past を変えない。cancel と reset は notify を渡さない。
  const apply = useCallback((next: MapHistoryState, notifyContentCommitted: boolean) => {
    const contentCommitted = notifyContentCommitted && historyRef.current.past !== next.past;
    historyRef.current = next;
    contentRevisionRef.current = next.contentRevision;
    if (next.groupStart === null) activeTokenRef.current = null;
    setHistory(next);
    if (contentCommitted) onContentCommittedRef.current?.();
  }, []);

  const transition = useCallback(
    (step: (current: MapHistoryState) => MapHistoryState): boolean => {
      const before = historyRef.current;
      const after = step(before);
      if (after !== before) apply(after, true);
      return !areMapStatesEqual(before.present, after.present);
    },
    [apply],
  );

  const getPresent = useCallback(() => historyRef.current.present, []);
  const getContentRevision = useCallback(() => contentRevisionRef.current, []);
  const commit = useCallback(
    (next: NodeMapState) => transition((h) => commitMapHistory(h, next)),
    [transition],
  );
  const preview = useCallback(
    (next: NodeMapState) => transition((h) => previewMapHistory(h, next)),
    [transition],
  );
  const undo = useCallback(() => transition(undoMapHistory), [transition]);
  const redo = useCallback(() => transition(redoMapHistory), [transition]);

  const reset = useCallback(
    (next: NodeMapState) => apply(createMapHistory(next, historyRef.current.contentRevision), false),
    [apply],
  );

  const beginGroup = useCallback((): MapHistoryGroupLease => {
    const token = nextTokenRef.current + 1;
    nextTokenRef.current = token;
    activeTokenRef.current = token;
    apply(beginMapHistoryGroup(historyRef.current), true);
    const isActive = () => activeTokenRef.current === token;
    return {
      isActive,
      finish: () => {
        if (!isActive()) return;
        apply(finishMapHistoryGroup(historyRef.current), true);
      },
      cancel: () => {
        if (!isActive()) return;
        apply(cancelMapHistoryGroup(historyRef.current), false);
      },
    };
  }, [apply]);

  return {
    present: history.present,
    contentRevision: history.contentRevision,
    canUndo: canUndoMapHistory(history),
    canRedo: canRedoMapHistory(history),
    getPresent,
    getContentRevision,
    commit,
    preview,
    beginGroup,
    reset,
    undo,
    redo,
  };
}
