import { renderHook } from "@testing-library/react";
import { useMapEditorCommandPalette } from "../useMapEditorCommandPalette";

function createOptions(query: string, effectiveCanUndo = true) {
  const entry = { enabled: false as const, reason: "未選択" };
  const dialog = { open: jest.fn(), canOpen: false, disabledReason: null };
  return {
    commandPalette: {
      query, activeIndex: 0, screen: "open", close: jest.fn(), setReject: jest.fn(),
      open: jest.fn(), focusRequest: null, consumeFocusRequest: jest.fn(),
    },
    editorShortcutsEnabled: false, publishCommandPaletteNotice: jest.fn(),
    view: {
      viewMode: "map", applyViewMode: jest.fn(), recordBeforeViewportChange: jest.fn(),
      viewportHandleRef: { current: null }, canvasContainerRef: { current: null },
      nodeSearchInputRef: { current: null }, fitNodes: [], selectedFitNodes: [],
      focusing: false, setFocusRootId: jest.fn(), hasBranch: false,
      canExpandSelectedBranch: false, canCollapseSelectedBranch: false,
      branchCollapse: { setSubtreeCollapsed: jest.fn() },
    },
    edit: {
      selectedNodeId: null, hasSelectedNode: false, hasNodes: true,
      nodeOpsBlockedByCanvasSelection: false, isProtectedMode: false,
      hasConflict: false, isExternallyDeleted: false, collabBulkBlocked: null,
      effectiveCanUndo, effectiveCanRedo: false, effectiveUndo: jest.fn(), effectiveRedo: jest.fn(),
      duplication: { duplicateSelected: jest.fn() },
      nodeOnlyDeletion: { canDelete: false, deleteSelected: jest.fn() },
      nodeParentInsertion: { canInsert: false, insertSelected: jest.fn() },
      siblingReorder: { canMoveUp: false, canMoveDown: false, moveSelected: jest.fn() },
      nodeIndent: { canIndent: false, canOutdent: false, changeSelected: jest.fn() },
      outlineModel: { duplicateIds: false, invalidStructure: false, allNodeIds: new Set<number>() },
      outlineActions: {
        structureCanDelete: false, structureCanMoveUp: false, structureCanMoveDown: false,
        structureCanIndent: false, structureCanOutdent: false, deleteSelectedCore: jest.fn(),
        moveCore: jest.fn(), changeIndentCore: jest.fn(), addRootCore: jest.fn(),
        addChildCore: jest.fn(), addSiblingCore: jest.fn(), beginEditCore: jest.fn(),
      },
    },
    dialogs: {
      labelReplace: dialog, branchMove: dialog, nodeSplit: dialog, nodeMerge: dialog,
      aiAssist: {
        open: jest.fn(), summaryEntry: entry, importanceEntry: entry, childEntry: entry,
        classifyEntry: entry, duplicatesEntry: entry, perspectivesEntry: entry,
      },
      crossMapDialogs: { openCrossMapSearch: jest.fn() },
      partsLibrary: { refresh: jest.fn(), canRegister: false, parts: [] }, setPartsDialogMode: jest.fn(),
    },
    modes: {
      learningActive: false, playingPresentation: false, listening: false,
      learnStartBlockedReason: null, learnResetBlockedReason: null, learnGenerateBlockedReason: null,
      canVoiceInputStart: false, canVoiceInputStop: false, voiceStartDisabledReason: null,
      startVoiceFromPalette: jest.fn(), stopVoiceFromPalette: jest.fn(),
      startLearnFromPalette: jest.fn(), endLearnFromPalette: jest.fn(),
      handleGenerateLearnReviewCards: jest.fn(), handleOpenLearnReviewCards: jest.fn(),
      learnMode: { openResetDialog: jest.fn() },
    },
  } satisfies Parameters<typeof useMapEditorCommandPalette>[0];
}

test("Undo を絞り込み、再描画後の可否と操作で実行する", () => {
  const first = createOptions("Undo");
  const { result, rerender } = renderHook(useMapEditorCommandPalette, { initialProps: first });
  expect(result.current.filteredPalette.items.map(item => item.definition.id)).toEqual(["edit.undo"]);
  const execute = result.current.handleExecutePaletteActive;
  const blocked = createOptions("Undo", false);
  rerender(blocked);
  expect(result.current.filteredPalette.items[0].availability.enabled).toBe(false);
  execute();
  expect(first.commandPalette.setReject).toHaveBeenCalled();
  expect(first.edit.effectiveUndo).not.toHaveBeenCalled();
  const latest = createOptions("Undo");
  rerender(latest);
  result.current.handleExecutePaletteActive();
  expect(latest.edit.effectiveUndo).toHaveBeenCalledTimes(1);
});

test("アウトライン表示に切り替える", () => {
  const options = createOptions("アウトライン表示");
  const { result } = renderHook(() => useMapEditorCommandPalette(options));
  result.current.handleExecutePaletteActive();
  expect(options.view.applyViewMode).toHaveBeenCalledWith("outline");
});

test("全マップ検索ダイアログを開く", () => {
  const options = createOptions("全マップ検索");
  const { result } = renderHook(() => useMapEditorCommandPalette(options));
  result.current.handleExecutePaletteActive();
  expect(options.dialogs.crossMapDialogs.openCrossMapSearch).toHaveBeenCalledTimes(1);
});
