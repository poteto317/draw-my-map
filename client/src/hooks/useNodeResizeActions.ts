import { useCallback, useRef } from "react";
import type { MapHistoryGroupLease } from "@/domain/history/mapHistory";
import { assertNodesEditable } from "@/domain/nodes/nodeEditLock";
import {
  layoutContextFromState,
  resolveLayoutNodeForestOptions,
} from "@/domain/nodes/nodeMapLayoutContext";
import {
  replaceNodeRect,
  resolveNodeResizeCommit,
} from "@/domain/nodes/nodeResize";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

type NodeChange = (currentNodes: readonly Node[]) => Node[] | null;

type NodeResizeSession = {
  nodeId: number;
  lease: MapHistoryGroupLease;
  /** begin 時点の nodes（auto layout の previous / 原子性の基準） */
  startNodes: readonly Node[];
};

type UseNodeResizeActionsArgs = {
  beginMoveHistory: () => MapHistoryGroupLease;
  getCurrentState: () => NodeMapState;
  isNodeOpBlocked: () => boolean;
  applyNonStructuralPreview: (update: NodeChange) => boolean;
};

export type UseNodeResizeActionsReturn = {
  beginNodeResize: (id: number) => void;
  previewNodeResize: (id: number, next: Pick<Node, "x" | "y" | "width" | "height">) => void;
  commitNodeResize: (id: number, next: Pick<Node, "x" | "y" | "width" | "height">) => boolean;
  cancelNodeResize: () => void;
  isNodeResizeInProgress: () => boolean;
};

/**
 * ノード手動リサイズの history lease セッション。
 * useNodes から分離し、プレビュー／確定／L-775 ガードだけを担う。
 */
export function useNodeResizeActions({
  beginMoveHistory,
  getCurrentState,
  isNodeOpBlocked,
  applyNonStructuralPreview,
}: UseNodeResizeActionsArgs): UseNodeResizeActionsReturn {
  const resizeSessionRef = useRef<NodeResizeSession | null>(null);

  const isNodeResizeInProgress = useCallback((): boolean => {
    const session = resizeSessionRef.current;
    if (session === null) return false;
    if (!session.lease.isActive()) {
      resizeSessionRef.current = null;
      return false;
    }
    return true;
  }, []);

  const cancelNodeResize = useCallback(() => {
    const session = resizeSessionRef.current;
    resizeSessionRef.current = null;
    if (session === null) return;
    if (session.lease.isActive()) session.lease.cancel();
  }, []);

  const beginNodeResize = useCallback((id: number) => {
    if (isNodeResizeInProgress()) cancelNodeResize();
    if (isNodeOpBlocked()) return;
    const current = getCurrentState();
    if (!assertNodesEditable([id], current.nodes).ok) return;
    const lease = beginMoveHistory();
    resizeSessionRef.current = {
      nodeId: id,
      lease,
      startNodes: current.nodes,
    };
  }, [
    beginMoveHistory,
    cancelNodeResize,
    getCurrentState,
    isNodeOpBlocked,
    isNodeResizeInProgress,
  ]);

  const previewNodeResize = useCallback((
    id: number,
    next: Pick<Node, "x" | "y" | "width" | "height">,
  ) => {
    const session = resizeSessionRef.current;
    if (session === null || !session.lease.isActive()) {
      resizeSessionRef.current = null;
      return;
    }
    if (session.nodeId !== id) {
      cancelNodeResize();
      return;
    }
    const current = getCurrentState();
    if (!current.nodes.some((node) => node.id === id)) {
      cancelNodeResize();
      return;
    }
    const replaced = replaceNodeRect(current.nodes, id, next);
    if (replaced === null) return;
    if (!applyNonStructuralPreview(() => replaced)) {
      cancelNodeResize();
    }
  }, [applyNonStructuralPreview, cancelNodeResize, getCurrentState]);

  const commitNodeResize = useCallback((
    id: number,
    next: Pick<Node, "x" | "y" | "width" | "height">,
  ): boolean => {
    const session = resizeSessionRef.current;
    if (session === null) return false;
    if (!session.lease.isActive()) {
      resizeSessionRef.current = null;
      return false;
    }
    if (session.nodeId !== id) {
      cancelNodeResize();
      return false;
    }
    if (isNodeOpBlocked()) {
      cancelNodeResize();
      return false;
    }
    const current = getCurrentState();
    if (!current.nodes.some((node) => node.id === id)) {
      cancelNodeResize();
      return false;
    }

    // 純計算は domain、副作用は preview + lease finish のみ（lease 中の commit=applyTreeChange は
    // 履歴を二重に積むため使わない。layout 込み結果を preview してから finish＝1 Undo）
    const committed = resolveNodeResizeCommit({
      startNodes: session.startNodes,
      id,
      next,
      layoutMode: current.layoutMode,
      layoutOptions: resolveLayoutNodeForestOptions(layoutContextFromState(current)),
    });
    if (committed === null) {
      cancelNodeResize();
      return false;
    }
    if (!applyNonStructuralPreview(() => committed)) {
      cancelNodeResize();
      return false;
    }

    if (session.lease.isActive()) session.lease.finish();
    resizeSessionRef.current = null;
    return true;
  }, [
    applyNonStructuralPreview,
    cancelNodeResize,
    getCurrentState,
    isNodeOpBlocked,
  ]);

  return {
    beginNodeResize,
    previewNodeResize,
    commitNodeResize,
    cancelNodeResize,
    isNodeResizeInProgress,
  };
}
