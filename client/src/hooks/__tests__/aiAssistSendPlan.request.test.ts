/** @jest-environment node */
import { classifyReorderSimLayoutFromState } from "@/domain/aiAssist/aiClassifyReorderValidation";
import { planAiAssistSend, requestAiAssistReview } from "@/hooks/aiAssistSendPlan";
import type { AiAssistApi } from "@/services/aiAssist/aiAssistClient";
import { createTestNode } from "@/testing/createTestNode";

const nodes = [
  createTestNode({ id: 1, label: "根" }),
  createTestNode({ id: 2, parentId: 1, label: "子" }),
];

describe("requestAiAssistReview", () => {
  it("child-candidates は API とレビュー組み立てを委譲する", async () => {
    const plan = planAiAssistSend("child-candidates", nodes, 1, {
      isProtectedMode: false,
      hasConflict: false,
      isExternallyDeleted: false,
      playingPresentation: false,
      learningActive: false,
      voiceListening: false,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok || plan.kind !== "child-candidates") throw new Error("plan");

    const requestChildCandidates = jest.fn().mockResolvedValue([{ label: "新子" }]);
    const api: AiAssistApi = {
      fetchStatus: jest.fn(),
      requestBranchSummary: jest.fn(),
      requestImportanceSuggestions: jest.fn(),
      requestChildCandidates,
      requestMissingPerspectives: jest.fn(),
      requestClassifyReorder: jest.fn(),
      requestDuplicatePairs: jest.fn(),
    };

    const signal = new AbortController().signal;
    const review = await requestAiAssistReview(
      plan,
      {
        api,
        nodes,
        visibleNodeIds: new Set([1, 2]),
        mapId: "map-a",
        classifyReorderLayout: classifyReorderSimLayoutFromState({ layoutMode: "manual" }),
      },
      { signal },
    );

    expect(requestChildCandidates).toHaveBeenCalledWith(plan.input, { signal });
    expect(review.proposals).toHaveLength(1);
    expect(review.proposals[0]?.kind).toBe("add-child");
  });
});
const blockers = {
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
  playingPresentation: false,
  learningActive: false,
  voiceListening: false,
};
const branch = [...nodes, createTestNode({ id: 3, parentId: 1, label: "別の子" })];
const layout = classifyReorderSimLayoutFromState({ layoutMode: "manual" });
const options = { signal: new AbortController().signal };

function createRequestContext(visibleNodeIds = new Set([1, 2, 3])) {
  const api = {
    fetchStatus: jest.fn(),
    requestBranchSummary: jest.fn(),
    requestImportanceSuggestions: jest.fn(),
    requestChildCandidates: jest.fn(),
    requestMissingPerspectives: jest.fn(),
    requestClassifyReorder: jest.fn(),
    requestDuplicatePairs: jest.fn(),
  } satisfies AiAssistApi;
  return { api, nodes: branch, mapId: "map-a", visibleNodeIds, classifyReorderLayout: layout };
}

it("不足する視点は選択した枝を独立した根として送信し、子の追加案を作る", async () => {
  const context = createRequestContext();
  const plan = planAiAssistSend("missing-perspectives", branch, 2, blockers);
  if (!plan.ok || plan.kind !== "missing-perspectives") throw new Error("plan");
  context.api.requestMissingPerspectives.mockResolvedValue([{ label: "別の視点", placement: "child" }]);

  const review = await requestAiAssistReview(plan, context, options);

  expect(context.api.requestMissingPerspectives).toHaveBeenCalledWith(plan.input, false, options);
  expect(review.proposals).toMatchObject([{
    kind: "add-child", parentId: 2, label: "別の視点",
  }]);
});

it("分類・再並べ替えのレビューに送信時の並び順を保持する", async () => {
  const context = createRequestContext();
  const plan = planAiAssistSend("classify-reorder", branch, 1, blockers);
  if (!plan.ok || plan.kind !== "classify-reorder") throw new Error("plan");
  context.api.requestClassifyReorder.mockResolvedValue([{ type: "reorder", parentId: 1, childIds: [3, 2] }]);

  const review = await requestAiAssistReview(plan, {
    ...context,
    nodes: [branch[0]!, branch[2]!, branch[1]!],
  }, options);

  expect(context.api.requestClassifyReorder).toHaveBeenCalledWith(plan.input, branch, layout, options);
  expect(review.proposals).toMatchObject([{
    kind: "reorder-siblings", parentId: 1, childIds: [3, 2], baseline: { childIdsBefore: [2, 3] },
  }]);
});

it("重複候補から表示中の兄弟ペアだけを統合案にする", async () => {
  const nodesWithHiddenSibling = [
    ...branch,
    createTestNode({ id: 4, parentId: 1, label: "非表示の兄弟" }),
  ];
  const context = { ...createRequestContext(new Set([2, 3])), nodes: nodesWithHiddenSibling };
  const plan = planAiAssistSend("duplicates", nodesWithHiddenSibling, 1, blockers);
  if (!plan.ok || plan.kind !== "duplicates") throw new Error("plan");
  context.api.requestDuplicatePairs.mockResolvedValue([
    { primaryId: 2, secondaryId: 3, reason: "同じ話題" },
    { primaryId: 2, secondaryId: 4, reason: "非表示" },
  ]);

  const review = await requestAiAssistReview(plan, context, options);

  expect(context.api.requestDuplicatePairs).toHaveBeenCalledWith(
    plan.input, nodesWithHiddenSibling, context.visibleNodeIds, "map-a", options,
  );
  expect(review.proposals).toMatchObject([{
    kind: "merge-pair", primaryId: 2, secondaryId: 3, reason: "同じ話題",
  }]);
});
