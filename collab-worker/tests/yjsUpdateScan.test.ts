import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import { scanUpdate } from "../src/yjsUpdateScan";

/** Y.decodeUpdate で数えた正解（Skip は数えない） */
function decodedCounts(update: Uint8Array) {
  const { structs, ds } = Y.decodeUpdate(update);
  let deleteRanges = 0;
  for (const ranges of ds.clients.values()) deleteRanges += ranges.length;
  return { structs: structs.filter((s) => !(s instanceof Y.Skip)).length, deleteRanges };
}

/** JavaScript の値をたどって数えた正解（設計書の数え方。Uint8Array は葉） */
function countValues(value: unknown): { values: number; nested: number } {
  let values = 0;
  let nested = 0;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    values += 1;
    if (Array.isArray(current)) {
      nested += 1;
      stack.push(...current);
    } else if (current !== null && typeof current === "object" && !(current instanceof Uint8Array)) {
      nested += 1;
      for (const child of Object.values(current)) {
        nested += 1; // キー
        values += 1; // キー
        stack.push(child);
      }
    }
  }
  return { values, nested };
}

function recordUpdates(doc: Y.Doc): Uint8Array[] {
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  return updates;
}

/**
 * 1 つの Item だけを持つ V1 の update を手で組む（親は名前 "m"、parentSub "k"、origin なし）。
 * contentRef は info の下位 5 bit。writeContent が内容の byte を書く。
 */
function rawItemUpdate(contentRef: number, writeContent: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 1); // client の数
  encoding.writeVarUint(encoder, 1); // struct の数
  encoding.writeVarUint(encoder, 7); // client
  encoding.writeVarUint(encoder, 0); // clock
  encoding.writeUint8(encoder, contentRef | 32); // BIT6: parentSub あり
  encoding.writeVarUint(encoder, 1); // 親は名前
  encoding.writeVarString(encoder, "m");
  encoding.writeVarString(encoder, "k");
  writeContent(encoder);
  encoding.writeVarUint(encoder, 0); // 削除範囲の client の数
  return encoding.toUint8Array(encoder);
}

/** ContentAny（8）の値 1 個を lib0 の writeAny の byte で直接書く */
function rawAnyUpdate(writeAnyBytes: (encoder: encoding.Encoder) => void): Uint8Array {
  return rawItemUpdate(8, (encoder) => {
    encoding.writeVarUint(encoder, 1); // 値の数
    writeAnyBytes(encoder);
  });
}

/** 後ろに余分な byte を持つ ArrayBuffer の subarray（境界を自分で確かめているかを試す） */
function withTrailingBytes(update: Uint8Array): Uint8Array {
  const padded = new Uint8Array(update.length + 64).fill(0x7f);
  padded.set(update);
  return padded.subarray(0, update.length);
}

/** ノードごとの Y.Map を持ち、上書き（ContentDeleted）とノードの削除（GC）を含む地図に似た文書 */
function mapLikeDoc(): { doc: Y.Doc; updates: Uint8Array[] } {
  const doc = new Y.Doc();
  const updates = recordUpdates(doc);
  const nodes = doc.getMap<Y.Map<unknown>>("nodes");
  for (let i = 0; i < 20; i += 1) {
    const node = new Y.Map<unknown>();
    nodes.set(String(i), node);
    for (let f = 0; f < 8; f += 1) node.set(`f${f}`, `v${i}-${f}`);
  }
  for (let i = 0; i < 20; i += 2) nodes.get(String(i))!.set("f0", `edited-${i}`);
  for (const id of ["3", "7", "11"]) nodes.delete(id);
  return { doc, updates };
}

/** 全部の writeAny のタグを含む値 */
const allTagsValue = {
  u: [undefined],
  n: null,
  i: 42,
  neg: -5,
  f32: 0.5,
  f64: 0.1,
  big: [10n],
  t: true,
  f: false,
  s: "文字列",
  o: { a: 1, b: [1, 2] },
  a: [[], {}],
  bin: [Uint8Array.of(1, 2, 3)],
};

function allTagsUpdate(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap<unknown>("m").set("all", allTagsValue);
  return Y.encodeStateAsUpdate(doc);
}

describe("scanUpdate", () => {
  describe("struct と削除範囲の数が Y.decodeUpdate と一致する", () => {
    it("地図に似た文書（GC・ContentDeleted・削除範囲を含む）", () => {
      const { doc } = mapLikeDoc();
      const update = Y.encodeStateAsUpdate(doc);
      const { structs } = Y.decodeUpdate(update);
      expect(structs.some((s) => s instanceof Y.GC)).toBe(true);
      expect(structs.some((s) => s instanceof Y.Item && s.content instanceof Y.ContentDeleted)).toBe(true);
      const expected = decodedCounts(update);
      expect(expected.deleteRanges).toBeGreaterThan(0);
      const scan = scanUpdate(update);
      expect({ structs: scan.structs, deleteRanges: scan.deleteRanges }).toEqual(expected);
    });

    it("origin・親が ID の Item を含む各 update", () => {
      const { updates } = mapLikeDoc();
      expect(updates.length).toBeGreaterThan(0);
      for (const update of updates) {
        const scan = scanUpdate(update);
        expect({ structs: scan.structs, deleteRanges: scan.deleteRanges }).toEqual(decodedCounts(update));
      }
    });

    it("rightOrigin を持つ Item（Y.Map の書き込みでは作られないので Y.Array の ContentAny で作る）", () => {
      const doc = new Y.Doc();
      const updates = recordUpdates(doc);
      const array = doc.getArray<unknown>("a");
      array.insert(0, [1]);
      array.insert(0, [2]); // origin なし・rightOrigin あり
      array.insert(1, [{ x: [1] }]); // origin・rightOrigin の両方あり
      const full = Y.encodeStateAsUpdate(doc);
      expect(
        Y.decodeUpdate(full).structs.some((s) => s instanceof Y.Item && s.rightOrigin !== null && s.origin === null),
      ).toBe(true);
      for (const update of [...updates, full]) {
        const scan = scanUpdate(update);
        expect({ structs: scan.structs, deleteRanges: scan.deleteRanges }).toEqual(decodedCounts(update));
      }
    });

    it("origin があって BIT6 も立った Item（info=161）を読み違えない", () => {
      const doc = new Y.Doc();
      const map = doc.getMap<unknown>("m");
      // 2 個目の k は origin を持ち、3 個目の k で削除されて ContentDeleted になる。
      // 間に j を挟まないと、削除された k が隣と結合されて origin の無い 1 つの Item になる
      map.set("k", 1);
      map.set("j", 1);
      map.set("k", 2);
      map.set("k", 3);
      const update = Y.encodeStateAsUpdate(doc);
      const { structs } = Y.decodeUpdate(update);
      expect(
        structs.some((s) => s instanceof Y.Item && s.origin !== null && s.content instanceof Y.ContentDeleted),
      ).toBe(true);
      const scan = scanUpdate(update);
      expect({ structs: scan.structs, deleteRanges: scan.deleteRanges }).toEqual(decodedCounts(update));
    });

    it("parentSub の無い Item", () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, 1); // client の数
      encoding.writeVarUint(encoder, 1); // struct の数
      encoding.writeVarUint(encoder, 7); // client
      encoding.writeVarUint(encoder, 0); // clock
      encoding.writeUint8(encoder, 8); // ContentAny、parentSub なし
      encoding.writeVarUint(encoder, 1); // 親は名前
      encoding.writeVarString(encoder, "m");
      encoding.writeVarUint(encoder, 1); // 値の数
      encoding.writeUint8(encoder, 120); // true
      encoding.writeVarUint(encoder, 0); // 削除範囲の client の数
      const update = encoding.toUint8Array(encoder);
      expect(decodedCounts(update).structs).toBe(1);
      expect(scanUpdate(update).structs).toBe(1);
    });

    it("欠けた範囲を埋める Skip は数えない", () => {
      const a = new Y.Doc();
      const updates = recordUpdates(a);
      const map = a.getMap("m");
      map.set("x", 1);
      map.set("y", 2);
      map.set("z", 3);
      const gapped = Y.mergeUpdates([updates[0], updates[2]]);
      expect(Y.decodeUpdate(gapped).structs.some((struct) => struct instanceof Y.Skip)).toBe(true);
      expect(scanUpdate(gapped).structs).toBe(2);
      expect(decodedCounts(gapped).structs).toBe(2);
    });
  });

  describe("nested と maxStructValues が値をたどった数と一致する", () => {
    it("全部の writeAny のタグ", () => {
      const expected = countValues(allTagsValue);
      const scan = scanUpdate(allTagsUpdate());
      expect(scan.nested).toBe(expected.nested);
      expect(scan.maxStructValues).toBe(expected.values);
    });

    it("複数の struct では nested は和、maxStructValues は大きい方", () => {
      const doc = new Y.Doc();
      const map = doc.getMap<unknown>("m");
      const first = [1, 2, 3];
      const second = { x: { y: {} } };
      map.set("p", first);
      map.set("q", second);
      const scan = scanUpdate(Y.encodeStateAsUpdate(doc));
      const a = countValues(first);
      const b = countValues(second);
      expect(scan.nested).toBe(a.nested + b.nested);
      expect(scan.maxStructValues).toBe(Math.max(a.values, b.values));
    });

    it("10,000 段の入れ子でもスタックが溢れない", () => {
      const update = rawAnyUpdate((encoder) => {
        for (let i = 0; i < 10_000; i += 1) {
          encoding.writeUint8(encoder, 117);
          encoding.writeVarUint(encoder, 1);
        }
        encoding.writeUint8(encoder, 125);
        encoding.writeVarInt(encoder, 0);
      });
      const scan = scanUpdate(update);
      expect(scan.nested).toBe(10_000);
      expect(scan.maxStructValues).toBe(10_001);
    });
  });

  it("地図の書き方の update が例外を投げずに通る", () => {
    const doc = new Y.Doc();
    const updates = recordUpdates(doc);
    const nodes = doc.getMap<Y.Map<unknown>>("nodes");
    const meta = doc.getMap<unknown>("meta");
    const undoManager = new Y.UndoManager([nodes, meta]);

    doc.transact(() => {
      for (const id of ["1", "2", "3"]) {
        const node = new Y.Map<unknown>();
        nodes.set(id, node);
        node.set("id", id);
        node.set("label", `ノード ${id}`);
        node.set("x", 10.5);
        node.set("y", -20);
        node.set("collapsed", false);
        node.set("parentId", null);
        node.set("links", ["https://example.com"]);
        node.set("tags", ["a", "b"]);
        node.set("sources", [{ url: "https://example.com", title: "t" }]);
        node.set("mapLinks", [{ mapId: "m1", title: "地図" }]);
        node.set("task", { done: true, due: "2026-12-06" });
        node.set("customAttributes", { key: "value", n: 1 });
      }
      meta.set("relations", [{ id: "r1", fromId: "1", toId: "2", kind: "related", directed: true }]);
      meta.set("groups", { g1: { label: "グループ", nodeIds: ["1", "2"] } });
      meta.set("layoutSpacing", { x: 40, y: 20 });
    });
    undoManager.stopCapturing();

    nodes.get("1")!.set("label", "上書き");
    nodes.get("1")!.delete("tags");
    nodes.delete("2");
    nodes.set("2", new Y.Map<unknown>());
    nodes.get("2")!.set("label", "作り直し");
    (nodes as unknown as Y.Map<unknown>).set("9", "broken");
    nodes.set("9", new Y.Map<unknown>());
    undoManager.stopCapturing();

    nodes.get("3")!.set("label", "取り消す編集");
    undoManager.undo();
    undoManager.redo();

    expect(updates.length).toBeGreaterThan(0);
    for (const update of updates) expect(() => scanUpdate(update)).not.toThrow();
    expect(() => scanUpdate(Y.encodeStateAsUpdate(doc))).not.toThrow();
  });

  describe("使わない内容の種類で例外を投げる", () => {
    function updateOf(edit: (doc: Y.Doc) => void): Uint8Array {
      const doc = new Y.Doc();
      edit(doc);
      return Y.encodeStateAsUpdate(doc);
    }

    it("ContentString（Y.Text の挿入）", () => {
      const update = updateOf((doc) => doc.getText("t").insert(0, "a"));
      expect(() => scanUpdate(update)).toThrow();
    });

    it("ContentEmbed", () => {
      const update = updateOf((doc) => doc.getText("t").insertEmbed(0, { a: 1 }));
      expect(() => scanUpdate(update)).toThrow();
    });

    it("ContentFormat", () => {
      const update = updateOf((doc) => doc.getText("t").insert(0, "a", { bold: true }));
      expect(
        Y.decodeUpdate(update).structs.some((s) => s instanceof Y.Item && s.content instanceof Y.ContentFormat),
      ).toBe(true);
      expect(() => scanUpdate(update)).toThrow();
    });

    it("ContentBinary", () => {
      const update = updateOf((doc) => doc.getMap<unknown>("m").set("k", Uint8Array.of(1)));
      expect(() => scanUpdate(update)).toThrow();
    });

    it("ContentDoc", () => {
      const update = updateOf((doc) => doc.getMap<unknown>("m").set("k", new Y.Doc()));
      expect(() => scanUpdate(update)).toThrow();
    });

    it("ContentType の Y.Array・Y.Text・YXmlElement", () => {
      for (const make of [() => new Y.Array(), () => new Y.Text(), () => new Y.XmlElement("p")]) {
        const update = updateOf((doc) => doc.getMap<unknown>("m").set("k", make()));
        expect(() => scanUpdate(update)).toThrow();
      }
    });

    it("ContentJSON", () => {
      const update = rawItemUpdate(2, (e) => {
        encoding.writeVarUint(e, 1);
        encoding.writeVarString(e, "1");
      });
      expect(() => scanUpdate(update)).toThrow();
    });

    it("未知の内容の番号", () => {
      expect(() => scanUpdate(rawItemUpdate(11, () => {}))).toThrow();
      expect(() => scanUpdate(rawItemUpdate(31, () => {}))).toThrow();
    });

    it("未知の writeAny のタグ", () => {
      expect(() => scanUpdate(rawAnyUpdate((e) => encoding.writeUint8(e, 115)))).toThrow();
      expect(() => scanUpdate(rawAnyUpdate((e) => encoding.writeUint8(e, 0)))).toThrow();
    });
  });

  it("途中で切れた update で例外を投げる（後ろに byte がある subarray でも）", () => {
    const update = allTagsUpdate();
    expect(() => scanUpdate(update)).not.toThrow();
    expect(() => scanUpdate(withTrailingBytes(update))).not.toThrow();
    for (let i = 0; i < update.length; i += 1) {
      expect(() => scanUpdate(withTrailingBytes(update.subarray(0, i)))).toThrow();
    }
  });
});
