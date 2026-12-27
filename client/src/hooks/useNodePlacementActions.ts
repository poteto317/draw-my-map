import { useCallback } from "react";
import { applyManualPositionIfUnlocked } from "@/hooks/applyManualPositionIfUnlocked";
import type { NodeChange, TreeChange } from "@/hooks/useNodeLayoutState";
import { moveNodeSubtree } from "@/domain/nodes/nodeTree";
import {
  applySetNodeLayoutPinned,
  movePinnedNodeCoordinate,
  type SetNodeLayoutPinnedResult,
} from "@/domain/nodes/nodeLayoutPinned";
import { applyNodePositionUpdates } from "@/domain/nodes/selectionLayoutShared";
import type { BranchLayoutDirection } from "@/types/branchLayout";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { LayoutStyle } from "@/types/layoutStyle";
import type { Node } from "@/types/node";
import type { TreeDirection } from "@/types/treeDirection";

export type UseNodePlacementActionsReturn = {
  // 手動配置での座標一括確定。layoutMode が auto のときは false
  commitManualNodes: (nextNodes: Node[]) => boolean;
  moveNode: (id: number, x: number, y: number) => void;
  setTreeDirection: (direction: TreeDirection) => void;
  setLayoutSpacing: (spacing: LayoutSpacing) => void;
  // レイアウト様式。auto なら即リレイアウト 1 Undo。関連線／グループ選択中は拒否
  setLayoutStyle: (style: LayoutStyle) => void;
  // 位置固定の付与／解除。auto なら即リレイアウト（1 Undo）。locked は拒否
  setNodeLayoutPinned: (
    nodeId: number,
    pinned: boolean,
  ) => { ok: true } | { ok: false; reason: "locked" | "node-missing" | "invalid" | "placement-failed" };
  // 枝方向の設定／null＝文書の既定に戻す。auto+orthogonal なら即リレイアウト。locked は拒否
  setBranchLayout: (
    nodeId: number,
    direction: BranchLayoutDirection | null,
  ) => { ok: true } | { ok: false; reason: "locked" | "node-missing" | "invalid" | "placement-failed" };
  // auto+ピンの座標ドラッグ（当該ノードのみ）。子孫は追従しない
  movePinnedNode: (id: number, x: number, y: number) => boolean;
  // ピンドラッグ終了後の再配置（履歴グループ内）。成功時 true
  finalizePinnedNodeMove: () => boolean;
};

// apply* は呼び出し側のガードで包んだもの。残りは包まれていないので、各操作の先頭で isNodeMutationBlocked を確かめる
type UseNodePlacementActionsArgs = {
  applyManualMove: (update: NodeChange) => boolean;
  applyTreeChange: (update: TreeChange) => boolean;
  applyPinnedCoordinateMove: (update: NodeChange) => boolean;
  isNodeMutationBlocked: () => boolean;
  relayoutAfterPinnedMove: () => boolean;
} & Pick<
  UseNodePlacementActionsReturn,
  "setTreeDirection" | "setLayoutSpacing" | "setLayoutStyle" | "setBranchLayout"
>;

export function useNodePlacementActions({
  applyManualMove,
  applyTreeChange,
  applyPinnedCoordinateMove,
  isNodeMutationBlocked,
  setTreeDirection: setTreeDirectionRaw,
  setLayoutSpacing: setLayoutSpacingRaw,
  setLayoutStyle: setLayoutStyleRaw,
  setBranchLayout: setBranchLayoutRaw,
  relayoutAfterPinnedMove: relayoutAfterPinnedMoveRaw,
}: UseNodePlacementActionsArgs): UseNodePlacementActionsReturn {
  const commitManualNodes = useCallback((nextNodes: Node[]) => (
    applyManualPositionIfUnlocked(applyManualMove, (currentNodes) => {
      const updates = new Map<number, { x: number; y: number }>();
      for (const node of nextNodes) {
        updates.set(node.id, { x: node.x, y: node.y });
      }
      return applyNodePositionUpdates(currentNodes, updates);
    })
  ), [applyManualMove]);

  const moveNode = useCallback((id: number, x: number, y: number) => {
    applyManualPositionIfUnlocked(applyManualMove, (currentNodes) => (
      moveNodeSubtree(currentNodes, id, x, y)
    ));
  }, [applyManualMove]);

  const setNodeLayoutPinned = useCallback((nodeId: number, pinned: boolean) => {
    // 包まれた applyTreeChange でも拒まれるが、理由を placement-failed でなく invalid にするため先に確かめる
    if (isNodeMutationBlocked()) return { ok: false, reason: "invalid" } as const;
    let rejectReason: Exclude<SetNodeLayoutPinnedResult, { ok: true }>["reason"] | null = null;
    const applied = applyTreeChange((currentNodes) => {
      const planned = applySetNodeLayoutPinned(currentNodes, nodeId, pinned);
      if (!planned.ok) {
        rejectReason = planned.reason;
        return null;
      }
      return planned.nodes;
    });
    if (applied) return { ok: true } as const;
    if (rejectReason === "unchanged") return { ok: true } as const;
    if (rejectReason === "locked" || rejectReason === "node-missing") {
      return { ok: false, reason: rejectReason } as const;
    }
    return { ok: false, reason: "placement-failed" } as const;
  }, [applyTreeChange, isNodeMutationBlocked]);

  const setTreeDirection = useCallback((direction: TreeDirection) => {
    if (isNodeMutationBlocked()) return;
    setTreeDirectionRaw(direction);
  }, [isNodeMutationBlocked, setTreeDirectionRaw]);

  const setLayoutSpacing = useCallback((spacing: LayoutSpacing) => {
    if (isNodeMutationBlocked()) return;
    setLayoutSpacingRaw(spacing);
  }, [isNodeMutationBlocked, setLayoutSpacingRaw]);

  const setLayoutStyle = useCallback((style: LayoutStyle) => {
    if (isNodeMutationBlocked()) return;
    setLayoutStyleRaw(style);
  }, [isNodeMutationBlocked, setLayoutStyleRaw]);

  const setBranchLayout = useCallback((
    nodeId: number,
    direction: BranchLayoutDirection | null,
  ) => {
    if (isNodeMutationBlocked()) return { ok: false, reason: "invalid" } as const;
    return setBranchLayoutRaw(nodeId, direction);
  }, [isNodeMutationBlocked, setBranchLayoutRaw]);

  const movePinnedNode = useCallback((id: number, x: number, y: number) => (
    applyPinnedCoordinateMove((currentNodes) => movePinnedNodeCoordinate(currentNodes, id, x, y))
  ), [applyPinnedCoordinateMove]);

  const finalizePinnedNodeMove = useCallback(() => {
    if (isNodeMutationBlocked()) return false;
    return relayoutAfterPinnedMoveRaw();
  }, [isNodeMutationBlocked, relayoutAfterPinnedMoveRaw]);

  return {
    commitManualNodes,
    moveNode,
    setTreeDirection,
    setLayoutSpacing,
    setLayoutStyle,
    setNodeLayoutPinned,
    setBranchLayout,
    movePinnedNode,
    finalizePinnedNodeMove,
  };
}
