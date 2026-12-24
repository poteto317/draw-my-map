import type { ForestInsertionFailureReason } from "@/domain/nodes/nodeForestInsertion";
import { submitForestImport } from "@/hooks/submitForestImport";
import type { InsertForestResult } from "@/hooks/useNodes";

type Input = Parameters<typeof submitForestImport>[0];

const items = [
  { label: "親", parentIndex: null },
  { label: "子", parentIndex: 0 },
];

function setup(overrides: Partial<Input> = {}, result?: InsertForestResult) {
  const insertForest = jest.fn<InsertForestResult, Parameters<Input["insertForest"]>>(
    () => result ?? { ok: true, rootId: 10, count: 2 },
  );
  const expandNodes = jest.fn<void, Parameters<Input["expandNodes"]>>();
  const outcome = submitForestImport({
    items,
    placement: "child",
    parentCandidateId: 5,
    parentCandidateStale: false,
    insertForest,
    expandNodes,
    ...overrides,
  });
  return { outcome, insertForest, expandNodes };
}

describe("submitForestImport", () => {
  it("ルートへの追加では、親の候補があっても展開しない", () => {
    const { outcome, insertForest, expandNodes } = setup({ placement: "root" });

    expect(outcome).toEqual({ ok: true, count: 2 });
    expect(insertForest).toHaveBeenCalledTimes(1);
    expect(insertForest).toHaveBeenCalledWith(items, { kind: "root" });
    expect(expandNodes).not.toHaveBeenCalled();
  });

  it("ルートへの追加は、マップが置き換わっていてもできる", () => {
    const { outcome, insertForest } = setup({ placement: "root", parentCandidateStale: true });

    expect(outcome).toEqual({ ok: true, count: 2 });
    expect(insertForest).toHaveBeenCalledWith(items, { kind: "root" });
  });

  it("子への追加が成功したら、挿入の後に親を展開する", () => {
    const { outcome, insertForest, expandNodes } = setup();

    expect(outcome).toEqual({ ok: true, count: 2 });
    expect(insertForest).toHaveBeenCalledTimes(1);
    expect(insertForest).toHaveBeenCalledWith(items, { kind: "child", parentId: 5 });
    expect(expandNodes).toHaveBeenCalledTimes(1);
    expect(expandNodes).toHaveBeenCalledWith([5]);
    expect(insertForest.mock.invocationCallOrder[0]).toBeLessThan(
      expandNodes.mock.invocationCallOrder[0],
    );
  });

  it.each<ForestInsertionFailureReason>([
    "parent-missing",
    "invalid-items",
    "placement-failed",
    "locked",
  ])("子への追加で挿入が %s で失敗したら、展開せずに理由を返す", (reason) => {
    const { outcome, insertForest, expandNodes } = setup({}, { ok: false, reason });

    expect(outcome).toEqual({ ok: false, reason });
    expect(insertForest).toHaveBeenCalledTimes(1);
    expect(expandNodes).not.toHaveBeenCalled();
  });

  it.each([
    { name: "親の候補が無い", overrides: { parentCandidateId: null } },
    { name: "マップが置き換わった", overrides: { parentCandidateStale: true } },
  ])("子への追加で$nameときは、挿入を呼ばずに parent-missing を返す", ({ overrides }) => {
    const { outcome, insertForest, expandNodes } = setup(overrides);

    expect(outcome).toEqual({ ok: false, reason: "parent-missing" });
    expect(insertForest).not.toHaveBeenCalled();
    expect(expandNodes).not.toHaveBeenCalled();
  });
});
