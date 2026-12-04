import {
  MAP_LEARN_MESSAGES,
  learnGenerateMutationOutcomeMessage,
  learnMutationPlacementFailedMessage,
  learnRevealBlockedMessage,
  learnRevealMutationOutcomeMessage,
  learnResetBlockedMessage,
  learnResetMutationOutcomeMessage,
  learnStartBlockedMessage,
  resolveLearnRevealBlocked,
  resolveLearnGenerateBlocked,
  resolveLearnResetBlocked,
  resolveLearnStartBlocked,
} from "@/domain/map/mapLearnGuards";

const guards = {
  learningActive: false,
  playingPresentation: false,
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
  selectedNodeIds: [] as readonly number[],
};

describe("mapLearnGuards", () => {
  it("プレゼン中は学習開始を拒否", () => {
    expect(resolveLearnStartBlocked({ ...guards, playingPresentation: true })).toBe("presentation");
    expect(learnStartBlockedMessage("presentation")).toBe(MAP_LEARN_MESSAGES.presentation);
  });

  it("学習中のみ開示可", () => {
    expect(resolveLearnRevealBlocked(
      { ...guards, learningActive: false, selectedNodeIds: [1] },
      1,
      new Set(),
    )).toBe("not-learning");
    expect(resolveLearnRevealBlocked(
      { ...guards, learningActive: true, selectedNodeIds: [1, 2] },
      1,
      new Set(),
    )).toBe("multi-selection");
    expect(learnRevealBlockedMessage("multi-selection")).toBe(MAP_LEARN_MESSAGES.selectOne);
  });

  it("保護中はカード生成不可", () => {
    expect(resolveLearnGenerateBlocked({
      ...guards,
      learningActive: true,
      isProtectedMode: true,
    })).toBe("protected");
  });

  it("保護中はリセット不可", () => {
    expect(resolveLearnResetBlocked({
      ...guards,
      learningActive: true,
      isProtectedMode: true,
    })).toBe("protected");
    expect(learnResetBlockedMessage("protected")).toBe(MAP_LEARN_MESSAGES.protected);
  });

  it("永続化失敗は種別ごとに文言を返す", () => {
    expect(learnMutationPlacementFailedMessage("reveal")).toBe(MAP_LEARN_MESSAGES.revealPlacementFailed);
    expect(learnRevealMutationOutcomeMessage("placement-failed")).toBe(MAP_LEARN_MESSAGES.revealPlacementFailed);
    expect(learnResetMutationOutcomeMessage("placement-failed")).toBe(MAP_LEARN_MESSAGES.resetPlacementFailed);
    expect(learnGenerateMutationOutcomeMessage("placement-failed")).toBe(MAP_LEARN_MESSAGES.generatePlacementFailed);
  });

  it("node-missing は開示ブロック文言へ直結する", () => {
    expect(learnRevealMutationOutcomeMessage("node-missing")).toBe(MAP_LEARN_MESSAGES.selectOne);
  });
});
describe("学習開始・開示・リセットの境界", () => {
  it("外部削除と競合を学習中・プレゼン再生中より優先する", () => {
    const active = { ...guards, learningActive: true, playingPresentation: true };
    expect(resolveLearnStartBlocked({ ...active, hasConflict: true, isExternallyDeleted: true }))
      .toBe("externally-deleted");
    expect(resolveLearnStartBlocked({ ...active, hasConflict: true })).toBe("conflict");
    expect(resolveLearnStartBlocked({ ...active, playingPresentation: false })).toBe("already-learning");
    expect(resolveLearnStartBlocked(guards)).toBeNull();

    expect(learnStartBlockedMessage("externally-deleted")).toBe(MAP_LEARN_MESSAGES.externallyDeleted);
    expect(learnStartBlockedMessage("conflict")).toBe(MAP_LEARN_MESSAGES.conflict);
    expect(learnStartBlockedMessage("already-learning")).toBe(MAP_LEARN_MESSAGES.alreadyLearning);
  });

  it.each([
    [[], [], "no-selection"],
    [[2], [], "no-selection"],
    [[1], [1, 2], "already-revealed"],
    [[1], [2], null],
  ] as const)("選択 %j と開示済み集合 %j でノード 1 の開示を判定する (%s)", (selectedNodeIds, revealed, reason) => {
    expect(resolveLearnRevealBlocked({ ...guards, learningActive: true, selectedNodeIds }, 1, new Set<number>(revealed)))
      .toBe(reason);
  });

  it.each([
    [{ isExternallyDeleted: true, hasConflict: true }, "externally-deleted", MAP_LEARN_MESSAGES.externallyDeleted],
    [{ hasConflict: true }, "conflict", MAP_LEARN_MESSAGES.conflict],
    [{ learningActive: false }, "not-learning", MAP_LEARN_MESSAGES.notLearning],
  ] as const)("リセットとカード生成のブロック理由を通知文に反映する (%j)", (changes, reason, message) => {
    const input = { ...guards, learningActive: true, ...changes };
    expect(resolveLearnResetBlocked(input)).toBe(reason);
    expect(resolveLearnGenerateBlocked(input)).toBe(reason);
    expect(learnResetMutationOutcomeMessage(reason)).toBe(message);
    expect(learnGenerateMutationOutcomeMessage(reason)).toBe(message);
  });

  it("有効な学習セッションのリセットを許可し、生成対象なしを案内する", () => {
    expect(resolveLearnResetBlocked({ ...guards, learningActive: true })).toBeNull();
    expect(learnGenerateMutationOutcomeMessage("no-cards")).toBe(MAP_LEARN_MESSAGES.noReviewCards);
    expect(learnRevealMutationOutcomeMessage("already-revealed")).toBe(MAP_LEARN_MESSAGES.alreadyRevealed);
  });
});
