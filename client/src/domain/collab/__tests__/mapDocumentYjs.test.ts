import * as normalization from "@/domain/persistence/mapDocumentNode";
import * as Y from "yjs";
import { createMapDocument } from "@/domain/persistence/mapDocumentEncoder";
import { DEFAULT_LAYOUT_SPACING } from "@/domain/persistence/mapDocumentLayoutSpacing";
import { createMapDocumentProjection, yDocToMapDocument } from "@/domain/collab/mapDocumentYjsRead";
import { applyMapDocumentToYDoc, initialNextId, mapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import { createCollabUndoManager } from "@/domain/collab/collabUndoManager";
import { createTestNode } from "@/testing/createTestNode";
import {
  OPTIONAL_FIELDS_SAMPLE,
  OPTIONAL_FIELDS_SAMPLE_NODES,
} from "@/testing/mapDocumentOptionalFieldsSample";
import { readCollabWorkerConstant } from "@/testing/readCollabWorkerConstant";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";

jest.mock("@/domain/persistence/mapDocumentNode", () => ({
  __esModule: true,
  ...jest.requireActual("@/domain/persistence/mapDocumentNode"),
}));

function node(
  id: number,
  parentId: number | null,
  overrides: Partial<Node> = {},
): Node {
  return createTestNode({
    id,
    parentId,
    x: id * 10,
    y: -id * 5,
    width: 160,
    height: 64,
    label: `node-${id}`,
    importance: "medium",
    ...overrides,
  });
}

function seededPair(
  nodes: Node[],
  layoutMode: "manual" | "auto" = "manual",
): { a: Y.Doc; b: Y.Doc } {
  const seed = mapDocumentToYDoc(createMapDocument(nodes, layoutMode));
  if (!seed.ok) throw new Error(`seed の作成に失敗: ${seed.reason}`);
  const update = Y.encodeStateAsUpdate(seed.value);
  const a = new Y.Doc();
  const b = new Y.Doc();
  Y.applyUpdate(a, update);
  Y.applyUpdate(b, update);
  return { a, b };
}

/** 互いに足りない update を送り合う（WebSocket の中継の代わり） */
function exchange(a: Y.Doc, b: Y.Doc): void {
  const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, toB);
  Y.applyUpdate(a, toA);
}

describe("initialNextId", () => {
  it("空ノードは 1", () => {
    expect(initialNextId([])).toBe(1);
  });

  it("最大 ID + 1 を返す", () => {
    expect(initialNextId([node(2, null), node(7, 2), node(3, 2)])).toBe(8);
  });
});

describe("mapDocumentToYDoc / yDocToMapDocument", () => {
  it("基本文書を往復する", () => {
    const document = createMapDocument(
      [node(1, null, { label: "根" }), node(2, 1, { label: "子", importance: "high" })],
      "manual",
    );

    const encoded = mapDocumentToYDoc(document);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    const nodesMap = encoded.value.getMap("nodes");
    expect(nodesMap).toBeInstanceOf(Y.Map);
    expect(nodesMap.get("1")).toBeInstanceOf(Y.Map);
    expect(encoded.value.getMap("meta").get("nextId")).toBe(3);

    const decoded = yDocToMapDocument(encoded.value);
    expect(decoded).toEqual({ ok: true, value: document });
  });

  it("空ノード配列を往復し、meta.nextId は 1", () => {
    const document = createMapDocument([], "auto");

    const encoded = mapDocumentToYDoc(document);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(encoded.value.getMap("meta").get("nextId")).toBe(1);
    expect(encoded.value.getMap("nodes").size).toBe(0);

    const decoded = yDocToMapDocument(encoded.value);
    expect(decoded).toEqual({ ok: true, value: document });
  });

  it("任意フィールドの欠落と空を混同しない（ノード・文書）", () => {
    // note あり vs 欠落。branchLayouts 欠落はキーを発明しない。
    // 空の relations は永続化と同じく正規化でキー省略（欠落扱い）。
    const document: MapDocumentV3 = {
      version: 3,
      layoutMode: "manual",
      nodes: [node(1, null, { note: "メモ" }), node(2, 1)],
      relations: [],
    };

    const encoded = mapDocumentToYDoc(document);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    const decoded = yDocToMapDocument(encoded.value);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.value.nodes[0].note).toBe("メモ");
    expect("note" in decoded.value.nodes[1]).toBe(false);
    expect("branchLayouts" in decoded.value).toBe(false);
    expect("relations" in decoded.value).toBe(false);
    expect("links" in decoded.value.nodes[0]).toBe(false);
    expect("links" in decoded.value.nodes[1]).toBe(false);
  });

  it("任意属性ありのノードも往復し、無いノードはキーを持たない", () => {
    const rich = node(1, null, {
      note: "メモ",
      links: ["https://example.com/"],
      tags: ["a"],
      locked: true,
      layoutPinned: true,
    });
    const plain = node(2, 1);
    const document = createMapDocument([rich, plain], "manual", {
      treeDirection: "tb",
      layoutStyle: "radial",
      branchLayouts: [{ nodeId: 2, direction: "rl" }],
    });

    const encoded = mapDocumentToYDoc(document);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    const decoded = yDocToMapDocument(encoded.value);
    expect(decoded).toEqual({ ok: true, value: document });
    expect(decoded.ok && "note" in decoded.value.nodes[1]).toBe(false);
    expect(decoded.ok && "links" in decoded.value.nodes[1]).toBe(false);
    expect(decoded.ok && "locked" in decoded.value.nodes[1]).toBe(false);
  });

  it("重複ノード ID は id-collision（開始相当の拒否）", () => {
    const document: MapDocumentV3 = {
      version: 3,
      layoutMode: "manual",
      nodes: [node(1, null), node(1, null, { label: "衝突" })],
    };

    expect(mapDocumentToYDoc(document)).toEqual({
      ok: false,
      reason: "id-collision",
    });
  });

  it("version 不正は invalid-document", () => {
    const document = {
      version: 2,
      layoutMode: "manual",
      nodes: [node(1, null)],
    } as unknown as MapDocumentV3;

    expect(mapDocumentToYDoc(document)).toEqual({
      ok: false,
      reason: "invalid-document",
    });
  });

  it("nodes 共有型が欠落した Y.Doc は decode-error（空ノード成功に倒さない）", () => {
    const ydoc = new Y.Doc();
    ydoc.getMap("meta").set("nextId", 1);
    ydoc.getMap("meta").set("version", 3);
    ydoc.getMap("meta").set("layoutMode", "manual");
    // nodes を作らない

    const decoded = yDocToMapDocument(ydoc);
    expect(decoded).toEqual({ ok: false, reason: "decode-error" });
  });

  it("meta 欠落は decode-error（空文書成功に倒さない）", () => {
    const ydoc = new Y.Doc();
    ydoc.getMap("nodes");

    expect(yDocToMapDocument(ydoc)).toEqual({
      ok: false,
      reason: "decode-error",
    });
  });

  it("encode: NaN / id≤0 / width≤0 のノードは invalid-document", () => {
    expect(
      mapDocumentToYDoc({
        version: 3,
        layoutMode: "manual",
        nodes: [node(1, null, { x: Number.NaN })],
      }),
    ).toEqual({ ok: false, reason: "invalid-document" });

    expect(
      mapDocumentToYDoc({
        version: 3,
        layoutMode: "manual",
        nodes: [node(0, null)],
      }),
    ).toEqual({ ok: false, reason: "invalid-document" });

    expect(
      mapDocumentToYDoc({
        version: 3,
        layoutMode: "manual",
        nodes: [node(1, null, { width: 0 })],
      }),
    ).toEqual({ ok: false, reason: "invalid-document" });
  });

  it("encode: 壊れた optional meta は invalid-document", () => {
    expect(
      mapDocumentToYDoc({
        version: 3,
        layoutMode: "manual",
        nodes: [node(1, null)],
        treeDirection: "diagonal" as MapDocumentV3["treeDirection"],
      }),
    ).toEqual({ ok: false, reason: "invalid-document" });

    expect(
      mapDocumentToYDoc({
        version: 3,
        layoutMode: "manual",
        nodes: [node(1, null)],
        layoutSpacing: { childGap: 1, siblingGap: 1 },
      }),
    ).toEqual({ ok: false, reason: "invalid-document" });
  });

  it("decode: NaN / Infinity / id≤0 / width≤0 は ok:true にしない", () => {
    const cases: Array<Record<string, unknown>> = [
      { id: 1, parentId: null, x: Number.NaN, y: 0, width: 160, height: 64, label: "a", importance: "medium" },
      { id: 1, parentId: null, x: 0, y: Number.POSITIVE_INFINITY, width: 160, height: 64, label: "a", importance: "medium" },
      { id: 0, parentId: null, x: 0, y: 0, width: 160, height: 64, label: "a", importance: "medium" },
      { id: 1, parentId: null, x: 0, y: 0, width: 0, height: 64, label: "a", importance: "medium" },
    ];

    for (const raw of cases) {
      const ydoc = new Y.Doc();
      const nodes = ydoc.getMap("nodes");
      const meta = ydoc.getMap("meta");
      const yNode = new Y.Map();
      ydoc.transact(() => {
        for (const [key, value] of Object.entries(raw)) {
          yNode.set(key, value);
        }
        nodes.set(String(raw.id), yNode);
        meta.set("version", 3);
        meta.set("layoutMode", "manual");
        meta.set("nextId", 2);
      });
      expect(yDocToMapDocument(ydoc)).toEqual({
        ok: false,
        reason: "invalid-document",
      });
    }
  });

  it("decode: Y.Map キーと node.id の不一致は decode-error", () => {
    const ydoc = new Y.Doc();
    const nodes = ydoc.getMap("nodes");
    const meta = ydoc.getMap("meta");
    const yNode = new Y.Map();
    ydoc.transact(() => {
      yNode.set("id", 2);
      yNode.set("parentId", null);
      yNode.set("x", 0);
      yNode.set("y", 0);
      yNode.set("width", 160);
      yNode.set("height", 64);
      yNode.set("label", "ずれ");
      yNode.set("importance", "medium");
      nodes.set("1", yNode);
      meta.set("version", 3);
      meta.set("layoutMode", "manual");
      meta.set("nextId", 3);
    });

    expect(yDocToMapDocument(ydoc)).toEqual({
      ok: false,
      reason: "decode-error",
    });
  });

  it("decode: 壊れた optional meta は invalid-document（無検証で載せない）", () => {
    const base = mapDocumentToYDoc(createMapDocument([node(1, null)], "manual"));
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    base.value.getMap("meta").set("treeDirection", "diagonal");
    expect(yDocToMapDocument(base.value)).toEqual({
      ok: false,
      reason: "invalid-document",
    });

    const base2 = mapDocumentToYDoc(createMapDocument([node(1, null)], "manual"));
    expect(base2.ok).toBe(true);
    if (!base2.ok) return;
    base2.value.getMap("meta").set("layoutSpacing", { childGap: -1, siblingGap: 20 });
    expect(yDocToMapDocument(base2.value)).toEqual({
      ok: false,
      reason: "invalid-document",
    });
  });
});

describe("任意項目の正規化", () => {
  const nodes = [node(1, null), node(2, 1), node(3, 1)];
  const relations = [{ id: 10, fromId: 2, toId: 3, kind: "related" as const, directed: false }];
  const groups = [
    { id: 10, nodeIds: [1, 2], label: "重複" },
    { id: 11, nodeIds: [2, 3], label: "残る" },
  ];

  it("encode: relation と group の ID が重なると、relation を残して group を落とす", () => {
    const encoded = mapDocumentToYDoc({ version: 3, layoutMode: "manual", nodes, relations, groups });
    if (!encoded.ok) throw new Error(encoded.reason);
    const meta = encoded.value.getMap("meta");
    expect(meta.get("relations")).toEqual(relations);
    expect(meta.get("groups")).toEqual([groups[1]]);
  });

  it("decode: relation と group の ID が重なると、relation を残して group を落とす", () => {
    const { a } = seededPair(nodes);
    a.getMap("meta").set("groups", groups);
    a.getMap("meta").set("relations", relations);
    expect(yDocToMapDocument(a)).toEqual({
      ok: true,
      value: { version: 3, layoutMode: "manual", nodes, relations, groups: [groups[1]] },
    });
  });

  it("全部の任意項目を決まった順で書き、往復で残す。無くなれば全部のキーを delete する", () => {
    const base = createMapDocument(OPTIONAL_FIELDS_SAMPLE_NODES, "manual");
    const full: MapDocumentV3 = { ...base, ...OPTIONAL_FIELDS_SAMPLE };
    const encoded = mapDocumentToYDoc(full);
    if (!encoded.ok) throw new Error(encoded.reason);
    const meta = encoded.value.getMap("meta");
    expect([...meta.keys()]).toEqual([
      "nextId", "version", "layoutMode",
      "treeDirection", "layoutSpacing", "layoutStyle", "branchLayouts", "relations", "groups", "tour", "learn",
    ]);
    expect(yDocToMapDocument(encoded.value)).toEqual({ ok: true, value: full });

    expect(applyMapDocumentToYDoc(encoded.value, base).ok).toBe(true);
    expect([...meta.keys()]).toEqual(["nextId", "version", "layoutMode"]);
  });

  it("decode: 既定値と同じ任意項目は省き、残りは決まった順で並べる", () => {
    const { a } = seededPair(nodes);
    const meta = a.getMap("meta");
    meta.set("learn", { version: 1, revealedNodeIds: [1] });
    meta.set("relations", relations);
    meta.set("branchLayouts", [{ nodeId: 2, direction: "rl" }]);
    meta.set("layoutStyle", "radial");
    meta.set("layoutSpacing", DEFAULT_LAYOUT_SPACING);
    meta.set("treeDirection", "lr");
    const decoded = yDocToMapDocument(a);
    expect(decoded.ok && Object.keys(decoded.value)).toEqual([
      "version", "layoutMode", "nodes", "layoutStyle", "branchLayouts", "relations", "learn",
    ]);
  });
});

describe("applyMapDocumentToYDoc の差分書き込み", () => {
  function countStructs(doc: Y.Doc): number {
    let total = 0;
    for (const structs of doc.store.clients.values()) total += structs.length;
    return total;
  }

  function chain(count: number): Node[] {
    // 1 が根、2..count は 1 の子（validateMapDocumentGraph を通る形）
    return Array.from({ length: count }, (_, index) =>
      node(index + 1, index === 0 ? null : 1),
    );
  }

  function withNode(
    document: MapDocumentV3,
    id: number,
    patch: Partial<Node>,
  ): MapDocumentV3 {
    return {
      ...document,
      nodes: document.nodes.map((current) =>
        current.id === id ? { ...current, ...patch } : current,
      ),
    };
  }

  function writeOrThrow(
    doc: Y.Doc,
    document: MapDocumentV3,
    origin: unknown = null,
  ): void {
    const result = applyMapDocumentToYDoc(doc, document, origin);
    if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
  }

  function findNode(document: MapDocumentV3, id: number): Node {
    const found = document.nodes.find((current) => current.id === id);
    if (!found) throw new Error(`ノード ${id} が無い`);
    return found;
  }

  it("長い編集でも struct と byte 数が編集回数に比例してしか増えない", () => {
    const doc = new Y.Doc();
    let document = createMapDocument(chain(100), "manual");
    writeOrThrow(doc, document);
    const initialStructs = countStructs(doc);
    const initialBytes = Y.encodeStateAsUpdate(doc).byteLength;

    for (let i = 0; i < 200; i += 1) {
      document = withNode(document, (i % 99) + 2, { label: `edit-${i}` });
      writeOrThrow(doc, document);
    }

    expect(countStructs(doc) - initialStructs).toBeLessThanOrEqual(200 + 10);
    expect(Y.encodeStateAsUpdate(doc).byteLength).toBeLessThanOrEqual(initialBytes * 2);
    expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: document });
  });

  it("同じ内容を書いても update を出さない", () => {
    const doc = new Y.Doc();
    const document = createMapDocument(chain(10), "manual");
    writeOrThrow(doc, document);

    const spy = jest.fn();
    doc.on("update", spy);
    writeOrThrow(doc, document);

    expect(spy).not.toHaveBeenCalled();
  });

  it("1 フィールドの変更の update は文書全体の 1/10 未満", () => {
    const doc = new Y.Doc();
    const document = createMapDocument(chain(100), "manual");
    writeOrThrow(doc, document);
    const full = Y.encodeStateAsUpdate(doc).byteLength;

    const updates: Uint8Array[] = [];
    doc.on("update", (update: Uint8Array) => updates.push(update));
    writeOrThrow(doc, withNode(document, 50, { x: findNode(document, 50).x + 1 }));

    expect(updates).toHaveLength(1);
    expect(updates[0].byteLength * 10).toBeLessThan(full);
  });

  describe("削除の反映", () => {
    it("ノードに無いフィールドを delete する", () => {
      const doc = new Y.Doc();
      const base = createMapDocument(chain(2), "manual");
      writeOrThrow(doc, withNode(base, 2, { note: "メモ" }));
      const nodes = doc.getMap("nodes");
      expect((nodes.get("2") as Y.Map<unknown>).has("note")).toBe(true);

      writeOrThrow(doc, base);

      expect((nodes.get("2") as Y.Map<unknown>).has("note")).toBe(false);
      expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: base });
    });

    it("undefined のフィールドは delete する", () => {
      const doc = new Y.Doc();
      const base = createMapDocument(chain(2), "manual");
      writeOrThrow(doc, withNode(base, 2, { note: "メモ" }));

      const cleared = withNode(base, 2, { note: undefined });
      writeOrThrow(doc, cleared);

      const yNode = doc.getMap("nodes").get("2") as Y.Map<unknown>;
      expect(yNode.has("note")).toBe(false);
      expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: base });
    });

    it("文書から消えたノードを delete する", () => {
      const doc = new Y.Doc();
      writeOrThrow(doc, createMapDocument(chain(3), "manual"));

      const next = createMapDocument(chain(2), "manual");
      writeOrThrow(doc, next);

      expect(doc.getMap("nodes").has("3")).toBe(false);
      expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: next });
    });

    it("文書から消えた meta のキーを delete する", () => {
      const doc = new Y.Doc();
      const base = createMapDocument(chain(2), "manual");
      const withRelations: MapDocumentV3 = {
        ...base,
        // 関係の id は nodes∪relations∪groups の共有空間なのでノードの id と重ねない
        relations: [{ id: 100, fromId: 1, toId: 2, kind: "related", directed: true }],
      };
      writeOrThrow(doc, withRelations);
      expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: withRelations });

      writeOrThrow(doc, base);

      expect(doc.getMap("meta").has("relations")).toBe(false);
      expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: base });
    });
  });

  it("キーの順序だけが違う入れ子の値では update を出さない", () => {
    const doc = new Y.Doc();
    const document: MapDocumentV3 = {
      ...createMapDocument(chain(2), "manual"),
      layoutSpacing: { childGap: 150, siblingGap: 60 },
    };
    writeOrThrow(doc, document);
    expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: document });

    const meta = doc.getMap("meta");
    const stored = meta.get("layoutSpacing") as Record<string, unknown>;
    // リモートの書き込みの代わりに、キーを逆順にした同じ値を入れる
    const reversed = Object.fromEntries(Object.entries(stored).reverse());
    meta.set("layoutSpacing", reversed);

    const spy = jest.fn();
    doc.on("update", spy);
    writeOrThrow(doc, document);

    expect(spy).not.toHaveBeenCalled();
  });

  it.each([[0, -0], [-0, 0]])("%d のノードへ %d を書いても update を出さない", (before, after) => {
    const doc = new Y.Doc();
    const document = createMapDocument(chain(2), "manual");
    writeOrThrow(doc, withNode(document, 2, { x: before }));

    const spy = jest.fn();
    doc.on("update", spy);
    writeOrThrow(doc, withNode(document, 2, { x: after }));

    expect(spy).not.toHaveBeenCalled();
  });

  it("-0 は 0 として書く", () => {
    const doc = new Y.Doc();
    writeOrThrow(doc, withNode(createMapDocument(chain(2), "manual"), 2, { x: -0 }));

    // toBe は Object.is で比べるので、-0 のままなら失敗する
    expect((doc.getMap("nodes").get("2") as Y.Map<unknown>).get("x")).toBe(0);
  });

  it("Y.Doc の値と型が違えば、文書の値に書き直す", () => {
    const doc = new Y.Doc();
    const document: MapDocumentV3 = {
      ...withNode(createMapDocument(chain(2), "manual"), 2, { locked: true }),
      layoutSpacing: { childGap: 150, siblingGap: 60 },
    };
    writeOrThrow(doc, document);
    const nodes = doc.getMap<Y.Map<unknown>>("nodes");
    const meta = doc.getMap("meta");
    nodes.get("1")!.delete("parentId");
    nodes.get("2")!.set("label", { text: "node-2" });
    nodes.get("2")!.set("parentId", "1");
    nodes.get("2")!.set("x", null);
    nodes.get("2")!.set("locked", 1);
    meta.set("layoutSpacing", "150");
    meta.set("layoutMode", ["manual"]);

    writeOrThrow(doc, document);

    expect(nodes.get("1")!.get("parentId")).toBeNull();
    expect(nodes.get("2")!.toJSON()).toEqual(findNode(document, 2));
    expect(meta.get("layoutSpacing")).toEqual({ childGap: 150, siblingGap: 60 });
    expect(meta.get("layoutMode")).toBe("manual");
    expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: document });
  });

  it("文字列・有限の数・真偽値・null は、JSON で複製せずに書く", () => {
    const doc = new Y.Doc();
    const document = withNode(createMapDocument(chain(3), "manual"), 2, { locked: true });
    const spy = jest.spyOn(JSON, "stringify");
    try {
      writeOrThrow(doc, document);
      writeOrThrow(doc, withNode(document, 2, { label: "更新", x: 1.5 }));

      const primitives = spy.mock.calls
        .map(([value]: unknown[]) => value)
        .filter((value) => value === null || typeof value !== "object");
      expect(primitives).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it("Y.Map でないノードの値は作り直す", () => {
    const doc = new Y.Doc();
    const document = createMapDocument(chain(2), "manual");
    writeOrThrow(doc, document);
    doc.getMap("nodes").set("2", "broken");

    writeOrThrow(doc, document);

    expect(doc.getMap("nodes").get("2")).toBeInstanceOf(Y.Map);
    expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: document });
  });

  it("検証に失敗したら Y.Doc を変えない", () => {
    const doc = new Y.Doc();
    const document = createMapDocument(chain(2), "manual");
    writeOrThrow(doc, document);

    const spy = jest.fn();
    doc.on("update", spy);
    const result = applyMapDocumentToYDoc(doc, withNode(document, 2, { parentId: 99 }));

    expect(result).toEqual({ ok: false, reason: "invalid-document" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("開始できる最大に近い文書を 1 万回編集しても文書の上限に収まる（外挿）", () => {
    const nodes = chain(2000).map((current) => ({
      ...current,
      label: `node-${current.id}`,
    }));
    let document = createMapDocument(nodes, "manual");
    // インデントなしで測る。serializeMapDocument はインデント付きで 366,526 文字になり、
    // 開始の body の上限との比較に使えない。インデントなしで 256 KiB 未満に収まる文書の方が
    // ノードが多く、大きい文書で試すことになるので安全側。
    expect(JSON.stringify(document).length).toBeLessThan(256 * 1024);

    const doc = new Y.Doc();
    writeOrThrow(doc, document);
    const initialStructs = countStructs(doc);
    const initialBytes = Y.encodeStateAsUpdate(doc).byteLength;

    const EDITS = 200;
    for (let i = 0; i < EDITS; i += 1) {
      const id = ((i * 37) % 1999) + 2;
      const current = findNode(document, id);
      document =
        i % 2 === 0
          ? withNode(document, id, { label: `${current.label}+` })
          : withNode(document, id, { x: current.x + i, y: current.y + i });
      writeOrThrow(doc, document);
    }

    const perEditStructs = (countStructs(doc) - initialStructs) / EDITS;
    const perEditBytes = (Y.encodeStateAsUpdate(doc).byteLength - initialBytes) / EDITS;
    expect(initialStructs + perEditStructs * 10_000).toBeLessThanOrEqual(
      readCollabWorkerConstant("COLLAB_MAX_DOC_STRUCTS") as number,
    );
    expect(initialBytes + perEditBytes * 10_000).toBeLessThanOrEqual(
      readCollabWorkerConstant("COLLAB_MAX_DOC_BYTES") as number,
    );
  }, 60_000);
});

describe("同時編集で親子関係が壊れても投影できる", () => {
  function write(doc: Y.Doc, nodes: Node[]): void {
    const result = applyMapDocumentToYDoc(doc, createMapDocument(nodes, "manual"), "local");
    if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
  }

  function projectedParents(doc: Y.Doc): Record<number, number | null> {
    const projected = yDocToMapDocument(doc);
    if (!projected.ok) throw new Error(`投影に失敗: ${projected.reason}`);
    return Object.fromEntries(
      projected.value.nodes.map((current) => [current.id, current.parentId]),
    );
  }

  function expectConverged(a: Y.Doc, b: Y.Doc): void {
    const left = yDocToMapDocument(a);
    const right = yDocToMapDocument(b);
    expect(left.ok).toBe(true);
    expect(right.ok).toBe(true);
    if (!left.ok || !right.ok) return;
    const byId = (document: MapDocumentV3) =>
      [...document.nodes].sort((x, y) => x.id - y.id);
    expect(byId(left.value)).toEqual(byId(right.value));
  }

  it("親の削除と子の追加が重なったら、親の無いノードをルートにする", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1)]);
    write(a, [node(1, null)]);
    write(b, [node(1, null), node(2, 1), node(3, 2)]);
    exchange(a, b);

    expect(projectedParents(a)).toEqual({ 1: null, 3: null });
    expectConverged(a, b);
  });

  it("互いを相手の下へ移す移動が重なったら、小さい id のノードをルートにして循環を切る", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1), node(3, 1)]);
    write(a, [node(1, null), node(2, 3), node(3, 1)]);
    write(b, [node(1, null), node(2, 1), node(3, 2)]);
    exchange(a, b);

    expect(projectedParents(a)).toEqual({ 1: null, 2: null, 3: 2 });
    expectConverged(a, b);
  });

  it("移動の Undo が他者の削除した親へ戻したら、そのノードをルートにする", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1), node(3, 1), node(4, 2)]);
    const undoManager = createCollabUndoManager(a);
    write(a, [node(1, null), node(2, 1), node(3, 1), node(4, 3)]);
    exchange(a, b);
    write(b, [node(1, null), node(3, 1), node(4, 3)]);
    exchange(a, b);

    expect(undoManager.undo()).toBe(true);
    exchange(a, b);

    expect(projectedParents(a)).toEqual({ 1: null, 3: 1, 4: null });
    expectConverged(a, b);
    undoManager.destroy();
  });

  function rawParentId(doc: Y.Doc, id: number): unknown {
    return (doc.getMap("nodes").get(String(id)) as Y.Map<unknown>).get("parentId");
  }

  function projectedNodes(doc: Y.Doc): Node[] {
    const projected = yDocToMapDocument(doc);
    if (!projected.ok) throw new Error(`投影に失敗: ${projected.reason}`);
    return [...projected.value.nodes];
  }

  it("補正した投影を書いても生の値は残り、両者の投影は収束する", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1)]);
    write(a, [node(1, null)]);
    write(b, [node(1, null), node(2, 1), node(3, 2)]);
    exchange(a, b);

    write(a, projectedNodes(a));
    exchange(a, b);

    expect(rawParentId(b, 3)).toBe(2);
    expect(projectedParents(a)).toEqual({ 1: null, 3: null });
    expectConverged(a, b);
  });

  it("無関係な編集の書き込みで補正を恒久化せず、親の削除の Undo で子が元の親の下に戻る", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1)]);
    const undoA = createCollabUndoManager(a);
    write(a, [node(1, null)]);
    write(b, [node(1, null), node(2, 1), node(3, 2)]);
    exchange(a, b);
    expect(projectedParents(b)).toEqual({ 1: null, 3: null });

    // B がノード 1 のラベルだけ変える（投影は補正済みの 3.parentId = null）
    const undoB = createCollabUndoManager(b);
    write(
      b,
      projectedNodes(b).map((current) =>
        current.id === 1 ? { ...current, label: "renamed" } : current,
      ),
    );
    exchange(a, b);
    expect(rawParentId(a, 3)).toBe(2);
    expect(rawParentId(b, 3)).toBe(2);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    expect(projectedParents(a)).toEqual({ 1: null, 2: 1, 3: 2 });
    expectConverged(a, b);

    // B のラベルの Undo は親子関係に触れない
    expect(undoB.undo()).toBe(true);
    exchange(a, b);
    expect(projectedParents(b)).toEqual({ 1: null, 2: 1, 3: 2 });
    expect(projectedNodes(b).find((current) => current.id === 1)?.label).toBe("node-1");
    expectConverged(a, b);
    undoA.destroy();
    undoB.destroy();
  });

  it("生の親子が循環していて、ユーザーが循環の片方を明示的にルートへ移したら全部書く", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1), node(3, 1)]);
    write(a, [node(1, null), node(2, 3), node(3, 1)]);
    write(b, [node(1, null), node(2, 1), node(3, 2)]);
    exchange(a, b);
    expect(projectedParents(a)).toEqual({ 1: null, 2: null, 3: 2 });

    // 3 を明示的にルートへ。2 は投影どおり null（生の値は 3）
    write(a, [node(1, null), node(2, null), node(3, null)]);
    exchange(a, b);

    expect(projectedParents(a)).toEqual({ 1: null, 2: null, 3: null });
    expect(rawParentId(a, 2)).toBeNull();
    expectConverged(a, b);
  });

  it("削除された親の id を新しいノードが再利用したら、補正した子の parentId を書く", () => {
    const { a, b } = seededPair([node(1, null), node(2, 1)]);
    write(a, [node(1, null)]);
    write(b, [node(1, null), node(2, 1), node(3, 2)]);
    exchange(a, b);

    // 新しいノード 2 を 1 の下に作る。3 は投影どおりルートのまま
    write(a, [node(1, null), node(2, 1, { label: "new-2" }), node(3, null)]);
    exchange(a, b);

    expect(rawParentId(a, 3)).toBeNull();
    expect(projectedParents(a)).toEqual({ 1: null, 2: 1, 3: null });
    expectConverged(a, b);
  });
});

describe.each([
  ["a が勝つ", 2, 1],
  ["b が勝つ", 1, 2],
])("Undo で欠けた必須キーを補って投影する（%s）", (_name, aClientId, bClientId) => {
  const seedNodes = [node(1, null), node(2, 1), node(3, 1), node(4, 1)];
  const aWins = aClientId > bClientId;

  function setup(nodes: Node[] = seedNodes, layoutMode: "manual" | "auto" = "manual") {
    const { a, b } = seededPair(nodes, layoutMode);
    a.clientID = aClientId;
    b.clientID = bClientId;
    const undoA = createCollabUndoManager(a);
    const undoB = createCollabUndoManager(b);
    const [winner, winnerUndo] = aWins ? [a, undoA] : [b, undoB];
    return { a, b, undoA, winner, winnerUndo };
  }

  function push(doc: Y.Doc, document: MapDocumentV3): void {
    const result = applyMapDocumentToYDoc(doc, document, "local");
    if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
  }

  function patched(id: number, patch: Partial<Node>): MapDocumentV3 {
    return createMapDocument(
      seedNodes.map((current) => (current.id === id ? { ...current, ...patch } : current)),
      "manual",
    );
  }

  /** 両者の投影が一致することを確かめて返す（ノードの順序は比べない） */
  function converged(a: Y.Doc, b: Y.Doc): MapDocumentV3 {
    const [left, right] = [a, b].map((doc) => {
      const projected = yDocToMapDocument(doc);
      if (!projected.ok) throw new Error(`投影に失敗: ${projected.reason}`);
      return {
        ...projected.value,
        nodes: [...projected.value.nodes].sort((x, y) => x.id - y.id),
      };
    });
    expect(left).toEqual(right);
    return left;
  }

  function findIn(document: MapDocumentV3, id: number): Node | undefined {
    return document.nodes.find((current) => current.id === id);
  }

  it.each<[string, Partial<Node>, Partial<Node>, Partial<Node>]>([
    ["ラベル", { label: "A" }, { label: "B" }, { label: "" }],
    ["位置", { x: 500, y: 600 }, { x: 700, y: 800 }, { x: 0, y: 0 }],
    [
      "大きさ・重要度",
      { width: 200, height: 80, importance: "high" },
      { width: 300, height: 90, importance: "low" },
      { width: 100, height: 60, importance: "medium" },
    ],
    ["親", { parentId: 2 }, { parentId: 4 }, { parentId: null }],
  ])("%s を 2 人が変え、勝った側が Undo", (_label, patchA, patchB, expected) => {
    const { a, b, winnerUndo } = setup();
    push(a, patched(3, patchA));
    push(b, patched(3, patchB));
    exchange(a, b);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);

    expect(findIn(converged(a, b), 3)).toEqual({ ...seedNodes[2], ...expected });
  });

  it("layoutMode を 2 人が変え、勝った側が Undo すると manual", () => {
    const { a, b, winnerUndo } = setup(seedNodes, "auto");
    push(a, createMapDocument(seedNodes, "manual"));
    push(b, createMapDocument(seedNodes, "manual"));
    exchange(a, b);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);

    expect(a.getMap("meta").has("layoutMode")).toBe(false);
    expect(converged(a, b).layoutMode).toBe("manual");
  });

  it("2 人がノードを追加し、勝った側が Undo（nextId の欠落）", () => {
    const { a, b, winnerUndo } = setup([node(1, null)]);
    push(a, createMapDocument([node(1, null), node(2, 1)], "manual"));
    push(b, createMapDocument([node(1, null), node(3, 1)], "manual"));
    exchange(a, b);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);

    expect(a.getMap("meta").has("nextId")).toBe(false);
    expect(converged(a, b).nodes.map((current) => current.id)).toEqual([1, aWins ? 3 : 2]);
  });

  it("A が削除、B が編集、A が Undo すると B が変えた項目が既定値", () => {
    const { a, b, undoA } = setup();
    push(a, createMapDocument(seedNodes.filter((current) => current.id !== 3), "manual"));
    push(
      b,
      patched(3, {
        parentId: 2,
        x: 500,
        y: 600,
        width: 200,
        height: 80,
        label: "B",
        importance: "high",
      }),
    );
    exchange(a, b);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);

    expect(findIn(converged(a, b), 3)).toEqual({
      id: 3,
      parentId: null,
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      label: "",
      importance: "medium",
    });
  });

  it("欠けた状態の投影を push するとキーが入り、その Undo の後も同じ投影", () => {
    const { a, b, winner, winnerUndo } = setup();
    push(a, patched(3, { label: "A" }));
    push(b, patched(3, { label: "B" }));
    exchange(a, b);
    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);
    const missing = converged(a, b);
    const yNode = () => winner.getMap("nodes").get("3") as Y.Map<unknown>;
    expect(yNode().has("label")).toBe(false);

    push(winner, missing);
    exchange(a, b);
    expect(yNode().get("label")).toBe("");
    expect(converged(a, b)).toEqual(missing);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);
    expect(yNode().has("label")).toBe(false);
    expect(converged(a, b)).toEqual(missing);
  });
});

describe("Redo で欠けた必須キーを補って投影する（A が勝つ）", () => {
  const seedNodes = [node(1, null)];

  function setup() {
    const { a, b } = seededPair(seedNodes);
    a.clientID = 2;
    b.clientID = 1;
    return { a, b, undoA: createCollabUndoManager(a) };
  }

  function pushLabel(doc: Y.Doc, label: string): void {
    const result = applyMapDocumentToYDoc(
      doc,
      createMapDocument([node(1, null, { label })], "manual"),
      "local",
    );
    if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
  }

  function labels(a: Y.Doc, b: Y.Doc): string[] {
    return [a, b].map((doc) => {
      const projected = yDocToMapDocument(doc);
      if (!projected.ok) throw new Error(`投影に失敗: ${projected.reason}`);
      return projected.value.nodes[0].label;
    });
  }

  it("Undo と並行して B が編集し、A が Redo すると空文字になり、続けて Undo すると戻る", () => {
    const { a, b, undoA } = setup();
    pushLabel(a, "A");
    exchange(a, b);
    expect(undoA.undo()).toBe(true);
    pushLabel(b, "B");
    exchange(a, b);

    expect(undoA.redo()).toBe(true);
    exchange(a, b);
    expect(labels(a, b)).toEqual(["", ""]);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    // どちらの値に戻るかは Yjs の統合結果。両者が一致し、空でないことを確かめる
    const [left, right] = labels(a, b);
    expect(left).toBe(right);
    expect(left).not.toBe("");
  });

  it("Redo と並行して B が編集し、A が Undo すると空文字", () => {
    const { a, b, undoA } = setup();
    pushLabel(a, "A");
    exchange(a, b);
    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    expect(undoA.redo()).toBe(true);
    pushLabel(b, "B");
    exchange(a, b);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    expect(labels(a, b)).toEqual(["", ""]);
  });
});

describe("補わないもの", () => {
  function encoded(): Y.Doc {
    const result = mapDocumentToYDoc(createMapDocument([node(1, null)], "manual"));
    if (!result.ok) throw new Error(`作成に失敗: ${result.reason}`);
    return result.value;
  }

  function yNode(doc: Y.Doc): Y.Map<unknown> {
    return doc.getMap("nodes").get("1") as Y.Map<unknown>;
  }

  it.each<[string, (doc: Y.Doc) => void, string]>([
    ["id の欠落", (doc) => yNode(doc).delete("id"), "decode-error"],
    ["version の欠落", (doc) => doc.getMap("meta").delete("version"), "invalid-document"],
    ["不正な label", (doc) => yNode(doc).set("label", 1), "invalid-document"],
    ["不正な layoutMode", (doc) => doc.getMap("meta").set("layoutMode", "x"), "invalid-document"],
    ["不正な nextId", (doc) => doc.getMap("meta").set("nextId", 0), "decode-error"],
  ])("%s は失敗のまま", (_name, breakDoc, reason) => {
    const doc = encoded();
    breakDoc(doc);

    expect(yDocToMapDocument(doc)).toEqual({ ok: false, reason });
  });
});

it("差分投影では変更分だけを正規化し、親の消失と復元、不正値の解消を反映する", () => {
  const { a } = seededPair([node(1, null), node(2, 1), node(3, null)]);
  const projection = createMapDocumentProjection(a);
  const nodes = a.getMap<Y.Map<unknown>>("nodes");
  const read = () => {
    const result = projection.read();
    if (!result.ok) throw new Error(result.reason);
    return result.value.nodes;
  };
  const initial = read();
  const spy = jest.spyOn(normalization, "normalizeMapDocumentNode");
  try {
    nodes.get("1")!.set("label", "更新");
    expect(read()[1]).toBe(initial[1]);
    expect(spy).toHaveBeenCalledTimes(1);
    nodes.get("1")!.set("label", 0);
    expect(projection.read().ok).toBe(false);
    expect(projection.read().ok).toBe(false);
    nodes.delete("1");
    const detached = read()[0];
    expect(detached?.parentId).toBeNull();
    nodes.get("3")!.set("label", "別の更新");
    expect(read()[0]).toBe(detached);
    nodes.set("1", new Y.Map<unknown>(Object.entries(node(1, null))));
    const restored = read().find(n => n.id === 2);
    expect(restored).not.toBe(detached);
    expect(restored?.parentId).toBe(1);
  } finally {
    spy.mockRestore();
    projection.dispose();
  }
});
