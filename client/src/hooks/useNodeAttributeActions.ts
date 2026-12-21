import { useCallback } from "react";
import {
  computeNodeCustomAttributeUpdate,
  computeNodeTaskUpdate,
  normalizeTaskForEdit,
  type NodeCustomAttributeUpdateComputation,
  type NodeTaskUpdateComputation,
} from "@/domain/nodes/nodeTaskUpdate";
import {
  interpretCustomAttributeUpdateOutcome,
  interpretTaskUpdateOutcome,
} from "@/domain/nodes/nodeTaskUpdateOutcome";
import type { EditOutcome } from "@/hooks/useNodeTaskAttributeEditing";
import { shouldLayoutAfterHeightFit } from "@/domain/nodes/layoutNodesIfChanged";
import { replaceNodeImportance, replaceNodesImportance } from "@/domain/nodes/nodeImportanceUpdate";
import type { LabelFontSize } from "@/types/labelFontSize";
import {
  toggleNodeLabelBold as computeToggleNodeLabelBold,
  toggleNodeLabelUnderline as computeToggleNodeLabelUnderline,
  updateNodeLabelFontSize,
} from "@/domain/nodes/nodeLabelTextStyleUpdate";
import { updateNodeIcon, updateNodeKind } from "@/domain/nodes/nodeAppearanceUpdate";
import type { NodeKind } from "@/types/nodeKind";
import {
  replaceNodeLabels,
  updateNodeLabel as computeUpdateNodeLabel,
} from "@/domain/nodes/nodeLabelUpdate";
import { replaceNodeNote } from "@/domain/nodes/nodeNote";
import {
  addNodeLink as computeNodeLinkAddition,
  removeNodeLink as computeNodeLinkRemoval,
  type AddNodeLinkOutcome,
} from "@/domain/nodes/nodeLink";
import {
  addNodeTag as computeNodeTagAddition,
  removeNodeTag as computeNodeTagRemoval,
  type AddNodeTagOutcome,
} from "@/domain/nodes/nodeTag";
import {
  addNodeSource as computeNodeSourceAddition,
  removeNodeSource as computeNodeSourceRemoval,
  type AddNodeSourceOutcome,
  type NodeSourceInput,
} from "@/domain/nodes/nodeSource";
import {
  addNodeMapLink as computeNodeMapLinkAddition,
  removeNodeMapLink as computeNodeMapLinkRemoval,
  type AddNodeMapLinkOutcome,
  type NodeMapLinkInput,
} from "@/domain/nodes/nodeMapLink";
import { clearNodeIllustration, replaceNodeIllustration } from "@/domain/nodes/nodeIllustrationUpdate";
import type { Node, NodeCustomAttribute, NodeMapLink } from "@/types/node";
import type { NodeImportance } from "@/types/nodeImportance";
import type { NodeMapState } from "@/types/nodeMapState";

type NodeChange = (currentNodes: readonly Node[]) => Node[] | null;

type UseNodeAttributeActionsArgs = {
  getCurrentState: () => NodeMapState;
  applyTreeChange: (update: NodeChange) => boolean;
  applyNonStructuralChange: (update: NodeChange) => boolean;
  applyNonStructuralPreview: (update: NodeChange) => boolean;
};

export type UseNodeAttributeActionsReturn = {
  updateNodeLabel: (id: number, label: string) => boolean;
  updateNodeLabels: (replacements: ReadonlyMap<number, string>) => boolean;
  setLabelFontSize: (id: number, size: LabelFontSize) => boolean;
  toggleLabelBold: (id: number) => boolean;
  toggleLabelUnderline: (id: number) => boolean;
  setNodeIcon: (id: number, icon: string | undefined) => boolean;
  applyTask: (id: number, expected: Node["task"], next: Node["task"]) => EditOutcome;
  applyCustomAttribute: (
    id: number,
    editKey: string | null,
    original: NodeCustomAttribute | null,
    next: NodeCustomAttribute | null,
  ) => EditOutcome;
  setNodeKind: (id: number, kind: NodeKind | undefined) => boolean;
  updateNodeImportance: (id: number, importance: NodeImportance) => boolean;
  updateNodesImportance: (ids: readonly number[], importance: NodeImportance) => boolean;
  attachIllustration: (id: number, dataUrl: string) => boolean;
  removeIllustration: (id: number) => boolean;
  // 詳細メモの唯一の更新経路。履歴グループ中は履歴に積まず、グループ外では1操作として確定する。
  // 戻り値は更新を受理したか（無変更・対象不在・上限超過は false）。documentRevision は変えない
  previewNodeNote: (id: number, note: string) => boolean;
  // URL の追加（右パネルの「リンク」節）。最新の状態から判定し、成功なら1操作として確定する。
  // 失敗は理由を返し、何も変えない。documentRevision は変えない
  addNodeLink: (id: number, input: string) => AddNodeLinkOutcome;
  // URL の削除。保存されている値と完全に一致する URL だけを消し、1操作として確定する。受理したかを返す
  removeNodeLink: (id: number, url: string) => boolean;
  // タグの追加（右パネルの「タグ」節）。最新の状態から判定し、成功なら1操作として確定する。
  // 失敗は理由を返し、何も変えない。documentRevision は変えない
  addNodeTag: (id: number, input: string) => AddNodeTagOutcome;
  // タグの削除。保存されている名前と完全に一致するタグだけを消し、1操作として確定する。受理したかを返す
  removeNodeTag: (id: number, tag: string) => boolean;
  // 出典の追加（右パネルの「出典」節）。最新の状態から判定し、成功なら1操作として確定する。
  // 失敗は理由を返し、何も変えない。documentRevision は変えない
  addNodeSource: (id: number, input: NodeSourceInput) => AddNodeSourceOutcome;
  // 出典の削除。指定 index の出典だけを消し、1操作として確定する。受理したかを返す
  removeNodeSource: (id: number, index: number) => boolean;
  // マップ間リンクの追加（右パネルの「マップ間リンク」節）。最新の状態から判定し、成功なら1操作として確定する。
  // 失敗は理由を返し、何も変えない。documentRevision は変えない
  addNodeMapLink: (nodeId: number, currentMapId: string, input: NodeMapLinkInput) => AddNodeMapLinkOutcome;
  // マップ間リンクの削除。値一致（nodeMapLinkKey）するリンクだけを消し、1操作として確定する。受理したかを返す
  removeNodeMapLink: (nodeId: number, target: NodeMapLink) => boolean;
};

export function useNodeAttributeActions({
  getCurrentState,
  applyTreeChange,
  applyNonStructuralChange,
  applyNonStructuralPreview,
}: UseNodeAttributeActionsArgs): UseNodeAttributeActionsReturn {
  // 純計算（update / 高さ差分）を先に済ませ、副作用は apply* に閉じる。
  // height 変化かつ auto のときだけ applyTreeChange（layout）と原子化。それ以外は非構造。
  // update は1回だけ実行し、同じ candidate を適用する（probe と commit の二重適用を避ける）
  const applyLabelHeightAwareChange = useCallback((
    update: (currentNodes: readonly Node[]) => Node[] | null,
  ): boolean => {
    const current = getCurrentState();
    const candidate = update(current.nodes);
    if (!candidate) return false;
    if (shouldLayoutAfterHeightFit(current.nodes, candidate, current.layoutMode)) {
      return applyTreeChange(() => candidate);
    }
    return applyNonStructuralChange(() => candidate);
  }, [applyNonStructuralChange, applyTreeChange, getCurrentState]);

  const updateNodeLabel = useCallback((id: number, label: string): boolean => (
    applyLabelHeightAwareChange((currentNodes) => computeUpdateNodeLabel(currentNodes, id, label))
  ), [applyLabelHeightAwareChange]);

  // 複数ノードのラベルを1回の更新関数でまとめて変え、1操作として履歴に記録する
  const updateNodeLabels = useCallback((replacements: ReadonlyMap<number, string>) => (
    applyLabelHeightAwareChange((currentNodes) => replaceNodeLabels(currentNodes, replacements))
  ), [applyLabelHeightAwareChange]);

  const setLabelFontSize = useCallback((id: number, size: LabelFontSize) => (
    applyLabelHeightAwareChange((currentNodes) => updateNodeLabelFontSize(currentNodes, id, size))
  ), [applyLabelHeightAwareChange]);

  const toggleLabelBold = useCallback((id: number) => (
    applyNonStructuralChange((currentNodes) => computeToggleNodeLabelBold(currentNodes, id))
  ), [applyNonStructuralChange]);

  const toggleLabelUnderline = useCallback((id: number) => (
    applyNonStructuralChange((currentNodes) => computeToggleNodeLabelUnderline(currentNodes, id))
  ), [applyNonStructuralChange]);

  const setNodeIcon = useCallback((id: number, icon: string | undefined) => (
    applyNonStructuralChange((currentNodes) => updateNodeIcon(currentNodes, id, icon))
  ), [applyNonStructuralChange]);

  const applyTask = useCallback((id: number, expected: Node["task"], next: Node["task"]): EditOutcome => {
    const normalized = normalizeTaskForEdit(next);
    if (!normalized.ok) return { ok: false, reason: "期限または担当者を確認してください。" };

    const outcome: { computation: NodeTaskUpdateComputation | null } = { computation: null };
    const applied = applyNonStructuralChange((currentNodes) => {
      outcome.computation = computeNodeTaskUpdate(currentNodes, id, expected, normalized.value);
      return outcome.computation.nodes;
    });
    return interpretTaskUpdateOutcome(applied, outcome.computation);
  }, [applyNonStructuralChange]);

  const applyCustomAttribute = useCallback((
    id: number,
    editKey: string | null,
    original: NodeCustomAttribute | null,
    next: NodeCustomAttribute | null,
  ): EditOutcome => {
    const outcome: { computation: NodeCustomAttributeUpdateComputation | null } = { computation: null };
    const applied = applyNonStructuralChange((currentNodes) => {
      outcome.computation = computeNodeCustomAttributeUpdate(currentNodes, id, editKey, original, next);
      return outcome.computation.nodes;
    });
    return interpretCustomAttributeUpdateOutcome(applied, outcome.computation);
  }, [applyNonStructuralChange]);

  const setNodeKind = useCallback((id: number, kind: NodeKind | undefined) => (
    applyNonStructuralChange((currentNodes) => updateNodeKind(currentNodes, id, kind))
  ), [applyNonStructuralChange]);

  const updateNodeImportance = useCallback((id: number, importance: NodeImportance) => (
    applyNonStructuralChange((currentNodes) => (
      replaceNodeImportance(currentNodes, id, importance)
    ))
  ), [applyNonStructuralChange]);

  // 選択集合の重要度を1回の更新関数でまとめて変え、1操作として履歴に記録する
  const updateNodesImportance = useCallback((ids: readonly number[], importance: NodeImportance) => (
    applyNonStructuralChange((currentNodes) => (
      replaceNodesImportance(currentNodes, ids, importance)
    ))
  ), [applyNonStructuralChange]);

  const attachIllustration = useCallback((id: number, dataUrl: string) => (
    applyTreeChange((currentNodes) => replaceNodeIllustration(currentNodes, id, dataUrl))
  ), [applyTreeChange]);

  const removeIllustration = useCallback((id: number) => (
    applyTreeChange((currentNodes) => clearNodeIllustration(currentNodes, id))
  ), [applyTreeChange]);

  const previewNodeNote = useCallback((id: number, note: string) => (
    applyNonStructuralPreview((currentNodes) => replaceNodeNote(currentNodes, id, note))
  ), [applyNonStructuralPreview]);

  // 以下の add 系の確定の失敗は共同編集の編集ロックだけで、reason はノードロックと同じ "locked" を返す
  // （ロック中は画面が inert なので、この理由の文言は表示されない）。
  // 判定と確定は同じ最新の状態（getCurrentState と applyNonStructuralChange は同じ ref を読む）で行う。
  // 同じイベントの中で続けて呼んでも、直前の追加を反映した状態から判定する（L-453）
  const addNodeLink = useCallback((id: number, input: string): AddNodeLinkOutcome => {
    const result = computeNodeLinkAddition(getCurrentState().nodes, id, input);
    if (!result.ok) return { ok: false, reason: result.reason };
    if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "locked" };
    return { ok: true };
  }, [getCurrentState, applyNonStructuralChange]);

  const removeNodeLink = useCallback((id: number, url: string) => (
    applyNonStructuralChange((currentNodes) => computeNodeLinkRemoval(currentNodes, id, url))
  ), [applyNonStructuralChange]);

  // 判定と確定は同じ最新の状態で行う（addNodeLink と同じ。L-453）
  const addNodeTag = useCallback((id: number, input: string): AddNodeTagOutcome => {
    const result = computeNodeTagAddition(getCurrentState().nodes, id, input);
    if (!result.ok) return { ok: false, reason: result.reason };
    if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "locked" };
    return { ok: true };
  }, [getCurrentState, applyNonStructuralChange]);

  const removeNodeTag = useCallback((id: number, tag: string) => (
    applyNonStructuralChange((currentNodes) => computeNodeTagRemoval(currentNodes, id, tag))
  ), [applyNonStructuralChange]);

  // 判定と確定は同じ最新の状態で行う（addNodeTag と同じ。L-001・L-453）
  const addNodeSource = useCallback((id: number, input: NodeSourceInput): AddNodeSourceOutcome => {
    const result = computeNodeSourceAddition(getCurrentState().nodes, id, input);
    if (!result.ok) return { ok: false, reason: result.reason };
    if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "locked" };
    return { ok: true };
  }, [getCurrentState, applyNonStructuralChange]);

  const removeNodeSource = useCallback((id: number, index: number) => (
    applyNonStructuralChange((currentNodes) => computeNodeSourceRemoval(currentNodes, id, index))
  ), [applyNonStructuralChange]);

  // 判定と確定は同じ最新の状態で行う（addNodeSource と同じ。L-001・L-453）
  const addNodeMapLink = useCallback(
    (nodeId: number, currentMapId: string, input: NodeMapLinkInput): AddNodeMapLinkOutcome => {
      const result = computeNodeMapLinkAddition(getCurrentState().nodes, nodeId, currentMapId, input);
      if (!result.ok) return { ok: false, reason: result.reason };
      if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "locked" };
      return { ok: true };
    },
    [getCurrentState, applyNonStructuralChange],
  );

  const removeNodeMapLink = useCallback((nodeId: number, target: NodeMapLink) => (
    applyNonStructuralChange((currentNodes) => computeNodeMapLinkRemoval(currentNodes, nodeId, target))
  ), [applyNonStructuralChange]);

  return {
    updateNodeLabel,
    updateNodeLabels,
    setLabelFontSize,
    toggleLabelBold,
    toggleLabelUnderline,
    setNodeIcon,
    applyTask,
    applyCustomAttribute,
    setNodeKind,
    updateNodeImportance,
    updateNodesImportance,
    attachIllustration,
    removeIllustration,
    previewNodeNote,
    addNodeLink,
    removeNodeLink,
    addNodeTag,
    removeNodeTag,
    addNodeSource,
    removeNodeSource,
    addNodeMapLink,
    removeNodeMapLink,
  };
}
