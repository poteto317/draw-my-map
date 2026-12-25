import { areMapSnapshotsEqual } from "@/domain/mapLibrary/mapSnapshot";
import { createMapDocument, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import { createTestNode } from "@/testing/createTestNode";

const json = serializeMapDocument(createMapDocument([createTestNode({ id: 1, label: "根" })], "manual"));

function withNode(change: Record<string, unknown>): string {
  const document = JSON.parse(json) as { nodes: Record<string, unknown>[] };
  Object.assign(document.nodes[0]!, change);
  return `${JSON.stringify(document, null, 2)}\n`;
}

describe("areMapSnapshotsEqual", () => {
  it("空のメモ・タグの有無だけの違いは同じとみなす", () => {
    expect(areMapSnapshotsEqual(json, withNode({ note: "", tags: [] }))).toBe(true);
  });

  it("内容の違いと、片方が無いときは違うとみなす", () => {
    expect(areMapSnapshotsEqual(json, withNode({ label: "別" }))).toBe(false);
    expect(areMapSnapshotsEqual(json, null)).toBe(false);
    expect(areMapSnapshotsEqual(null, null)).toBe(true);
  });

  it.each([
    ["壊れた JSON", "{"],
    ["null", "null"],
    ["配列", "[]"],
    ["nodes が配列でない", '{"version":3,"layoutMode":"manual","nodes":{}}'],
    ["ノードが null", '{"version":3,"layoutMode":"manual","nodes":[null]}'],
    ["ノードが配列", '{"version":3,"layoutMode":"manual","nodes":[[]]}'],
  ])("形の違う文書（%s）は、同じ文字列のとき以外は違うとみなす", (_name, broken) => {
    expect(areMapSnapshotsEqual(broken, broken)).toBe(true);
    expect(areMapSnapshotsEqual(broken, `${broken} `)).toBe(false);
    expect(areMapSnapshotsEqual(json, broken)).toBe(false);
  });
});
