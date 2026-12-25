import {
  AI_ASSIST_ENTRY_MESSAGES,
  entryAvailabilityForKind,
  resolveAiAssistEntryAvailability,
  resolveAllAiAssistEntryAvailabilities,
  type AiAssistEntryBlockers,
  type AiAssistKind,
} from "@/domain/aiAssist/aiAssistEntryAvailability";
import { createTestNode } from "@/testing/createTestNode";
import { observePropertyReads } from "@/testing/observePropertyReads";

const NONE: AiAssistEntryBlockers = {
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
  playingPresentation: false,
  learningActive: false,
  voiceListening: false,
};
const KINDS: readonly AiAssistKind[] = [
  "branch-summary",
  "importance",
  "child-candidates",
  "classify-reorder",
  "duplicates",
  "missing-perspectives",
];
const nodes = [
  createTestNode({ id: 1, label: "根" }),
  createTestNode({ id: 2, parentId: 1, label: "子" }),
  createTestNode({ id: 3, label: "葉の根" }),
  createTestNode({ id: 4, label: "ロック中の根", locked: true }),
  createTestNode({ id: 5, parentId: 4, label: "ロックされていない子" }),
  createTestNode({ id: 6, label: "全部ロック", locked: true }),
  createTestNode({ id: 7, parentId: 6, label: "ロック中の子", locked: true }),
];

describe("resolveAiAssistEntryAvailability", () => {
  it("1 件の選択で、要約は子孫があれば、重要度はロックされていないノードがあれば有効", () => {
    expect(resolveAiAssistEntryAvailability("branch-summary", nodes, [1], NONE)).toEqual({ enabled: true, rootId: 1 });
    expect(resolveAiAssistEntryAvailability("importance", nodes, [3], NONE)).toEqual({ enabled: true, rootId: 3 });
    expect(resolveAiAssistEntryAvailability("importance", nodes, [4], NONE)).toEqual({ enabled: true, rootId: 4 });
  });

  it("構造提案: 子候補・不足観点は根ロック不可で子孫 0 でも可。分類は枝 2 件以上。重複は非ロック 2 件以上", () => {
    expect(resolveAiAssistEntryAvailability("child-candidates", nodes, [3], NONE)).toEqual({ enabled: true, rootId: 3 });
    expect(resolveAiAssistEntryAvailability("missing-perspectives", nodes, [1], NONE)).toEqual({ enabled: true, rootId: 1 });
    expect(resolveAiAssistEntryAvailability("classify-reorder", nodes, [1], NONE)).toEqual({ enabled: true, rootId: 1 });
    expect(resolveAiAssistEntryAvailability("classify-reorder", nodes, [4], NONE)).toEqual({ enabled: true, rootId: 4 });
    expect(resolveAiAssistEntryAvailability("duplicates", nodes, [1], NONE)).toEqual({ enabled: true, rootId: 1 });
    expect(resolveAiAssistEntryAvailability("child-candidates", nodes, [4], NONE)).toEqual({ enabled: false, reason: AI_ASSIST_ENTRY_MESSAGES.locked });
    expect(resolveAiAssistEntryAvailability("classify-reorder", nodes, [3], NONE)).toEqual({ enabled: false, reason: AI_ASSIST_ENTRY_MESSAGES.tooFewBranchNodes });
    expect(resolveAiAssistEntryAvailability("duplicates", nodes, [6], NONE)).toEqual({ enabled: false, reason: AI_ASSIST_ENTRY_MESSAGES.tooFewUnlocked });
  });

  it.each<[string, "branch-summary" | "importance", readonly number[], Partial<AiAssistEntryBlockers>, string]>([
    ["外部削除", "branch-summary", [1], { isExternallyDeleted: true }, AI_ASSIST_ENTRY_MESSAGES.externallyDeleted],
    ["競合中", "importance", [1], { hasConflict: true }, AI_ASSIST_ENTRY_MESSAGES.conflict],
    ["保護モード", "branch-summary", [1], { isProtectedMode: true }, AI_ASSIST_ENTRY_MESSAGES.protected],
    ["プレゼン再生中", "importance", [1], { playingPresentation: true }, AI_ASSIST_ENTRY_MESSAGES.presentation],
    ["共同編集中", "branch-summary", [1], { collabBlockedReason: "共同編集中はこの操作をできません。" }, "共同編集中はこの操作をできません。"],
    ["選択なし（関連線・グループの選択中を含む）", "branch-summary", [], {}, AI_ASSIST_ENTRY_MESSAGES.selectOne],
    ["複数選択", "importance", [1, 2], {}, AI_ASSIST_ENTRY_MESSAGES.selectOne],
    ["選択が配列に無い", "importance", [99], {}, AI_ASSIST_ENTRY_MESSAGES.selectOne],
    ["要約でロック中の根", "branch-summary", [4], {}, AI_ASSIST_ENTRY_MESSAGES.locked],
    ["要約で子孫なし", "branch-summary", [3], {}, AI_ASSIST_ENTRY_MESSAGES.noDescendants],
    ["重要度でロックされていないノードなし", "importance", [6], {}, AI_ASSIST_ENTRY_MESSAGES.noUnlocked],
  ])("%s は無効で理由を返す", (_name, kind, selected, blockers, reason) => {
    expect(resolveAiAssistEntryAvailability(kind, nodes, selected, { ...NONE, ...blockers })).toEqual({ enabled: false, reason });
  });

  it("保護・競合・外部削除の文言はコマンドパレットの既存の理由と同じ", () => {
    expect(AI_ASSIST_ENTRY_MESSAGES.protected).toBe("保護モードのため実行できません");
    expect(AI_ASSIST_ENTRY_MESSAGES.conflict).toBe("競合中のため実行できません");
    expect(AI_ASSIST_ENTRY_MESSAGES.externallyDeleted).toBe("マップが外部で削除されているため実行できません");
  });

  it("resolveAll と entryAvailabilityForKind は kind ごとに同じ結果", () => {
    const all = resolveAllAiAssistEntryAvailabilities(nodes, [1], NONE);
    expect(entryAvailabilityForKind("branch-summary", all)).toEqual(all.summary);
    expect(entryAvailabilityForKind("duplicates", all)).toEqual(all.duplicates);
    expect(all.child).toEqual(resolveAiAssistEntryAvailability("child-candidates", nodes, [1], NONE));
  });

  it.each<[string, Partial<AiAssistEntryBlockers>]>([
    ["塞ぐ理由なし", {}],
    ["外部削除", { isExternallyDeleted: true }],
    ["競合中", { hasConflict: true }],
    ["保護モード", { isProtectedMode: true }],
    ["プレゼン再生中", { playingPresentation: true }],
    ["共同編集中", { collabBlockedReason: "共同編集中" }],
    ["共同編集の理由が空", { collabBlockedReason: "" }],
    ["音声入力中", { voiceListening: true }],
    ["学習モード中", { learningActive: true }],
  ])("%s: まとめた判定は、どの選択でも 1 種類ずつの判定と一致する", (_name, override) => {
    const blockers = { ...NONE, ...override };
    for (const selected of [[], [1, 2], [99], ...nodes.map((node) => [node.id])]) {
      const all = resolveAllAiAssistEntryAvailabilities(nodes, selected, blockers);
      for (const kind of KINDS) {
        expect(entryAvailabilityForKind(kind, all))
          .toEqual(resolveAiAssistEntryAvailability(kind, nodes, selected, blockers));
      }
    }
  });

  it("塞ぐ理由が重なるときは、決まった優先順で 1 つだけ返す", () => {
    const steps: readonly [string, Partial<AiAssistEntryBlockers>][] = [
      ["マップが外部で削除されているため実行できません", { isExternallyDeleted: false }],
      ["競合中のため実行できません", { hasConflict: false }],
      ["保護モードのため実行できません", { isProtectedMode: false }],
      ["プレゼン再生中は使えません", { playingPresentation: false }],
      ["共同編集の理由", { collabBlockedReason: null }],
      ["音声入力中は使えません", { voiceListening: false }],
      ["学習モード中は使えません", { learningActive: false }],
      ["1 件のノードを選んでください", {}],
    ];
    let blockers: AiAssistEntryBlockers = {
      isExternallyDeleted: true,
      hasConflict: true,
      isProtectedMode: true,
      playingPresentation: true,
      collabBlockedReason: "共同編集の理由",
      voiceListening: true,
      learningActive: true,
    };
    for (const [reason, release] of steps) {
      const all = resolveAllAiAssistEntryAvailabilities(nodes, [], blockers);
      for (const kind of KINDS) {
        const expected = { enabled: false, reason };
        expect(resolveAiAssistEntryAvailability(kind, nodes, [], blockers)).toEqual(expected);
        expect(entryAvailabilityForKind(kind, all)).toEqual(expected);
      }
      blockers = { ...blockers, ...release };
    }
  });

  it("6 種類まとめての判定でも、項目の読み取りは 1 種類の判定の 2 倍までに収まる", () => {
    const tree = Array.from({ length: 300 }, (_, index) => (
      createTestNode({ id: index + 1, parentId: index === 0 ? null : Math.ceil(index / 5) })
    ));
    const single = observePropertyReads(tree);
    resolveAiAssistEntryAvailability("child-candidates", single.observed, [1], NONE);
    const all = observePropertyReads(tree);
    resolveAllAiAssistEntryAvailabilities(all.observed, [1], NONE);

    expect(all.readCount() / single.readCount()).toBeLessThanOrEqual(2);
  });
});
