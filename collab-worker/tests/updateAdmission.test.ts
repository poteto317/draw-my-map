import * as Y from "yjs";
import {
  COLLAB_MAX_DOC_BYTES,
  COLLAB_MAX_DOC_NESTED_VALUES,
  COLLAB_MAX_DOC_STRUCTS,
  COLLAB_MAX_STRUCT_VALUES,
} from "../src/constants";
import { createDocumentBudget } from "../src/documentBudget";
import { exceedsUpdateCountLimits, judgeUpdateAdmission } from "../src/updateAdmission";
import { countDocStructs } from "../src/yjsDocumentGrowth";

const scan = (overrides: Partial<{ nested: number; maxStructValues: number; deleteRanges: number }>) => ({
  structs: 0,
  nested: 0,
  maxStructValues: 0,
  deleteRanges: 0,
  ...overrides,
});

describe("exceedsUpdateCountLimits", () => {
  it("どの数も上限ちょうどなら超えない", () => {
    expect(
      exceedsUpdateCountLimits(
        scan({
          nested: COLLAB_MAX_DOC_NESTED_VALUES,
          maxStructValues: COLLAB_MAX_STRUCT_VALUES,
          deleteRanges: COLLAB_MAX_DOC_STRUCTS,
        }),
      ),
    ).toBe(false);
  });

  it.each([
    ["nested", { nested: COLLAB_MAX_DOC_NESTED_VALUES + 1 }],
    ["maxStructValues", { maxStructValues: COLLAB_MAX_STRUCT_VALUES + 1 }],
    ["deleteRanges", { deleteRanges: COLLAB_MAX_DOC_STRUCTS + 1 }],
  ])("%s が上限を 1 超えると超える", (_name, overrides) => {
    expect(exceedsUpdateCountLimits(scan(overrides))).toBe(true);
  });
});

function setup(limits: { maxStructs?: number; maxBytes?: number } = {}) {
  const doc = new Y.Doc();
  const budget = createDocumentBudget({
    countStructs: () => countDocStructs(doc),
    measureDocument: () => ({ bytes: Y.encodeStateAsUpdate(doc).byteLength, nested: 0 }),
    limits: {
      maxStructs: limits.maxStructs ?? COLLAB_MAX_DOC_STRUCTS,
      maxBytes: limits.maxBytes ?? COLLAB_MAX_DOC_BYTES,
      maxNested: COLLAB_MAX_DOC_NESTED_VALUES,
    },
  });
  return { doc, budget };
}

function mapUpdate(entries: number): Uint8Array {
  const source = new Y.Doc();
  const map = source.getMap("nodes");
  source.transact(() => {
    for (let i = 0; i < entries; i += 1) map.set(String(i), i);
  });
  return Y.encodeStateAsUpdate(source);
}

/** 1 つの値に空の object を count 個入れた update（入れ子の値が count + 1） */
function nestedUpdate(count: number): Uint8Array {
  const source = new Y.Doc();
  source.getMap("nodes").set("a", Array.from({ length: count }, () => ({})));
  return Y.encodeStateAsUpdate(source);
}

describe("judgeUpdateAdmission", () => {
  it("上限に収まる update は admit", () => {
    const { doc, budget } = setup();
    expect(judgeUpdateAdmission(doc, budget, mapUpdate(3))).toBe("admit");
  });

  it("1 通の中の数が上限を超えるなら、文書の枠を見ずに message-too-large", () => {
    const { doc, budget } = setup();
    expect(judgeUpdateAdmission(doc, budget, nestedUpdate(COLLAB_MAX_DOC_NESTED_VALUES))).toBe(
      "message-too-large",
    );
  });

  it("文書の残りの枠を超えるなら document-too-large", () => {
    const { doc, budget } = setup({ maxStructs: 2 });
    expect(judgeUpdateAdmission(doc, budget, mapUpdate(3))).toBe("document-too-large");
  });

  it("読めない update は例外を投げる", () => {
    const { doc, budget } = setup();
    expect(() => judgeUpdateAdmission(doc, budget, new Uint8Array([1, 2]))).toThrow();
  });
});
