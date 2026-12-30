import { renderHook } from "@testing-library/react";
import { resolveAllAiAssistEntryAvailabilities } from "@/domain/aiAssist/aiAssistEntryAvailability";
import type { EditorViewMode } from "@/domain/view/editorViewMode";
import { createTestNode } from "@/testing/createTestNode";
import { useMapEditorCommandPalette } from "../useMapEditorCommandPalette";

function createOptions(query: string, effectiveCanUndo = true) {
  const entry = { enabled: false as const, reason: "未選択" };
  const dialog = () => ({ open: jest.fn(), canOpen: false, disabledReason: null });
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
      labelReplace: dialog(), branchMove: dialog(), nodeSplit: dialog(), nodeMerge: dialog(),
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

function selectedOptions(query: string, viewMode: EditorViewMode = "map", selectedNodeId = 23) {
  const options = createOptions(query);
  const allNodeIds = new Set(viewMode === "outline" ? [9, selectedNodeId] : []);
  return {
    ...options,
    view: { ...options.view, viewMode },
    edit: {
      ...options.edit, selectedNodeId, hasSelectedNode: true,
      outlineModel: { ...options.edit.outlineModel, allNodeIds },
    },
  };
}

function executeCommand(
  options: Parameters<typeof useMapEditorCommandPalette>[0],
  id: string,
  reason: "execute-immediate" | "execute-dialog",
) {
  const { result, rerender } = renderHook(useMapEditorCommandPalette, { initialProps: options });
  const activeIndex = result.current.filteredPalette.items.findIndex(item => item.definition.id === id);
  expect(activeIndex).toBeGreaterThanOrEqual(0);
  rerender({ ...options, commandPalette: { ...options.commandPalette, activeIndex } });
  const active = result.current.filteredPalette.items[activeIndex];
  expect(active.definition.id).toBe(id);
  expect(active.availability.enabled).toBe(true);
  result.current.handleExecutePaletteActive();
  expect(options.commandPalette.setReject).not.toHaveBeenCalled();
  expect(options.commandPalette.close).toHaveBeenCalledTimes(1);
  expect(options.commandPalette.close).toHaveBeenCalledWith(reason);
}

function expectOnlyAction<T extends Record<string, jest.Mock>>(actions: T, target: keyof T, ...args: unknown[]) {
  expect(actions[target].mock.calls).toStrictEqual([args]);
  for (const [name, action] of Object.entries(actions)) {
    if (name !== target) expect(action).not.toHaveBeenCalled();
  }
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

test.each([
  ["map", "階層を下げる", "edit.indent", "indent"],
  ["map", "階層を上げる", "edit.outdent", "outdent"],
  ["outline", "階層を下げる", "edit.indent", "indent"],
  ["outline", "階層を上げる", "edit.outdent", "outdent"],
] as const)("%s の「%s」は表示中の画面だけで階層を変更する", (viewMode, query, id, direction) => {
  const options = selectedOptions(query, viewMode);
  const nodeIndent = {
    ...options.edit.nodeIndent,
    canIndent: viewMode === "map" && direction === "indent",
    canOutdent: viewMode === "map" && direction === "outdent",
  };
  const outlineActions = {
    ...options.edit.outlineActions,
    structureCanIndent: viewMode === "outline" && direction === "indent",
    structureCanOutdent: viewMode === "outline" && direction === "outdent",
  };

  executeCommand({ ...options, edit: { ...options.edit, nodeIndent, outlineActions } }, id, "execute-immediate");
  expectOnlyAction({ map: nodeIndent.changeSelected, outline: outlineActions.changeIndentCore }, viewMode, direction);
});

test.each([
  ["子を追加", "outline.add-child", "addChildCore"],
  ["兄弟を末尾に追加", "outline.add-sibling", "addSiblingCore"],
] as const)("アウトラインの「%s」は指定した関係のノードだけを追加する", (query, id, action) => {
  const options = selectedOptions(query, "outline");
  const { addRootCore, addChildCore, addSiblingCore } = options.edit.outlineActions;
  executeCommand(options, id, "execute-immediate");
  expectOnlyAction({ addRootCore, addChildCore, addSiblingCore }, action);
});

test.each([
  ["学習を開始", "learn.start", "idle", "startLearnFromPalette", "execute-immediate"],
  ["学習を終了", "learn.end", "learning", "endLearnFromPalette", "execute-immediate"],
  ["復習カードを生成", "learn.generate-cards", "learning", "handleGenerateLearnReviewCards", "execute-immediate"],
  ["学習の進捗をリセット", "learn.reset-progress", "learning", "openResetDialog", "execute-dialog"],
  ["復習カードを開く", "learn.open-cards", "learning", "handleOpenLearnReviewCards", "execute-dialog"],
  ["音声入力を開始", "voice-input.start", "idle", "startVoiceFromPalette", "execute-immediate"],
  ["音声入力を停止", "voice-input.stop", "listening", "stopVoiceFromPalette", "execute-immediate"],
] as const)("「%s」は該当する学習・音声操作だけを実行する", (query, id, state, action, reason) => {
  const options = createOptions(query);
  const modes = {
    ...options.modes,
    learningActive: state === "learning", listening: state === "listening",
    canVoiceInputStart: state === "idle", canVoiceInputStop: state === "listening",
  };
  const actions = {
    startLearnFromPalette: modes.startLearnFromPalette.mockReturnValue(true),
    endLearnFromPalette: modes.endLearnFromPalette.mockReturnValue(true),
    handleGenerateLearnReviewCards: modes.handleGenerateLearnReviewCards.mockReturnValue(true),
    openResetDialog: modes.learnMode.openResetDialog,
    handleOpenLearnReviewCards: modes.handleOpenLearnReviewCards,
    startVoiceFromPalette: modes.startVoiceFromPalette.mockResolvedValue(true),
    stopVoiceFromPalette: modes.stopVoiceFromPalette.mockReturnValue(true),
  };

  executeCommand({ ...options, modes }, id, reason);
  expectOnlyAction(actions, action);
  const notices = id.startsWith("learn.") && reason === "execute-immediate"
    ? [[{ kind: "status", message: `「${query}」を実行しました。` }]] : [];
  expect(options.publishCommandPaletteNotice.mock.calls).toStrictEqual(notices);
});

test.each([
  ["枝を別マップへ移動", "edit.open-branch-move", "branchMove"],
  ["ノードを統合", "edit.open-node-merge", "nodeMerge"],
] as const)("「%s」で対応するダイアログだけを開く", (query, id, target) => {
  const options = selectedOptions(query);
  const { labelReplace, branchMove, nodeSplit, nodeMerge } = options.dialogs;
  nodeMerge.canOpen = target === "nodeMerge";

  executeCommand(options, id, "execute-dialog");
  expectOnlyAction({
    labelReplace: labelReplace.open, branchMove: branchMove.open,
    nodeSplit: nodeSplit.open, nodeMerge: nodeMerge.open,
  }, target);
});

// 枝ごとにロックと子孫の有無を変え、AI 支援の可否の取り違えを検出する。
const aiNodes = [
  createTestNode({ id: 23, label: "子孫がすべてロック中" }),
  createTestNode({ id: 9, parentId: 23, label: "分類のみ可能", locked: true }),
  createTestNode({ id: 7, parentId: 9, locked: true }),
  createTestNode({ id: 13, label: "編集できる子孫が2件", locked: true }),
  createTestNode({ id: 14, parentId: 13, label: "編集できる子孫が1件", locked: true }),
  createTestNode({ id: 15, parentId: 14, label: "葉" }),
  createTestNode({ id: 16, parentId: 13, label: "別の葉" }),
];

test.each([
  ["edit.open-ai-branch-summary", "branch-summary", 23],
  ["edit.open-ai-importance", "importance", 14],
  ["edit.open-ai-child-candidates", "child-candidates", 15],
  ["edit.open-ai-classify-reorder", "classify-reorder", 9],
  ["edit.open-ai-duplicates", "duplicates", 13],
  ["edit.open-ai-missing-perspectives", "missing-perspectives", 16],
] as const)("%s は AI 支援の種類と起動元を渡す", (id, kind, selectedNodeId) => {
  const options = selectedOptions("AI", "map", selectedNodeId);
  const entries = resolveAllAiAssistEntryAvailabilities(aiNodes, [selectedNodeId], {
    isProtectedMode: false, hasConflict: false, isExternallyDeleted: false,
    playingPresentation: false, learningActive: false, voiceListening: false,
  });
  const aiAssist = {
    open: options.dialogs.aiAssist.open,
    summaryEntry: entries.summary, importanceEntry: entries.importance, childEntry: entries.child,
    classifyEntry: entries.classify, duplicatesEntry: entries.duplicates, perspectivesEntry: entries.perspectives,
  };

  executeCommand({ ...options, dialogs: { ...options.dialogs, aiAssist } }, id, "execute-dialog");
  expect(aiAssist.open.mock.calls).toStrictEqual([[kind, "palette"]]);
});
