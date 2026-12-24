import type { DockSlotId } from "@/domain/dock/dockSlotCatalog";
import { useCallback, type ReactNode, type RefObject } from "react";
import type { useBranchCollapse } from "@/hooks/useBranchCollapse";
import type { useBranchMoveDialog } from "@/hooks/useBranchMoveDialog";
import type { useCommandPalette } from "@/hooks/useCommandPalette";
import type { useExchangeExport } from "@/hooks/useExchangeExport";
import type { useExchangeImport } from "@/hooks/useExchangeImport";
import type { useLabelReplaceDialog } from "@/hooks/useLabelReplaceDialog";
import type { useMapDisplayState } from "@/hooks/useMapDisplayState";
import type { useMapEditorCollab } from "@/hooks/useMapEditorCollab";
import type { useMapEditorCommentsDialog } from "@/hooks/useMapEditorCommentsDialog";
import type { useMapEditorLearn } from "@/hooks/useMapEditorLearn";
import type { useMapEditorNotifications } from "@/hooks/useMapEditorNotifications";
import type { useMapEditorVoice } from "@/hooks/useMapEditorVoice";
import type { useMapImageExport } from "@/hooks/useMapImageExport";
import type { useMapPersistence } from "@/hooks/useMapPersistence";
import type { useMapPrintExport } from "@/hooks/useMapPrintExport";
import type { useMapResolutionFilter } from "@/hooks/useMapResolutionFilter";
import type { useMapTourEditor } from "@/hooks/useMapTourEditor";
import type { useMapViewBookmarks } from "@/hooks/useMapViewBookmarks";
import type { useMapViewNavigation } from "@/hooks/useMapViewNavigation";
import type { useNodeDuplicationAction } from "@/hooks/useNodeDuplicationAction";
import type { useNodeIndentAction } from "@/hooks/useNodeIndentAction";
import type { useNodeMergeDialog } from "@/hooks/useNodeMergeDialog";
import type { useNodeOnlyDeletionAction } from "@/hooks/useNodeOnlyDeletionAction";
import type { useNodeParentInsertionAction } from "@/hooks/useNodeParentInsertionAction";
import type { useNodePins } from "@/hooks/useNodePins";
import type { useNodeSplitDialog } from "@/hooks/useNodeSplitDialog";
import type { useOutlineExport } from "@/hooks/useOutlineExport";
import type { useOutlineImport } from "@/hooks/useOutlineImport";
import type { useSiblingReorderAction } from "@/hooks/useSiblingReorderAction";
import { ExportScopeControl } from "@/components/layout/ExportScopeControl";
import { BranchMoveControl } from "@/components/layout/BranchMoveControl";
import { BranchNavigationControls } from "@/components/layout/BranchNavigationControls";
import { CommandPaletteControl } from "@/components/layout/CommandPaletteControl";
import { MapViewBookmarkControls } from "@/components/layout/MapViewBookmarkControls";
import { LabelReplaceControl } from "@/components/layout/LabelReplaceControl";
import { NodeMergeControl } from "@/components/layout/NodeMergeControl";
import { NodeSplitControl } from "@/components/layout/NodeSplitControl";
import { NodeImportanceSelector } from "@/components/layout/NodeImportanceSelector";
import { DepthLimitControl } from "@/components/layout/DepthLimitControl";
import { HighlightModeControl } from "@/components/layout/HighlightModeControl";
import { NodePinControls } from "@/components/layout/NodePinControls";
import { ResolutionFilterSelector } from "@/components/layout/ResolutionFilterSelector";
import { WheelZoomSensitivityControl } from "@/components/layout/WheelZoomSensitivityControl";
import { ExchangeExportControls } from "@/components/layout/ExchangeExportControls";
import { ExchangeImportControl } from "@/components/layout/ExchangeImportControl";
import { MapImageExportControls } from "@/components/layout/MapImageExportControls";
import type { MapPrintControls as PrintControls } from "@/components/layout/MapPrintControls";
import { OutlineExportControls } from "@/components/layout/OutlineExportControls";
import { MapHistoryControls } from "@/components/layout/MapHistoryControls";
import { NodeCollapseControl } from "@/components/layout/NodeCollapseControl";
import { NodeDuplicateControl } from "@/components/layout/NodeDuplicateControl";
import { NodeIndentControl } from "@/components/layout/NodeIndentControl";
import { NodeOnlyDeleteControl } from "@/components/layout/NodeOnlyDeleteControl";
import { NodeParentInsertControl } from "@/components/layout/NodeParentInsertControl";
import { NodeSiblingOrderControl } from "@/components/layout/NodeSiblingOrderControl";
import { MapPersistenceControls } from "@/components/layout/MapPersistenceControls";
import { OutlineImportControl } from "@/components/layout/OutlineImportControl";
import { CommentsControl } from "@/components/layout/CommentsControl";
import { CollabControl } from "@/components/layout/CollabControl";
import { ShareNotificationsInbox } from "@/components/share/ShareNotificationsInbox";
import { ShareControl } from "@/components/layout/ShareControl";
import { TourEditorControl } from "@/components/layout/TourEditorControl";
import { PresentationStartControl } from "@/components/layout/PresentationStartControl";
import { LearnModeControl } from "@/components/layout/LearnModeControl";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import { VoiceInputControl } from "@/components/layout/VoiceInputControl";
import type { Node } from "@/types/node";
import type { NodeImportance } from "@/types/nodeImportance";
import type { MapStageViewportHandle } from "@/components/map/MapStage";
import type { SelectionImportanceSummary } from "@/domain/nodes/selectionImportanceSummary";
import type { UiPrefsV1 } from "@/domain/uiPrefs/uiPrefsModel";
import type { NodeSearchNavigationResult } from "@/hooks/useNodeSearchNavigation";
import type { HighlightMode } from "@/domain/nodes/highlightSets";
import type { ExportScope } from "@/domain/exportScope/exportScope";
import type { ExportFormatControls } from "@/domain/exportScope/exportFormatAvailability";
import type { ShareSession } from "@/domain/share/shareSession";
import type { MapCommentsDialogFilter } from "@/components/layout/MapCommentsDialog";

type HistoryInput = {
  listening: boolean;
  effectiveCanUndo: boolean;
  editorShortcutsEnabled: boolean;
  playingPresentation: boolean;
  effectiveCanRedo: boolean;
  effectiveUndo: () => boolean;
  effectiveRedo: () => boolean;
};

export function buildHistorySlot({
  listening, effectiveCanUndo, editorShortcutsEnabled, playingPresentation, effectiveCanRedo,
  effectiveUndo, effectiveRedo,
}: HistoryInput) {
  return (
    <MapHistoryControls
      canUndo={effectiveCanUndo && (editorShortcutsEnabled || listening) && !playingPresentation}
      canRedo={effectiveCanRedo && (editorShortcutsEnabled || listening) && !playingPresentation}
      onUndo={effectiveUndo}
      onRedo={effectiveRedo}
    />
  );
}

type EditingInput = {
  editorShortcutsEnabled: boolean;
  playingPresentation: boolean;
  commandPalette: ReturnType<typeof useCommandPalette>;
  openCommandPalette: () => void;
  commandPaletteButtonRef: RefObject<HTMLButtonElement | null>;
  uiPrefs: UiPrefsV1;
  setWheelZoomSensitivity: (value: number) => void;
  importanceSummary: SelectionImportanceSummary;
  updateNodesImportance: (ids: readonly number[], importance: NodeImportance) => boolean;
  importanceTargetIds: readonly number[];
  selectedNodeId: number | null;
  branchCollapse: ReturnType<typeof useBranchCollapse>;
  selectedNode: Node | null;
  duplication: ReturnType<typeof useNodeDuplicationAction>;
  branchMove: ReturnType<typeof useBranchMoveDialog>;
  collabBulkBlocked: string | null;
  branchMoveButtonRef: RefObject<HTMLButtonElement | null>;
  siblingReorder: ReturnType<typeof useSiblingReorderAction>;
  moveSelectedSiblingUp: () => void;
  moveSelectedSiblingDown: () => void;
  nodeIndent: ReturnType<typeof useNodeIndentAction>;
  outdentSelected: () => void;
  indentSelected: () => void;
  nodeParentInsertion: ReturnType<typeof useNodeParentInsertionAction>;
  nodeOnlyDeletion: ReturnType<typeof useNodeOnlyDeletionAction>;
  labelReplace: ReturnType<typeof useLabelReplaceDialog>;
  nodes: Node[];
  labelReplaceButtonRef: RefObject<HTMLButtonElement | null>;
  nodeSplit: ReturnType<typeof useNodeSplitDialog>;
  nodeSplitButtonRef: RefObject<HTMLButtonElement | null>;
  nodeMerge: ReturnType<typeof useNodeMergeDialog>;
  nodeMergeButtonRef: RefObject<HTMLButtonElement | null>;
};

function buildEditingSlots({
  editorShortcutsEnabled, playingPresentation, commandPalette, openCommandPalette,
  commandPaletteButtonRef, uiPrefs, setWheelZoomSensitivity, importanceSummary,
  updateNodesImportance, importanceTargetIds, selectedNodeId, branchCollapse, selectedNode,
  duplication, branchMove, collabBulkBlocked, branchMoveButtonRef, siblingReorder,
  moveSelectedSiblingUp, moveSelectedSiblingDown, nodeIndent, outdentSelected, indentSelected,
  nodeParentInsertion, nodeOnlyDeletion, labelReplace, nodes, labelReplaceButtonRef, nodeSplit,
  nodeSplitButtonRef, nodeMerge, nodeMergeButtonRef,
}: EditingInput) {
  return {
    commandPalette: (
      <CommandPaletteControl
        expanded={commandPalette.screen === "open"}
        onOpen={openCommandPalette}
        buttonRef={commandPaletteButtonRef}
      />
    ),
    wheelZoom: (
      <WheelZoomSensitivityControl
        value={uiPrefs.wheelZoomSensitivity}
        onChange={setWheelZoomSensitivity}
      />
    ),
    importance: (
      <NodeImportanceSelector
        importance={importanceSummary.kind === "uniform" ? importanceSummary.importance : null}
        disabled={importanceSummary.kind === "none" || playingPresentation}
        selectionCount={importanceSummary.kind === "none" ? 0 : importanceSummary.count}
        mixed={importanceSummary.kind === "mixed"}
        onChange={(importance) => {
          updateNodesImportance(importanceTargetIds, importance);
        }}
      />
    ),
    collapse: (
      <NodeCollapseControl
        selectedNodeId={selectedNodeId}
        canToggle={selectedNodeId !== null && branchCollapse.canToggle(selectedNodeId)}
        collapsed={selectedNodeId !== null && branchCollapse.collapsedNodeIds.has(selectedNodeId)}
        hiddenCount={selectedNodeId === null ? 0 : branchCollapse.hiddenCountById.get(selectedNodeId) ?? 0}
        onToggle={branchCollapse.toggle}
        disabled={playingPresentation}
      />
    ),
    duplicateBranch: (
      <NodeDuplicateControl
        disabled={selectedNode === null || !editorShortcutsEnabled}
        onDuplicate={duplication.duplicateSelected}
      />
    ),
    moveBranch: (
      <BranchMoveControl
        expanded={branchMove.screen !== "closed"}
        disabled={selectedNode === null || !editorShortcutsEnabled || collabBulkBlocked !== null}
        onOpen={branchMove.open}
        buttonRef={branchMoveButtonRef}
      />
    ),
    reorderSiblings: (
      <NodeSiblingOrderControl
        canMoveUp={siblingReorder.canMoveUp && editorShortcutsEnabled}
        canMoveDown={siblingReorder.canMoveDown && editorShortcutsEnabled}
        onMoveUp={moveSelectedSiblingUp}
        onMoveDown={moveSelectedSiblingDown}
      />
    ),
    changeHierarchy: (
      <NodeIndentControl
        canOutdent={nodeIndent.canOutdent && editorShortcutsEnabled}
        canIndent={nodeIndent.canIndent && editorShortcutsEnabled}
        onOutdent={outdentSelected}
        onIndent={indentSelected}
      />
    ),
    insertParent: (
      <NodeParentInsertControl
        canInsert={nodeParentInsertion.canInsert && editorShortcutsEnabled}
        onInsert={nodeParentInsertion.insertSelected}
      />
    ),
    deleteNodeOnly: (
      <NodeOnlyDeleteControl
        canDelete={nodeOnlyDeletion.canDelete && editorShortcutsEnabled}
        onDelete={nodeOnlyDeletion.deleteSelected}
      />
    ),
    bulkReplace: (
      <LabelReplaceControl
        expanded={labelReplace.screen !== "closed"}
        disabled={nodes.length === 0 || !editorShortcutsEnabled || collabBulkBlocked !== null}
        onOpen={labelReplace.open}
        buttonRef={labelReplaceButtonRef}
      />
    ),
    splitMerge: (
      <>
        <NodeSplitControl
          expanded={nodeSplit.screen !== "closed"}
          disabled={!nodeSplit.canOpen || !editorShortcutsEnabled || collabBulkBlocked !== null}
          disabledReason={collabBulkBlocked ?? nodeSplit.disabledReason}
          onOpen={nodeSplit.open}
          buttonRef={nodeSplitButtonRef}
        />
        <NodeMergeControl
          expanded={nodeMerge.screen !== "closed"}
          disabled={!nodeMerge.canOpen || !editorShortcutsEnabled || collabBulkBlocked !== null}
          disabledReason={collabBulkBlocked ?? nodeMerge.disabledReason}
          onOpen={nodeMerge.open}
          buttonRef={nodeMergeButtonRef}
        />
      </>
    ),
  };
}

type NavigationInput = {
  editorShortcutsEnabled: boolean;
  selectedNodeId: number | null;
  branchCollapse: ReturnType<typeof useBranchCollapse>;
  nodes: Node[];
  breadcrumb: readonly Node[];
  focusRootId: number | null;
  viewNavigation: ReturnType<typeof useMapViewNavigation>;
  canvasContainerRef: RefObject<HTMLDivElement | null>;
  selectedBranchIds: ReadonlySet<number> | null;
  canExpandSelectedBranch: boolean;
  canCollapseSelectedBranch: boolean;
  displayState: ReturnType<typeof useMapDisplayState>;
  selectedFitNodes: readonly Node[];
  viewportHandleRef: RefObject<MapStageViewportHandle | null>;
  recordBeforeViewportChange: () => void;
  setFocusRootId: (id: number | null) => void;
  navigateToNode: (nodeId: number, record?: boolean) => NodeSearchNavigationResult;
  bookmarks: ReturnType<typeof useMapViewBookmarks>;
  mapId: string;
  persistence: ReturnType<typeof useMapPersistence>;
  resolutionFilter: ReturnType<typeof useMapResolutionFilter>;
  maxDepth: number | null;
  setMaxDepth: (depth: number | null) => void;
  highlightMode: HighlightMode;
  setHighlightMode: (mode: HighlightMode) => void;
  nodePins: ReturnType<typeof useNodePins>;
};

function buildNavigationSlots({
  editorShortcutsEnabled, selectedNodeId, branchCollapse, nodes, breadcrumb, focusRootId,
  viewNavigation, canvasContainerRef, selectedBranchIds, canExpandSelectedBranch,
  canCollapseSelectedBranch, displayState, selectedFitNodes, viewportHandleRef,
  recordBeforeViewportChange, setFocusRootId, navigateToNode, bookmarks, mapId, persistence,
  resolutionFilter, maxDepth, setMaxDepth, highlightMode, setHighlightMode, nodePins,
}: NavigationInput) {
  return {
    branchNav: (
      <BranchNavigationControls
        breadcrumb={breadcrumb}
        focusing={focusRootId !== null}
        canGoBack={editorShortcutsEnabled && viewNavigation.canGoBack}
        canGoForward={editorShortcutsEnabled && viewNavigation.canGoForward}
        onTravel={(direction) => {
          if (!editorShortcutsEnabled) return;
          if (viewNavigation.travel(direction)) canvasContainerRef.current?.focus();
        }}
        canFocus={editorShortcutsEnabled && selectedBranchIds !== null}
        canExpand={editorShortcutsEnabled && canExpandSelectedBranch}
        canCollapse={editorShortcutsEnabled && canCollapseSelectedBranch}
        canFitAll={editorShortcutsEnabled && displayState.fitNodes.length > 0}
        canFitSelection={editorShortcutsEnabled && selectedFitNodes.length > 0}
        onFitAll={() => {
          if (!editorShortcutsEnabled) return;
          viewportHandleRef.current?.fitNodes(displayState.fitNodes, recordBeforeViewportChange);
        }}
        onFitSelection={() => {
          if (!editorShortcutsEnabled) return;
          viewportHandleRef.current?.fitNodes(selectedFitNodes, recordBeforeViewportChange);
        }}
        onToggleFocus={() => {
          if (!editorShortcutsEnabled) return;
          const nextFocusId = focusRootId === null ? selectedNodeId : null;
          if (nextFocusId === focusRootId) return;
          recordBeforeViewportChange();
          setFocusRootId(nextFocusId);
        }}
        onSetSubtreeCollapsed={(collapsed) => {
          if (!editorShortcutsEnabled) return;
          if (selectedNodeId !== null) branchCollapse.setSubtreeCollapsed(selectedNodeId, collapsed);
        }}
        onNavigate={(id) => {
          if (!editorShortcutsEnabled) return;
          if (navigateToNode(id) !== "missing") canvasContainerRef.current?.focus();
        }}
      />
    ),
    viewBookmarks: (
      <MapViewBookmarkControls
        key={bookmarks.key ?? mapId}
        unavailable={bookmarks.key === null}
        disabled={!bookmarks.ready || !persistence.hydrated || !editorShortcutsEnabled}
        bookmarks={bookmarks.bookmarks}
        onSave={(name) => bookmarks.save(name, viewNavigation.captureView())}
        onApply={(snapshot) => {
          if (viewNavigation.applyView(snapshot, viewNavigation.recordNavigation)) {
            canvasContainerRef.current?.focus();
          }
        }}
        onDelete={bookmarks.remove}
      />
    ),
    resolutionFilter: (
      <ResolutionFilterSelector
        mode={resolutionFilter.mode}
        level={resolutionFilter.level}
        onChange={resolutionFilter.setMode}
      />
    ),
    depthLimit: (
      <DepthLimitControl maxDepth={maxDepth} onChange={setMaxDepth} />
    ),
    highlightMode: (
      <HighlightModeControl mode={highlightMode} onChange={setHighlightMode} />
    ),
    nodePins: (
      <NodePinControls
        pins={nodePins.pins}
        nodes={nodes}
        canRegister={nodePins.canRegister}
        onRegister={() => {
          nodePins.registerPin();
        }}
        onJump={(nodeId) => {
          nodePins.jumpToPin(nodeId);
        }}
        onDelete={(nodeId) => {
          nodePins.deletePin(nodeId);
        }}
      />
    ),
  };
}

type PresentationInput = {
  tourEditor: ReturnType<typeof useMapTourEditor>;
  tourHeaderDisabled: boolean;
  tourEditorButtonRef: RefObject<HTMLButtonElement | null>;
  presentationStartControlDisabled: boolean;
  handlePresentationStart: () => void;
  presentationStartButtonRef: RefObject<HTMLButtonElement | null>;
};

function buildPresentationSlots({
  tourEditor, tourHeaderDisabled, tourEditorButtonRef, presentationStartControlDisabled,
  handlePresentationStart, presentationStartButtonRef,
}: PresentationInput) {
  return {
    tour: (
      <TourEditorControl
        expanded={tourEditor.screen === "open"}
        disabled={tourHeaderDisabled}
        onOpen={tourEditor.open}
        buttonRef={tourEditorButtonRef}
      />
    ),
    presentation: (
      <PresentationStartControl
        disabled={presentationStartControlDisabled}
        onStart={handlePresentationStart}
        buttonRef={presentationStartButtonRef}
      />
    ),
  };
}

type LearningInput = {
  listening: boolean;
  playingPresentation: boolean;
  hasMapConflict: boolean;
  isMapExternallyDeleted: boolean;
  collabLearnBlocked: string | null;
  learning: ReturnType<typeof useMapEditorLearn>;
};

function buildLearningSlots({
  listening, playingPresentation, hasMapConflict, isMapExternallyDeleted, collabLearnBlocked,
  learning,
}: LearningInput) {
  return {
    learnMode: (
      <>
        <LearnModeControl
          learningActive={learning.learningActive}
          disabled={
            playingPresentation
            || hasMapConflict
            || isMapExternallyDeleted
            || collabLearnBlocked !== null
            || (!learning.learningActive && (learning.learnStartBlockedReason !== null || listening))
          }
          onToggle={learning.handleToggleLearnMode}
          buttonRef={learning.learnModeButtonRef}
        />
        {learning.learningActive && (
          <>
            <button
              type="button"
              className="shrink-0 rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200"
              disabled={learning.learnGenerateBlockedReason !== null}
              onClick={() => learning.handleGenerateLearnReviewCards()}
            >
              復習カードを生成
            </button>
            <button
              type="button"
              className="shrink-0 rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200"
              onClick={() => learning.handleOpenLearnReviewCards()}
              onKeyDown={preventRepeatedActivationClick}
            >
              復習カード
            </button>
            <button
              type="button"
              className="shrink-0 rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200"
              disabled={learning.learnResetBlockedReason !== null}
              onClick={() => learning.learnMode.openResetDialog()}
              onKeyDown={preventRepeatedActivationClick}
            >
              進捗をリセット
            </button>
          </>
        )}
      </>
    ),
  };
}

type VoiceInput = {
  voiceInputControlDisabled: boolean;
  isNarrowViewport: boolean;
  userChoseMapOnNarrow: boolean;
  voiceInputButtonRef: RefObject<HTMLButtonElement | null>;
  voice: ReturnType<typeof useMapEditorVoice>;
};

function buildVoiceSlots({
  voiceInputControlDisabled, isNarrowViewport, userChoseMapOnNarrow, voiceInputButtonRef, voice,
}: VoiceInput) {
  return {
    voiceInput: (
      <VoiceInputControl
        voiceListening={voice.listening}
        interimTranscript={voice.interimTranscript}
        onVoiceToggle={voice.handleVoiceToggle}
        disabled={voiceInputControlDisabled}
        isNarrowViewport={isNarrowViewport}
        userChoseMapOnNarrow={userChoseMapOnNarrow}
        voiceDestination={voice.voiceDestination}
        onVoiceDestinationChange={voice.setVoiceDestination}
        buttonRef={voiceInputButtonRef}
      />
    ),
  };
}

type ImportInput = {
  editorShortcutsEnabled: boolean;
  outlineImport: ReturnType<typeof useOutlineImport>;
  collabOutlineImportBlocked: string | null;
  outlineImportButtonRef: RefObject<HTMLButtonElement | null>;
  exchangeImport: ReturnType<typeof useExchangeImport>;
  exchangeOpmlButtonRef: RefObject<HTMLButtonElement | null>;
  exchangeCsvButtonRef: RefObject<HTMLButtonElement | null>;
  exchangeXmindButtonRef: RefObject<HTMLButtonElement | null>;
  exchangeFreemindButtonRef: RefObject<HTMLButtonElement | null>;
};

function buildImportSlots({
  editorShortcutsEnabled, outlineImport, collabOutlineImportBlocked, outlineImportButtonRef,
  exchangeImport, exchangeOpmlButtonRef, exchangeCsvButtonRef, exchangeXmindButtonRef,
  exchangeFreemindButtonRef,
}: ImportInput) {
  return {
    importBullets: (
      <OutlineImportControl
        expanded={outlineImport.screen !== "closed"}
        disabled={!editorShortcutsEnabled || collabOutlineImportBlocked !== null}
        onOpen={outlineImport.open}
        buttonRef={outlineImportButtonRef}
      />
    ),
    importOpmlCsv: (
      <ExchangeImportControl
        opmlExpanded={exchangeImport.screen !== "closed" && exchangeImport.entry === "opml"}
        csvExpanded={exchangeImport.screen !== "closed" && exchangeImport.entry === "csv-tsv"}
        xmindExpanded={exchangeImport.screen !== "closed" && exchangeImport.entry === "xmind"}
        freemindExpanded={
          exchangeImport.screen !== "closed" && exchangeImport.entry === "freemind"
        }
        disabled={!editorShortcutsEnabled || collabOutlineImportBlocked !== null}
        onOpen={exchangeImport.open}
        opmlButtonRef={exchangeOpmlButtonRef}
        csvButtonRef={exchangeCsvButtonRef}
        xmindButtonRef={exchangeXmindButtonRef}
        freemindButtonRef={exchangeFreemindButtonRef}
      />
    ),
  };
}

type ExportInput = {
  MapPrintControls: typeof PrintControls;
  editorShortcutsEnabled: boolean;
  persistence: ReturnType<typeof useMapPersistence>;
  exportScope: ExportScope;
  setExportScope: (scope: ExportScope) => void;
  selectionScopeAvailable: boolean;
  handleExportJson: () => void;
  exportButtonRef: RefObject<HTMLButtonElement | null>;
  effectiveExportFormatControls: ExportFormatControls;
  collabJsonImportBlocked: string | null;
  imageExport: ReturnType<typeof useMapImageExport>;
  exportNodes: Node[];
  printSettingsOpen: boolean;
  setPrintSettingsOpen: (open: boolean) => void;
  print: ReturnType<typeof useMapPrintExport>;
  dialogMouseClickedAtRef: RefObject<number | null>;
  outlineExport: ReturnType<typeof useOutlineExport>;
  exchangeExport: ReturnType<typeof useExchangeExport>;
};

function useExportSlots({
  MapPrintControls,
  editorShortcutsEnabled, persistence, exportScope, setExportScope, selectionScopeAvailable,
  handleExportJson, exportButtonRef, effectiveExportFormatControls, collabJsonImportBlocked,
  imageExport, exportNodes, printSettingsOpen, setPrintSettingsOpen, print, dialogMouseClickedAtRef,
  outlineExport, exchangeExport,
}: ExportInput) {
  const onPrintMouseClick = useCallback(() => {
    dialogMouseClickedAtRef.current = Date.now();
  }, [dialogMouseClickedAtRef]);
  return {
    exportTarget: (
      <ExportScopeControl
        scope={exportScope}
        onChange={setExportScope}
        selectionAvailable={selectionScopeAvailable}
      />
    ),
    exportJson: (
      <MapPersistenceControls
        onExport={handleExportJson}
        onImport={persistence.importJsonFile}
        exportButtonRef={exportButtonRef}
        jsonExportEnabled={effectiveExportFormatControls.json.enabled}
        jsonExportDisabledReason={effectiveExportFormatControls.json.disabledReason}
        jsonImportEnabled={editorShortcutsEnabled && collabJsonImportBlocked === null}
      />
    ),
    exportPngSvg: (
      <MapImageExportControls
        onExportPng={imageExport.exportPng}
        onExportSvg={imageExport.exportSvg}
        onExportHtml={imageExport.exportHtml}
        isExportingPng={imageExport.isExportingPng}
        pngEnabled={effectiveExportFormatControls.png.enabled}
        svgEnabled={effectiveExportFormatControls.svg.enabled}
        htmlEnabled={effectiveExportFormatControls.html.enabled}
        pngDisabledReason={effectiveExportFormatControls.png.disabledReason}
        svgDisabledReason={effectiveExportFormatControls.svg.disabledReason}
        htmlDisabledReason={effectiveExportFormatControls.html.disabledReason}
      />
    ),
    printPdf: (
      <MapPrintControls
        nodes={exportNodes}
        {...effectiveExportFormatControls.print}
        canOpen={editorShortcutsEnabled && effectiveExportFormatControls.print.enabled}
        open={printSettingsOpen}
        onOpen={() => setPrintSettingsOpen(true)}
        onClose={() => setPrintSettingsOpen(false)}
        print={print}
        onMouseClick={onPrintMouseClick}
      />
    ),
    exportMdBullets: (
      <OutlineExportControls
        onExportMarkdown={outlineExport.exportMarkdown}
        onExportPlainText={outlineExport.exportPlainText}
        markdownEnabled={effectiveExportFormatControls.markdown.enabled}
        plainTextEnabled={effectiveExportFormatControls.bullets.enabled}
        markdownDisabledReason={effectiveExportFormatControls.markdown.disabledReason}
        plainTextDisabledReason={effectiveExportFormatControls.bullets.disabledReason}
      />
    ),
    exportOpmlCsvTsv: (
      <ExchangeExportControls
        onExportOpml={exchangeExport.exportOpml}
        onExportCsv={exchangeExport.exportCsv}
        onExportTsv={exchangeExport.exportTsv}
        opmlEnabled={effectiveExportFormatControls.opml.enabled}
        csvEnabled={effectiveExportFormatControls.csv.enabled}
        tsvEnabled={effectiveExportFormatControls.tsv.enabled}
        opmlDisabledReason={effectiveExportFormatControls.opml.disabledReason}
        csvDisabledReason={effectiveExportFormatControls.csv.disabledReason}
        tsvDisabledReason={effectiveExportFormatControls.tsv.disabledReason}
      />
    ),
  };
}

type SharingInput = {
  collab: ReturnType<typeof useMapEditorCollab>;
  collabJoinToken: string | null;
  shareSession: ShareSession;
  shareDialogOpen: boolean;
  shareOpenBlockedReason: string | null;
  handleShareControlOpen: () => void;
  shareButtonRef: RefObject<HTMLButtonElement | null>;
  commentsDialog: ReturnType<typeof useMapEditorCommentsDialog>;
  commentsControlDisabledReason: string | null;
  openComments: (initialFilter: MapCommentsDialogFilter) => void;
  mapNotifications: ReturnType<typeof useMapEditorNotifications>;
};

function buildSharingSlots({
  collab, collabJoinToken, shareSession, shareDialogOpen, shareOpenBlockedReason,
  handleShareControlOpen, shareButtonRef, commentsDialog, commentsControlDisabledReason,
  openComments, mapNotifications,
}: SharingInput) {
  return {
    collab: (
      <CollabControl
        collabSession={collab.collabSession}
        participants={collab.participants}
        participantsState={collab.participantsState}
        allowRecovery={!collabJoinToken}
        onStartCollab={collab.onStartCollab}
        onLeaveCollab={collab.onLeaveCollab}
        onEndCollab={collab.onEndCollab}
        onRetryCollab={collab.onRetryCollab}
        shareSession={shareSession}
        startDisabledReason={collab.startDisabledReason}
      />
    ),
    share: (
      <ShareControl
        expanded={shareDialogOpen}
        disabled={shareOpenBlockedReason !== null}
        disabledReason={shareOpenBlockedReason ?? undefined}
        onOpen={handleShareControlOpen}
        buttonRef={shareButtonRef}
      />
    ),
    comments: (
      <CommentsControl
        expanded={commentsDialog.open}
        disabled={commentsControlDisabledReason !== null}
        disabledReason={commentsControlDisabledReason ?? undefined}
        onOpen={() => openComments("all")}
        buttonRef={commentsDialog.buttonRef}
        trailing={
          mapNotifications.scope !== null ? (
            <ShareNotificationsInbox
              notifications={mapNotifications.controller}
              expanded={mapNotifications.inboxOpen}
              onOpen={mapNotifications.openInbox}
              onClose={mapNotifications.closeInbox}
              onSelectThread={mapNotifications.selectThread}
            />
          ) : null
        }
      />
    ),
  };
}

type MapEditorDockInput = {
  history: HistoryInput;
  editing: EditingInput;
  navigation: NavigationInput;
  presentation: PresentationInput;
  learning: LearningInput;
  voice: VoiceInput;
  import: ImportInput;
  export: ExportInput;
  sharing: SharingInput;
};

export function useMapEditorDockNodes(input: MapEditorDockInput) {
  return {
    undoRedo: buildHistorySlot(input.history),
    ...buildEditingSlots(input.editing),
    ...buildNavigationSlots(input.navigation),
    ...buildPresentationSlots(input.presentation),
    ...buildLearningSlots(input.learning),
    ...buildVoiceSlots(input.voice),
    ...buildImportSlots(input.import),
    ...useExportSlots(input.export),
    ...buildSharingSlots(input.sharing),
  } satisfies Record<DockSlotId, ReactNode>;
}
