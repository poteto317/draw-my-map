import {
  decodeYjsUpdate,
  encodeDocumentJson,
  recompactYjsUpdate,
} from "@/server/collab/collabDocumentCodec";
import { createFullRewriteYjsUpdate } from "@/server/collab/testing/fullRewriteYjsUpdate";
import {
  createMapDocument,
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
