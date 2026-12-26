import {
  assertNodesEditable,
  assertManualPositionCommitAllowed,
  isRejectedByLock,
} from "@/domain/nodes/nodeEditLock";
import { createTestNode } from "@/testing/createTestNode";

function node(id: number, locked?: true) {
  return createTestNode({
    id,
    parentId: id === 1 ? null : 1,
    x: id * 10,
    y: id * 10,
    width: 100,
    height: 60,
    label: `${id}`,
    ...(locked === undefined ? {} : { locked }),
  });
}

describe("nodeEditLock", () => {
  it("assertNodesEditable は locked を拒否する", () => {
    const nodes = [node(1), { ...node(2), locked: true as const }];
    expect(assertNodesEditable([1, 2], nodes)).toEqual({ ok: false, reason: "locked" });
    expect(assertNodesEditable([1], nodes)).toEqual({ ok: true });
  });

  it("assertNodesEditable は、無い ID とロックが混ざると順によらず node-missing を返す", () => {
    const nodes = [node(1), node(2, true)];
    expect(assertNodesEditable([2, 99], nodes)).toEqual({ ok: false, reason: "node-missing" });
    expect(assertNodesEditable([99, 2], nodes)).toEqual({ ok: false, reason: "node-missing" });
  });

  it.each<[string, number[], boolean]>([
    ["ロックがあれば true", [1, 2], true],
    ["ロックが無ければ false", [1], false],
    ["無い ID だけなら false", [99], false],
    ["無い ID とロックが混ざると false", [2, 99], false],
    ["対象が空なら false", [], false],
  ])("isRejectedByLock は、%s", (_name, nodeIds, expected) => {
    expect(isRejectedByLock(nodeIds, [node(1), node(2, true)])).toBe(expected);
  });

  it("assertManualPositionCommitAllowed は locked の座標変更を拒否する", () => {
    const current = [{ ...node(1), locked: true as const, parentId: null }];
    const next = [{ ...current[0], x: 999 }];
    expect(assertManualPositionCommitAllowed(current, next)).toEqual({ ok: false, reason: "locked" });
  });

  it("assertManualPositionCommitAllowed は locked が next に無いとき拒否する", () => {
    const current = [{ ...node(1), locked: true as const, parentId: null }, node(2)];
    const next = [current[1]];
    expect(assertManualPositionCommitAllowed(current, next)).toEqual({ ok: false, reason: "locked" });
  });
});