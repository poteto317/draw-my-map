import { commitMapHistory, createMapHistory } from "@/domain/history/mapHistory";
import { isDocumentContentEqual } from "@/domain/mapLibrary/mapConflict";
import { createTestNode } from "@/testing/createTestNode";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";

const base = createTestNode();
const changed = {
  id: 2, parentId: 2, x: 1, y: 1, width: 101, height: 61, label: "a", importance: "high",
  illustration: "data:image/png;base64,AA==", note: " ", links: ["https://a.example/"], tags: ["a"],
  sources: [{ title: "a" }], mapLinks: [{ targetMapId: "a" }],
  locked: true, layoutPinned: true, labelFontSize: 18, labelBold: true, labelUnderline: true,
  icon: "🍀", kind: "idea", task: { completed: false },
  customAttributes: [{ name: "数", type: "number", value: 1 }],
} satisfies Required<Node>;

function doc(...nodes: Node[]): MapDocumentV3 {
  return { version: 3, layoutMode: "manual", nodes };
}

function check(a: MapDocumentV3, b: MapDocumentV3, equal: boolean) {
  const before = createMapHistory(a);
  const after = commitMapHistory(before, b);
  expect(after.contentRevision).toBe(before.contentRevision + (equal ? 0 : 1));
  expect(after.past).toHaveLength(equal ? 0 : 1);
  expect(isDocumentContentEqual(a, b)).toBe(equal);
}

it.each(Object.entries(changed))("%s の変更を履歴と文書比較で検出する", (key, value) => {
  check(doc(base), doc({ ...base, [key]: value }), false);
});

it.each(Object.entries({
  illustration: "", note: "", icon: "", kind: "", links: [], tags: [], sources: [], mapLinks: [],
  customAttributes: [], labelFontSize: 14,
}))("%s の欠落と空値・標準値を同一視する", (key, value) => {
  const empty = doc({ ...base, [key]: value });
  check(doc(base), empty, true);
  check(empty, doc(base), true);
  check(doc({ ...base, [key]: undefined }), empty, true);
});

it("配列の要素順は区別し、ノード順は履歴だけで区別する", () => {
  check(doc(createTestNode({ tags: ["a", "b"] })), doc(createTestNode({ tags: ["b", "a"] })), false);
  const a = doc(base, changed);
  const b = doc(changed, base);
  expect(commitMapHistory(createMapHistory(a), b).past).toHaveLength(1);
  expect(isDocumentContentEqual(a, b)).toBe(true);
});
