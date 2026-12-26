import { DEFAULT_LAYOUT_SPACING } from "@/domain/persistence/mapDocumentLayoutSpacing";
import {
  normalizeMapDocumentOptionalFields,
  projectMapDocumentOptionalFields,
  type MapDocumentOptionalFields,
} from "@/domain/persistence/mapDocumentOptionalFields";
import { createTestNode } from "@/testing/createTestNode";

const nodes = [
  createTestNode({ id: 1, parentId: null }),
  createTestNode({ id: 2, parentId: 1 }),
  createTestNode({ id: 3, parentId: 1 }),
];

const fields: MapDocumentOptionalFields = {
  treeDirection: "tb",
  layoutSpacing: { childGap: 100, siblingGap: 24 },
  layoutStyle: "radial",
  branchLayouts: [{ nodeId: 2, direction: "rl" }],
  relations: [{ id: 10, fromId: 2, toId: 3, kind: "related", directed: false }],
  groups: [{ id: 11, nodeIds: [2, 3], label: "g" }],
  tour: {
    version: 1,
    title: "ツアー",
    steps: [{
      id: "s1",
      snapshot: {
        viewport: { offsetX: 0, offsetY: 0, scale: 1 },
        selectedNodeId: 1,
        selectedNodeIds: [1],
        focusRootId: null,
        collapsedNodeIds: [],
        resolutionMode: "all",
        autoResolutionLevel: "all",
      },
    }],
  },
  learn: { version: 1, revealedNodeIds: [1] },
};

describe("normalizeMapDocumentOptionalFields", () => {
  it("正しい 8 項目を残し、ほかの項目は読まない", () => {
    const raw = { ...fields, extra: true };
    expect(normalizeMapDocumentOptionalFields(raw, nodes)).toEqual({ ok: true, value: fields });
  });

  it("無い項目は、treeDirection だけ lr、ほかは undefined", () => {
    expect(normalizeMapDocumentOptionalFields({}, nodes)).toEqual({ ok: true, value: { treeDirection: "lr" } });
  });

  it("既定値と同じ layoutSpacing を残す", () => {
    const result = normalizeMapDocumentOptionalFields({ layoutSpacing: DEFAULT_LAYOUT_SPACING }, nodes);
    expect(result.ok && result.value.layoutSpacing).toEqual(DEFAULT_LAYOUT_SPACING);
  });

  it("treeDirection と layoutSpacing の誤りは文言を返し、両方なら treeDirection を先に返す", () => {
    const treeDirectionError = { ok: false, error: "treeDirectionはlrまたはtbである必要があります。" };
    expect(normalizeMapDocumentOptionalFields({ treeDirection: "rl" }, nodes)).toEqual(treeDirectionError);
    expect(normalizeMapDocumentOptionalFields({ layoutSpacing: 1 }, nodes)).toEqual({
      ok: false,
      error: "layoutSpacingはオブジェクトである必要があります。",
    });
    expect(normalizeMapDocumentOptionalFields({ treeDirection: "rl", layoutSpacing: 1 }, nodes))
      .toEqual(treeDirectionError);
  });

  it("ほかの項目の誤りは、その項目だけを落とす", () => {
    expect(normalizeMapDocumentOptionalFields({
      layoutStyle: "grid", branchLayouts: 1, relations: 1, groups: 1, tour: 1, learn: 1,
    }, nodes)).toEqual({ ok: true, value: { treeDirection: "lr" } });
  });

  it("relation と group の ID が重なると group を落とす", () => {
    const result = normalizeMapDocumentOptionalFields({
      relations: fields.relations,
      groups: [{ id: 10, nodeIds: [2, 3], label: "重複" }],
    }, nodes);
    expect(result).toEqual({ ok: true, value: { treeDirection: "lr", relations: fields.relations } });
  });
});

describe("projectMapDocumentOptionalFields", () => {
  it("渡す順によらず決まった順で、8 項目だけを書き出す", () => {
    const reversed = {
      ...Object.fromEntries(Object.entries(fields).reverse()),
      extra: true,
    } as MapDocumentOptionalFields;
    const projected = projectMapDocumentOptionalFields(reversed);
    expect(projected).toEqual(fields);
    expect(Object.keys(projected)).toEqual([
      "treeDirection", "layoutSpacing", "layoutStyle", "branchLayouts", "relations", "groups", "tour", "learn",
    ]);
  });

  it("既定値と同じ項目・空の項目・undefined はキーごと省く", () => {
    expect(projectMapDocumentOptionalFields({
      treeDirection: "lr",
      layoutSpacing: DEFAULT_LAYOUT_SPACING,
      layoutStyle: "orthogonal",
      branchLayouts: [],
      relations: [],
      groups: [],
      tour: { version: 1, title: "空", steps: [] },
      learn: { version: 1, revealedNodeIds: [] },
    })).toStrictEqual({});
    expect(projectMapDocumentOptionalFields({ treeDirection: undefined, tour: undefined })).toStrictEqual({});
  });
});
