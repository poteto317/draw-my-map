import type { CommandId } from "@/domain/commands/commandTypes";
import {
  openCommandPaletteDialog,
  runCommandPaletteImmediateCore,
  type CommandPaletteDialogHandlers,
  type CommandPaletteImmediateCoreHandlers,
} from "@/components/map/commandPaletteCoreDispatch";

function immediateHandlers(
  overrides: Partial<CommandPaletteImmediateCoreHandlers> = {},
): CommandPaletteImmediateCoreHandlers {
  return {
    applyViewMode: jest.fn(),
    fitAll: jest.fn(),
    fitSelection: jest.fn(),
    focusBranch: jest.fn(() => true),
    clearFocus: jest.fn(),
    expandSubtree: jest.fn(() => true),
    collapseSubtree: jest.fn(() => true),
    undo: jest.fn(),
    redo: jest.fn(),
    duplicateBranch: jest.fn(),
    deleteNodeOnly: jest.fn(),
    insertParent: jest.fn(),
    moveSibling: jest.fn(),
    changeIndent: jest.fn(),
    focusInMapSearch: jest.fn(),
    addOutlineRoot: jest.fn(),
    addOutlineChild: jest.fn(),
    addOutlineSibling: jest.fn(),
    beginOutlineEdit: jest.fn(() => true),
    startLearn: jest.fn(() => true),
    endLearn: jest.fn(() => true),
    generateLearnCards: jest.fn(() => true),
    startVoiceInput: jest.fn(() => true),
    stopVoiceInput: jest.fn(() => true),
    ...overrides,
  };
}

function dialogHandlers(
): CommandPaletteDialogHandlers {
  return {
    openLabelReplace: jest.fn(),
    openBranchMove: jest.fn(),
    openNodeSplit: jest.fn(),
    openNodeMerge: jest.fn(),
    openAiBranchSummary: jest.fn(),
    openAiImportance: jest.fn(),
    openAiChildCandidates: jest.fn(),
    openAiClassifyReorder: jest.fn(),
    openAiDuplicates: jest.fn(),
    openAiMissingPerspectives: jest.fn(),
    openCrossMapSearch: jest.fn(),
    openRegisterPart: jest.fn(),
    openInsertPart: jest.fn(),
    openDeletePart: jest.fn(),
    openLearnReset: jest.fn(),
    openLearnCards: jest.fn(),
  };
}

describe("runCommandPaletteImmediateCore", () => {
  it.each<[
    CommandId,
    keyof CommandPaletteImmediateCoreHandlers,
    ...unknown[],
  ]>([
    ["view.map", "applyViewMode", "map"],
    ["view.outline", "applyViewMode", "outline"],
    ["view.fit-all", "fitAll"],
    ["view.fit-selection", "fitSelection"],
    ["view.focus-clear", "clearFocus"],
    ["edit.undo", "undo"],
    ["edit.redo", "redo"],
    ["edit.duplicate-branch", "duplicateBranch"],
    ["edit.delete-node-only", "deleteNodeOnly"],
    ["edit.insert-parent", "insertParent"],
    ["edit.move-sibling-up", "moveSibling", "up"],
    ["edit.move-sibling-down", "moveSibling", "down"],
    ["edit.indent", "changeIndent", "indent"],
    ["edit.outdent", "changeIndent", "outdent"],
    ["search.focus-in-map", "focusInMapSearch"],
    ["outline.add-root", "addOutlineRoot"],
    ["outline.add-child", "addOutlineChild"],
    ["outline.add-sibling", "addOutlineSibling"],
  ])("%s は %s に委譲する", (id, handler, ...args) => {
    const handlers = immediateHandlers();

    expect(runCommandPaletteImmediateCore(id, handlers)).toBe(true);
    expect(handlers[handler]).toHaveBeenCalledWith(...args);
    for (const other of Object.values(handlers).filter((candidate) => candidate !== handlers[handler])) {
      expect(other).not.toHaveBeenCalled();
    }
  });

  it.each<[CommandId, keyof CommandPaletteImmediateCoreHandlers]>([
    ["view.focus-branch", "focusBranch"],
    ["view.expand-subtree", "expandSubtree"],
    ["view.collapse-subtree", "collapseSubtree"],
    ["outline.begin-edit", "beginOutlineEdit"],
    ["voice-input.start", "startVoiceInput"],
    ["voice-input.stop", "stopVoiceInput"],
    ["learn.start", "startLearn"],
    ["learn.end", "endLearn"],
    ["learn.generate-cards", "generateLearnCards"],
  ])("%s は %s が返す成功・拒否をそのまま返す", (id, handler) => {
    const action = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const handlers = immediateHandlers({ [handler]: action });

    expect(runCommandPaletteImmediateCore(id, handlers)).toBe(false);
    expect(runCommandPaletteImmediateCore(id, handlers)).toBe(true);
    expect(action.mock.calls).toEqual([[], []]);
  });

  it.each(["edit.open-label-replace", "unknown.id"])("%s は即時ハンドラを呼ばない", (id) => {
    const handlers = immediateHandlers();

    expect(runCommandPaletteImmediateCore(id, handlers)).toBe(false);
    for (const callback of Object.values(handlers)) {
      expect(callback).not.toHaveBeenCalled();
    }
  });
});

describe("openCommandPaletteDialog", () => {
  it.each<[CommandId, keyof CommandPaletteDialogHandlers]>([
    ["edit.open-label-replace", "openLabelReplace"],
    ["edit.open-branch-move", "openBranchMove"],
    ["edit.open-node-split", "openNodeSplit"],
    ["edit.open-node-merge", "openNodeMerge"],
    ["edit.open-ai-branch-summary", "openAiBranchSummary"],
    ["edit.open-ai-importance", "openAiImportance"],
    ["edit.open-ai-child-candidates", "openAiChildCandidates"],
    ["edit.open-ai-classify-reorder", "openAiClassifyReorder"],
    ["edit.open-ai-duplicates", "openAiDuplicates"],
    ["edit.open-ai-missing-perspectives", "openAiMissingPerspectives"],
    ["search.open-cross-map", "openCrossMapSearch"],
    ["edit.register-part", "openRegisterPart"],
    ["edit.insert-part", "openInsertPart"],
    ["edit.delete-part", "openDeletePart"],
    ["learn.reset-progress", "openLearnReset"],
    ["learn.open-cards", "openLearnCards"],
  ])("%s は %s を開く", (id, handler) => {
    const handlers = dialogHandlers();

    expect(openCommandPaletteDialog(id, handlers)).toBe(true);
    expect(handlers[handler]).toHaveBeenCalledTimes(1);
    for (const other of Object.values(handlers).filter((candidate) => candidate !== handlers[handler])) {
      expect(other).not.toHaveBeenCalled();
    }
  });

  it("即時実行の ID ではダイアログを開かない", () => {
    const handlers = dialogHandlers();

    expect(openCommandPaletteDialog("view.map", handlers)).toBe(false);
    for (const callback of Object.values(handlers)) {
      expect(callback).not.toHaveBeenCalled();
    }
  });
});
