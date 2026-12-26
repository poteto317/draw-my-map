import { normalizeMapDocumentRelatedEntities } from "@/domain/persistence/mapDocumentRelatedEntities";

const nodeIdSet: ReadonlySet<number> = new Set([1, 2, 3]);
const relation = { id: 10, fromId: 1, toId: 2, kind: "related", directed: false };

describe("normalizeMapDocumentRelatedEntities", () => {
  it("正しい relations・groups・branchLayouts を残す", () => {
    const raw = {
      relations: [relation],
      groups: [{ id: 11, nodeIds: [2, 3], label: "g" }],
      branchLayouts: [{ nodeId: 2, direction: "rl" }],
    };
    expect(normalizeMapDocumentRelatedEntities(raw, nodeIdSet)).toEqual(raw);
  });

  it("無い項目・配列でない項目・空の配列は undefined", () => {
    const none = { relations: undefined, groups: undefined, branchLayouts: undefined };
    expect(normalizeMapDocumentRelatedEntities({}, nodeIdSet)).toStrictEqual(none);
    expect(normalizeMapDocumentRelatedEntities({ relations: null, groups: "x", branchLayouts: [] }, nodeIdSet))
      .toStrictEqual(none);
  });

  it("ID は、ノード、relation、group の順に優先し、重なった後のものを落とす", () => {
    expect(normalizeMapDocumentRelatedEntities({
      relations: [{ ...relation, id: 1 }, relation],
      groups: [
        { id: 3, nodeIds: [1, 2], label: "ノードと重複" },
        { id: 10, nodeIds: [1, 2], label: "relation と重複" },
        { id: 11, nodeIds: [1, 2], label: "残る" },
      ],
    }, nodeIdSet)).toEqual({
      relations: [relation],
      groups: [{ id: 11, nodeIds: [1, 2], label: "残る" }],
    });
  });

  it("落とした relation の ID は予約せず、group が使える", () => {
    const groups = [{ id: 10, nodeIds: [1, 2], label: "g" }];
    expect(normalizeMapDocumentRelatedEntities({ relations: [{ ...relation, toId: 9 }], groups }, nodeIdSet))
      .toEqual({ groups });
  });

  it("渡したノードの ID の集合を変えない", () => {
    const ids = new Set([1, 2]);
    normalizeMapDocumentRelatedEntities({ relations: [relation] }, ids);
    expect([...ids]).toEqual([1, 2]);
  });
});
