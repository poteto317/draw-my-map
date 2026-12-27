import { appendCopiedSubtree, selectClosedEntities } from "@/domain/map/nodeMapStateLifecycle";
import { createTestNode } from "@/testing/createTestNode";
import type { BranchLayout } from "@/types/branchLayout";
import type { MapGroup } from "@/types/mapGroup";
import type { MapRelation } from "@/types/mapRelation";
import type { NodeMapState } from "@/types/nodeMapState";

function relation(id: number, fromId: number, toId: number): MapRelation {
  return { id, fromId, toId, kind: "related", directed: false };
}

function group(id: number, nodeIds: number[]): MapGroup {
  return { id, nodeIds, label: `g${id}` };
}

function layout(nodeId: number): BranchLayout {
  return { nodeId, direction: "tb" };
}

function nodesOf(...ids: number[]) {
  return ids.map((id) => createTestNode({ id }));
}

// 1・2 が枝の中、3 が枝の外。どの種類も、閉じたものと境界をまたぐものを 1 つずつ持つ
function sourceEntities() {
  return {
    relations: [relation(10, 1, 2), relation(11, 2, 3)],
    groups: [group(20, [1, 2]), group(21, [1, 2, 3])],
    branchLayouts: [layout(2), layout(3)],
  };
}

const EMPTY_ENTITIES = { relations: undefined, groups: undefined, branchLayouts: undefined };

describe("appendCopiedSubtree", () => {
  const nodeIdMapping = new Map([[1, 101], [2, 102]]);

  function targetState(): NodeMapState {
    return {
      layoutMode: "manual",
      treeDirection: "tb",
      nodes: nodesOf(5, 6),
      relations: [relation(30, 5, 6)],
      groups: [group(31, [5, 6])],
      branchLayouts: [layout(5)],
    };
  }

  it("閉じたものだけを新しい ID で target の後ろに足し、関連線・グループの順に 1 回で採番する", () => {
    const target = targetState();
    const source = sourceEntities();
    const nodes = nodesOf(5, 6, 101, 102);
    const before = JSON.parse(JSON.stringify({ target, source, nodes })) as unknown;
    const allocateIds = jest.fn(() => [201, 202]);

    const next = appendCopiedSubtree(target, source, nodes, nodeIdMapping, allocateIds);

    expect(next).toStrictEqual({
      layoutMode: "manual",
      treeDirection: "tb",
      nodes,
      relations: [relation(30, 5, 6), relation(201, 101, 102)],
      groups: [group(31, [5, 6]), { ...group(20, [101, 102]), id: 202 }],
      branchLayouts: [layout(5), layout(102)],
    });
    expect(allocateIds.mock.calls).toEqual([
      [{ nodes, relations: target.relations, groups: target.groups }, 2],
    ]);
    expect({ target, source, nodes }).toEqual(before);
  });

  it("足すものも元からあるものも無ければ、採番せず 3 つのキーを undefined で持つ", () => {
    const nodes = nodesOf(101, 102);
    const allocateIds = jest.fn(() => []);

    const next = appendCopiedSubtree(
      { layoutMode: "auto", nodes: [] },
      {},
      nodes,
      nodeIdMapping,
      allocateIds,
    );

    expect(next).toStrictEqual({ layoutMode: "auto", nodes, ...EMPTY_ENTITIES });
    expect(allocateIds).not.toHaveBeenCalled();
  });
});

describe("selectClosedEntities", () => {
  it("閉じたものだけを、ID を変えずに選び、入力を書き換えない", () => {
    const state = sourceEntities();
    const before = JSON.parse(JSON.stringify(state)) as unknown;

    expect(selectClosedEntities(state, new Set([1, 2]))).toStrictEqual({
      relations: [relation(10, 1, 2)],
      groups: [group(20, [1, 2])],
      branchLayouts: [layout(2)],
    });
    expect(state).toEqual(before);
  });

  it.each([
    ["元から無い", {}, [1, 2]],
    ["閉じたものが無い", sourceEntities(), [4]],
  ])("%sときも 3 つのキーを undefined で持つ", (_, state, nodeIds) => {
    expect(selectClosedEntities(state, nodeIds)).toStrictEqual(EMPTY_ENTITIES);
  });
});
