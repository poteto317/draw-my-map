import * as Y from "yjs";
import { isSameCollabDocument } from "@/domain/collab/isSameCollabDocument";
import { yDocToMapDocument } from "@/domain/collab/mapDocumentYjsRead";
import { applyMapDocumentToYDoc, mapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import { parseMapDocumentJson, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import type { MapDocumentV3 } from "@/types/mapDocument";

const local: MapDocumentV3 = {
  version: 3,
  layoutMode: "manual",
  treeDirection: "lr",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 0, y: 0, width: 100, height: 60, note: "メモ", tags: ["a"] },
    { id: 2, parentId: 1, label: "子", importance: "low", x: 200, y: 0, width: 100, height: 60, links: ["https://example.test/"] },
  ],
  relations: [{ id: 3, fromId: 1, toId: 2, kind: "related", directed: false }],
  groups: [{ id: 4, label: "まとまり", nodeIds: [1, 2] }],
};

/** Worker の seed と同じ経路（JSON を読み、Y.Doc にして、別の文書へ届ける） */
function receiveSeed(json: string): { doc: Y.Doc; received: MapDocumentV3 } {
  const parsed = parseMapDocumentJson(json);
  if (!parsed.ok) throw new Error(parsed.error);
  const seed = mapDocumentToYDoc(parsed.value);
  if (!seed.ok) throw new Error(seed.reason);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed.value));
  const received = yDocToMapDocument(doc);
  if (!received.ok) throw new Error(received.reason);
  return { doc, received: received.value };
}

describe("isSameCollabDocument", () => {
  it("seed を受け取った文書は手元と同じで、開始時の書き込みも更新を出さない", () => {
    const json = serializeMapDocument(local);
    const { doc, received } = receiveSeed(json);
    expect(isSameCollabDocument(json, received)).toBe(true);

    const onUpdate = jest.fn();
    doc.on("update", onUpdate);
    applyMapDocumentToYDoc(doc, local);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("内容が違えば違う", () => {
    const changed = { ...local, nodes: [{ ...local.nodes[0]!, label: "別" }, local.nodes[1]!] };
    expect(isSameCollabDocument(serializeMapDocument(local), changed)).toBe(false);
    expect(isSameCollabDocument(serializeMapDocument(local), { ...local, nodes: [...local.nodes].reverse() })).toBe(false);
  });

  it("手元の JSON を読めなければ違うとする", () => {
    expect(isSameCollabDocument("{", local)).toBe(false);
  });
});
