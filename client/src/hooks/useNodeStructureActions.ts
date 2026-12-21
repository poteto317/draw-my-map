import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { StateChange, TreeChange } from "@/hooks/useNodeLayoutState";
import type { AllocateNodeIds } from "@/domain/nodes/nodeSubtreeInsertion";
import { pruneMissing, selectOnly, type NodeSelectionState } from "@/domain/selection/nodeSelection";
import { assertNodesEditable } from "@/domain/nodes/nodeEditLock";
import {
  createChildNode,
  createRootNode,
  createSiblingNode,
} from "@/domain/nodes/nodePlacement";
import {
  collectSubtreeIds,
  connectNodeTree,
} from "@/domain/nodes/nodeTree";
import {
  pruneAfterRemovedNodeIds,
  rewriteAfterNodeMerge,
} from "@/domain/map/relationGroupLifecycle";
import {
  pruneBranchLayoutsAfterRemovedNodeIds,
  rewriteBranchLayoutsAfterNodeMerge,
} from "@/domain/map/branchLayoutLifecycle";
import {
  reorderSiblingByRequest,
  type ReorderSiblingResult,
  type SiblingReorderRequest,
} from "@/domain/nodes/nodeSiblingOrder";
import {
  changeNodeIndent as computeNodeIndent,
  type ChangeNodeIndentResult,
  type NodeIndentDirection,
} from "@/domain/nodes/nodeIndent";
import { deleteNodeOnly as computeNodeOnlyDeletion, type DeleteNodeOnlyResult } from "@/domain/nodes/nodeOnlyDeletion";
import {
  resolveLayoutNodeForestOptions,
  resolveLayoutSpacing,
} from "@/domain/nodes/nodeMapLayoutContext";
import { applyStateChangeWithOutcome } from "@/hooks/stateChangeOutcome";
import { applyTreeChangeWithOutcome } from "@/hooks/treeChangeOutcome";
import { insertParentNode as computeParentInsertion, type InsertParentNodeResult } from "@/domain/nodes/nodeParentInsertion";
import {
  isSameNodeMergePlan,
  mergeNodes as computeNodeMerge,
  planNodeMerge,
  type MergeNodesResult,
  type NodeMergePlan,
} from "@/domain/nodes/nodeMerge";
import {
  isSameNodeSplitPlan,
  planNodeSplit,
  splitNode as computeNodeSplit,
  type NodeSplitPlan,
  type SplitNodeResult,
} from "@/domain/nodes/nodeSplit";
import {
  moveNodeBranch,
  type BranchMoveFailureReason,
} from "@/domain/nodes/nodeBranchMove";
import type { Node } from "@/types/node";
import type { NodeMapState } from "@/types/nodeMapState";

export type MoveBranchResult =
  | { ok: true; rootId: number }
  | { ok: false; reason: BranchMoveFailureReason };

export type UseNodeStructureActionsReturn = {
  addNode: (x: number, y: number) => number;
  addChildNode: (parentId: number) => number | null;
  addSiblingNode: (nodeId: number) => number | null;
  connectNodes: (parentId: number, childId: number) => boolean;
  // 見えている兄弟の中で並べ替える。applyTreeChange を1回だけ呼び、選択と documentRevision は変えない。失敗時は何も変えない
  reorderSibling: (
    nodeId: number,
    request: SiblingReorderRequest,
    visibleNodeIds: ReadonlySet<number>,
  ) => ReorderSiblingResult;
  // 見えている直前の兄弟の子にする／親の兄弟にする。applyTreeChange を1回だけ呼び、選択と documentRevision は変えない。失敗時は何も変えない
  changeNodeIndent: (
    nodeId: number,
    direction: NodeIndentDirection,
    visibleNodeIds: ReadonlySet<number>,
  ) => ChangeNodeIndentResult;
  // nodeId のノードと親の間に新しいノードを入れる。applyTreeChange を1回だけ呼び、成功時は新しいノードを選択する。
  // documentRevision は変えない。失敗時は何も変えない
  insertParentNode: (
    nodeId: number,
    visibleNodeIds: ReadonlySet<number>,
  ) => InsertParentNodeResult;
  // 最新の状態から計画を作り直し、expected（確認の時点の計画）と違えば何も変えず plan-changed を返す。
  // 成功時は applyTreeChange を1回だけ呼び、選択と documentRevision は変えない。新しい ID は計画が通った後に採番する
  splitNode: (
    nodeId: number,
    separator: string,
    visibleNodeIds: ReadonlySet<number>,
    expected: NodeSplitPlan,
  ) => SplitNodeResult;
  // 最新の状態から計画を作り直し、expected と違えば何も変えず plan-changed を返す。
  // 成功時は applyStateChange を1回だけ呼び、残したノードだけを選択する。documentRevision は変えない。
  // currentMapId は統合するノード（残すノード・吸収されるノード）を指すマップ間リンクを除くために使う（expected と同じ ID で計画する）
  mergeNodes: (
    ids: readonly number[],
    primaryId: number | null,
    joiner: string,
    visibleNodeIds: ReadonlySet<number>,
    expected: NodeMergePlan,
    currentMapId: string,
  ) => MergeNodesResult;
  moveBranch: (rootId: number, parentId: number | null) => MoveBranchResult;
  deleteNode: (id: number) => void;
  deleteNodeOnly: (nodeId: number, visibleNodeIds: ReadonlySet<number>) => DeleteNodeOnlyResult;
};

type StructureActionsInput = {
  getCurrentState: () => NodeMapState;
  applyTreeChange: (update: TreeChange) => boolean;
  applyStateChange: (update: StateChange) => boolean;
  allocateEntityIds: AllocateNodeIds;
  setSelection: Dispatch<SetStateAction<NodeSelectionState>>;
};

export function useNodeStructureActions({
  getCurrentState,
  applyTreeChange,
  applyStateChange,
  allocateEntityIds,
  setSelection,
}: StructureActionsInput): UseNodeStructureActionsReturn {
  const addNode = useCallback((x: number, y: number) => {
    let id!: number;
    applyTreeChange((currentNodes) => {
      id = allocateEntityIds(currentNodes, 1)[0]!;
      return [...currentNodes, createRootNode(id, x, y)];
    });
    return id;
  }, [allocateEntityIds, applyTreeChange]);

  // 基点のノード（子なら親、兄弟なら元のノード）から1つ作って追加し、作ったノードを選択してそのIDを返す。
  // 基点が無い・作れないときは何も変えずに null を返す。ID は確定時点の最新の配列から採番する
  const addNodeFromAnchor = useCallback((
    anchorId: number,
    createNode: (
      currentNodes: readonly Node[],
      anchorId: number,
      id: number,
      spacing: ReturnType<typeof resolveLayoutSpacing>,
    ) => Node | null,
  ) => {
    let createdId: number | null = null;
    const applied = applyTreeChange((currentNodes, _mode, layout) => {
      if (!assertNodesEditable([anchorId], currentNodes).ok) return null;
      const id = allocateEntityIds(currentNodes, 1)[0]!;
      const spacing = resolveLayoutSpacing(layout);
      const created = createNode(currentNodes, anchorId, id, spacing);
      if (!created) return null;

      createdId = id;
      return [...currentNodes, created];
    });
    if (!applied || createdId === null) return null;

    setSelection(selectOnly(createdId));
    return createdId;
  }, [allocateEntityIds, applyTreeChange, setSelection]);

  const addChildNode = useCallback((parentId: number) => (
    addNodeFromAnchor(parentId, (nodes, parent, id, spacing) => createChildNode(nodes, parent, id, spacing))
  ), [addNodeFromAnchor]);

  const addSiblingNode = useCallback((nodeId: number) => (
    addNodeFromAnchor(
      nodeId,
      (nodes, anchor, id, spacing) => createSiblingNode(nodes, anchor, id, spacing),
    )
  ), [addNodeFromAnchor]);

  const connectNodes = useCallback((parentId: number, childId: number) => {
    const applied = applyTreeChange((currentNodes) => (
      connectNodeTree(currentNodes, parentId, childId)
    ));
    if (!applied) return false;

    setSelection(selectOnly(childId));
    return true;
  }, [applyTreeChange, setSelection]);

  const reorderSibling = useCallback((
    nodeId: number,
    request: SiblingReorderRequest,
    visibleNodeIds: ReadonlySet<number>,
  ): ReorderSiblingResult => (
    applyTreeChangeWithOutcome<ReorderSiblingResult>(applyTreeChange, (currentNodes, mode) => {
      const reordered = reorderSiblingByRequest(currentNodes, nodeId, request, visibleNodeIds, mode);
      if (!reordered.ok) return { nodes: null, outcome: reordered };
      const { nodes, ...position } = reordered;
      return { nodes, outcome: position };
    })
  ), [applyTreeChange]);

  // 新しい親は描画時の配列ではなく、確定時点の最新の配列から解決する。
  // 上げ下げは編集中の折りたたみや通知を保つため、documentRevision を上げない
  const changeNodeIndent = useCallback((
    nodeId: number,
    direction: NodeIndentDirection,
    visibleNodeIds: ReadonlySet<number>,
  ): ChangeNodeIndentResult => (
    applyTreeChangeWithOutcome<ChangeNodeIndentResult>(applyTreeChange, (currentNodes, mode, layout) => {
      const changed = computeNodeIndent(
        currentNodes,
        nodeId,
        direction,
        visibleNodeIds,
        mode,
        resolveLayoutSpacing(layout),
      );
      if (!changed.ok) return { nodes: null, outcome: changed };
      const { nodes, ...summary } = changed;
      return { nodes, outcome: summary };
    })
  ), [applyTreeChange]);

  // 新しい ID は確定時点の最新の配列から採番する。確定しなかった ID は欠番のままにする。
  // 挿入は編集中の折りたたみや通知を保つため、documentRevision を上げない
  const insertParentNode = useCallback((
    nodeId: number,
    visibleNodeIds: ReadonlySet<number>,
  ): InsertParentNodeResult => {
    const settled = applyTreeChangeWithOutcome<InsertParentNodeResult>(applyTreeChange, (currentNodes, mode, layout) => {
      const id = allocateEntityIds(currentNodes, 1)[0]!;
      const inserted = computeParentInsertion(
        currentNodes,
        nodeId,
        id,
        visibleNodeIds,
        mode,
        resolveLayoutSpacing(layout),
      );
      if (!inserted.ok) return { nodes: null, outcome: inserted };
      const { nodes, ...summary } = inserted;
      return { nodes, outcome: summary };
    });
    if (settled.ok) setSelection(selectOnly(settled.insertedId));
    return settled;
  }, [allocateEntityIds, applyTreeChange, setSelection]);

  // 計画は描画時の配列ではなく、確定時点の最新の配列から作り直す。新しい ID は計画が通った後にまとめて 1 回採番し、
  // 自動配置の失敗などで確定しなかった ID は欠番のままにする（allocator を巻き戻さない）。
  // 分割は編集中の折りたたみや通知を保つため、選択と documentRevision を変えない
  const splitNode = useCallback((
    nodeId: number,
    separator: string,
    visibleNodeIds: ReadonlySet<number>,
    expected: NodeSplitPlan,
  ): SplitNodeResult => (
    applyTreeChangeWithOutcome<SplitNodeResult>(applyTreeChange, (currentNodes) => {
      const fresh = planNodeSplit(currentNodes, nodeId, separator, visibleNodeIds);
      if (!fresh.ok) return { nodes: null, outcome: fresh };
      if (!isSameNodeSplitPlan(fresh, expected)) return { nodes: null, outcome: { ok: false, reason: "plan-changed" } };

      const newNodeIds = allocateEntityIds(currentNodes, fresh.fragments.length - 1);
      const split = computeNodeSplit(currentNodes, nodeId, separator, newNodeIds, visibleNodeIds);
      if (!split.ok) return { nodes: null, outcome: split };
      return { nodes: split.nodes, outcome: { ok: true, insertedIds: split.insertedIds } };
    })
  ), [allocateEntityIds, applyTreeChange]);

  // 統合は成功したら、残したノードだけを選択する。選択に残った吸収されるノードの ID は、ここで置き換わる
  const mergeNodes = useCallback((
    ids: readonly number[],
    primaryId: number | null,
    joiner: string,
    visibleNodeIds: ReadonlySet<number>,
    expected: NodeMergePlan,
    currentMapId: string,
  ): MergeNodesResult => {
    const settled = applyStateChangeWithOutcome<MergeNodesResult>(applyStateChange, (current) => {
      const fresh = planNodeMerge(current.nodes, ids, primaryId, joiner, visibleNodeIds, currentMapId);
      if (!fresh.ok) return { state: null, outcome: fresh };
      if (!isSameNodeMergePlan(fresh, expected)) {
        return { state: null, outcome: { ok: false, reason: "plan-changed" } };
      }

      const merged = computeNodeMerge(
        current.nodes,
        ids,
        primaryId,
        joiner,
        visibleNodeIds,
        current.layoutMode,
        currentMapId,
      );
      if (!merged.ok) return { state: null, outcome: merged };
      const rewritten = rewriteAfterNodeMerge(
        merged.survivorId,
        merged.absorbedIds,
        current.relations,
        current.groups,
      );
      const rewrittenBranchLayouts = rewriteBranchLayoutsAfterNodeMerge(
        merged.survivorId,
        merged.absorbedIds,
        current.branchLayouts,
      );
      return {
        state: {
          ...current,
          nodes: merged.nodes,
          relations: rewritten.relations,
          groups: rewritten.groups,
          branchLayouts: rewrittenBranchLayouts,
        },
        outcome: { ok: true, survivorId: merged.survivorId, absorbedCount: merged.absorbedIds.length },
      };
    });
    if (settled.ok) setSelection(selectOnly(settled.survivorId));
    return settled;
  }, [applyStateChange, setSelection]);

  const moveBranch = useCallback((rootId: number, parentId: number | null): MoveBranchResult => {
    const settled = applyTreeChangeWithOutcome<MoveBranchResult>(applyTreeChange, (currentNodes, mode, layout) => {
      const spacing = resolveLayoutSpacing(layout);
      const layoutOptions = resolveLayoutNodeForestOptions(layout);
      const moved = moveNodeBranch(currentNodes, rootId, parentId, mode, spacing, layoutOptions);
      if (!moved.ok) return { nodes: null, outcome: moved };
      return { nodes: moved.nodes, outcome: { ok: true, rootId: moved.rootId } };
    });
    if (settled.ok) setSelection(selectOnly(settled.rootId));
    return settled;
  }, [applyTreeChange, setSelection]);

  // 最新の全ノードから候補を一度だけ確定し、成功した削除対象だけ選択解除する。
  const deleteNodeOnly = useCallback((
    nodeId: number,
    visibleNodeIds: ReadonlySet<number>,
  ): DeleteNodeOnlyResult => {
    const settled = applyStateChangeWithOutcome<DeleteNodeOnlyResult>(applyStateChange, (current) => {
      const deleted = computeNodeOnlyDeletion(
        current.nodes,
        nodeId,
        visibleNodeIds,
        current.layoutMode,
      );
      if (!deleted.ok) return { state: null, outcome: deleted };
      const pruned = pruneAfterRemovedNodeIds(current.relations, current.groups, [deleted.deletedId]);
      const prunedBranchLayouts = pruneBranchLayoutsAfterRemovedNodeIds(
        current.branchLayouts,
        [deleted.deletedId],
      );
      return {
        state: {
          ...current,
          nodes: deleted.nodes,
          relations: pruned.relations,
          groups: pruned.groups,
          branchLayouts: prunedBranchLayouts,
        },
        outcome: { ok: true, deletedId: deleted.deletedId },
      };
    });
    if (settled.ok) {
      const remaining = getCurrentState().nodes;
      const remainingIds = new Set(remaining.map((node) => node.id));
      const orderedNodeIds = remaining.map((node) => node.id);
      setSelection((prev) => pruneMissing(prev, remainingIds, orderedNodeIds));
    }
    return settled;
  }, [applyStateChange, getCurrentState, setSelection]);

  const deleteNode = useCallback((id: number) => {
    const applied = applyStateChange((current) => {
      const subtreeIds = collectSubtreeIds(current.nodes, id);
      if (!assertNodesEditable([...subtreeIds], current.nodes).ok) return null;
      const nextNodes = current.nodes.filter((node) => !subtreeIds.has(node.id));
      const pruned = pruneAfterRemovedNodeIds(current.relations, current.groups, [...subtreeIds]);
      const prunedBranchLayouts = pruneBranchLayoutsAfterRemovedNodeIds(
        current.branchLayouts,
        [...subtreeIds],
      );
      return {
        ...current,
        nodes: nextNodes,
        relations: pruned.relations,
        groups: pruned.groups,
        branchLayouts: prunedBranchLayouts,
      };
    });
    if (!applied) return;

    const remaining = getCurrentState().nodes;
    const remainingIds = new Set(remaining.map((node) => node.id));
    const orderedNodeIds = remaining.map((node) => node.id);
    setSelection((prev) => pruneMissing(prev, remainingIds, orderedNodeIds));
  }, [applyStateChange, getCurrentState, setSelection]);

  return {
    addNode,
    addChildNode,
    addSiblingNode,
    connectNodes,
    reorderSibling,
    changeNodeIndent,
    insertParentNode,
    splitNode,
    mergeNodes,
    moveBranch,
    deleteNode,
    deleteNodeOnly,
  };
}
