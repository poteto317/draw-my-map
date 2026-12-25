import { renderHook } from "@testing-library/react";
import { useMapLearnActions } from "@/hooks/useMapLearnActions";
import type { StateChange } from "@/hooks/useNodeLayoutState";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeMapState } from "@/types/nodeMapState";
import { MAP_LEARN_VERSION } from "@/types/mapLearn";
import type { Node } from "@/types/node";

function baseState(extra: Partial<NodeMapState> = {}): NodeMapState {
  return {
    layoutMode: "manual",
    nodes: [createTestNode({ id: 1, label: "根" })],
    ...extra,
  };
}

function mockApply(applied: boolean, present: NodeMapState) {
  return (update: StateChange) => {
    const next = update(present, {});
    if (!next) return false;
    return applied;
  };
}

const guardBase = {
  learningActive: true,
  playingPresentation: false,
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
  selectedNodeIds: [1] as const,
};

describe("useMapLearnActions", () => {
  it("開示は applyStateChange 経由で 1 回の文書変更になる", () => {
    let present = baseState();
    const { result } = renderHook(() =>
      useMapLearnActions({
        applyStateChangeRaw: (update) => {
          const next = update(present, {});
          if (!next) return false;
          present = next;
          return true;
        },
      }),
    );
    expect(result.current.revealLearnNode(1, { ...guardBase, revealedNodeIds: new Set() })).toEqual({ ok: true });
    expect(present.learn?.revealedNodeIds).toEqual([1]);
  });

  it("apply が false なら placement-failed", () => {
    const present = baseState();
    const { result } = renderHook(() =>
      useMapLearnActions({ applyStateChangeRaw: mockApply(false, present) }),
    );
    expect(result.current.revealLearnNode(1, { ...guardBase, revealedNodeIds: new Set() })).toEqual({
      ok: false,
      reason: "placement-failed",
    });
  });

  it("カード生成は applyStateChange で全置換し、0 件は文書不変", () => {
    const nodes: Node[] = [
      createTestNode({ id: 1, label: "親" }),
      createTestNode({ id: 2, parentId: 1, label: "子" }),
    ];
    let present = baseState({ nodes });
  let applyCount = 0;
    const { result } = renderHook(() =>
      useMapLearnActions({
        applyStateChangeRaw: (update) => {
          const next = update(present, {});
          if (!next) return false;
          present = next;
          applyCount += 1;
          return true;
        },
      }),
    );
    expect(result.current.generateLearnReviewCards(nodes, guardBase)).toEqual({ ok: true });
    expect(present.learn?.cards?.length).toBe(1);
    expect(applyCount).toBe(1);

    const emptyNodes = [createTestNode({ id: 1, label: "  " })];
    present = baseState({ nodes: emptyNodes });
    applyCount = 0;
    expect(result.current.generateLearnReviewCards(emptyNodes, guardBase)).toEqual({
      ok: false,
      reason: "no-cards",
    });
    expect(applyCount).toBe(0);
    expect(present.learn).toBeUndefined();
  });

  it("保護モードではリセット不可", () => {
    const present = baseState({ learn: { version: MAP_LEARN_VERSION, revealedNodeIds: [1] } });
    const { result } = renderHook(() =>
      useMapLearnActions({ applyStateChangeRaw: mockApply(true, present) }),
    );
    expect(result.current.resetLearnProgress({ ...guardBase, isProtectedMode: true })).toEqual({
      ok: false,
      reason: "protected",
    });
  });
});

describe("useMapLearnActions の結果", () => {
  type Actions = ReturnType<typeof useMapLearnActions>;
  const card = { id: "c1", prompt: "問題", answer: "答え", sourceNodeIds: [1] };
  const reveal = (actions: Actions) =>
    actions.revealLearnNode(1, { ...guardBase, revealedNodeIds: new Set() });
  const reset = (actions: Actions) => actions.resetLearnProgress(guardBase);
  const replace = (actions: Actions) => actions.replaceLearnCards([card]);

  it.each<[string, (actions: Actions) => unknown, NodeMapState["learn"]]>([
    ["revealLearnNode", reveal, { version: MAP_LEARN_VERSION, revealedNodeIds: [1, 2], cards: [card] }],
    ["resetLearnProgress", reset, { version: MAP_LEARN_VERSION, revealedNodeIds: [], cards: [card] }],
    ["replaceLearnCards", replace, { version: MAP_LEARN_VERSION, revealedNodeIds: [2], cards: [card] }],
  ])("%s は確定できたら、変更した状態を渡して成功を返す", (_name, mutate, learn) => {
    const present = baseState({
      learn: { version: MAP_LEARN_VERSION, revealedNodeIds: [2], cards: [card] },
    });
    const proposed: (NodeMapState | null)[] = [];
    const { result } = renderHook(() => useMapLearnActions({
      applyStateChangeRaw: (update) => {
        proposed.push(update(present, {}));
        return true;
      },
    }));

    expect(mutate(result.current)).toEqual({ ok: true });
    expect(proposed).toEqual([{ ...present, learn }]);
  });

  it.each<[string, (actions: Actions) => unknown]>([
    ["revealLearnNode", reveal],
    ["resetLearnProgress", reset],
    ["replaceLearnCards", replace],
  ])("%s は有効な変更を履歴が拒否すると placement-failed を返す", (_name, mutate) => {
    const { result } = renderHook(() =>
      useMapLearnActions({ applyStateChangeRaw: mockApply(false, baseState()) }),
    );

    expect(mutate(result.current)).toEqual({ ok: false, reason: "placement-failed" });
  });

  it.each<[string, string, (actions: Actions) => unknown]>([
    ["revealLearnNode", "already-revealed", reveal],
    ["resetLearnProgress", "placement-failed", reset],
    ["replaceLearnCards", "placement-failed", replace],
  ])("%s は更新の関数が呼ばれなければ %s を返す", (_name, reason, mutate) => {
    const { result } = renderHook(() => useMapLearnActions({ applyStateChangeRaw: () => false }));

    expect(mutate(result.current)).toEqual({ ok: false, reason });
  });

  it("最新の状態で開示済みなら already-revealed を返し、状態変更を渡さない", () => {
    const present = baseState({ learn: { version: MAP_LEARN_VERSION, revealedNodeIds: [1] } });
    const proposed = jest.fn();
    const { result } = renderHook(() => useMapLearnActions({
      applyStateChangeRaw: (update) => {
        proposed(update(present, {}));
        return false;
      },
    }));

    expect(reveal(result.current)).toEqual({ ok: false, reason: "already-revealed" });
    expect(proposed.mock.calls).toEqual([[null]]);
  });

  it("受け取る関数が同じなら、描画し直しても操作の参照を変えない", () => {
    const applyStateChangeRaw = () => false;
    const { result, rerender } = renderHook(() => useMapLearnActions({ applyStateChangeRaw }));
    const before = result.current;

    rerender();
    for (const key of Object.keys(before) as (keyof Actions)[]) {
      expect(result.current[key]).toBe(before[key]);
    }
  });
});
