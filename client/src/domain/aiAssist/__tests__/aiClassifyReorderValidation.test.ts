import {
  classifyReorderSimLayoutFromState,
  validateClassifyReorderOutput,
} from "@/domain/aiAssist/aiClassifyReorderValidation";
import { layoutNodeForest } from "@/domain/nodes/nodeAutoLayout";
import { createTestNode } from "@/testing/createTestNode";

describe("validateClassifyReorderOutput", () => {
  const nodes = [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "子A" }),
    createTestNode({ id: 3, parentId: 1, label: "子B" }),
    createTestNode({ id: 4, parentId: 2, label: "孫", locked: true }),
  ];
  const branchIds = new Set([1, 2, 3, 4]);

  it("reparent と reorder を通す。不正な move は除く", () => {
    const result = validateClassifyReorderOutput({
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "reorder", parentId: 1, childIds: [3, 2] },
        { type: "reparent", nodeId: 4, newParentId: 1 },
        { type: "reparent", nodeId: 2, newParentId: 4 },
        { type: "reorder", parentId: 1, childIds: [2, 3, 9] },
      ],
    }, branchIds, nodes);
    expect(result).toEqual({
      ok: true,
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
      ],
    });
  });

  it("適用順（reparent → reorder）で整合する reorder だけ残す", () => {
    const result = validateClassifyReorderOutput({
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "reorder", parentId: 1, childIds: [2] },
      ],
    }, branchIds, nodes);
    expect(result).toEqual({
      ok: true,
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "reorder", parentId: 1, childIds: [2] },
      ],
    });
  });

  it("reorder → reparent の順で渡しても付け替えを先に試し、入力の順のまま返す", () => {
    const moves = [
      { type: "reorder", parentId: 1, childIds: [2] },
      { type: "reparent", nodeId: 3, newParentId: 2 },
    ];
    expect(validateClassifyReorderOutput({ moves }, branchIds, nodes)).toEqual({ ok: true, moves });
  });

  it("残り 0 件なら不正", () => {
    expect(validateClassifyReorderOutput({ moves: [{ type: "reparent", nodeId: 4, newParentId: 1 }] }, branchIds, nodes))
      .toEqual({ ok: false });
  });

  it("31 件は不正", () => {
    const moves = Array.from({ length: 31 }, () => ({ type: "reparent" as const, nodeId: 3, newParentId: 2 }));
    expect(validateClassifyReorderOutput({ moves }, branchIds, nodes)).toEqual({ ok: false });
  });

  it("構文不正な move は除き、有効なものだけ返す", () => {
    expect(validateClassifyReorderOutput({
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "unknown", nodeId: 1 },
        { type: "reorder", parentId: 1, childIds: [3, 2] },
      ],
    }, branchIds, nodes)).toEqual({
      ok: true,
      moves: [{ type: "reparent", nodeId: 3, newParentId: 2 }],
    });
  });

  it("構文不正だけが残るなら不正", () => {
    expect(validateClassifyReorderOutput({
      moves: [{ type: "bogus" }, null],
    }, branchIds, nodes)).toEqual({ ok: false });
  });

  it("auto layoutMode でも reparent+reorder をシミュレーションできる", () => {
    const raw = [
      createTestNode({ id: 1, label: "根" }),
      createTestNode({ id: 2, parentId: 1, label: "子A" }),
      createTestNode({ id: 3, parentId: 1, label: "子B" }),
    ];
    const laidOut = layoutNodeForest(raw);
    if (laidOut === null) throw new Error("layout");
    const autoLayout = classifyReorderSimLayoutFromState({ layoutMode: "auto" });
    const result = validateClassifyReorderOutput({
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "reorder", parentId: 1, childIds: [2] },
      ],
    }, branchIds, laidOut, autoLayout);
    expect(result).toEqual({
      ok: true,
      moves: [
        { type: "reparent", nodeId: 3, newParentId: 2 },
        { type: "reorder", parentId: 1, childIds: [2] },
      ],
    });
  });
});
