import { DEFAULT_LAYOUT_SPACING } from "@/domain/persistence/mapDocumentLayoutSpacing";
import {
  areMapDocumentOptionalFieldsEqual,
  MAP_DOCUMENT_OPTIONAL_KEYS,
  normalizeMapDocumentOptionalFields,
  projectMapDocumentOptionalFields,
  type MapDocumentOptionalFields,
} from "@/domain/persistence/mapDocumentOptionalFields";
import {
  OPTIONAL_FIELDS_SAMPLE,
  OPTIONAL_FIELDS_SAMPLE_NODES,
} from "@/testing/mapDocumentOptionalFieldsSample";

const nodes = OPTIONAL_FIELDS_SAMPLE_NODES;
const fields = OPTIONAL_FIELDS_SAMPLE;

it("MAP_DOCUMENT_OPTIONAL_KEYS の順は決まっている（Yjs へ書く順になる）", () => {
  expect(MAP_DOCUMENT_OPTIONAL_KEYS).toEqual([
    "treeDirection", "layoutSpacing", "layoutStyle", "branchLayouts", "relations", "groups", "tour", "learn",
  ]);
});

describe("areMapDocumentOptionalFieldsEqual", () => {
  const others: Required<MapDocumentOptionalFields> = {
    treeDirection: "lr",
    layoutSpacing: { ...fields.layoutSpacing, childGap: 101 },
    layoutStyle: "orthogonal",
    branchLayouts: [{ nodeId: 2, direction: "bt" }],
    relations: [{ ...fields.relations[0], directed: true }],
    groups: [{ ...fields.groups[0], label: "別" }],
    tour: { ...fields.tour, title: "別" },
    learn: { ...fields.learn, revealedNodeIds: [2] },
  };

  it("内容が同じなら、別のオブジェクトでも等しい", () => {
    expect(areMapDocumentOptionalFieldsEqual(fields, JSON.parse(JSON.stringify(fields)))).toBe(true);
    expect(areMapDocumentOptionalFieldsEqual({}, {})).toBe(true);
  });

  it.each(Object.entries(others))("%s だけ違うと等しくない", (key, value) => {
    const changed = { ...fields, [key]: value };
    expect(areMapDocumentOptionalFieldsEqual(fields, changed)).toBe(false);
    expect(areMapDocumentOptionalFieldsEqual(changed, fields)).toBe(false);
  });

  it.each<[string, MapDocumentOptionalFields]>([
    ["treeDirection の lr", { treeDirection: "lr" }],
    ["既定の layoutSpacing", { layoutSpacing: { ...DEFAULT_LAYOUT_SPACING } }],
    ["layoutStyle の orthogonal", { layoutStyle: "orthogonal" }],
    ["空の branchLayouts", { branchLayouts: [] }],
    ["空の relations", { relations: [] }],
    ["空の groups", { groups: [] }],
    ["undefined の tour と learn", { tour: undefined, learn: undefined }],
  ])("無い項目と、%sは等しい", (_name, value) => {
    expect(areMapDocumentOptionalFieldsEqual({}, value)).toBe(true);
    expect(areMapDocumentOptionalFieldsEqual(value, {})).toBe(true);
  });
});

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
