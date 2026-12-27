/** @jest-environment node */
import * as Y from "yjs";
import { createMapDocument, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import { decodeYjsUpdate, encodeDocumentJson } from "@/server/collab/collabDocumentCodec";
import { resolveSeedUpdate } from "@/server/collab/collabSeed";
import type { CollabSessionRow } from "@/server/collab/collabTypes";
import { createFullRewriteYjsUpdate } from "@/server/collab/testing/fullRewriteYjsUpdate";
import { createTestNode } from "@/testing/createTestNode";

const NOW = "2026-12-03T00:00:00.000Z";
const TARGET = { ownerUserId: "owner", localMapId: "local-1" };
const document = createMapDocument([createTestNode({ id: 1, label: "正常" })], "manual");
const documentJson = serializeMapDocument(document);
const ended: CollabSessionRow = {
  id: "session-1", ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
  status: "ended", createdAt: NOW, endedAt: NOW, artifactR2Key: "artifact",
};

function setup(row: CollabSessionRow | null = null, artifact: Uint8Array | null = null) {
  return {
    findLatestEndedWithArtifact: jest.fn(async () => row),
    getArtifact: jest.fn(async () => artifact),
  };
}

/** 壊れたノードを 1 件足した成果物。all なら正常なノードを残さない */
function damagedArtifact(all: boolean): Uint8Array {
  const encoded = encodeDocumentJson(documentJson);
  if (!encoded.ok) throw new Error("文書の符号化に失敗");
  const doc = new Y.Doc();
  Y.applyUpdate(doc, encoded.value);
  if (all) doc.getMap("nodes").clear();
  doc.getMap("nodes").set("bad", false);
  return Y.encodeStateAsUpdate(doc);
}

describe("resolveSeedUpdate", () => {
  it("渡された JSON を update にし、前回の成果物は読まない", async () => {
    const store = setup(ended, damagedArtifact(false));
    const result = await resolveSeedUpdate(store, { ...TARGET, documentJson });

    if (!result.ok) throw new Error("文書を用意できなかった");
    expect(decodeYjsUpdate(result.value.update)).toEqual({ ok: true, value: documentJson });
    expect(result.value.omittedNodeCount).toBe(0);
    expect(store.findLatestEndedWithArtifact).not.toHaveBeenCalled();
    expect(store.getArtifact).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "invalid-request"],
    ["", "invalid-document"],
    ["{", "invalid-document"],
  ])("JSON が %j なら %s で断る", async (json, reason) => {
    await expect(resolveSeedUpdate(setup(), { ...TARGET, documentJson: json }))
      .resolves.toEqual({ ok: false, reason });
  });

  it("前回の成果物を作り直し、渡された JSON より優先する", async () => {
    const inflated = createFullRewriteYjsUpdate(document, 200);
    const store = setup(ended, inflated);
    const result = await resolveSeedUpdate(store, { ...TARGET, seedFromArtifact: true, documentJson: "{" });

    if (!result.ok) throw new Error("文書を用意できなかった");
    expect(result.value.update.byteLength).toBeLessThan(inflated.byteLength);
    expect(decodeYjsUpdate(result.value.update)).toEqual({ ok: true, value: documentJson });
    expect(result.value.omittedNodeCount).toBe(0);
    expect(store.findLatestEndedWithArtifact.mock.calls).toEqual([["owner", "local-1"]]);
    expect(store.getArtifact.mock.calls).toEqual([["artifact"]]);
  });

  it("一部が壊れた成果物は正常なノードだけにし、除いた件数を返す", async () => {
    const result = await resolveSeedUpdate(setup(ended, damagedArtifact(false)), { ...TARGET, seedFromArtifact: true });

    if (!result.ok) throw new Error("文書を用意できなかった");
    expect(decodeYjsUpdate(result.value.update)).toEqual({ ok: true, value: documentJson });
    expect(result.value.omittedNodeCount).toBe(1);
  });

  it.each<[string, CollabSessionRow | null, Uint8Array | null, number]>([
    ["行が無い", null, null, 0],
    ["行に成果物のキーが無い", { ...ended, artifactR2Key: null }, null, 0],
    ["R2 に無い", ended, null, 1],
    ["0 byte", ended, new Uint8Array(), 1],
  ])("成果物の%sなら export-empty で断る", async (_, row, artifact, reads) => {
    const store = setup(row, artifact);
    await expect(resolveSeedUpdate(store, { ...TARGET, seedFromArtifact: true, documentJson }))
      .resolves.toEqual({ ok: false, reason: "export-empty" });
    expect(store.getArtifact).toHaveBeenCalledTimes(reads);
  });

  it("成果物を復元できないときは、除いた件数つきの失敗をそのまま返す", async () => {
    await expect(resolveSeedUpdate(setup(ended, damagedArtifact(true)), { ...TARGET, seedFromArtifact: true }))
      .resolves.toEqual({ ok: false, reason: "invalid-document", omittedNodeCount: 1 });
  });

  it("ストアの例外は変換せず、呼び出し側へ渡す", async () => {
    const store = setup(ended);
    store.getArtifact.mockRejectedValueOnce(new Error("storage detail"));
    await expect(resolveSeedUpdate(store, { ...TARGET, seedFromArtifact: true })).rejects.toThrow("storage detail");
  });
});
