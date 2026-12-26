import {
  createMapDocument,
  encodeMapDocumentJson,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentEncoder";
import { DEFAULT_LAYOUT_SPACING } from "@/domain/persistence/mapDocumentLayoutSpacing";
import type { MapDocument } from "@/types/mapDocument";
import type { Node } from "@/types/node";
import { createTestNode } from "@/testing/createTestNode";

function node(id: number, parentId: number | null, label = `node-${id}`): Node {
  return createTestNode({
    id,
    parentId,
    x: id * 10,
    y: -id * 5,
    width: 160,
    height: 64,
    label,
  });
}

describe("MapDocument Encoder", () => {
  it("V3ドキュメントを作成する", () => {
    expect(createMapDocument([node(1, null)], "auto")).toEqual({
      version: 3,
      layoutMode: "auto",
      nodes: [node(1, null)],
    });
  });

  it("インデントと末尾改行を含むJSONへ変換する", () => {
    const json = serializeMapDocument(createMapDocument([node(1, null)], "manual"));

    expect(json.endsWith("\n")).toBe(true);
    expect(json).toContain('\n  "version": 3');
  });

  it("作成後の状態変更から独立したノード配列とノードを保持する", () => {
    const originalNode = node(1, null, "作成時");
    const nodes = [originalNode];
    const document = createMapDocument(nodes, "manual");

    originalNode.label = "変更後";
    nodes.push(node(2, 1));

    expect(document.nodes).toEqual([node(1, null, "作成時")]);
    expect(document.nodes).not.toBe(nodes);
    expect(document.nodes[0]).not.toBe(originalNode);
  });

  it("作成時にノードの未知フィールドを除去する", () => {
    const input = { ...node(1, null), selected: true };

    expect(createMapDocument([input], "manual")).toEqual({
      version: 3,
      layoutMode: "manual",
      nodes: [node(1, null)],
    });
  });

  it("直列化時にトップレベルとノードの未知フィールドを除去する", () => {
    const inputNode = { ...node(1, null), editing: true };
    const document: MapDocument & { viewport: { x: number; y: number } } = {
      version: 3,
      layoutMode: "manual",
      nodes: [inputNode],
      viewport: { x: 100, y: 200 },
    };

    expect(JSON.parse(serializeMapDocument(document))).toEqual({
      version: 3,
      layoutMode: "manual",
      nodes: [node(1, null)],
    });
  });

  it("illustration があるノードだけ、項目を書き出し、version 3 にする", () => {
    const withImage = { id: 1, parentId: null, x: 0, y: 0, width: 100, height: 116, label: "a", importance: "medium" as const, illustration: "data:image/jpeg;base64,AAAA" };
    const without = { ...withImage, id: 2, height: 60, illustration: undefined };
    const document = createMapDocument([withImage, without], "manual");
    expect(document.version).toBe(3);
    expect(document.nodes[0].illustration).toBe("data:image/jpeg;base64,AAAA");
    expect("illustration" in document.nodes[1]).toBe(false);
    expect(JSON.parse(serializeMapDocument(document)).version).toBe(3);
  });

  it("tbと非既定のlayoutSpacingだけを書き出す", () => {
    const document = createMapDocument([node(1, null)], "auto", {
      treeDirection: "tb",
      layoutSpacing: { childGap: 100, siblingGap: 24 },
    });
    expect(JSON.parse(serializeMapDocument(document))).toEqual({
      version: 3,
      layoutMode: "auto",
      treeDirection: "tb",
      layoutSpacing: { childGap: 100, siblingGap: 24 },
      nodes: [node(1, null)],
    });
  });

  it("lockedがあるノードだけ項目を書き出す", () => {
    const locked = { ...node(1, null), locked: true as const };
    const unlocked = node(2, 1);
    const document = createMapDocument([locked, unlocked], "manual");
    const json = JSON.parse(serializeMapDocument(document));
    expect(json.nodes[0].locked).toBe(true);
    expect("locked" in json.nodes[1]).toBe(false);
  });

  it("encodeMapDocumentJsonの出力がserializeMapDocument(createMapDocument(...))と完全一致する", () => {
    const nodes: Node[] = [
      { ...node(1, null, "root"), locked: true as const, note: "メモ\n2行目", links: ["https://example.com/"], tags: ["tag1"] },
      { ...node(2, 1, "child"), illustration: "data:image/jpeg;base64,AAAA" },
      { ...node(3, 1, "extra"), ...({ selected: true } as Record<string, unknown>) } as Node,
    ];
    const options = {
      treeDirection: "tb" as const,
      layoutSpacing: { childGap: 100, siblingGap: 24 },
      layoutStyle: "radial" as const,
      branchLayouts: [{ nodeId: 2, direction: "rl" as const }],
      relations: [{ id: 10, fromId: 2, toId: 3, kind: "related" as const, directed: false }],
      groups: [{ id: 11, label: "グループ", nodeIds: [2, 3] }],
      tour: {
        version: 1 as const,
        title: "ツアー",
        steps: [{
          id: "s1",
          caption: "注釈",
          snapshot: {
            viewport: { offsetX: 0, offsetY: 0, scale: 1 },
            selectedNodeId: 1,
            selectedNodeIds: [1],
            focusRootId: null,
            collapsedNodeIds: [] as number[],
            resolutionMode: "all" as const,
            autoResolutionLevel: "all" as const,
          },
        }],
      },
      learn: {
        version: 1 as const,
        revealedNodeIds: [1],
        cards: [{ id: "c1", prompt: "Q", answer: "A", sourceNodeIds: [1] }],
      },
    };

    expect(encodeMapDocumentJson(nodes, "manual")).toBe(
      serializeMapDocument(createMapDocument(nodes, "manual")),
    );
    expect(encodeMapDocumentJson(nodes, "auto", options)).toBe(
      serializeMapDocument(createMapDocument(nodes, "auto", options)),
    );
  });

  it("渡す順によらず決まった順で項目を書き出し、既定値と同じ項目は省く", () => {
    const options = {
      learn: { version: 1 as const, revealedNodeIds: [1] },
      tour: {
        version: 1 as const,
        title: "ツアー",
        steps: [{
          id: "s1",
          snapshot: {
            viewport: { offsetX: 0, offsetY: 0, scale: 1 },
            selectedNodeId: 1,
            selectedNodeIds: [1],
            focusRootId: null,
            collapsedNodeIds: [],
            resolutionMode: "all" as const,
            autoResolutionLevel: "all" as const,
          },
        }],
      },
      groups: [{ id: 11, label: "グループ", nodeIds: [1, 2] }],
      relations: [{ id: 10, fromId: 1, toId: 2, kind: "related" as const, directed: false }],
      branchLayouts: [{ nodeId: 2, direction: "rl" as const }],
      layoutStyle: "radial" as const,
      layoutSpacing: { childGap: 100, siblingGap: 24 },
      treeDirection: "tb" as const,
    };
    const nodes = [node(1, null), node(2, 1)];
    const document = createMapDocument(nodes, "manual", options);
    const expectedKeys = [
      "version", "layoutMode", "nodes",
      "treeDirection", "layoutSpacing", "layoutStyle", "branchLayouts", "relations", "groups", "tour", "learn",
    ];
    expect(Object.keys(document)).toEqual(expectedKeys);
    expect(document).toEqual({ version: 3, layoutMode: "manual", nodes, ...options });
    expect(Object.keys(JSON.parse(serializeMapDocument({ ...options, nodes, layoutMode: "manual", version: 3 }))))
      .toEqual(expectedKeys);

    expect(Object.keys(createMapDocument(nodes, "manual", {
      treeDirection: "lr",
      layoutSpacing: DEFAULT_LAYOUT_SPACING,
      layoutStyle: "orthogonal",
      branchLayouts: [],
      relations: [],
      groups: [],
      tour: { version: 1, title: "空", steps: [] },
      learn: { version: 1, revealedNodeIds: [] },
    }))).toEqual(["version", "layoutMode", "nodes"]);
  });
});
