import { useNodeAttributeActions, type UseNodeAttributeActionsReturn } from "@/hooks/useNodeAttributeActions";
import { useState, useCallback, useMemo } from "react";
import {
  createChildNode,
  createRootNode,
  createSiblingNode,
} from "@/domain/nodes/nodePlacement";
import {
  collectSubtreeIds,
  connectNodeTree,
  moveNodeSubtree,
} from "@/domain/nodes/nodeTree";
import {
  createNodeIdAllocator,
  type NodeIdAllocator,
} from "@/domain/nodes/nodeIdAllocator";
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
  pruneAfterRemovedNodeIds,
  rewriteAfterNodeMerge,
} from "@/domain/map/relationGroupLifecycle";
import {
  appendBranchLayouts,
  pruneBranchLayoutsAfterRemovedNodeIds,
  remapClosedBranchLayouts,
  rewriteBranchLayoutsAfterNodeMerge,
} from "@/domain/map/branchLayoutLifecycle";
import type { BranchLayoutDirection } from "@/types/branchLayout";
import type { MapCanvasSelection } from "@/types/mapCanvasSelection";
import type { MapRelation } from "@/types/mapRelation";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";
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
import {
  assertNodesEditable,
  lockSubtree,
  toggleNodeLock,
  unlockSubtree,
} from "@/domain/nodes/nodeEditLock";
import {
  applySetNodeLayoutPinned,
  movePinnedNodeCoordinate,
  type SetNodeLayoutPinnedResult,
} from "@/domain/nodes/nodeLayoutPinned";
import { applyNodePositionUpdates } from "@/domain/nodes/selectionLayoutShared";
import { applyManualPositionIfUnlocked } from "@/hooks/applyManualPositionIfUnlocked";
import { deleteNodeOnly as computeNodeOnlyDeletion, type DeleteNodeOnlyResult } from "@/domain/nodes/nodeOnlyDeletion";
import {
  layoutContextFromState,
  resolveLayoutNodeForestOptions,
  resolveLayoutSpacing,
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
} from "@/domain/aiAssist/aiStructureProposal";
import { aiStructureInputFingerprintOf } from "@/domain/aiAssist/aiBranchInput";
import type {
  AcceptedAiStructureProposal,
  AiStructureApplyOutcome,
} from "@/domain/aiAssist/aiStructureProposal";
import {
  moveNodeBranch,
  type BranchMoveFailureReason,
} from "@/domain/nodes/nodeBranchMove";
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

export type InsertForestResult =
  | { ok: true; rootId: number; count: number }
  | { ok: false; reason: ForestInsertionFailureReason };

export type MoveBranchResult =
  | { ok: true; rootId: number }
  | { ok: false; reason: BranchMoveFailureReason };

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

type UseNodesReturn = UseNodeAttributeActionsReturn & {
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
  addNode: (x: number, y: number) => number;
  addChildNode: (parentId: number) => number | null;
  addSiblingNode: (nodeId: number) => number | null;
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
  connectNodes: (parentId: number, childId: number) => boolean;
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
  // 成功時は applyTreeChange を1回だけ呼び、残したノードだけを選択する。documentRevision は変えない。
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
  }, [allocateEntityIds, applyTreeChange]);

  const addChildNode = useCallback((parentId: number) => (
    addNodeFromAnchor(parentId, (nodes, parent, id, spacing) => createChildNode(nodes, parent, id, spacing))
  ), [addNodeFromAnchor]);

  const addSiblingNode = useCallback((nodeId: number) => (
    addNodeFromAnchor(
      nodeId,
      (nodes, anchor, id, spacing) => createSiblingNode(nodes, anchor, id, spacing),
    )
  ), [addNodeFromAnchor]);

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

  const connectNodes = useCallback((parentId: number, childId: number) => {
    const applied = applyTreeChange((currentNodes) => (
      connectNodeTree(currentNodes, parentId, childId)
    ));
    if (!applied) return false;

    setSelection(selectOnly(childId));
    return true;
  }, [applyTreeChange]);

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
  }, [allocateEntityIds, applyTreeChange]);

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
  }, [applyStateChange, nodeIdAllocator]);

  const copySubtree = useCallback((sourceId: number) => {
    if (isNodeOpBlocked()) return { ok: false, reason: "invalid" } as const;
    const state = getCurrentState();
    return encodeSubtreeClipboard(state.nodes, sourceId, {
      relations: state.relations,
      groups: state.groups,
      branchLayouts: state.branchLayouts,
    });
  }, [getCurrentState, isNodeOpBlocked]);

  const restoreSelection = useCallback((next: NodeSelectionState) => {
    clearNonNodeSelection();
    setSelection(next);
  }, [clearNonNodeSelection]);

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
  }, [applyStateChange, nodeIdAllocator]);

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

  // 「1つ上・1つ下」は描画時の配列ではなく、確定時点の最新の配列から挿入先を解決する。
  // 並べ替えは編集中の折りたたみや通知を保つため、documentRevision を上げない
  const reorderSibling = useCallback((
    nodeId: number,
    request: SiblingReorderRequest,
    visibleNodeIds: ReadonlySet<number>,
  ): ReorderSiblingResult => (
    applyTreeChangeWithOutcome<ReorderSiblingResult>(applyTreeChange, (currentNodes, mode, _layout) => {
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
  }, [allocateEntityIds, applyTreeChange]);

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
  }, [applyStateChange]);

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
  }, [applyTreeChange]);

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
  }, [applyStateChange, getCurrentState]);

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
  }, [applyStateChange, getCurrentState]);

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
    addNode,
    addChildNode,
    addSiblingNode,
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
    connectNodes,
    duplicateSubtree,
    copySubtree,
    pasteSubtree,
    insertSubtree,
    insertForest,
    reorderSibling,
    changeNodeIndent,
    insertParentNode,
    splitNode,
    mergeNodes,
    moveBranch,
    deleteNode,
    deleteNodeOnly,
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
