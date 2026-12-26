import type { MapDocumentOptionalFields } from "@/domain/persistence/mapDocumentOptionalFields";
import { createTestNode } from "@/testing/createTestNode";

export const OPTIONAL_FIELDS_SAMPLE_NODES = [
  createTestNode({ id: 1, parentId: null }),
  createTestNode({ id: 2, parentId: 1 }),
  createTestNode({ id: 3, parentId: 1 }),
];

// Required にして、項目を足したときの書き忘れを型の誤りにする。どの値も既定値・空と違う
export const OPTIONAL_FIELDS_SAMPLE: Required<MapDocumentOptionalFields> = {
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
