"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { Node } from "@/types/node";
import type { OperationNotice } from "@/types/operationNotice";
import type { ConflictState } from "@/domain/mapLibrary/mapConflict";
import type { MapStageViewportHandle } from "@/components/map/MapStage";
import type { EditorViewMode } from "@/components/layout/EditorViewModeControl";
import type { UseCommandPaletteResult } from "./useCommandPalette";
import type { useAiAssistDialog } from "./useAiAssistDialog";
import type { useOutlineEditorActions } from "./useOutlineEditorActions";
import type { useSiblingReorderAction } from "./useSiblingReorderAction";
import type { useNodeIndentAction } from "./useNodeIndentAction";
import { useLatestRef } from "@/hooks/useLatestRef";
import { executeCommandPaletteActive } from "@/components/map/commandPaletteExecution";
import {
  openCommandPaletteDialog,
  runCommandPaletteImmediateCore,
} from "@/components/map/commandPaletteCoreDispatch";
import { isRestorableFocusTarget } from "@/components/map/isRestorableFocusTarget";
import { resolveOutlineInitialFocusTarget } from "@/components/map/resolveOutlineInitialFocusTarget";
import { useCommandPaletteShortcut } from "@/components/map/useCommandPaletteShortcut";
import { buildCommandAvailabilityContext } from "@/domain/commands/buildCommandAvailabilityContext";
import { filterCommandCatalog } from "@/domain/commands/filterCommandCatalog";
import type { CommandId } from "@/domain/commands/commandTypes";

type OpenDialog = { open: () => void };
type NodeDialog = OpenDialog & { canOpen: boolean; disabledReason: string | null };

type Options = {
  commandPalette: Pick<UseCommandPaletteResult,
    "screen" | "query" | "activeIndex" | "open" | "close" | "setReject" | "focusRequest" | "consumeFocusRequest">;
  editorShortcutsEnabled: boolean;
  publishCommandPaletteNotice: (notice: OperationNotice) => void;
  view: {
    viewMode: EditorViewMode;
    applyViewMode: (mode: EditorViewMode) => void;
    recordBeforeViewportChange: () => void;
    viewportHandleRef: RefObject<MapStageViewportHandle | null>;
    canvasContainerRef: RefObject<HTMLDivElement | null>;
    nodeSearchInputRef: RefObject<HTMLInputElement | null>;
    fitNodes: readonly Node[];
    selectedFitNodes: readonly Node[];
    focusing: boolean;
    setFocusRootId: (id: number | null) => void;
    hasBranch: boolean;
    canExpandSelectedBranch: boolean;
    canCollapseSelectedBranch: boolean;
    branchCollapse: { setSubtreeCollapsed: (id: number, collapsed: boolean) => void };
  };
  edit: {
    selectedNodeId: number | null;
    hasSelectedNode: boolean;
    hasNodes: boolean;
    nodeOpsBlockedByCanvasSelection: boolean;
    isProtectedMode: boolean;
    conflictState: ConflictState;
    collabBulkBlocked: string | null;
    effectiveCanUndo: boolean;
    effectiveCanRedo: boolean;
    effectiveUndo: () => void;
    effectiveRedo: () => void;
    duplication: { duplicateSelected: () => void };
    nodeOnlyDeletion: { canDelete: boolean; deleteSelected: () => void };
    nodeParentInsertion: { canInsert: boolean; insertSelected: () => void };
    siblingReorder: Pick<ReturnType<typeof useSiblingReorderAction>, "canMoveUp" | "canMoveDown" | "moveSelected">;
    nodeIndent: Pick<ReturnType<typeof useNodeIndentAction>, "canIndent" | "canOutdent" | "changeSelected">;
    outlineModel: { duplicateIds: boolean; invalidStructure: boolean; allNodeIds: ReadonlySet<number> };
    outlineActions: Pick<ReturnType<typeof useOutlineEditorActions>,
      "structureCanDelete" | "structureCanMoveUp" | "structureCanMoveDown" | "structureCanIndent"
      | "structureCanOutdent" | "deleteSelectedCore" | "moveCore" | "changeIndentCore"
      | "addRootCore" | "addChildCore" | "addSiblingCore" | "beginEditCore">;
  };
  dialogs: {
    labelReplace: OpenDialog;
    branchMove: OpenDialog;
    nodeSplit: NodeDialog;
    nodeMerge: NodeDialog;
    aiAssist: Pick<ReturnType<typeof useAiAssistDialog>,
      "open" | "summaryEntry" | "importanceEntry" | "childEntry" | "classifyEntry" | "duplicatesEntry" | "perspectivesEntry">;
    crossMapDialogs: { openCrossMapSearch: () => void };
    partsLibrary: { refresh: () => void; canRegister: boolean; parts: { readonly length: number } };
    setPartsDialogMode: (mode: "register" | "insert" | "delete") => void;
  };
  modes: {
    learningActive: boolean;
    playingPresentation: boolean;
    listening: boolean;
    learnStartBlockedReason: string | null;
    learnResetBlockedReason: string | null;
    learnGenerateBlockedReason: string | null;
    canVoiceInputStart: boolean;
    canVoiceInputStop: boolean;
    voiceStartDisabledReason: string | null;
    startVoiceFromPalette: () => Promise<boolean>;
    stopVoiceFromPalette: () => boolean;
    startLearnFromPalette: () => boolean;
    endLearnFromPalette: () => boolean;
    handleGenerateLearnReviewCards: () => boolean;
    handleOpenLearnReviewCards: () => void;
    learnMode: { openResetDialog: () => void };
  };
};

export function useMapEditorCommandPalette({
  commandPalette, editorShortcutsEnabled, publishCommandPaletteNotice, view, edit, dialogs, modes,
}: Options) {
  const {
    viewMode, applyViewMode, recordBeforeViewportChange,
    viewportHandleRef, canvasContainerRef, nodeSearchInputRef,
    fitNodes, selectedFitNodes, focusing, setFocusRootId, hasBranch,
    canExpandSelectedBranch, canCollapseSelectedBranch, branchCollapse,
  } = view;
  const {
    selectedNodeId, hasSelectedNode, hasNodes, nodeOpsBlockedByCanvasSelection,
    isProtectedMode, conflictState, collabBulkBlocked,
    effectiveCanUndo, effectiveCanRedo, effectiveUndo, effectiveRedo,
    duplication, nodeOnlyDeletion, nodeParentInsertion, siblingReorder, nodeIndent,
    outlineModel, outlineActions,
  } = edit;
  const {
    labelReplace, branchMove, nodeSplit, nodeMerge, aiAssist,
    crossMapDialogs, partsLibrary, setPartsDialogMode,
  } = dialogs;
  const {
    learningActive, playingPresentation, listening,
    learnStartBlockedReason, learnResetBlockedReason, learnGenerateBlockedReason,
    canVoiceInputStart, canVoiceInputStop, voiceStartDisabledReason,
    startVoiceFromPalette, stopVoiceFromPalette, startLearnFromPalette, endLearnFromPalette,
    handleGenerateLearnReviewCards, handleOpenLearnReviewCards, learnMode,
  } = modes;
  const {
    open: openAiAssist,
    summaryEntry: aiSummaryEntry,
    importanceEntry: aiImportanceEntry,
    childEntry: aiChildEntry,
    classifyEntry: aiClassifyEntry,
    duplicatesEntry: aiDuplicatesEntry,
    perspectivesEntry: aiPerspectivesEntry,
  } = aiAssist;
  const commandPaletteButtonRef = useRef<HTMLButtonElement>(null);
  const commandPaletteOpenerRef = useRef<HTMLElement | null>(null);
  const pendingMapSearchFocusRef = useRef(false);
  // search.focus-in-map: パレット閉鎖前は根が inert のため、閉鎖後にフォーカスする
  useLayoutEffect(() => {
    if (!pendingMapSearchFocusRef.current) return;
    if (commandPalette.screen !== "closed") return;
    pendingMapSearchFocusRef.current = false;
    nodeSearchInputRef.current?.focus();
  }, [commandPalette.screen, nodeSearchInputRef]);
  const openPalette = commandPalette.open;
  const openCommandPalette = useCallback(() => {
    if (!editorShortcutsEnabled) return;
    const active = document.activeElement;
    commandPaletteOpenerRef.current = active instanceof HTMLElement ? active : null;
    openPalette();
  }, [editorShortcutsEnabled, openPalette]);
  useCommandPaletteShortcut({
    enabled: editorShortcutsEnabled,
    onOpen: openCommandPalette,
  });
  const commandAvailabilityContext = useMemo(
    () =>
      buildCommandAvailabilityContext({
        viewMode,
        selectedNodeId,
        focusing,
        isProtectedMode,
        hasConflict: conflictState === "conflict",
        isExternallyDeleted: conflictState === "externallyDeleted",
        canUndo: effectiveCanUndo,
        canRedo: effectiveCanRedo,
        canFitAll: fitNodes.length > 0,
        // §10: 関連線／グループ選択中はノード対象のパレット項目を無効
        canFitSelection: !nodeOpsBlockedByCanvasSelection && selectedFitNodes.length > 0,
        canFocusBranch: !nodeOpsBlockedByCanvasSelection && hasBranch,
        canExpandSubtree: !nodeOpsBlockedByCanvasSelection && canExpandSelectedBranch,
        canCollapseSubtree: !nodeOpsBlockedByCanvasSelection && canCollapseSelectedBranch,
        canDuplicate: !nodeOpsBlockedByCanvasSelection && hasSelectedNode,
        // アウトライン時は allNodeIds 基準（マップの visibleNodeIds と不一致になりうる）
        canDeleteNodeOnly:
          !nodeOpsBlockedByCanvasSelection
          && (viewMode === "outline" ? outlineActions.structureCanDelete : nodeOnlyDeletion.canDelete),
        canInsertParent: !nodeOpsBlockedByCanvasSelection && nodeParentInsertion.canInsert,
        canMoveSiblingUp:
          !nodeOpsBlockedByCanvasSelection
          && (viewMode === "outline" ? outlineActions.structureCanMoveUp : siblingReorder.canMoveUp),
        canMoveSiblingDown:
          !nodeOpsBlockedByCanvasSelection
          && (viewMode === "outline" ? outlineActions.structureCanMoveDown : siblingReorder.canMoveDown),
        canIndent:
          !nodeOpsBlockedByCanvasSelection
          && (viewMode === "outline" ? outlineActions.structureCanIndent : nodeIndent.canIndent),
        canOutdent:
          !nodeOpsBlockedByCanvasSelection
          && (viewMode === "outline" ? outlineActions.structureCanOutdent : nodeIndent.canOutdent),
        canOpenLabelReplace: !nodeOpsBlockedByCanvasSelection && hasNodes,
        canOpenBranchMove: !nodeOpsBlockedByCanvasSelection && hasSelectedNode,
        canOpenNodeSplit: !nodeOpsBlockedByCanvasSelection && nodeSplit.canOpen,
        nodeSplitDisabledReason: nodeSplit.disabledReason,
        canOpenNodeMerge: !nodeOpsBlockedByCanvasSelection && nodeMerge.canOpen,
        nodeMergeDisabledReason: nodeMerge.disabledReason,
        canOpenAiBranchSummary: !nodeOpsBlockedByCanvasSelection && aiSummaryEntry.enabled,
        aiBranchSummaryDisabledReason: aiSummaryEntry.enabled ? null : aiSummaryEntry.reason,
        canOpenAiImportance: !nodeOpsBlockedByCanvasSelection && aiImportanceEntry.enabled,
        aiImportanceDisabledReason: aiImportanceEntry.enabled ? null : aiImportanceEntry.reason,
        canOpenAiChildCandidates: !nodeOpsBlockedByCanvasSelection && aiChildEntry.enabled,
        aiChildCandidatesDisabledReason: aiChildEntry.enabled ? null : aiChildEntry.reason,
        canOpenAiClassifyReorder: !nodeOpsBlockedByCanvasSelection && aiClassifyEntry.enabled,
        aiClassifyReorderDisabledReason: aiClassifyEntry.enabled ? null : aiClassifyEntry.reason,
        canOpenAiDuplicates: !nodeOpsBlockedByCanvasSelection && aiDuplicatesEntry.enabled,
        aiDuplicatesDisabledReason: aiDuplicatesEntry.enabled ? null : aiDuplicatesEntry.reason,
        canOpenAiMissingPerspectives: !nodeOpsBlockedByCanvasSelection && aiPerspectivesEntry.enabled,
        aiMissingPerspectivesDisabledReason: aiPerspectivesEntry.enabled ? null : aiPerspectivesEntry.reason,
        canRegisterPart: !nodeOpsBlockedByCanvasSelection && partsLibrary.canRegister,
        canInsertPart: !nodeOpsBlockedByCanvasSelection && partsLibrary.parts.length > 0,
        canDeletePart: partsLibrary.parts.length > 0,
        canFocusInMapSearch: viewMode === "map",
        canOpenCrossMapSearch: true,
        outlineDuplicateIds: outlineModel.duplicateIds,
        outlineInvalidStructure: outlineModel.invalidStructure,
        outlineSelectedVisible: selectedNodeId !== null && outlineModel.allNodeIds.has(selectedNodeId),
        learningActive,
        playingPresentation,
        canLearnStart: learnStartBlockedReason === null && !learningActive && !listening,
        voiceListening: listening,
        canVoiceInputStart,
        canVoiceInputStop,
        voiceStartDisabledReason,
        collabBulkBlockedReason: collabBulkBlocked,
        canLearnEnd: learningActive,
        canLearnReset: learningActive && learnResetBlockedReason === null,
        canLearnGenerateCards: learningActive && learnGenerateBlockedReason === null,
        canLearnOpenCards: learningActive,
        learnStartDisabledReason: learnStartBlockedReason,
        learnResetDisabledReason: learnResetBlockedReason,
        learnGenerateDisabledReason: learnGenerateBlockedReason,
      }),
    [
      viewMode, selectedNodeId, focusing, isProtectedMode, conflictState,
      learningActive, playingPresentation, listening, learnStartBlockedReason, learnResetBlockedReason,
      learnGenerateBlockedReason, canVoiceInputStart, canVoiceInputStop, voiceStartDisabledReason,
      collabBulkBlocked,
      nodeOpsBlockedByCanvasSelection,
      effectiveCanUndo, effectiveCanRedo, fitNodes.length, selectedFitNodes.length, hasBranch,
      canExpandSelectedBranch, canCollapseSelectedBranch, hasSelectedNode, nodeOnlyDeletion.canDelete,
      nodeParentInsertion.canInsert, siblingReorder.canMoveUp, siblingReorder.canMoveDown,
      nodeIndent.canIndent, nodeIndent.canOutdent, outlineActions.structureCanDelete,
      outlineActions.structureCanMoveUp, outlineActions.structureCanMoveDown,
      outlineActions.structureCanIndent, outlineActions.structureCanOutdent, hasNodes,
      nodeSplit.canOpen, nodeSplit.disabledReason, nodeMerge.canOpen, nodeMerge.disabledReason,
      aiSummaryEntry, aiImportanceEntry, aiChildEntry, aiClassifyEntry, aiDuplicatesEntry, aiPerspectivesEntry,
      partsLibrary.canRegister, partsLibrary.parts.length,
      outlineModel.duplicateIds, outlineModel.invalidStructure, outlineModel.allNodeIds,
    ],
  );
  const filteredPalette = useMemo(
    () => filterCommandCatalog(commandPalette.query, commandAvailabilityContext),
    [commandPalette.query, commandAvailabilityContext],
  );
  const availabilityContextRef = useLatestRef(commandAvailabilityContext);
  const runImmediateCore = useCallback((id: CommandId) => {
    return runCommandPaletteImmediateCore(id, {
      applyViewMode,
      fitAll: () => {
        viewportHandleRef.current?.fitNodes(fitNodes, recordBeforeViewportChange);
      },
      fitSelection: () => {
        viewportHandleRef.current?.fitNodes(selectedFitNodes, recordBeforeViewportChange);
      },
      focusBranch: () => {
        if (selectedNodeId === null) return false;
        recordBeforeViewportChange();
        setFocusRootId(selectedNodeId);
        return true;
      },
      clearFocus: () => {
        recordBeforeViewportChange();
        setFocusRootId(null);
      },
      expandSubtree: () => {
        if (selectedNodeId === null) return false;
        branchCollapse.setSubtreeCollapsed(selectedNodeId, false);
        return true;
      },
      collapseSubtree: () => {
        if (selectedNodeId === null) return false;
        branchCollapse.setSubtreeCollapsed(selectedNodeId, true);
        return true;
      },
      undo: effectiveUndo,
      redo: effectiveRedo,
      duplicateBranch: () => {
        duplication.duplicateSelected();
      },
      deleteNodeOnly: () => {
        if (viewMode === "outline") outlineActions.deleteSelectedCore();
        else nodeOnlyDeletion.deleteSelected();
      },
      insertParent: () => {
        nodeParentInsertion.insertSelected();
      },
      moveSibling: (direction) => {
        if (viewMode === "outline") outlineActions.moveCore(direction);
        else siblingReorder.moveSelected(direction);
      },
      changeIndent: (direction) => {
        if (viewMode === "outline") outlineActions.changeIndentCore(direction);
        else nodeIndent.changeSelected(direction);
      },
      focusInMapSearch: () => {
        pendingMapSearchFocusRef.current = true;
      },
      addOutlineRoot: () => {
        outlineActions.addRootCore();
      },
      addOutlineChild: () => {
        outlineActions.addChildCore();
      },
      addOutlineSibling: () => {
        outlineActions.addSiblingCore();
      },
      beginOutlineEdit: () => {
        if (selectedNodeId === null) return false;
        outlineActions.beginEditCore(selectedNodeId);
        return true;
      },
      startLearn: () => startLearnFromPalette(),
      endLearn: () => endLearnFromPalette(),
      generateLearnCards: () => handleGenerateLearnReviewCards(),
      startVoiceInput: () => {
        if (!canVoiceInputStart) return false;
        void startVoiceFromPalette();
        return true;
      },
      stopVoiceInput: () => stopVoiceFromPalette(),
    });
  }, [
    viewMode, selectedNodeId, fitNodes, selectedFitNodes, recordBeforeViewportChange,
    setFocusRootId, branchCollapse, effectiveUndo, effectiveRedo, duplication, outlineActions, nodeOnlyDeletion,
    nodeParentInsertion, siblingReorder, nodeIndent, viewportHandleRef,
    applyViewMode, endLearnFromPalette, handleGenerateLearnReviewCards, startLearnFromPalette,
    canVoiceInputStart, startVoiceFromPalette, stopVoiceFromPalette,
  ]);
  const openDialogCommand = useCallback((id: CommandId) => {
    openCommandPaletteDialog(id, {
      openLabelReplace: () => {
        if (collabBulkBlocked !== null) return;
        labelReplace.open();
      },
      openBranchMove: () => {
        if (collabBulkBlocked !== null) return;
        branchMove.open();
      },
      openNodeSplit: () => {
        if (collabBulkBlocked !== null) return;
        nodeSplit.open();
      },
      openNodeMerge: () => {
        if (collabBulkBlocked !== null) return;
        nodeMerge.open();
      },
      openAiBranchSummary: () => openAiAssist("branch-summary", "palette"),
      openAiImportance: () => openAiAssist("importance", "palette"),
      openAiChildCandidates: () => openAiAssist("child-candidates", "palette"),
      openAiClassifyReorder: () => openAiAssist("classify-reorder", "palette"),
      openAiDuplicates: () => openAiAssist("duplicates", "palette"),
      openAiMissingPerspectives: () => openAiAssist("missing-perspectives", "palette"),
      openCrossMapSearch: crossMapDialogs.openCrossMapSearch,
      openRegisterPart: () => {
        partsLibrary.refresh();
        setPartsDialogMode("register");
      },
      openInsertPart: () => {
        partsLibrary.refresh();
        setPartsDialogMode("insert");
      },
      openDeletePart: () => {
        partsLibrary.refresh();
        setPartsDialogMode("delete");
      },
      openLearnReset: () => {
        learnMode.openResetDialog();
      },
      openLearnCards: () => {
        handleOpenLearnReviewCards();
      },
    });
  }, [collabBulkBlocked, labelReplace, branchMove, handleOpenLearnReviewCards, learnMode, nodeSplit, nodeMerge, openAiAssist, crossMapDialogs, partsLibrary, setPartsDialogMode]);
  const handleExecutePaletteActive = useCallback(() => {
    const item = filteredPalette.items[commandPalette.activeIndex];
    if (!item) return;
    // 可否拒否の setReject は executeCommandPaletteActive に一本化（live context で再評価）
    executeCommandPaletteActive(item.definition.id, {
      closePalette: commandPalette.close,
      setReject: commandPalette.setReject,
      publishSuccessNotice: publishCommandPaletteNotice,
      getAvailabilityContext: () => availabilityContextRef.current,
      runImmediateCore,
      openDialogCommand,
    });
  }, [
    filteredPalette.items, commandPalette, publishCommandPaletteNotice,
    availabilityContextRef, runImmediateCore, openDialogCommand,
  ]);
  const commandPaletteFocusRequest = commandPalette.focusRequest;
  const consumeCommandPaletteFocusRequest = commandPalette.consumeFocusRequest;
  useLayoutEffect(() => {
    if (commandPaletteFocusRequest?.kind !== "restore-opener") return;
    const candidates: Array<HTMLElement | null> = [
      commandPaletteOpenerRef.current,
      commandPaletteButtonRef.current,
      viewMode === "map" ? canvasContainerRef.current : resolveOutlineInitialFocusTarget(),
    ];
    candidates.find((candidate) => isRestorableFocusTarget(candidate))?.focus();
    consumeCommandPaletteFocusRequest();
  }, [commandPaletteFocusRequest, consumeCommandPaletteFocusRequest, viewMode, canvasContainerRef]);

  return { commandPaletteButtonRef, openCommandPalette, filteredPalette, handleExecutePaletteActive };
}
