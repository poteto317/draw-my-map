import { useNodeStructureActions, type UseNodeStructureActionsReturn } from "@/hooks/useNodeStructureActions";
import { useNodeSubtreeActions, type UseNodeSubtreeActionsReturn } from "@/hooks/useNodeSubtreeActions";
import { useNodeAttributeActions, type UseNodeAttributeActionsReturn } from "@/hooks/useNodeAttributeActions";
import { useState, useCallback, useMemo } from "react";
import { moveNodeSubtree } from "@/domain/nodes/nodeTree";
import {
  createNodeIdAllocator,
  type NodeIdAllocator,
} from "@/domain/nodes/nodeIdAllocator";
import type { BranchLayoutDirection } from "@/types/branchLayout";
import type { MapCanvasSelection } from "@/types/mapCanvasSelection";
import type { MapRelation } from "@/types/mapRelation";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
import {
  lockSubtree,
  toggleNodeLock,
  unlockSubtree,
} from "@/domain/nodes/nodeLockUpdate";
import {
  applySetNodeLayoutPinned,
  movePinnedNodeCoordinate,
  type SetNodeLayoutPinnedResult,
} from "@/domain/nodes/nodeLayoutPinned";
import { applyNodePositionUpdates } from "@/domain/nodes/selectionLayoutShared";
import { applyManualPositionIfUnlocked } from "@/hooks/applyManualPositionIfUnlocked";
import {
  layoutContextFromState,
  resolveLayoutNodeForestOptions,
} from "@/domain/nodes/nodeMapLayoutContext";
import { layoutNodesIfHeightsChanged } from "@/domain/nodes/layoutNodesIfChanged";
import {
  type CreateTourOutcome,
  type TourMutationOutcome,
  type TourStepOutcome,
  useMapTourActions,
} from "@/hooks/useMapTourActions";
import { useNodeResizeActions } from "@/hooks/useNodeResizeActions";
import {
  type LearnMutationOutcome,
  useMapLearnActions,
} from "@/hooks/useMapLearnActions";
import type { LearnMutationGuardInput, LearnSelectionGuardInput } from "@/domain/map/mapLearnGuards";
import { fitNodesHeightToLabels } from "@/domain/nodes/nodeLabelLayout";
import { MERGE_DEFAULT_SEPARATOR } from "@/domain/nodes/nodeSeparator";
import {
  applyAiProposals as computeAiProposalsApplication,
  summaryInputFingerprintOf,
  type AcceptedAiProposal,
  type AiProposalsApplyOutcome,
} from "@/domain/aiAssist/aiProposal";
import {
  applyAiStructureProposals as computeAiStructureProposalsApplication,
} from "@/domain/aiAssist/aiStructureProposalApply";
import { aiStructureInputFingerprintOf } from "@/domain/aiAssist/aiBranchInput";
import type {
  AcceptedAiStructureProposal,
  AiStructureApplyOutcome,
} from "@/domain/aiAssist/aiStructureProposal";
import type { MapHistoryGroupLease } from "@/domain/history/mapHistory";
import { useNodeLayoutState } from "@/hooks/useNodeLayoutState";
import {
  useRelationGroupActions,
  type AddGroupOutcome,
  type AddRelationOutcome,
  type RemoveGroupOutcome,
  type RemoveRelationOutcome,
  type UpdateGroupLabelOutcome,
  type UpdateRelationOutcome,
} from "@/hooks/useRelationGroupActions";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { NodeMapState } from "@/types/nodeMapState";
import type { LayoutSpacing } from "@/types/layoutSpacing";
import type { LayoutStyle } from "@/types/layoutStyle";
import type { TreeDirection } from "@/types/treeDirection";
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

export type { InsertForestResult } from "@/hooks/useNodeSubtreeActions";

export type { MoveBranchResult } from "@/hooks/useNodeStructureActions";

export type {
  AddRelationOutcome,
  RemoveRelationOutcome,
  UpdateRelationOutcome,
  AddGroupOutcome,
  RemoveGroupOutcome,
  UpdateGroupLabelOutcome,
  CreateTourOutcome,
  TourMutationOutcome,
  TourStepOutcome,
  LearnMutationOutcome,
};

type UseNodesReturn = UseNodeAttributeActionsReturn & UseNodeSubtreeActionsReturn & UseNodeStructureActionsReturn & {
  nodes: Node[];
  selectedNodeId: number | null;
  selectedNodeIds: readonly number[];
  /** キャンバス選択（ノード / 関連線 / グループ）。関連線・グループ選択時は nodes は空 */
  canvasSelection: MapCanvasSelection;
  layoutMode: NodeLayoutMode;
  treeDirection: NodeMapState["treeDirection"];
  layoutSpacing: NodeMapState["layoutSpacing"];
  layoutStyle: NodeMapState["layoutStyle"];
  branchLayouts: NodeMapState["branchLayouts"];
  relations: NodeMapState["relations"];
  groups: NodeMapState["groups"];
  tour: NodeMapState["tour"];
  learn: NodeMapState["learn"];
  revealLearnNode: (
    nodeId: number,
    guard: LearnSelectionGuardInput & { revealedNodeIds: ReadonlySet<number> },
  ) => LearnMutationOutcome;
  resetLearnProgress: (guard: LearnMutationGuardInput) => LearnMutationOutcome;
  replaceLearnCards: (cards: readonly import("@/types/mapLearn").MapReviewCard[]) => LearnMutationOutcome;
  generateLearnReviewCards: (guard: LearnMutationGuardInput) => LearnMutationOutcome;
  selectNode: (id: number | null) => void;
  selectRelation: (id: number) => void;
  selectGroup: (id: number) => void;
  restoreSelection: (selection: NodeSelectionState) => void;
  toggleNodeSelection: (id: number) => void;
  /** Shift範囲選択: アンカー〜target を現在の集合へ加算する（置換ではない。domain の `addRange`）。 */
  selectNodeRange: (targetId: number, visibleNodeIdsOrdered: readonly number[]) => void;
  setSelectionFromMarquee: (args: { mode: "replace" | "add"; ids: readonly number[] }) => void;
  clearSelection: () => void;
  /** 関連線／グループのキャンバス選択だけ外す（ノード選択は触らない）。アウトライン切替など */
  clearNonNodeSelection: () => void;
  pruneSelectionToVisible: (visibleNodeIds: ReadonlySet<number>) => void;
  // 既定 kind=related / directed=false。重複・locked・欠落は拒否
  addRelation: (fromId: number, toId: number) => AddRelationOutcome;
  removeRelation: (relationId: number) => RemoveRelationOutcome;
  // kind / directed 更新。重複・locked・欠落・無変更は拒否（履歴は成功時のみ）
  updateRelation: (
    relationId: number,
    patch: { kind?: MapRelation["kind"]; directed?: boolean },
  ) => UpdateRelationOutcome;
  // メンバー≥2。複数グループ所属可。locked 関与は拒否
  addGroup: (nodeIds: readonly number[], label?: string) => AddGroupOutcome;
  removeGroup: (groupId: number) => RemoveGroupOutcome;
  updateGroupLabel: (groupId: number, label: string) => UpdateGroupLabelOutcome;
  createTour: (title: string) => CreateTourOutcome;
  removeTour: () => TourMutationOutcome;
  setTourTitle: (title: string) => TourMutationOutcome;
  addTourStep: (snapshot: MapViewSnapshot, stepId?: string) => TourStepOutcome;
  removeTourStep: (stepId: string) => TourMutationOutcome;
  reorderTourStep: (fromIndex: number, toIndex: number) => TourMutationOutcome;
  overwriteTourStepSnapshot: (stepId: string, snapshot: MapViewSnapshot) => TourMutationOutcome;
  setTourStepCaption: (stepId: string, caption: string) => TourMutationOutcome;
  // AI の提案の採用分を適用する（Phase 32）。最新の状態から照合し、成功なら1操作として確定する（1 回の Undo）。
  // 古い・上限超過・変化なし・拒否（関連線の選択中など）は何も変えず理由を返す。documentRevision は変えない
  applyAiProposals: (accepted: readonly AcceptedAiProposal[]) => AiProposalsApplyOutcome;
  // AI の構造提案の採用分を適用する（Phase 33）。最新の状態から照合し、成功なら1操作として確定する（1 回の Undo）。
  applyAiStructureProposals: (
    accepted: readonly AcceptedAiStructureProposal[],
    visibleNodeIds: ReadonlySet<number>,
    currentMapId: string,
  ) => AiStructureApplyOutcome;
  // 手動配置での座標一括確定。layoutMode が auto のときは false
  commitManualNodes: (nextNodes: Node[]) => boolean;
  // 単一ノードの編集ロックを切り替え。1操作として確定する
  toggleNodeEditLock: (nodeId: number) => boolean;
  // 部分木をロック／解除。各 1 操作として確定する
  lockNodeSubtree: (rootId: number) => boolean;
  unlockNodeSubtree: (rootId: number) => boolean;
  moveNode: (id: number, x: number, y: number) => void;
  setLayoutMode: (mode: NodeLayoutMode) => void;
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
  replaceMap: (state: NodeMapState) => void;
  // 成功したUndo／RedoとreplaceMapで増える。編集・ジェスチャー・生成結果の失効に使う
  documentRevision: number;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => boolean;
  redo: () => boolean;
  // 履歴グループを始める。名前は移動由来だが、機構はグループ一般（詳細メモの途中反映もこのグループを使う）
  beginMoveHistory: () => MapHistoryGroupLease;
  /** リサイズジェスチャ開始。history lease を開き 1 Undo にまとめる */
  beginNodeResize: (id: number) => void;
  /** lease 中の寸法プレビュー（別 Undo を増やさない）。対象 id 不一致・消失は cancel */
  previewNodeResize: (id: number, next: Pick<Node, "x" | "y" | "width" | "height">) => void;
  /** 確定。auto+geometry 変化なら layout を原子的に含め、成功 boolean */
  commitNodeResize: (id: number, next: Pick<Node, "x" | "y" | "width" | "height">) => boolean;
  /** 開始矩形へ戻し lease 破棄 */
  cancelNodeResize: () => void;
  /** collab/poll の文書差し替えガード用（L-775） */
  isNodeResizeInProgress: () => boolean;
  /** 確定済みの最新状態（UI 下書きを除く）。音声メモ追記など非構造更新の判定に使う */
  getCurrentState: () => NodeMapState;
  /** 編集内容の世代。描画用。同期読みは getContentRevision */
  contentRevision: number;
  /** apply 内で更新した世代を同期で読む */
  getContentRevision: () => number;
  // 共同編集の接続中は文書の変更を止める（replaceMap は止めない）
  setEditLocked: (locked: boolean) => void;
};

export function useNodes(options?: { onContentCommitted?: () => void }): UseNodesReturn {
  const [selection, setSelection] = useState<NodeSelectionState>(() => clearSelectionState());
  const [documentRevision, setDocumentRevision] = useState(0);
  // 採番器はマウントの間ずっと同じものを使う（Undo で消えたノードの ID も以後は再利用しないため）
  const [nodeIdAllocator] = useState<NodeIdAllocator>(() => createNodeIdAllocator());
  const {
    nodes,
    layoutMode,
    treeDirection,
    layoutSpacing,
    layoutStyle,
    branchLayouts,
    relations,
    groups,
    tour,
    learn,
    contentRevision,
    getCurrentState,
    getContentRevision,
    applyNonStructuralChange: applyNonStructuralChangeRaw,
    applyNonStructuralPreview: applyNonStructuralPreviewRaw,
    applyManualMove: applyManualMoveRaw,
    applyPinnedCoordinateMove: applyPinnedCoordinateMoveRaw,
    relayoutAfterPinnedMove: relayoutAfterPinnedMoveRaw,
    applyTreeChange: applyTreeChangeRaw,
    applyStateChange: applyStateChangeRaw,
    setLayoutMode,
    setTreeDirection: setTreeDirectionRaw,
    setLayoutSpacing: setLayoutSpacingRaw,
    setLayoutStyle: setLayoutStyleRaw,
    setBranchLayout: setBranchLayoutRaw,
    replaceLayoutState,
    canUndo,
    canRedo,
    undo: undoLayout,
    redo: redoLayout,
    beginMoveHistory,
    setEditLocked,
    isEditLocked,
  } = useNodeLayoutState(options);

  const selectedNodeId = selection.primaryId;
  const selectedNodeIds = useMemo(
    () => nodes
      .filter((node) => selection.selectedIds.has(node.id))
      .map((node) => node.id),
    [nodes, selection.selectedIds],
  );
  const {
    canvasSelection,
    clearNonNodeSelection,
    isNodeOpBlocked,
    selectRelation: selectRelationOnly,
    selectGroup: selectGroupOnly,
    addRelation,
    removeRelation,
    updateRelation,
    addGroup,
    removeGroup,
    updateGroupLabel,
  } = useRelationGroupActions({
    selectedNodeIds,
    applyStateChangeRaw,
    nodeIdAllocator,
  });

  const newTourStepId = useCallback(
    () => globalThis.crypto?.randomUUID?.() ?? `tour-step-${Math.random().toString(36).slice(2)}`,
    [],
  );
  const {
    createTour: createTourRaw,
    removeTour: removeTourRaw,
    setTourTitle: setTourTitleRaw,
    addTourStep: addTourStepRaw,
    removeTourStep: removeTourStepRaw,
    reorderTourStep: reorderTourStepRaw,
    overwriteTourStepSnapshot: overwriteTourStepSnapshotRaw,
    setTourStepCaption: setTourStepCaptionRaw,
  } = useMapTourActions({
    applyStateChangeRaw: applyStateChangeRaw,
    newStepId: newTourStepId,
  });

  const createTour = createTourRaw;
  const removeTour = removeTourRaw;
  const setTourTitle = setTourTitleRaw;
  const addTourStep = addTourStepRaw;
  const removeTourStep = removeTourStepRaw;
  const reorderTourStep = reorderTourStepRaw;
  const overwriteTourStepSnapshot = overwriteTourStepSnapshotRaw;
  const setTourStepCaption = setTourStepCaptionRaw;

  const {
    revealLearnNode,
    resetLearnProgress,
    replaceLearnCards,
    generateLearnReviewCards: generateLearnReviewCardsRaw,
  } = useMapLearnActions({ applyStateChangeRaw });

  const generateLearnReviewCards = useCallback(
    (guard: LearnMutationGuardInput) =>
      generateLearnReviewCardsRaw(getCurrentState().nodes, guard),
    [generateLearnReviewCardsRaw, getCurrentState],
  );

  // 復元したマップでは以前の選択と編集対象が無効になるため、選択を外して版を進める
  const markDocumentRestored = useCallback(() => {
    clearNonNodeSelection();
    setSelection(clearSelectionState());
    setDocumentRevision((revision) => revision + 1);
  }, [clearNonNodeSelection]);

  // リサイズ preview 自体が使うため、ここでは isNodeOpBlocked のみ（リサイズ中ガードは付けない）
  const applyNonStructuralPreview: typeof applyNonStructuralPreviewRaw = useCallback((update) => {
    if (isNodeOpBlocked()) return false;
    return applyNonStructuralPreviewRaw(update);
  }, [applyNonStructuralPreviewRaw, isNodeOpBlocked]);

  const {
    beginNodeResize,
    previewNodeResize,
    commitNodeResize,
    cancelNodeResize,
    isNodeResizeInProgress,
  } = useNodeResizeActions({
    beginMoveHistory,
    getCurrentState,
    isNodeOpBlocked,
    applyNonStructuralPreview,
  });

  // §10 + リサイズ lease 保護: 関連線／グループ選択中・リサイズ中は他 mutation を通さない
  // （commit が lease を閉じ、auto で layout 前 preview が確定しうるのを防ぐ）
  const isNodeMutationBlocked = useCallback(
    () => isNodeOpBlocked() || isNodeResizeInProgress() || isEditLocked(),
    [isNodeOpBlocked, isNodeResizeInProgress, isEditLocked],
  );

  const applyNonStructuralChange: typeof applyNonStructuralChangeRaw = useCallback((update) => {
    if (isNodeMutationBlocked()) return false;
    return applyNonStructuralChangeRaw(update);
  }, [applyNonStructuralChangeRaw, isNodeMutationBlocked]);

  const applyTreeChange: typeof applyTreeChangeRaw = useCallback((update) => {
    if (isNodeMutationBlocked()) return false;
    return applyTreeChangeRaw(update);
  }, [applyTreeChangeRaw, isNodeMutationBlocked]);

  const applyStateChange: typeof applyStateChangeRaw = useCallback((update) => {
    if (isNodeMutationBlocked()) return false;
    return applyStateChangeRaw(update);
  }, [applyStateChangeRaw, isNodeMutationBlocked]);

  const applyManualMove: typeof applyManualMoveRaw = useCallback((update) => {
    if (isNodeMutationBlocked()) return false;
    return applyManualMoveRaw(update);
  }, [applyManualMoveRaw, isNodeMutationBlocked]);

  const applyPinnedCoordinateMove: typeof applyPinnedCoordinateMoveRaw = useCallback((update) => {
    if (isNodeMutationBlocked()) return false;
    return applyPinnedCoordinateMoveRaw(update);
  }, [applyPinnedCoordinateMoveRaw, isNodeMutationBlocked]);

  // hydrate/collab: growOnly のあと auto かつ高さ変化なら同じ適用内で layout。
  // layout 失敗時は増高も破棄（編集系の label+height+layout 原子性と同じ）
  // リサイズ中は remote/poll 差し替えを適用しない（L-775）
  const replaceMap = useCallback((state: NodeMapState) => {
    if (isNodeResizeInProgress()) return;
    nodeIdAllocator.reset();
    const fittedNodes = fitNodesHeightToLabels(state.nodes, "growOnly");
    const laid = layoutNodesIfHeightsChanged(
      state.nodes,
      fittedNodes,
      state.layoutMode,
      resolveLayoutNodeForestOptions(layoutContextFromState(state)),
    );
    replaceLayoutState({ ...state, nodes: laid ?? state.nodes });
    markDocumentRestored();
  }, [isNodeResizeInProgress, nodeIdAllocator, replaceLayoutState, markDocumentRestored]);

  // nodes ∪ relations ∪ groups の共有空間で採番する（確定時点の最新ノード列を渡す）
  const allocateEntityIds = useCallback((currentNodes: readonly Node[], count: number) => {
    const state = getCurrentState();
    return nodeIdAllocator.nextAvailableEntityIds(
      { nodes: [...currentNodes], relations: state.relations, groups: state.groups },
      count,
    );
  }, [getCurrentState, nodeIdAllocator]);

  // ID allocatorはresetしない。Undoで消えたノードのIDも以後の追加で再利用しない
  const undo = useCallback(() => {
    if (isNodeResizeInProgress()) return false;
    const restored = undoLayout();
    if (restored) markDocumentRestored();
    return restored;
  }, [isNodeResizeInProgress, undoLayout, markDocumentRestored]);

  const redo = useCallback(() => {
    if (isNodeResizeInProgress()) return false;
    const restored = redoLayout();
    if (restored) markDocumentRestored();
    return restored;
  }, [isNodeResizeInProgress, redoLayout, markDocumentRestored]);

  const setLayoutModeGuarded = useCallback((mode: NodeLayoutMode) => {
    if (isNodeResizeInProgress()) return;
    setLayoutMode(mode);
  }, [isNodeResizeInProgress, setLayoutMode]);

  const selectNode = useCallback((id: number | null) => {
    clearNonNodeSelection();
    setSelection(id === null ? clearSelectionState() : selectOnly(id));
  }, [clearNonNodeSelection]);

  // 関連線／グループ選択時はノード選択を空にする（選択は排他）
  const selectRelation = useCallback((id: number) => {
    selectRelationOnly(id);
    setSelection(clearSelectionState());
  }, [selectRelationOnly]);

  const selectGroup = useCallback((id: number) => {
    selectGroupOnly(id);
    setSelection(clearSelectionState());
  }, [selectGroupOnly]);

  const toggleNodeSelection = useCallback((id: number) => {
    clearNonNodeSelection();
    const orderedNodeIds = getCurrentState().nodes.map((node) => node.id);
    setSelection((prev) => toggle(prev, id, orderedNodeIds));
  }, [clearNonNodeSelection, getCurrentState]);

  // 加算（置換ではない）。公開名は設計の selectNodeRange に合わせる
  const selectNodeRange = useCallback((targetId: number, visibleNodeIdsOrdered: readonly number[]) => {
    clearNonNodeSelection();
    setSelection((prev) => addRange(prev, targetId, visibleNodeIdsOrdered));
  }, [clearNonNodeSelection]);

  const setSelectionFromMarquee = useCallback((args: { mode: "replace" | "add"; ids: readonly number[] }) => {
    clearNonNodeSelection();
    setSelection((prev) => (
      args.mode === "replace" ? replaceWithMarquee(args.ids) : addMarquee(prev, args.ids)
    ));
  }, [clearNonNodeSelection]);

  const clearSelection = useCallback(() => {
    clearNonNodeSelection();
    setSelection(clearSelectionState());
  }, [clearNonNodeSelection]);

  const pruneSelectionToVisible = useCallback((visibleNodeIds: ReadonlySet<number>) => {
    const orderedNodeIds = getCurrentState().nodes.map((node) => node.id);
    setSelection((prev) => pruneMissing(prev, visibleNodeIds, orderedNodeIds));
  }, [getCurrentState]);

  const attributeActions = useNodeAttributeActions({
    getCurrentState,
    applyTreeChange,
    applyNonStructuralChange,
    applyNonStructuralPreview,
  });

  // 判定と確定は同じ最新の状態で行う（addNodeLink と同じ。L-453）。
  // applyNonStructuralChange の戻り値を見て、拒否されたら成功として扱わない（L-001）
  const applyAiProposals = useCallback((accepted: readonly AcceptedAiProposal[]): AiProposalsApplyOutcome => {
    const currentNodes = getCurrentState().nodes;
    const result = computeAiProposalsApplication(
      currentNodes,
      accepted,
      (rootId) => summaryInputFingerprintOf(currentNodes, rootId),
    );
    if (!result.ok) return result;
    if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "rejected" };
    return { ok: true, appliedCount: result.appliedCount };
  }, [getCurrentState, applyNonStructuralChange]);

  const applyAiStructureProposals = useCallback((
    accepted: readonly AcceptedAiStructureProposal[],
    visibleNodeIds: ReadonlySet<number>,
    currentMapId: string,
  ): AiStructureApplyOutcome => {
    const current = getCurrentState();
    const result = computeAiStructureProposalsApplication({
      state: current,
      accepted,
      rebuildInputFingerprint: (rootId, kind) =>
        aiStructureInputFingerprintOf(current.nodes, rootId, kind),
      allocateNodeIds: (count) => allocateEntityIds(current.nodes, count),
      mergeJoiner: MERGE_DEFAULT_SEPARATOR,
      visibleNodeIds,
      currentMapId,
    });
    if (!result.ok) return result;
    if (!applyStateChange(() => result.state)) return { ok: false, reason: "rejected" };
    return { ok: true, appliedCount: result.appliedCount };
  }, [getCurrentState, applyStateChange, allocateEntityIds]);

  const commitManualNodes = useCallback((nextNodes: Node[]) => (
    applyManualPositionIfUnlocked(applyManualMove, (currentNodes) => {
      const updates = new Map<number, { x: number; y: number }>();
      for (const node of nextNodes) {
        updates.set(node.id, { x: node.x, y: node.y });
      }
      return applyNodePositionUpdates(currentNodes, updates);
    })
  ), [applyManualMove]);

  const toggleNodeEditLock = useCallback((nodeId: number) => (
    applyNonStructuralChange((currentNodes) => toggleNodeLock(currentNodes, nodeId))
  ), [applyNonStructuralChange]);

  const lockNodeSubtree = useCallback((rootId: number) => (
    applyNonStructuralChange((currentNodes) => lockSubtree(currentNodes, rootId))
  ), [applyNonStructuralChange]);

  const unlockNodeSubtree = useCallback((rootId: number) => (
    applyNonStructuralChange((currentNodes) => unlockSubtree(currentNodes, rootId))
  ), [applyNonStructuralChange]);

  const moveNode = useCallback((id: number, x: number, y: number) => {
    applyManualPositionIfUnlocked(applyManualMove, (currentNodes) => (
      moveNodeSubtree(currentNodes, id, x, y)
    ));
  }, [applyManualMove]);

  const setNodeLayoutPinned = useCallback((nodeId: number, pinned: boolean) => {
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

  const structureActions = useNodeStructureActions({
    getCurrentState,
    applyTreeChange,
    applyStateChange,
    allocateEntityIds,
    setSelection,
  });

  const subtreeActions = useNodeSubtreeActions({
    getCurrentState,
    isNodeOpBlocked,
    applyTreeChange,
    applyStateChange,
    nodeIdAllocator,
    allocateEntityIds,
    setSelection,
  });

  const restoreSelection = useCallback((next: NodeSelectionState) => {
    clearNonNodeSelection();
    setSelection(next);
  }, [clearNonNodeSelection]);

  // 「1つ上・1つ下」は描画時の配列ではなく、確定時点の最新の配列から挿入先を解決する。
  // 並べ替えは編集中の折りたたみや通知を保つため、documentRevision を上げない
  return {
    nodes,
    selectedNodeId,
    selectedNodeIds,
    canvasSelection,
    layoutMode,
    treeDirection,
    layoutSpacing,
    layoutStyle,
    branchLayouts,
    relations,
    groups,
    tour,
    learn,
    revealLearnNode,
    resetLearnProgress,
    replaceLearnCards,
    generateLearnReviewCards,
    ...structureActions,
    selectNode,
    selectRelation,
    selectGroup,
    restoreSelection,
    toggleNodeSelection,
    selectNodeRange,
    setSelectionFromMarquee,
    clearSelection,
    clearNonNodeSelection,
    pruneSelectionToVisible,
    addRelation,
    removeRelation,
    updateRelation,
    addGroup,
    removeGroup,
    updateGroupLabel,
    createTour,
    removeTour,
    setTourTitle,
    addTourStep,
    removeTourStep,
    reorderTourStep,
    overwriteTourStepSnapshot,
    setTourStepCaption,
    ...attributeActions,
    applyAiProposals,
    applyAiStructureProposals,
    commitManualNodes,
    toggleNodeEditLock,
    lockNodeSubtree,
    unlockNodeSubtree,
    moveNode,
    ...subtreeActions,
    setLayoutMode: setLayoutModeGuarded,
    setTreeDirection,
    setLayoutSpacing,
    setLayoutStyle,
    setNodeLayoutPinned,
    setBranchLayout,
    movePinnedNode,
    finalizePinnedNodeMove,
    replaceMap,
    documentRevision,
    canUndo,
    canRedo,
    undo,
    redo,
    beginMoveHistory,
    beginNodeResize,
    previewNodeResize,
    commitNodeResize,
    cancelNodeResize,
    isNodeResizeInProgress,
    getCurrentState,
    contentRevision,
    getContentRevision,
    setEditLocked,
  };
}
