import {
  decodeYjsUpdate,
  recoverArtifactUpdate,
  encodeDocumentJson,
  recompactYjsUpdate,
} from "@/server/collab/collabDocumentCodec";
import { createFullRewriteYjsUpdate } from "@/server/collab/testing/fullRewriteYjsUpdate";
import * as Y from "yjs";
import { applyMapDocumentToYDoc, mapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import {
  createMapDocument,
  parseMapDocumentJson,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import { createTestNode } from "@/testing/createTestNode";
import type { MapDocumentV3 } from "@/types/mapDocument";

const sampleDoc: MapDocumentV3 = {
  version: 3,
  layoutMode: "manual",
  nodes: [
    {
      id: 1,
      label: "根",
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      parentId: null,
      importance: "medium",
    },
  ],
};

describe("collabDocumentCodec", () => {
  it("encodeDocumentJson: 妥当な JSON を Yjs update へ", () => {
    const encoded = encodeDocumentJson(serializeMapDocument(sampleDoc));
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(encoded.value.byteLength).toBeGreaterThan(0);
  });

  it("encodeDocumentJson: 不正 JSON は invalid-document", () => {
    expect(encodeDocumentJson("{")).toEqual({ ok: false, reason: "invalid-document" });
  });

  it("decodeYjsUpdate: 空 update は export-empty。壊れた update は失敗", () => {
    expect(decodeYjsUpdate(new Uint8Array())).toEqual({ ok: false, reason: "export-empty" });
    expect(decodeYjsUpdate(Uint8Array.from([1, 2, 3])).ok).toBe(false);
  });

  it("decodeYjsUpdate: 往復で文書 JSON を復元", () => {
    const encoded = encodeDocumentJson(serializeMapDocument(sampleDoc));
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    const decoded = decodeYjsUpdate(encoded.value);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(JSON.parse(decoded.value)).toMatchObject({
      version: 3,
      nodes: [{ id: 1, label: "根" }],
    });
  });

  it("decodeYjsUpdate: 同時編集で親を失ったノードはルートにして文書を返す（終了時に保存できる）", () => {
    const root = createTestNode({ id: 1, parentId: null, label: "根" });
    const child = createTestNode({ id: 2, parentId: 1, label: "子" });
    const grandchild = createTestNode({ id: 3, parentId: 2, label: "孫" });
    const seed = mapDocumentToYDoc(createMapDocument([root, child], "manual"));
    if (!seed.ok) throw new Error(seed.reason);
    const a = new Y.Doc();
    const b = new Y.Doc();
    Y.applyUpdate(a, Y.encodeStateAsUpdate(seed.value));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(seed.value));
    applyMapDocumentToYDoc(a, createMapDocument([root], "manual"));
    applyMapDocumentToYDoc(b, createMapDocument([root, child, grandchild], "manual"));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));

    const decoded = decodeYjsUpdate(Y.encodeStateAsUpdate(a));

    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const parsed = parseMapDocumentJson(decoded.value);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(
      parsed.value.nodes.map((current) => [current.id, current.parentId]).sort(),
    ).toEqual([[1, null], [3, null]]);
  });

  it("必須キーが欠けた update を decode・recompact できる（終了時の書き出しと再開）", () => {
    const seed = mapDocumentToYDoc(createMapDocument(sampleDoc.nodes, "auto"));
    if (!seed.ok) throw new Error(seed.reason);
    const yNode = seed.value.getMap("nodes").get("1") as Y.Map<unknown>;
    for (const key of ["parentId", "x", "y", "width", "height", "label", "importance"]) {
      yNode.delete(key);
    }
    seed.value.getMap("meta").delete("nextId");
    seed.value.getMap("meta").delete("layoutMode");
    const update = Y.encodeStateAsUpdate(seed.value);

    const decoded = decodeYjsUpdate(update);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(JSON.parse(decoded.value)).toMatchObject({
      layoutMode: "manual",
      nodes: [{ id: 1, parentId: null, x: 0, y: 0, width: 100, height: 60, label: "", importance: "medium" }],
    });

    const recompacted = recompactYjsUpdate(update);
    expect(recompacted.ok).toBe(true);
    if (!recompacted.ok) return;
    expect(decodeYjsUpdate(recompacted.value)).toEqual(decoded);
  });

  describe("recompactYjsUpdate", () => {
    const twentyNodes = createMapDocument(
      Array.from({ length: 20 }, (_, index) =>
        createTestNode({ id: index + 1, parentId: index === 0 ? null : 1, label: `ノード${index + 1}` }),
      ),
      "manual",
    );

    it("全書き直しで膨らんだ update を同じ文書の小さな update に作り直す", () => {
      const inflated = createFullRewriteYjsUpdate(twentyNodes, 200);
      const recompacted = recompactYjsUpdate(inflated);
      expect(recompacted.ok).toBe(true);
      if (!recompacted.ok) return;
      expect(recompacted.value.byteLength * 5).toBeLessThan(inflated.byteLength);
      expect(decodeYjsUpdate(recompacted.value)).toEqual(decodeYjsUpdate(inflated));
    });

    it("空の update は export-empty", () => {
      expect(recompactYjsUpdate(new Uint8Array())).toEqual({ ok: false, reason: "export-empty" });
    });

    it("壊れた update は decodeYjsUpdate の理由をそのまま返す", () => {
      const decoded = decodeYjsUpdate(Uint8Array.from([1, 2, 3]));
      expect(decoded.ok).toBe(false);
      if (decoded.ok) return;
      expect(recompactYjsUpdate(Uint8Array.from([1, 2, 3]))).toEqual({ ok: false, reason: decoded.reason });
    });

    it("ノードが 0 個の文書の update は作り直さず、decodeYjsUpdate の理由を返す", () => {
      const empty = encodeDocumentJson(serializeMapDocument(createMapDocument([], "manual")));
      expect(empty.ok).toBe(true);
      if (!empty.ok) return;
      // 空の nodes は update に struct を残さないため、decodeYjsUpdate は export-empty ではなく decode-error になる
      const decoded = decodeYjsUpdate(empty.value);
      expect(decoded.ok).toBe(false);
      if (decoded.ok) return;
      expect(recompactYjsUpdate(empty.value)).toEqual({ ok: false, reason: decoded.reason });
    });
  });
});

describe("recoverArtifactUpdate", () => {
  function seed() {
    const result = mapDocumentToYDoc({
      ...sampleDoc,
      nodes: [...sampleDoc.nodes, createTestNode({ id: 2, parentId: 1 })],
      relations: [{ id: 100, fromId: 1, toId: 2, kind: "related", directed: true }],
    });
    if (!result.ok) throw new Error(result.reason);
    return result.value;
  }

  it("不正値、ID 不一致、型違い、変換例外を除外し、正常な子を残す", () => {
    const doc = seed();
    const nodes = doc.getMap("nodes");
    (nodes.get("1") as Y.Map<unknown>).set("x", "invalid");
    nodes.set("3", new Y.Map<unknown>()).set("id", 4);
    nodes.set("4", false);
    nodes.set("5", new Y.Map<unknown>()).set("id", { toString: null });
    const update = Y.encodeStateAsUpdate(doc);
    expect(decodeYjsUpdate(update).ok).toBe(false);
    const result = recoverArtifactUpdate(update);
    if (!result.ok) throw new Error(result.reason);
    expect(result.value.omittedNodeCount).toBe(4);
    const recovered = JSON.parse(result.value.documentJson);
    expect(recovered.nodes).toMatchObject([{ id: 2, parentId: null }]);
    expect(recovered.relations ?? []).toEqual([]);
  });

  it("全件除外と元から空、メタ破損、update 破損を区別する", () => {
    const doc = seed();
    const nodes = doc.getMap("nodes");
    nodes.set("1", false);
    nodes.set("2", false);
    expect(recoverArtifactUpdate(Y.encodeStateAsUpdate(doc))).toEqual({
      ok: false, reason: "invalid-document", omittedNodeCount: 2,
    });
    doc.getMap("meta").set("treeDirection", "broken");
    expect(recoverArtifactUpdate(Y.encodeStateAsUpdate(doc))).toEqual({
      ok: false, reason: "invalid-document",
    });
    doc.getMap("meta").delete("treeDirection");
    nodes.clear();
    expect(recoverArtifactUpdate(Y.encodeStateAsUpdate(doc))).toEqual({
      ok: false, reason: "export-empty",
    });
    expect(recoverArtifactUpdate(Uint8Array.of(1))).toEqual({ ok: false, reason: "decode-error" });
  });
});
