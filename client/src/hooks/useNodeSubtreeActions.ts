import { useCallback } from "react";
import type { StateChange, TreeChange } from "@/hooks/useNodeLayoutState";
import type { NodeIdAllocator } from "@/domain/nodes/nodeIdAllocator";
import { selectOnly, type NodeSelectionState } from "@/domain/selection/nodeSelection";
import { duplicateNodeSubtree } from "@/domain/nodes/nodeSubtreeDuplication";
import {
  type AllocateNodeIds,
  insertNodeSubtree,
  type SubtreeInsertionResult,
} from "@/domain/nodes/nodeSubtreeInsertion";
import {
  type ForestInsertionFailureReason,
  type ForestInsertionTarget,
  type ForestItem,
  insertNodeForest,
} from "@/domain/nodes/nodeForestInsertion";
import {
  encodeSubtreeClipboard,
  type SubtreeClipboardData,
  type SubtreeClipboardResult,
} from "@/domain/clipboard/subtreeClipboardCodec";
import {
  copyClosedRelationGroups,
  mergeRelationGroupSlices,
} from "@/domain/map/relationGroupLifecycle";
import {
  appendBranchLayouts,
  remapClosedBranchLayouts,
} from "@/domain/map/branchLayoutLifecycle";
import {
  resolveLayoutNodeForestOptions,
  resolveLayoutSpacing,
} from "@/domain/nodes/nodeMapLayoutContext";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { NodeMapState } from "@/types/nodeMapState";

export type InsertForestResult =
  | { ok: true; rootId: number; count: number }
  | { ok: false; reason: ForestInsertionFailureReason };

export type UseNodeSubtreeActionsReturn = {
  // 成功時は複製根のIDを返して選択する。対象不在・配置不能・自動配置失敗ではnullを返し何も変えない
  duplicateSubtree: (sourceId: number) => number | null;
  // 最新の状態から枝を専用形式の文字列にする。ノード・選択・履歴は変えない
  copySubtree: (sourceId: number) => SubtreeClipboardResult<string>;
  // dataはdecodeSubtreeClipboardの成功値。選択に依存せず独立した枝として追加し、成功時は新しい根のIDを返して選択する。
  // 配置不能・自動配置失敗ではnullを返し何も変えない
  pasteSubtree: (data: SubtreeClipboardData) => number | null;
  // 任意の部分木を targetParentId（null なら新ルート）へ挿入する。成功時は新しい根の ID を返して選択する
  insertSubtree: (
    sources: readonly Node[],
    sourceRootId: number,
    targetParentId: number | null,
  ) => number | null;
  // 箇条書きの項目を森として1回の操作で追加し、成功時は最初の根を選択する。失敗時は理由を返し何も変えない
  insertForest: (items: readonly ForestItem[], target: ForestInsertionTarget) => InsertForestResult;
};

type SubtreeActionsInput = {
  getCurrentState: () => NodeMapState;
  isNodeOpBlocked: () => boolean;
  applyTreeChange: (update: TreeChange) => boolean;
  applyStateChange: (update: StateChange) => boolean;
  nodeIdAllocator: NodeIdAllocator;
  allocateEntityIds: AllocateNodeIds;
  setSelection: (selection: NodeSelectionState) => void;
};

export function useNodeSubtreeActions({
  getCurrentState,
  isNodeOpBlocked,
  applyTreeChange,
  applyStateChange,
  nodeIdAllocator,
  allocateEntityIds,
  setSelection,
}: SubtreeActionsInput): UseNodeSubtreeActionsReturn {
  // 枝や森を挿入する1回の構造変更を適用し、成功時は新しい根（森では最初の根）を選択してそのIDを返す。
  // 採番済みで確定しなかったIDは欠番のままにし、allocatorを巻き戻さない
  const applySubtreeInsertion = useCallback((
    insert: (
      currentNodes: readonly Node[],
      mode: NodeLayoutMode,
      allocateIds: AllocateNodeIds,
      spacing: ReturnType<typeof resolveLayoutSpacing>,
      layoutOptions: ReturnType<typeof resolveLayoutNodeForestOptions>,
    ) => SubtreeInsertionResult | null,
  ) => {
    let insertedRootId: number | null = null;
    const applied = applyTreeChange((currentNodes, mode, layout) => {
      const spacing = resolveLayoutSpacing(layout);
      const layoutOptions = resolveLayoutNodeForestOptions(layout);
      const inserted = insert(
        currentNodes,
        mode,
        (occupied, count) => allocateEntityIds(occupied, count),
        spacing,
        layoutOptions,
      );
      if (!inserted) return null;

      insertedRootId = inserted.rootId;
      return inserted.nodes;
    });
    if (!applied || insertedRootId === null) return null;

    setSelection(selectOnly(insertedRootId));
    return insertedRootId;
  }, [allocateEntityIds, applyTreeChange, setSelection]);

  // 閉じた relation/group も新 entity ID で写す（pasteSubtree と同型）
  const duplicateSubtree = useCallback((sourceId: number) => {
    let insertedRootId: number | null = null;
    const applied = applyStateChange((current, layout) => {
      const spacing = resolveLayoutSpacing(layout);
      const inserted = duplicateNodeSubtree(
        current.nodes,
        sourceId,
        current.layoutMode,
        (occupied, count) => nodeIdAllocator.nextAvailableEntityIds(
          { nodes: [...occupied], relations: current.relations, groups: current.groups },
          count,
        ),
        spacing,
      );
      if (!inserted) return null;
      insertedRootId = inserted.rootId;

      const remapped = copyClosedRelationGroups(
        current.relations,
        current.groups,
        inserted.nodeIdMapping,
        { nodes: [...inserted.nodes], relations: current.relations, groups: current.groups },
        (state, count) => nodeIdAllocator.nextAvailableEntityIds(state, count),
      );
      const merged = mergeRelationGroupSlices(current, remapped);
      const remappedBranchLayouts = remapClosedBranchLayouts(
        current.branchLayouts,
        inserted.nodeIdMapping,
      );
      return {
        ...current,
        nodes: inserted.nodes,
        relations: merged.relations,
        groups: merged.groups,
        branchLayouts: appendBranchLayouts(current.branchLayouts, remappedBranchLayouts),
      };
    });
    if (!applied || insertedRootId === null) return null;
    setSelection(selectOnly(insertedRootId));
    return insertedRootId;
  }, [applyStateChange, nodeIdAllocator, setSelection]);

  const copySubtree = useCallback((sourceId: number) => {
    if (isNodeOpBlocked()) return { ok: false, reason: "invalid" } as const;
    const state = getCurrentState();
    return encodeSubtreeClipboard(state.nodes, sourceId, {
      relations: state.relations,
      groups: state.groups,
      branchLayouts: state.branchLayouts,
    });
  }, [getCurrentState, isNodeOpBlocked]);

  const pasteSubtree = useCallback((data: SubtreeClipboardData) => {
    let insertedRootId: number | null = null;
    const applied = applyStateChange((current, layout) => {
      const spacing = resolveLayoutSpacing(layout);
      const inserted = insertNodeSubtree(
        current.nodes,
        data.nodes,
        data.rootId,
        null,
        current.layoutMode,
        (occupied, count) => nodeIdAllocator.nextAvailableEntityIds(
          { nodes: [...occupied], relations: current.relations, groups: current.groups },
          count,
        ),
        "paste",
        spacing,
      );
      if (!inserted) return null;
      insertedRootId = inserted.rootId;

      const remapped = copyClosedRelationGroups(
        data.relations,
        data.groups,
        inserted.nodeIdMapping,
        { nodes: [...inserted.nodes], relations: current.relations, groups: current.groups },
        (state, count) => nodeIdAllocator.nextAvailableEntityIds(state, count),
      );
      const merged = mergeRelationGroupSlices(current, remapped);
      const remappedBranchLayouts = remapClosedBranchLayouts(
        data.branchLayouts,
        inserted.nodeIdMapping,
      );
      return {
        ...current,
        nodes: inserted.nodes,
        relations: merged.relations,
        groups: merged.groups,
        branchLayouts: appendBranchLayouts(current.branchLayouts, remappedBranchLayouts),
      };
    });
    if (!applied || insertedRootId === null) return null;
    setSelection(selectOnly(insertedRootId));
    return insertedRootId;
  }, [applyStateChange, nodeIdAllocator, setSelection]);

  // 部品挿入など、任意の部分木を targetParentId（null なら新ルート）へ挿入する
  const insertSubtree = useCallback((
    sources: readonly Node[],
    sourceRootId: number,
    targetParentId: number | null,
  ) => (
    applySubtreeInsertion((currentNodes, mode, allocateIds, spacing) => (
      insertNodeSubtree(
        currentNodes,
        sources,
        sourceRootId,
        targetParentId,
        mode,
        allocateIds,
        "paste",
        spacing,
      )
    ))
  ), [applySubtreeInsertion]);

  const insertForest = useCallback((
    items: readonly ForestItem[],
    target: ForestInsertionTarget,
  ): InsertForestResult => {
    let failureReason: ForestInsertionFailureReason | null = null;
    const rootId = applySubtreeInsertion((currentNodes, mode, allocateIds, spacing, layoutOptions) => {
      const inserted = insertNodeForest(
        currentNodes,
        items,
        target,
        mode,
        allocateIds,
        spacing,
        layoutOptions,
      );
      if (!inserted.ok) {
        failureReason = inserted.reason;
        return null;
      }
      return {
        nodes: inserted.nodes,
        rootId: inserted.rootIds[0]!,
        nodeIdMapping: new Map(),
      };
    });
    // 候補を作れた後に失敗するのは、全体の自動配置だけ
    if (rootId === null) return { ok: false, reason: failureReason ?? "placement-failed" };
    return { ok: true, rootId, count: items.length };
  }, [applySubtreeInsertion]);

  return {
    duplicateSubtree,
    copySubtree,
    pasteSubtree,
    insertSubtree,
    insertForest,
  };
}
