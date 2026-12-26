import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import { directChildIdsInArrayOrder } from "@/domain/nodes/reorderAllSiblings";
import { insertSiblingAfter } from "@/domain/nodes/insertSiblingAfter";
import { DEFAULT_LAYOUT_NODE_FOREST_OPTIONS } from "@/domain/nodes/nodeAutoLayout";
import { fitNodeHeightToLabel } from "@/domain/nodes/nodeLabelLayout";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";

/** 折り返しで複数行になる十分な長さ（CJK・空白なし） */
const LONG_WRAPPING_LABEL =
  "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん";

function family(): Node[] {
  return [
    createTestNode({ id: 1, label: "根" }),
    createTestNode({ id: 2, parentId: 1, label: "A", x: 100, y: 80 }),
    createTestNode({ id: 3, parentId: 1, label: "B", x: 100, y: 160 }),
  ];
}

describe("insertSiblingAfter", () => {
  it("基準ノードの直後に兄弟を挿入する（末尾ではない）", () => {
    const nodes = family();
    const result = insertSiblingAfter(nodes, 2, 9, "新", "manual", undefined, DEFAULT_LAYOUT_NODE_FOREST_OPTIONS);
    if (!result.ok) throw new Error(result.reason);
    expect(result.nodes.map((node) => node.id)).toEqual([1, 2, 9, 3]);
    expect(directChildIdsInArrayOrder(result.nodes, 1)).toEqual([2, 9, 3]);
    expect(result.nodes.find((node) => node.id === 9)?.label).toBe("新");
  });

  it("長いラベルは layout 前に commit fit した高さになる", () => {
    const nodes = family();
    const result = insertSiblingAfter(
      nodes,
      2,
      9,
      LONG_WRAPPING_LABEL,
      "manual",
      undefined,
      DEFAULT_LAYOUT_NODE_FOREST_OPTIONS,
    );
    if (!result.ok) throw new Error(result.reason);
    const created = result.nodes.find((node) => node.id === 9)!;
    expect(created.height).toBe(
      fitNodeHeightToLabel(
        createTestNode({
          label: LONG_WRAPPING_LABEL,
          width: RECT_WIDTH,
          height: RECT_HEIGHT,
        }),
        "commit",
      ).height,
    );
    expect(created.height).toBeGreaterThan(RECT_HEIGHT);
  });
});

describe("insertSiblingAfter（locked）", () => {
  it.each([["基準", 2], ["親", 1]])("%sが locked なら拒否する", (_name, lockedId) => {
    const nodes = family().map((node) => (node.id === lockedId ? { ...node, locked: true as const } : node));
    expect(insertSiblingAfter(nodes, 2, 9, "新", "manual")).toEqual({ ok: false, reason: "locked" });
  });

  it("親が配列に無ければ、基準が locked でもロックでは拒否しない", () => {
    const nodes = [createTestNode({ id: 2, parentId: 99, label: "A", locked: true })];
    const result = insertSiblingAfter(nodes, 2, 9, "新", "manual");
    expect(result).toMatchObject({ ok: true });
  });
});
