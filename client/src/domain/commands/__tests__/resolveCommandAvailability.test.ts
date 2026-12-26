import { COMMAND_CATALOG } from "@/domain/commands/commandCatalog";
import { resolveCommandAvailability } from "@/domain/commands/resolveCommandAvailability";
import type { CommandAvailabilityContext, CommandDefinition, CommandId } from "@/domain/commands/commandTypes";

function baseContext(overrides: Partial<CommandAvailabilityContext> = {}): CommandAvailabilityContext {
  return {
    viewMode: "map",
    selectedNodeId: 1,
    focusing: false,
    isProtectedMode: false,
    hasConflict: false,
    isExternallyDeleted: false,
    canUndo: true,
    canRedo: true,
    canFitAll: true,
    canFitSelection: true,
    canFocusBranch: true,
    canExpandSubtree: true,
    canCollapseSubtree: true,
    canDuplicate: true,
    canDeleteNodeOnly: true,
    canInsertParent: true,
    canMoveSiblingUp: true,
    canMoveSiblingDown: true,
    canIndent: true,
    canOutdent: true,
    canOpenLabelReplace: true,
    canOpenBranchMove: true,
    canOpenNodeSplit: true,
    nodeSplitDisabledReason: null,
    canOpenNodeMerge: true,
    nodeMergeDisabledReason: null,
    canOpenAiBranchSummary: true,
    aiBranchSummaryDisabledReason: null,
    canOpenAiImportance: true,
    aiImportanceDisabledReason: null,
    canOpenAiChildCandidates: true,
    aiChildCandidatesDisabledReason: null,
    canOpenAiClassifyReorder: true,
    aiClassifyReorderDisabledReason: null,
    canOpenAiDuplicates: true,
    aiDuplicatesDisabledReason: null,
    canOpenAiMissingPerspectives: true,
    aiMissingPerspectivesDisabledReason: null,
    canRegisterPart: true,
    canInsertPart: true,
    canDeletePart: true,
    canFocusInMapSearch: true,
    canOpenCrossMapSearch: true,
    outlineCanAddRoot: true,
    outlineCanAddRelated: true,
    outlineCanEdit: true,
    learningActive: false,
    playingPresentation: false,
    canLearnStart: true,
    canLearnEnd: false,
    canLearnReset: false,
    canLearnGenerateCards: false,
    canLearnOpenCards: false,
    learnStartDisabledReason: null,
    learnResetDisabledReason: null,
    learnGenerateDisabledReason: null,
    voiceListening: false,
    canVoiceInputStart: true,
    canVoiceInputStop: false,
    voiceStartDisabledReason: null,
    collabBulkBlockedReason: null,
    ...overrides,
  };
}

describe("resolveCommandAvailability", () => {
  it("マップ専用コマンドはアウトラインで modeMismatch になる", () => {
    const ctx = baseContext({ viewMode: "outline" });
    const mapOnlyIds: CommandId[] = [
      "view.fit-all",
      "view.fit-selection",
      "view.focus-branch",
      "view.focus-clear",
      "view.expand-subtree",
      "view.collapse-subtree",
      "search.focus-in-map",
      "edit.duplicate-branch",
      "edit.insert-parent",
      "edit.open-label-replace",
      "edit.open-branch-move",
      "edit.open-node-split",
      "edit.open-node-merge",
    ];
    for (const id of mapOnlyIds) {
      expect(resolveCommandAvailability(id, ctx)).toEqual({
        enabled: false,
        modeMismatch: true,
        disabledReason: "マップ表示でのみ利用できます",
      });
    }
  });

  it("アウトライン専用コマンドはマップで modeMismatch になる", () => {
    const ctx = baseContext({ viewMode: "map" });
    for (const id of ["outline.add-root", "outline.add-child", "outline.add-sibling", "outline.begin-edit"] as const) {
      expect(resolveCommandAvailability(id, ctx)).toEqual({
        enabled: false,
        modeMismatch: true,
        disabledReason: "アウトライン表示でのみ利用できます",
      });
    }
  });

  it("両モードで使えるコマンドは modeMismatch にならない", () => {
    for (const viewMode of ["map", "outline"] as const) {
      const ctx = baseContext({ viewMode });
      expect(resolveCommandAvailability("edit.undo", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.redo", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.delete-node-only", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.move-sibling-up", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.indent", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.register-part", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.insert-part", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("edit.delete-part", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("search.open-cross-map", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("view.map", ctx).modeMismatch).toBe(false);
      expect(resolveCommandAvailability("view.outline", ctx).modeMismatch).toBe(false);
    }
  });

  it("部品コマンドは選択・一覧可否に従う", () => {
    expect(resolveCommandAvailability("edit.register-part", baseContext({ canRegisterPart: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "部品にするノードを 1 つだけ選んでください。",
    });
    expect(resolveCommandAvailability("edit.insert-part", baseContext({ canInsertPart: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "挿入できる部品がありません。",
    });
    expect(resolveCommandAvailability("edit.delete-part", baseContext({ canDeletePart: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "削除できる部品がありません。",
    });
    expect(resolveCommandAvailability("edit.register-part", baseContext({ canRegisterPart: true })).enabled).toBe(true);
  });

  it("can* が偽のときは enabled=false と理由を返す（modeMismatch ではない）", () => {
    expect(resolveCommandAvailability("edit.undo", baseContext({ canUndo: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "元に戻せる操作がありません",
    });
    expect(resolveCommandAvailability("edit.redo", baseContext({ canRedo: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "やり直せる操作がありません",
    });
    expect(resolveCommandAvailability("view.fit-selection", baseContext({ canFitSelection: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "選択中のノードがありません",
    });
    expect(resolveCommandAvailability("edit.move-sibling-up", baseContext({ canMoveSiblingUp: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "これ以上上へ移動できません",
    });
  });

  it("P36-E18b: 共同編集中はパレット MUTATING 一括を拒否し、単発は塞がない", () => {
    const reason = "共同編集中はこの操作をできません。";
    const ctx = baseContext({ collabBulkBlockedReason: reason });
    for (const id of [
      "edit.open-label-replace",
      "edit.open-branch-move",
      "edit.open-node-split",
      "edit.open-node-merge",
    ] as const) {
      expect(resolveCommandAvailability(id, ctx)).toEqual({
        enabled: false,
        modeMismatch: false,
        disabledReason: reason,
      });
    }
    expect(resolveCommandAvailability("edit.duplicate-branch", ctx).enabled).toBe(true);
    expect(resolveCommandAvailability("edit.delete-node-only", ctx).enabled).toBe(true);
    expect(resolveCommandAvailability("edit.insert-parent", ctx).enabled).toBe(true);
  });

  it("分割・統合は context の専用 disabledReason を使う", () => {
    expect(resolveCommandAvailability("edit.open-node-split", baseContext({
      canOpenNodeSplit: false,
      nodeSplitDisabledReason: "分割できるノードが選択されていません。",
    }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "分割できるノードが選択されていません。",
    });
    expect(resolveCommandAvailability("edit.open-node-merge", baseContext({
      canOpenNodeMerge: false,
      nodeMergeDisabledReason: "2 つ以上のノードを選択してください。",
    }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "2 つ以上のノードを選択してください。",
    });
  });

  it("枝に集中 / 集中終了は focusing と canFocusBranch で分かれる", () => {
    expect(resolveCommandAvailability("view.focus-branch", baseContext({ focusing: false, canFocusBranch: true })).enabled).toBe(true);
    expect(resolveCommandAvailability("view.focus-branch", baseContext({ focusing: true, canFocusBranch: true }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "すでに枝に集中しています",
    });
    expect(resolveCommandAvailability("view.focus-clear", baseContext({ focusing: true })).enabled).toBe(true);
    expect(resolveCommandAvailability("view.focus-clear", baseContext({ focusing: false }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "集中表示中ではありません",
    });
  });

  it("表示切替は現在モードと同じとき不可", () => {
    expect(resolveCommandAvailability("view.map", baseContext({ viewMode: "map" }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "すでにマップ表示です",
    });
    expect(resolveCommandAvailability("view.outline", baseContext({ viewMode: "outline" }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "すでにアウトライン表示です",
    });
    expect(resolveCommandAvailability("view.outline", baseContext({ viewMode: "map" })).enabled).toBe(true);
    expect(resolveCommandAvailability("view.map", baseContext({ viewMode: "outline" })).enabled).toBe(true);
  });

  it("保護モード・競合・外部削除は can* に畳み込まず enabled=false にする", () => {
    expect(resolveCommandAvailability("edit.duplicate-branch", baseContext({ isProtectedMode: true }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "保護モードのため実行できません",
    });
    expect(resolveCommandAvailability("edit.delete-node-only", baseContext({ hasConflict: true }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "競合中のため実行できません",
    });
    expect(resolveCommandAvailability("outline.add-root", baseContext({
      viewMode: "outline",
      isExternallyDeleted: true,
    }))).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "マップが外部で削除されているため実行できません",
    });
    // 閲覧系は保護モードでも can* に従う
    expect(resolveCommandAvailability("view.fit-all", baseContext({ isProtectedMode: true, canFitAll: true })).enabled).toBe(true);
    expect(resolveCommandAvailability("edit.undo", baseContext({ isProtectedMode: true, canUndo: true })).enabled).toBe(true);
  });

  it("modeMismatch は保護モードより優先する", () => {
    expect(resolveCommandAvailability("outline.add-root", baseContext({
      viewMode: "map",
      isProtectedMode: true,
    }))).toEqual({
      enabled: false,
      modeMismatch: true,
      disabledReason: "アウトライン表示でのみ利用できます",
    });
  });

  it("未登録 ID は不可を返す", () => {
    expect(resolveCommandAvailability("io.export-json", baseContext())).toEqual({
      enabled: false,
      modeMismatch: false,
      disabledReason: "未知のコマンドです",
    });
  });
  it.each(["edit.open-ai-branch-summary", "edit.open-ai-importance"])("%s は保護モード・競合・外部削除で既存の理由により無効", (id) => {
    expect(resolveCommandAvailability(id, baseContext({ isProtectedMode: true })).disabledReason).toBe("保護モードのため実行できません");
    expect(resolveCommandAvailability(id, baseContext({ hasConflict: true })).disabledReason).toBe("競合中のため実行できません");
    expect(resolveCommandAvailability(id, baseContext({ isExternallyDeleted: true })).disabledReason).toBe("マップが外部で削除されているため実行できません");
  });

  it("AI 支援はアウトライン表示でも使え、入口の理由をそのまま出す", () => {
    expect(resolveCommandAvailability("edit.open-ai-importance", baseContext({ viewMode: "outline" })).enabled).toBe(true);
    expect(resolveCommandAvailability("edit.open-ai-branch-summary", baseContext({
      canOpenAiBranchSummary: false, aiBranchSummaryDisabledReason: "子孫が無いため要約できません",
    }))).toEqual({ enabled: false, modeMismatch: false, disabledReason: "子孫が無いため要約できません" });
    expect(resolveCommandAvailability("edit.open-ai-importance", baseContext({
      canOpenAiImportance: false, aiImportanceDisabledReason: "1 件のノードを選んでください",
    })).disabledReason).toBe("1 件のノードを選んでください");
  });

  it("学習中は構造編集系コマンドを無効にする", () => {
    const ctx = baseContext({ learningActive: true });
    expect(resolveCommandAvailability("edit.indent", ctx).disabledReason).toBe("学習モード中は使えません");
    expect(resolveCommandAvailability("outline.begin-edit", { ...ctx, viewMode: "outline" }).disabledReason).toBe(
      "学習モード中は使えません",
    );
    expect(resolveCommandAvailability("learn.start", { ...ctx, canLearnStart: false }).disabledReason).toBe(
      "学習を開始できません",
    );
    expect(resolveCommandAvailability("learn.end", baseContext({ learningActive: true, canLearnEnd: true })).enabled).toBe(true);
  });

  it("復習カードコマンドは学習中のみ有効", () => {
    expect(resolveCommandAvailability("learn.open-cards", baseContext()).disabledReason).toBe(
      "学習モード中のみ実行できます",
    );
    expect(resolveCommandAvailability("learn.open-cards", baseContext({
      learningActive: true,
      canLearnOpenCards: true,
    })).enabled).toBe(true);
    expect(resolveCommandAvailability("learn.generate-cards", baseContext({
      learningActive: true,
      canLearnGenerateCards: true,
    })).enabled).toBe(true);
    expect(resolveCommandAvailability("learn.generate-cards", baseContext({
      learningActive: true,
      canLearnGenerateCards: false,
      learnGenerateDisabledReason: "保護モードのため実行できません",
    })).disabledReason).toBe("保護モードのため実行できません");
  });
});

// [ID, 使える表示, 文書を変えるか, 共同編集中に拒否するか]
const COMMAND_TRAITS: ReadonlyArray<
  readonly [CommandId, CommandDefinition["requiredViewMode"], boolean, boolean]
> = [
  ["view.map", null, false, false],
  ["view.outline", null, false, false],
  ["view.fit-all", "map", false, false],
  ["view.fit-selection", "map", false, false],
  ["view.focus-branch", "map", false, false],
  ["view.focus-clear", "map", false, false],
  ["view.expand-subtree", "map", false, false],
  ["view.collapse-subtree", "map", false, false],
  ["edit.undo", null, false, false],
  ["edit.redo", null, false, false],
  ["edit.duplicate-branch", "map", true, false],
  ["edit.delete-node-only", null, true, false],
  ["edit.insert-parent", "map", true, false],
  ["edit.move-sibling-up", null, true, false],
  ["edit.move-sibling-down", null, true, false],
  ["edit.indent", null, true, false],
  ["edit.outdent", null, true, false],
  ["edit.open-label-replace", "map", true, true],
  ["edit.open-branch-move", "map", true, true],
  ["edit.open-node-split", "map", true, true],
  ["edit.open-node-merge", "map", true, true],
  ["edit.open-ai-branch-summary", null, true, false],
  ["edit.open-ai-importance", null, true, false],
  ["edit.open-ai-child-candidates", null, true, false],
  ["edit.open-ai-classify-reorder", null, true, false],
  ["edit.open-ai-duplicates", null, true, false],
  ["edit.open-ai-missing-perspectives", null, true, false],
  ["edit.register-part", null, true, false],
  ["edit.insert-part", null, true, false],
  ["edit.delete-part", null, true, false],
  ["voice-input.start", null, false, false],
  ["voice-input.stop", null, false, false],
  ["learn.start", null, false, false],
  ["learn.end", null, false, false],
  ["learn.reset-progress", null, false, false],
  ["learn.generate-cards", null, false, false],
  ["learn.open-cards", null, false, false],
  ["search.focus-in-map", "map", false, false],
  ["search.open-cross-map", null, false, false],
  ["outline.add-root", "outline", true, false],
  ["outline.add-child", "outline", true, false],
  ["outline.add-sibling", "outline", true, false],
  ["outline.begin-edit", "outline", true, false],
];

describe("コマンドの性質", () => {
  it("表に、登録した全コマンドがある", () => {
    expect(COMMAND_TRAITS.map(([id]) => id)).toEqual(COMMAND_CATALOG.map((definition) => definition.id));
  });

  it.each(COMMAND_TRAITS)("%s の定義が性質を持つ", (id, requiredViewMode, mutatesDocument, blockedInCollab) => {
    expect(COMMAND_CATALOG.find((definition) => definition.id === id)).toMatchObject({
      requiredViewMode,
      mutatesDocument,
      blockedInCollab,
    });
  });

  it.each(COMMAND_TRAITS)("%s の可否が性質のとおりになる", (id, requiredViewMode, mutatesDocument, blockedInCollab) => {
    const resolve = (overrides: Partial<CommandAvailabilityContext>) =>
      resolveCommandAvailability(id, baseContext({ viewMode: requiredViewMode ?? "map", ...overrides }));

    expect({
      map: resolve({ viewMode: "map" }).modeMismatch,
      outline: resolve({ viewMode: "outline" }).modeMismatch,
    }).toEqual({ map: requiredViewMode === "outline", outline: requiredViewMode === "map" });
    expect(resolve({ isProtectedMode: true }).disabledReason === "保護モードのため実行できません").toBe(mutatesDocument);
    expect(resolve({ collabBulkBlockedReason: "共同編集中" }).disabledReason === "共同編集中").toBe(blockedInCollab);
  });
});
